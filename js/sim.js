// Deterministic simulator of the T3 variant: PLC sequence, robot program (SPEL+ semantics), pneumatics,
// sensors and part paths. Runs in the browser and in Node (tests). Produces frames every 10 ms and an event log.
import { STATION, T3, POINTS, deg } from "./layout.js";
import { ik, ptp, evalSeg } from "./kin.js";
import { RUNS, LN, IO_NAMES, STEP_INDEX } from "./data.js";

export const DT = 0.001, FRAME_DT = 0.01;
export const TUBES = ["T00", "T01", "T06", "T07", "T10", "T11"];
const G = 9.81;
const lerp = (a, b, s) => a + (b - a) * s;

// Magazine slots (part bottom centre, tilt about y) taken from the FabKit model; slot 0 = pick nest.
export const SLOTS = [
  [-0.05, 0.026, 0.042, 0], [-0.00629, 0.026, 0.04822, -10 * deg], [0.03704, 0.026, 0.05586, -10 * deg],
  [0.08037, 0.026, 0.06351, -10 * deg], [0.12370, 0.026, 0.07115, -10 * deg], [0.16704, 0.026, 0.07879, -10 * deg],
];
const PILE = [[-0.032, -0.05], [0.032, -0.05], [-0.032, 0.05], [0.032, 0.05], [0, 0], [0, -0.05]];

// Surface height under (x, y), for parts that fall out of the gripper.
export function surfaceAt(x, y) {
  const inY = (y0, y1) => y >= y0 && y <= y1;
  if (x >= -0.345 && x <= -0.195 && inY(-0.14, 0.06)) return STATION.tote.floor;
  if (x >= -0.509 && x <= -0.359 && inY(-0.14, 0.06)) return STATION.bin.floor;
  if (x >= -0.362 && x <= -0.162 && inY(-0.009, 0.061)) return Math.max(0.012, STATION.landBottom - (STATION.land[0] - x) * Math.tan(STATION.chute.slope));
  if (x >= -0.147 && x <= 0.221 && inY(-0.009, 0.061)) return 0.042;
  return 0;
}

