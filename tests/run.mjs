// Tests of the T3-variant simulation. Usage: node tests/run.mjs [--perturb]
// --perturb opens the gate for every part (no camera interlock); the fail-safe check must then fail (exit 1).
import { simulate } from "../js/sim.js";
import { ik, fk, withinLimits } from "../js/kin.js";
import { minClearance } from "../js/clearance.js";
import { POINTS, T3 } from "../js/layout.js";

const perturb = process.argv.includes("--perturb");
let fails = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { fails++; console.log("FAIL", msg); } else console.log("ok  ", msg); };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// kinematics: taught points reachable on the chosen elbow, FK(IK(p)) = p
for (const [name, p] of Object.entries({ ...POINTS, land90: [POINTS.land[0], POINTS.land[1], POINTS.land[2], Math.PI / 2] })) {
  const q = ik(p); const k = q && fk(q);
  ok(q && withinLimits(q) && near(k.tcp[0], p[0]) && near(k.tcp[1], p[1]) && near(k.tcp[2], p[2]), `IK/FK round trip and joint limits at ${name}`);
}
ok(ik([T3.x + 0.41, T3.y, 0.1, 0]) === null, "a point 410 mm from J1 is unreachable (control)");

const runs = Object.fromEntries(["normal", "swap", "unplug", "misload", "estop"].map((id) => [id, simulate(id, { perturb })]));
for (const [id, r] of Object.entries(runs)) {
  ok(r.frames.every((f) => withinLimits(f.q, 1e-6)), `${id}: every frame within the T3 joint limits`);
  const c = minClearance(r.frames.map((f) => f.q));
  ok(c.mm >= 10, `${id}: minimum clearance ${c.mm.toFixed(1)} mm >= 10 mm (${c.where})`);
  const inTote = r.meta.final.filter((p) => p.dest === "tote");
  ok(inTote.every((p) => p.ok), `${id}: fail-safe, only camera-OK parts reach the good tote (${inTote.map((p) => p.id).join(", ") || "none"})`);
}
const N = runs.normal.meta;
ok(N.completed && N.good === 4 && N.reject === 2, `normal: 6 cycles, GOOD ${N.good} / REJECT ${N.reject}`);
ok(N.final.filter((p) => p.dest === "bin").map((p) => p.id).join() === "part_3,part_5", "normal: parts 3 and 5 end in the reject bin");
ok(N.cycleTime > 1.5 && N.cycleTime < 4.756, `normal: cycle time ${N.cycleTime} s, faster than the pneumatic M1 (4.756 s)`);
const S = runs.swap.meta;
ok(S.robotError?.code === 8002 && /S1/.test(S.fault), `swap: robot error 8002, PLC holds in S1 (${S.fault})`);
const U = runs.unplug.meta;
ok(U.robotError?.code === 8001 && /S9/.test(U.fault), `unplug: robot error 8001 in S9 (${U.fault})`);
const Ml = runs.misload.meta;
ok(Ml.good === 3 && Ml.reject === 3 && Ml.final[1].dest === "bin", `misload: GOOD ${Ml.good} / REJECT ${Ml.reject}, part_2 rejected`);
const E = runs.estop;
const iE = E.events.find((e) => /presses the E-stop/.test(e.text)).t;
const fa = E.frames.find((f) => f.t >= iE + 0.1), fb = E.frames[E.frames.length - 1];
ok(fa.q.every((v, i) => Math.abs(v - fb.q[i]) < 1e-6), "estop: the robot stands still within 0.1 s of the E-stop");
ok(E.meta.final[1].state === "rest" && E.meta.final[1].dest === null, "estop: part_2 drops out of the gripper");
ok(E.events.some((e) => /AIR_OK off/.test(e.text)), "estop: the manifold is dumped (AIR_OK off)");

console.log(`\n${n - fails}/${n} checks passed${perturb ? " (perturbed: gate opened for every part)" : ""}`);
process.exit(fails ? 1 : 0);