export function simulate(runId = "normal", opts = {}) {
  const run = RUNS.find((r) => r.id === runId) || RUNS[0];
  const F = run.fault || {};
  const io = Object.fromEntries(IO_NAMES.map((n) => [n, false]));
  io.ESTOP_OK = true;
  const events = [], frames = [];
  let t = 0;
  const log = (text, kind = "") => events.push({ t: +t.toFixed(3), text, kind });

  // ------------------------------------------------------------ parts
  const ng = new Set([2, 4]);                // parts 3 and 5 have no centre bore
  const parts = SLOTS.map((s, i) => ({
    id: `part_${i + 1}`, i, state: i === 0 ? "nest" : "queue", slot: i,
    pose: [s[0], s[1], s[2], 0, s[3]], ok: !ng.has(i), why: ng.has(i) ? "no centre bore (missing / blocked)" : "",
  }));
  if (F.misload !== undefined) {
    const p = parts[F.misload]; p.ok = false; p.why = "orientation 90 deg (expected 0 +- 15)"; p.pose[3] = 90 * deg; p.misloaded = true;
  }
  let toteN = 0, binN = 0, rolling = null;

  // ------------------------------------------------------------ pneumatics
  const pn = { pSup: 0, y3: "open", y4: "closed", y3Pend: null, y4Pend: null,
    p: { T06: 0, T07: 0, T10: 0, T11: 0 }, toP: { T06: false, T07: true, T10: false, T11: true } };
  let grip = 0, gate = 0, gripContact = false;
  const C_CONTACT = 0.62;                   // jaw closure where the V fingers touch a D40 part
  let camLedUntil = -1, camPending = null;

  // ------------------------------------------------------------ robot
  const R = { q: ik(POINTS.park), segs: [], tm: 0, rate: 1, line: -1, disp: null, err: null, running: false, stopped: false, prog: null, held: null };
  // the robot starts parked (taught home = P_park)
  function qAt(time) {
    const q = R.q.slice();
    for (let j = 0; j < 4; j++) {
      let s = null;
      for (const g of R.segs) if (g.joints.includes(j) && g.t0 <= time && (!s || g.t0 >= s.t0)) s = g;
      if (s) q[j] = evalSeg(s.seg, time - s.t0)[j];
    }
    return q;
  }
  function startMotion(list) { R.base = R.q.slice(); R.segs = list; R.tm = 0; R.tEnd = Math.max(...list.map((g) => g.t0 + g.seg.T)); }
  const moving = () => R.segs.length && R.tm < R.tEnd;
  function* waitMotion(onPhase) {
    while (moving()) { if (onPhase) onPhase(R.tm); yield; }
    R.q = qAt(R.tEnd); R.segs = [];
  }
  function* go(p) {
    const q1 = ik(p); startMotion([{ joints: [0, 1, 2, 3], t0: 0, seg: ptp(R.q, q1) }]); yield* waitMotion();
  }
  function* goZ(z) {
    const q1 = R.q.slice(); q1[2] = z - T3.zTop; startMotion([{ joints: [2], t0: 0, seg: ptp(R.q, q1, [2]) }]); yield* waitMotion();
  }
  // Jump with arch: J3 up to LimZ, horizontal PTP once 25 mm are gained, descent during the last 15 % of the horizontal time.
  function* jump(p, labels) {
    const q0 = R.q.slice(), qt = ik(p), j3s = T3.zSafe - T3.zTop;
    const A = ptp(q0, [q0[0], q0[1], Math.max(j3s, q0[2]), q0[3]], [2]);
    let tB = 0;
    if (A.T > 0) { tB = A.T; for (let s = 0; s <= A.T; s += 0.002) if (evalSeg(A, s)[2] >= q0[2] + 0.025) { tB = s; break; } }
    const qAfterA = [q0[0], q0[1], Math.max(j3s, q0[2]), q0[3]];
    const B = ptp(qAfterA, qt, [0, 1, 3]);
    const tC = Math.max(A.T, tB + 0.85 * B.T);
    const C = ptp([qt[0], qt[1], qAfterA[2], qt[3]], qt, [2]);
    startMotion([{ joints: [2], t0: 0, seg: A }, { joints: [0, 1, 3], t0: tB, seg: B }, { joints: [2], t0: tC, seg: C }]);
    yield* waitMotion((tm) => { R.disp = tm >= tC ? labels[1] : labels[0]; });
  }
  function* waitSw(name, timeout = Infinity, want = true) {
    let w = 0;
    while (io[name] !== want) { if (w >= timeout) return false; w += DT; yield; }
    return true;
  }
  const out = (name, v) => { io[name] = v; };
  function error(code, text) { R.err = { code, text }; io.ERROR = true; io.READY = false; R.stopped = true; log(`robot: error ${code} - ${text}`, "fault"); }

  function* program() {
    R.line = LN.motor; log("robot: program main started (Motor On)");
    yield;
    R.line = LN.open0; out("CLOSE_G", false); out("OPEN_G", true); yield;
    R.line = LN.wopen0;
    if (!(yield* waitSw("G_OPEN", 1.0))) { R.line = LN.err0; error(8002, "gripper did not open (G_OPEN timeout 1.0 s)"); return; }
    R.line = LN.park0; yield* go(POINTS.park);
    for (;;) {
      R.line = LN.ready; out("READY", true); R.disp = null; yield;
      R.line = LN.wpick; yield* waitSw("PICK_REQ");
      R.line = LN.ack; out("READY", false); yield;
      R.line = LN.jnest; log("robot: Jump P_nest LimZ Z_SAFE"); yield* jump(POINTS.nest, ["S7", "S8"]);
      R.line = LN.close; R.disp = "S9"; out("OPEN_G", false); out("CLOSE_G", true); yield;
      R.line = LN.wpart;
      if (!(yield* waitSw("G_PART", 0.5))) { R.line = LN.err1; error(8001, "no part between the jaws (G_PART timeout 0.5 s)"); return; }
      R.line = LN.lift; R.disp = "S10"; yield* goZ(T3.zSafe);
      R.line = LN.clear; out("NEST_CLEAR", true); yield;
      R.line = LN.if90; yield;
      const turn = io.ORIENT90;
      R.line = turn ? LN.j90 : LN.j0;
      log(`robot: Jump P_land${turn ? " :U(90)" : ""} LimZ Z_SAFE`);
      const pl = POINTS.land.slice(); if (turn) pl[3] += 90 * deg;
      yield* jump(pl, ["S11", "S12"]);
      R.line = LN.open; R.disp = "S13"; out("CLOSE_G", false); out("OPEN_G", true); yield;
      R.line = LN.wopen;
      if (!(yield* waitSw("G_OPEN", 0.5))) { R.line = LN.err2; error(8002, "gripper did not open at the landing"); return; }
      R.line = LN.up; R.disp = "S14"; yield* goZ(T3.zSafe); out("NEST_CLEAR", false);
      R.line = LN.done; out("DONE", true); yield;
      R.line = LN.park; yield* go(POINTS.park);
      R.line = LN.wrel; yield* waitSw("PICK_REQ", Infinity, false);
      R.line = LN.undone; out("DONE", false); yield;
    }
  }

  // ------------------------------------------------------------ PLC
  const P = { step: "S0", tIn: 0, entered: false, fault: null, ok: null, good: 0, reject: 0, cycles: 0, cycleT: [] };
  let startAt = null;
  const STEPS = {
    S0: { enter: () => { io.Y_AIR = true; io.H_AMBER = true; io.R_RUN = io.R_PICK = io.R_ORIENT90 = io.Y_GATE = false; },
      wait: () => io.AIR_OK && io.ESTOP_OK, timeout: 2.0, next: "S1" },
    S1: { enter: () => { io.R_RUN = true; }, wait: () => io.R_READY && !io.GATE_OPEN, timeout: 3.0, next: "S2" },
    S2: { enter: () => { io.H_GREEN = true; io.H_AMBER = false; startAt = t + 0.25; },
      wait: () => io.START && io.PART_IN && !io.PART_OUT, timeout: 10, next: "S3" },
    S3: { wait: () => io.R_READY && !io.R_NEST_CLEAR, timeout: 3.0, next: "S4" },
    S4: { wait: () => io.PART_IN && !io.PART_OUT && io.R_READY, timeout: 5.0, next: "S5" },
    S5: { enter: () => { io.CAM_TRIG = true; }, dwell: 0.08, next: "S5r" },
    S5r: { enter: () => { io.CAM_TRIG = false; }, dwell: 0.07, next: () => { P.ok = io.PART_OK && !io.PART_NG; return P.ok ? "S6" : "S6n"; } },
    S6: { enter: () => { io.Y_GATE = true; io.R_ORIENT90 = true; }, wait: () => io.GATE_OPEN, timeout: 2.0, next: "S7" },
    S6n: opts.perturb   // test only: no camera interlock on the gate
      ? { enter: () => { io.Y_GATE = true; io.R_ORIENT90 = false; }, wait: () => io.GATE_OPEN, timeout: 2.0, next: "S7" }
      : { enter: () => { io.Y_GATE = false; io.R_ORIENT90 = false; }, wait: () => !io.GATE_OPEN, timeout: 2.0, next: "S7" },
    S7: { enter: () => { io.R_PICK = true; }, wait: () => io.R_DONE, timeout: 6.0, next: () => (P.ok ? "S15" : "S16") },
    S15: { enter: () => { P.good++; io.R_PICK = false; log(`counter GOOD = ${P.good}`); }, next: "S17" },
    S16: { enter: () => { P.reject++; io.R_PICK = false; log(`counter REJECT = ${P.reject}`); }, next: "S17" },
    S17: { wait: () => !io.R_DONE, timeout: 2.0,
      next: () => { P.cycles++; P.cycleT.push(t); log(`cycle ${P.cycles} complete -> S4 part ready in the nest`); return "S4"; } },
  };
  function plcFault(text) {
    if (P.fault) return;
    P.fault = text; io.H_RED = true; io.H_GREEN = false; io.H_AMBER = false; log(`PLC: ${text}, red lamp on`, "fault");
  }
  function plcScan() {
    if (!io.ESTOP_OK) {
      if (io.Y_AIR) { io.Y_AIR = false; io.R_RUN = false; log("E-stop chain open: Y_AIR off (manifold dump), robot emergency stop", "fault"); }
      plcFault(`E-stop in ${P.step}`); return;
    }
    if (P.fault) return;
    if (io.R_ERROR && P.step !== "S0") { plcFault(`robot error ${R.err ? R.err.code : ""} reported in ${dispStep()}`); return; }
    const st = STEPS[P.step];
    if (!P.entered) { P.entered = true; P.tIn = t; if (st.enter) st.enter(); return; }
    const el = t - P.tIn;
    if (st.dwell !== undefined) { if (el < st.dwell) return; }
    else if (st.wait && !st.wait()) { if (st.timeout && el > st.timeout) plcFault(`step timeout in ${dispStep()} after ${st.timeout.toFixed(2)} s`); return; }
    const nx = typeof st.next === "function" ? st.next() : st.next;
    P.step = nx; P.entered = false;
  }
  function dispStep() { return P.step === "S7" && R.disp ? R.disp : P.step; }

  // ------------------------------------------------------------ physics of one tick
  function lineToP(tube) {
    if (tube === "T06") return pn.y3 === "close";
    if (tube === "T07") return pn.y3 === "open";
    if (tube === "T10") return pn.y4 === "open";
    return pn.y4 === "closed";
  }
  function physics() {
    // soft-start / dump valve
    if (io.Y_AIR) pn.pSup = pn.pSup < 0.5 ? Math.min(0.5, pn.pSup + 1.6 * DT) : pn.pSup + (1 - pn.pSup) * DT / 0.03;
    else pn.pSup -= pn.pSup * DT / 0.04;
    const airOk = pn.pSup > 0.85;
    if (airOk !== io.AIR_OK) { io.AIR_OK = airOk; log(`AIR_OK ${airOk ? "on (manifold pressurised)" : "off"}`); }
    // valves: 12 ms switching time; -QM3 bistable, -QM4 spring return
    const want3 = io.CLOSE_G && !io.OPEN_G ? "close" : io.OPEN_G && !io.CLOSE_G ? "open" : pn.y3;
    if (want3 !== pn.y3) { if (!pn.y3Pend) pn.y3Pend = t + 0.012; if (t >= pn.y3Pend) { pn.y3 = want3; pn.y3Pend = null; } } else pn.y3Pend = null;
    const want4 = io.Y_GATE ? "open" : "closed";
    if (want4 !== pn.y4) { if (!pn.y4Pend) pn.y4Pend = t + 0.012; if (t >= pn.y4Pend) { pn.y4 = want4; pn.y4Pend = null; } } else pn.y4Pend = null;
    for (const k of ["T06", "T07", "T10", "T11"]) {
      pn.toP[k] = lineToP(k);
      const target = pn.toP[k] && !(F.unplug === k) ? pn.pSup : 0;
      const tau = pn.toP[k] ? 0.015 : 0.05;
      pn.p[k] += (target - pn.p[k]) * Math.min(1, DT / tau);
    }
    // gripper -MM3
    let pc = F.swap ? pn.p.T07 : pn.p.T06, po = F.swap ? pn.p.T06 : pn.p.T07;
    if (F.unplug === "T06") pc = F.swap ? pc : 0;
    const f = pc - po, rate = DT / 0.06;
    const between = R.held !== null || partAtJaws();
    if (f > 0.3) {
      const lim = between ? C_CONTACT : 1;
      grip = Math.min(lim, grip + rate);
      if (between && grip >= C_CONTACT - 1e-9 && R.held === null) attach();
    } else if (f < -0.3) {
      grip = Math.max(0, grip - rate);
      if (R.held !== null && grip < C_CONTACT - 0.08) release("open");
    }
    gripContact = R.held !== null && grip >= C_CONTACT - 1e-6;
    if (R.held !== null && pc < 0.25 && pn.pSup < 0.3) release("pressure");
    io.G_PART = gripContact && pc > 0.4;
    io.G_OPEN = grip < 0.03;
    // gate -MM5: 40 deg in 0.18 s
    const fg = pn.p.T10 - pn.p.T11;
    if (fg > 0.3) gate = Math.min(40, gate + 40 * DT / 0.18);
    else if (fg < -0.3) gate = Math.max(0, gate - 40 * DT / 0.18);
    io.GATE_OPEN = gate > 36;
    // camera
    if (io.CAM_TRIG && !camPending && camLedUntil < t - 0.05) {
      camPending = t + 0.045; camLedUntil = t + 0.1; io.PART_OK = io.PART_NG = false;
    }
    if (camPending && t >= camPending) {
      camPending = null;
      const p = parts.find((q) => q.state === "nest");
      const ok = !!p && p.ok;
      io.PART_OK = ok; io.PART_NG = !ok;
      log(`camera -BF1: ${ok ? "OK (bore present, orientation 0.4 deg)" : `NG (${p ? p.why : "no part"})`} on ${p ? p.id : "empty nest"}`);
    }
    // START button (operator)
    io.START = startAt !== null && t >= startAt && t < startAt + 0.2;
  }
  function tcpNow() { const q = qAt(R.tm); const p1 = T3.face + q[0], p2 = p1 + q[1];
    return [T3.x + T3.L1 * Math.cos(p1) + T3.L2 * Math.cos(p2), T3.y + T3.L1 * Math.sin(p1) + T3.L2 * Math.sin(p2), T3.zTop + q[2], p2 + q[3]]; }
  function partAtJaws() {
    const c = tcpNow(), p = parts.find((q) => q.state === "nest");
    return !!p && Math.hypot(c[0] - p.pose[0], c[1] - p.pose[1]) < 0.003 && Math.abs(c[2] - T3.zPick) < 0.004;
  }
  function attach() {
    const p = parts.find((q) => q.state === "nest"); const c = tcpNow();
    p.state = "held"; p.yawOff = p.pose[3] - c[3]; R.held = p.i;
    log(`${p.id} gripped (G_PART)`);
  }
  function release(why) {
    const p = parts[R.held]; R.held = null; const c = tcpNow();
    const onLanding = Math.hypot(c[0] - STATION.land[0], c[1] - STATION.land[1]) < 0.004 && Math.abs(c[2] - T3.zPick) < 0.006;
    if (why === "open" && onLanding) { p.state = "slide"; p.s = 0; p.v = 0; log(`${p.id} released on the chute landing`); }
    else {
      p.state = "fall"; p.fall = fallTo(p.pose, [p.pose[0], p.pose[1], surfaceAt(p.pose[0], p.pose[1])], p.pose[3]);
      log(`${p.id} falls out of the gripper (${why === "pressure" ? "closing pressure lost" : "opened off the landing"})`, "fault");
    }
  }
  function fallTo(from, to, yawEnd, vz0 = 0) {
    const dz = Math.max(0.002, from[2] - to[2]);
    const T = (vz0 + Math.sqrt(vz0 * vz0 + 2 * G * dz)) / G;
    return { t0: t, T, from: from.slice(), to, yaw0: from[3], yaw1: yawEnd, tilt0: from[4], vz0 };
  }
  function partsTick() {
    const c = tcpNow();
    const ch = STATION.chute, a = G * (Math.sin(ch.slope) - ch.mu * Math.cos(ch.slope));
    for (const p of parts) {
      if (p.state === "held") {
        p.pose = [c[0], c[1], c[2] - STATION.gripBelow, c[3] + p.yawOff, 0];
      } else if (p.state === "slide") {
        p.v = Math.min(1.5, p.v + a * DT); p.s += p.v * DT;
        p.pose = [STATION.land[0] - p.s * Math.cos(ch.slope), STATION.land[1], STATION.landBottom - p.s * Math.sin(ch.slope), p.pose[3], -ch.slope];
        if (p.s >= ch.dropAt && gate > 25) {
          const k = PILE[toteN++ % PILE.length];
          p.state = "fall"; p.dest = "tote"; p.fall = fallTo(p.pose, [STATION.tote.c[0] + k[0], STATION.tote.c[1] + k[1], STATION.tote.floor], p.pose[3] + 0.6);
          log(`${p.id} drops through the open gate into the good tote`);
        } else if (p.s >= ch.exit) {
          const k = PILE[binN++ % PILE.length];
          p.state = "fall"; p.dest = "bin"; p.fall = fallTo(p.pose, [STATION.bin.c[0] + k[0], STATION.bin.c[1] + k[1], STATION.bin.floor], p.pose[3] - 0.5, p.v * Math.sin(ch.slope) * -1);
          log(`${p.id} slides over the closed gate into the reject bin`);
        }
      } else if (p.state === "fall") {
        const fl = p.fall, u = Math.min(1, (t - fl.t0) / fl.T), tt = u * fl.T;
        const z = fl.from[2] + fl.vz0 * tt - 0.5 * G * tt * tt;
        p.pose = [lerp(fl.from[0], fl.to[0], u), lerp(fl.from[1], fl.to[1], u), Math.max(fl.to[2], z), lerp(fl.yaw0, fl.yaw1, u), lerp(fl.tilt0, 0, Math.min(1, u * 1.5))];
        if (u >= 1) { p.state = "rest"; p.pose[2] = fl.to[2]; log(`${p.id} lands ${p.dest === "tote" ? "in the good tote" : p.dest === "bin" ? "in the reject bin" : `on the ${fl.to[2] > 0.01 ? "fixture" : "base plate"} at x ${(p.pose[0] * 1000).toFixed(0)} mm, y ${(p.pose[1] * 1000).toFixed(0)} mm`}`, p.dest ? "" : "fault"); }
      }
    }
    // magazine: when the held part is lifted 20 mm above the nest, the queue rolls on by one slot (0.28 s)
    const nestFree = !parts.some((p) => p.state === "nest");
    if (!rolling && nestFree && parts.some((p) => p.state === "queue") && (R.held === null || parts[R.held].pose[2] > STATION.nestTop + 0.02)) {
      rolling = { t0: t, list: parts.filter((p) => p.state === "queue").map((p) => ({ p, from: p.slot })) };
      const first = rolling.list.find((r) => r.from === 1);
      if (first) log(`${first.p.id} rolls into the pick nest (${rolling.list.length - 1} left in the magazine)`);
    }
    if (rolling) {
      const u = Math.min(1, (t - rolling.t0) / 0.28), e = u * u;
      for (const { p, from } of rolling.list) {
        const A = SLOTS[from], B = SLOTS[from - 1];
        p.pose = [lerp(A[0], B[0], e), A[1], lerp(A[2], B[2], e), p.pose[3], lerp(A[3], B[3], e)];
        if (u >= 1) { p.slot = from - 1; if (p.slot === 0) p.state = "nest"; }
      }
      if (u >= 1) rolling = null;
    }
    io.PART_IN = parts.some((p) => p.state === "nest");
    io.PART_OUT = parts.some((p) => p.state === "slide" && p.s < 0.012);
  }

  // ------------------------------------------------------------ robot tick (program + motion), wiring PLC <-> robot
  function robotTick() {
    io.START_RMT = io.R_RUN; io.PICK_REQ = io.R_PICK; io.ORIENT90 = io.R_ORIENT90;
    if (!io.ESTOP_OK && !R.estop) { R.estop = t; R.prog = null; }
    if (R.estop !== undefined && R.estop !== null) R.rate = Math.max(0, 1 - (t - R.estop) / 0.08);
    if (R.segs.length) { R.tm += DT * R.rate; }
    if (!R.running && io.START_RMT && !R.stopped && io.ESTOP_OK) { R.running = true; R.prog = program(); }
    if (R.prog && !R.stopped) { const r = R.prog.next(); if (r.done) R.prog = null; }
    io.R_READY = io.READY; io.R_NEST_CLEAR = io.NEST_CLEAR; io.R_DONE = io.DONE; io.R_ERROR = io.ERROR;
  }

  function lineState(k) {
    if (k === "T00") return "air";
    if (k === "T01") return pn.pSup > 0.05 ? (io.Y_AIR ? "air" : "exh") : "vent";
    if (pn.toP[k]) return F.unplug === k && pn.pSup > 0.1 ? "blow" : pn.pSup > 0.1 ? "air" : "vent";
    return pn.p[k] > 0.08 ? "exh" : "vent";
  }
  function record() {
    const q = qAt(R.tm);
    frames.push({
      t: +t.toFixed(3), step: STEP_INDEX[dispStep()] ?? 0, plc: P.step, line: R.line, q,
      grip, gate, pSup: pn.pSup, y3: pn.y3, y4: pn.y4,
      lines: TUBES.map(lineState).join(","),
      io: IO_NAMES.map((n) => (io[n] ? 1 : 0)).join(""),
      parts: parts.map((p) => p.pose.map((v) => +v.toFixed(5))),
      cam: t < camLedUntil, good: P.good, reject: P.reject, fault: P.fault, err: R.err ? R.err.code : 0,
    });
  }

  // ------------------------------------------------------------ main loop
  let nextFrame = 0, endAt = null;
  const estopAt = { armed: F.estop !== undefined };
  for (let n = 0; n < 60000; n++) {
    plcScan(); robotTick(); physics(); partsTick();
    if (estopAt.armed && R.held === F.estop - 1 && R.disp === "S11" && R.tm > 0.12) {
      estopAt.armed = false; io.ESTOP_OK = false; log("operator presses the E-stop -SF1", "fault");
    }
    if (t >= nextFrame - 1e-9) { record(); nextFrame += FRAME_DT; }
    if (endAt === null) {
      if (P.cycles >= 6) { endAt = t + 0.6; io.H_AMBER = true; log("magazine empty: sequence waits in S4 for parts (amber)"); }
      else if (P.fault) endAt = t + (F.estop !== undefined ? 1.2 : 0.5);
    }
    if (endAt !== null && t >= endAt) break;
    t += DT;
  }
  const ct = P.cycleT.map((v, i, a) => (i ? v - a[i - 1] : null)).filter((v) => v !== null);
  const meta = {
    id: run.id, label: run.label, explain: run.explain, duration: +t.toFixed(3), completed: P.cycles >= 6 && !P.fault,
    cycles: P.cycles, cycleTime: ct.length ? +(ct.reduce((s, v) => s + v, 0) / ct.length).toFixed(3) : null,
    good: P.good, reject: P.reject, fault: P.fault, robotError: R.err,
    final: parts.map((p) => ({ id: p.id, state: p.state, dest: p.dest || null, ok: p.ok, pose: p.pose })),
  };
  return { frames, events, meta };
}
