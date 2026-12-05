// M1 x Epson T3 demo: replays simulated runs of the inspect-and-sort station with an Epson T3-401S.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { STATION, T3, deg } from "./layout.js";
import { fk } from "./kin.js";
import { simulate, TUBES, FRAME_DT, SLOTS } from "./sim.js";
import { PLC_IO, ROBOT_IO, IO_NAMES, STEPS, PLC_SEQ, PROGRAM, RUNS, PARTS, LINES_INFO, QUIZ } from "./data.js";
import { createIso, pidSvg } from "./iso.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const COL = { air: 0x22d3ee, exh: 0xc084fc, vent: 0x5c5048, blow: 0xfb923c, sig: 0x4ade80, p24: 0xfacc15, m0: 0x60a5fa, off: 0x3a322c };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const IOI = Object.fromEntries(IO_NAMES.map((n, i) => [n, i]));

// ------------------------------------------------------------------------------------------------ state
const S = {
  run: null, frames: [], events: [], meta: null, t: 0, playing: false, speed: 1, lastStep: -1,
  air: false, elec: false, explode: 0, door: false, sel: null, quiz: 0, quizDone: new Set(),
  objs: new Map(),       // inst -> [Object3D]
  pick: [], ghostable: new Set(), lamps: [], tubes: {}, cables: {}, dyn: {},
};

// ------------------------------------------------------------------------------------------------ three setup
const canvas = $("c3d");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;   // as in praline-cell-pro
const scene = new THREE.Scene();
scene.background = null;                            // the warm gradient comes from the CSS of #viewport
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(2, 4, 3);
scene.add(sun, new THREE.HemisphereLight(0xfff1e6, 0x2a221c, 0.5));
scene.add(new THREE.GridHelper(4, 40, 0x3a322c, 0x27211d));
const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 50);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.screenSpacePanning = true;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
const Z2Y = (p) => world.localToWorld(V(...p));        // machine frame -> three world
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement);

// ------------------------------------------------------------------------------------------------ materials
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.1, ...o });
const M = {
  alu: mat(0xc9ced4, { metalness: 0.6, roughness: 0.35 }), aluDark: mat(0x3a4048, { metalness: 0.5, roughness: 0.4 }),
  t3White: mat(0xe9e8e3, { roughness: 0.5 }), t3Grey: mat(0x9aa0a6), t3Dark: mat(0x1d2125, { roughness: 0.6 }),
  t3Blue: mat(0x2350d8), chrome: mat(0xf2f4f6, { metalness: 1, roughness: 0.15 }),
  led: mat(0x7a3a05, { emissive: 0xff9020, emissiveIntensity: 0 }),
  pu: mat(0x2f6fd6, { roughness: 0.55 }), puOrange: mat(0xd9771f, { roughness: 0.6 }), cable: mat(0x2b2f36, { roughness: 0.7 }),
  power: mat(0x5b616b, { roughness: 0.7 }),
};
function ghostOf(m) {
  if (!m.userData.ghost) {
    const g = m.clone(); g.transparent = true; g.opacity = 0.09; g.depthWrite = false; g.emissive?.setHex(0x0); m.userData.ghost = g;
  }
  return m.userData.ghost;
}

// ------------------------------------------------------------------------------------------------ helpers
let world;                                     // the FabKit Z-up node; everything below is in machine coordinates
const wpos = (obj, local = V()) => world.worldToLocal(obj.localToWorld(local.clone()));
function register(obj, inst) {
  obj.userData.inst = inst;
  if (!S.objs.has(inst)) S.objs.set(inst, []);
  S.objs.get(inst).push(obj);
  obj.traverse((o) => { if (o.isMesh) { o.userData.inst = inst; S.pick.push(o); if (!inst.startsWith("line:")) S.ghostable.add(o); } });
}
function box(w, d, h, m, x, y, z, parent) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), m); o.position.set(x, y, z); parent.add(o); return o; }
function cyl(r, z0, z1, m, x, y, parent, seg = 32) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, z1 - z0, seg), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, (z0 + z1) / 2); parent.add(o); return o;
}
function tubeMesh(points, r, m) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : V(...p))), false, "centripetal");
  return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, points.length * 12), r, 8, false), m);
}

// ------------------------------------------------------------------------------------------------ loading
const robot = {};
async function init() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const prog = (e) => { if (e.total) $("loading").textContent = `Loading model ... ${Math.round(100 * e.loaded / e.total)} %`; };
  const [st, t3] = await Promise.all([loader.loadAsync("./assets/station.glb", prog), loader.loadAsync("./assets/t3.glb")]);
  scene.add(st.scene);
  world = st.scene.getObjectByName("ZupToYup");
  const jsonNodes = st.parser.json.nodes;
  const named = new Map();
  for (const o of [...world.children]) {
    const a = st.parser.associations.get(o);
    const name = a && a.nodes !== undefined ? jsonNodes[a.nodes].name : o.name;
    o.userData.name = name; named.set(name, o);
    o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    let inst = name.startsWith("line_") ? name.replace(/^line_/, "line:").replace(/_\d+$/, "") : name.replace(/\/.*$/, "");
    if (/^[FN]\d{3}_/.test(inst)) inst = "fastener:" + inst;
    register(o, inst);
  }
  S.named = named;

  // tool: the FabKit gripper stack, already in TCP coordinates
  robot.tool = new THREE.Group();
  for (const o of [...world.children]) if (o.userData.group === "tool") robot.tool.add(o);
  robot.jawL = ["gripper/jaw_l", "finger_l/base"].map((n) => named.get(n));
  robot.jawR = ["gripper/jaw_r", "finger_r/base"].map((n) => named.get(n));
  for (const o of [...robot.jawL, ...robot.jawR]) o.userData.y0 = o.position.y;
  buildRobot(t3);
  buildAdditions();
  buildPivots();
  findLamps();
  buildLines();
  ghostSetup();

  S.iso = createIso($("iso"), { onPick: (inst) => select(inst) });
  $("pidBody").innerHTML = pidSvg();
  setupUI();
  setPreset("overview");
  $("loading").classList.add("hidden");
  await loadRun(RUNS[0].id);
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------------------------------------ robot
function buildRobot(gltf) {
  const root = new THREE.Group(); root.position.set(T3.x, T3.y, T3.riser); root.rotation.z = T3.face; world.add(root);
  const j1 = new THREE.Group(); root.add(j1);
  const j2 = new THREE.Group(); j2.position.set(T3.L1, 0, 0); j1.add(j2);
  const quill = new THREE.Group(); world.add(quill);
  quill.add(robot.tool);
  const materials = { mat_0: M.t3White, mat_1: M.led, mat_2: M.t3Grey, mat_3: M.t3Dark, mat_4: M.t3Blue, mat_5: M.chrome };
  const specs = [["NAUO1", root, [-0.145, 0, 0]], ["NAUO2", j1, [0, 0, 0.1923]], ["NAUO3", j2, [0.175, 0, 0.2392]],
    ["NAUO4", quill, [0, 0, T3.tool + 0.32]], ["NAUO5", j1, [0, 0, 0.4103]]];
  for (const [name, parent, pos] of specs) {
    const o = gltf.scene.getObjectByName(name);
    o.traverse((m) => { if (m.isMesh) { const mm = materials[m.material.name]; if (mm) m.material = mm; m.castShadow = true; S.ghostable.add(m); } });
    o.position.set(...pos); o.quaternion.setFromAxisAngle(V(1, 0, 0), Math.PI / 2); o.scale.set(1, 1, 1);
    parent.add(o);
  }
  // riser: 40x40 profile frame between two 12 mm plates
  const riser = new THREE.Group(); root.add(riser);
  const R = T3.riser, cx = -0.05;
  box(0.23, 0.18, 0.012, M.alu, cx, 0, -R + 0.006, riser); box(0.23, 0.18, 0.012, M.alu, cx, 0, -0.006, riser);
  for (const x of [cx - 0.095, cx + 0.095]) for (const y of [-0.07, 0.07]) box(0.04, 0.04, R - 0.024, M.alu, x, y, -R / 2, riser);
  register(riser, "riser");
  // shaft clamp + round flange (TCP coordinates)
  const clamp = new THREE.Group(); robot.tool.add(clamp);
  cyl(0.016, 0.096, T3.tool, M.aluDark, 0, 0, clamp); cyl(0.028, 0.090, 0.096, M.aluDark, 0, 0, clamp, 40);
  register(clamp, "clamp");
  for (const o of [root, j1, j2, quill]) o.traverse((m) => { if (m.isMesh && !m.userData.inst) { m.userData.inst = "t3"; S.pick.push(m); } });
  S.objs.set("t3", [root, quill]);
  Object.assign(robot, { root, j1, j2, quill });
}
function setRobot(q, grip) {
  robot.j1.rotation.z = q[0]; robot.j2.rotation.z = q[1];
  const k = fk(q);
  robot.quill.position.set(k.tcp[0], k.tcp[1], k.tcp[2]); robot.quill.rotation.z = k.yaw;
  const d = 0.006 * grip;
  robot.jawL.forEach((o) => { o.position.y = o.userData.y0 - d; });
  robot.jawR.forEach((o) => { o.position.y = o.userData.y0 + d; });
}

// ------------------------------------------------------------------------------------------------ fixed additions of the T3 variant
function buildAdditions() {
  // fixed nest pad in place of the orienting turntable
  const pad = new THREE.Group(); world.add(pad);
  box(0.082, 0.038, 0.021, M.aluDark, STATION.nest[0] - 0.0, STATION.nest[1], 0.0105, pad);
  cyl(0.017, 0.021, STATION.nestTop, M.alu, STATION.nest[0], STATION.nest[1], pad);
  register(pad, "nestpad");
  // camera post with a head plate under the camera
  const post = new THREE.Group(); world.add(post);
  const [px, py] = STATION.camPost;
  box(0.02, 0.02, 0.256, M.alu, px, py, 0.128, post);
  box(0.05, 0.05, 0.006, M.alu, px, py + 0.002, 0.255, post);
  register(post, "campost");
  // blanking plates on the three free manifold stations
  const y3 = S.named.get("y3/base");
  const bb = new THREE.Box3().setFromObject(y3), lo = world.worldToLocal(bb.min.clone()), hi = world.worldToLocal(bb.max.clone());
  const zlo = Math.min(lo.z, hi.z), ylo = Math.min(lo.y, hi.y), yhi = Math.max(lo.y, hi.y);
  const blanks = new THREE.Group(); world.add(blanks);
  for (const x of [0.072, 0.091, 0.148]) box(0.0175, yhi - ylo, 0.010, M.aluDark, x, (ylo + yhi) / 2, zlo + 0.005, blanks);
  register(blanks, "vt");
}

// ------------------------------------------------------------------------------------------------ pivots
// meshopt compression bakes quantisation offsets into node transforms, so moving nodes get a pivot at their true origin.
function pivotFor(node, pos, quat) {
  const g = new THREE.Group(); g.position.set(...pos); if (quat) g.quaternion.copy(quat); g.userData.noExplode = true;
  world.add(g); world.updateMatrixWorld(true); g.attach(node); return g;
}
function buildPivots() {
  S.partPivots = SLOTS.map((sl, i) => pivotFor(S.named.get(`part_${i + 1}/base`), [sl[0], sl[1], sl[2]], new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), sl[3])));
  S.flap = pivotFor(S.named.get("rot_g/table"), [-0.272, 0.0303, 0.0268]);      // drive axis along y through the hinge
}

// ------------------------------------------------------------------------------------------------ lamps
function findLamps() {
  const stack = S.named.get("stack/base"), cam = S.named.get("cam/base");
  stack.traverse((m) => {
    if (!m.isMesh) return;
    const n = m.material.name;
    const c = /green/.test(n) ? "H_GREEN" : /amber|orange/.test(n) ? "H_AMBER" : /red/.test(n) ? "H_RED" : null;
    if (!c) return;
    const hex = c === "H_GREEN" ? 0x22ff66 : c === "H_AMBER" ? 0xffb020 : 0xff3030;
    m.material = m.material.clone(); m.material.emissive = new THREE.Color(hex);
    S.lamps.push({ m, sig: c, k: /lamp|led/.test(n) ? 3 : 1.2 });
  });
  cam.traverse((m) => {
    if (m.isMesh && m.material.name === "lamp_white") { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xffffff); S.lamps.push({ m, sig: "CAM", k: 4 }); }
  });
}

// ------------------------------------------------------------------------------------------------ tubes and cables
function at(name, dx = 0, dy = 0, dz = 0) { const p = wpos(S.named.get(name)); return V(p.x + dx, p.y + dy, p.z + dz); }
function rootPt(x, y, z) { return wpos(robot.root, V(x, y, z - T3.riser)); }
function addLine(id, pts, r, m, store) {
  const o = tubeMesh(pts, r, m); o.material = m.clone(); o.userData.base = m; world.add(o);
  register(o, id.startsWith("W") ? `line:${id}` : `line:${id}`);
  store[id] = store[id] || []; store[id].push(o);
  return o;
}
function buildLines() {
  const L = S.tubes, C = S.cables;
  // T00 stays the FabKit tube; T01 dump valve -> manifold inlet
  L.T00 = [S.named.get("line_T00")].filter(Boolean);
  const a = at("fit_T01_from/base"), b = at("fit_T01_to/base");
  addLine("T01", [a, V(a.x, a.y + 0.02, a.z), V(-0.37, 0.155, 0.30), V(-0.16, 0.16, 0.286), V(-0.02, 0.195, 0.283), V(b.x - 0.018, b.y, b.z), b], 0.003, M.pu, L);
  // T06 / T07: manifold -> along the cabinet top -> down the right side -> across the plate -> T3 base rear inlets
  const inlet = [rootPt(-0.150, -0.030, 0.085), rootPt(-0.150, -0.042, 0.106)];
  ["T06", "T07"].forEach((k, i) => {
    const p = at(`fit_${k}_from/base`), o = i * 0.006, q = inlet[i];
    addLine(k, [p, V(p.x, p.y - 0.022, p.z), V(p.x + 0.04, 0.128 - o, 0.262), V(0.33, 0.124 - o, 0.262), V(0.346 + o, 0.110, 0.20), V(0.348 + o, 0.106, 0.012),
      V(0.27 + o, -0.075, 0.004), V(0.157 + o, -0.10, 0.004), V(0.157 + o, -0.305, 0.004), V(q.x, -0.312 - o, 0.006), V(q.x, -0.306 - o, q.z - 0.02), V(q.x, q.y - 0.006, q.z), q], 0.002, M.pu, L);
  });
  // T10 / T11: manifold -> down the cabinet door -> along the plate behind the lane -> gate drive
  ["T10", "T11"].forEach((k, i) => {
    const p = at(`fit_${k}_from/base`), q = at(`fit_${k}_to/base`), o = i * 0.006;
    addLine(k, [p, V(p.x, p.y - 0.02, p.z), V(p.x - 0.01 - o, 0.104, 0.24), V(p.x - 0.02 - o, 0.100, 0.012), V(0.0, 0.077 + o, 0.004), V(-0.16, 0.077 + o, 0.004),
      V(q.x, 0.08 + o, 0.006), V(q.x, q.y + 0.01, q.z), q], 0.002, M.pu, L);
  });
  // cables that changed route
  const gl = (n) => at(`gland_${n}/base`, -0.018);
  addLine("W09", [at("con_W09/base"), V(0.22, 0.2, 0.262), V(0.0, 0.215, 0.258), V(-0.12, 0.2, 0.256), V(-0.16, 0.1714, 0.22), gl("W09")], 0.0035, M.cable, C);
  addLine("W12", [at("con_W12/base"), V(-0.38, 0.152, 0.36), V(-0.36, 0.17, 0.27), V(-0.20, 0.2286, 0.215), gl("W12")], 0.003, M.cable, C);
  addLine("W13", [at("con_W13/base"), V(-0.036, 0.086, 0.30), V(-0.034, 0.098, 0.10), V(-0.08, 0.104, 0.07), V(-0.152, 0.11, 0.068), gl("W13")], 0.0035, M.cable, C);
  const io0 = rootPt(-0.150, 0.0, 0.048), pw0 = rootPt(-0.150, 0.025, 0.030);
  addLine("W20", [io0, V(io0.x, -0.318, 0.02), V(0.168, -0.31, 0.006), V(0.168, -0.11, 0.006), V(0.285, -0.08, 0.006), V(0.362, 0.10, 0.006), V(0.362, 0.19, 0.06), V(0.34, 0.19, 0.06)], 0.004, M.cable, C);
  addLine("W21", [pw0, V(pw0.x, -0.32, 0.02), V(pw0.x - 0.01, -0.36, -0.01), V(pw0.x - 0.03, -0.39, -0.12), V(pw0.x - 0.06, -0.40, -0.45)], 0.0045, M.power, C);
  // gripper lines from arm 2 to the tool: rebuilt every frame
  for (const k of ["T06", "T07", "W05", "W06"]) {
    const base = k[0] === "T" ? M.pu : M.puOrange;
    const o = new THREE.Mesh(new THREE.BufferGeometry(), base.clone()); o.userData.base = base; world.add(o); register(o, `line:${k}`);
    S.dyn[k] = o; (k[0] === "T" ? L : C)[k] = (k[0] === "T" ? L : C)[k] || []; (k[0] === "T" ? L : C)[k].push(o);
  }
  // kept FabKit cables and cabinet cores
  for (const [name, o] of S.named) if (/^line_(W|X)/.test(name)) {
    const id = name.replace(/^line_/, "");
    o.traverse((m) => { if (m.isMesh) { m.userData.base = m.material; m.material = m.material.clone(); } });
    C[id] = C[id] || []; C[id].push(o);
  }
  for (const o of L.T00) o.traverse((m) => { if (m.isMesh) { m.userData.base = m.material; m.material = m.material.clone(); } });
}
function updateDynLines() {
  const top = (x, y, z) => wpos(robot.j2, V(x, y, z));
  const tl = (x, y, z) => wpos(robot.tool, V(x, y, z));
  const unplug = S.run.fault && S.run.fault.unplug === "T06";
  const defs = {
    T06: [top(0.045, -0.022, 0.418), top(0.05, -0.024, 0.47), top(0.15, -0.045, 0.49), tl(0, -0.055, T3.tool + 0.03), tl(0, -0.058, 0.09),
      ...(unplug ? [tl(0.01, -0.075, 0.07), tl(0.02, -0.085, 0.055)] : [tl(0, -0.054, 0.072), at("fit_T06_to/base")])],
    T07: [top(0.065, -0.022, 0.418), top(0.07, -0.026, 0.47), top(0.16, -0.05, 0.485), tl(0.006, -0.06, T3.tool + 0.025), tl(0.006, -0.062, 0.08),
      tl(0.0048, -0.054, 0.053), at("fit_T07_to/base")],
    W05: [top(0.11, 0.022, 0.40), top(0.12, 0.03, 0.46), top(0.17, 0.05, 0.47), tl(0.022, -0.06, T3.tool + 0.02), tl(0.022, -0.06, 0.07), at("con_W05/base")],
    W06: [top(0.10, 0.026, 0.40), top(0.11, 0.036, 0.455), top(0.165, 0.055, 0.46), tl(-0.022, -0.06, T3.tool + 0.02), tl(-0.022, -0.062, 0.08), at("con_W06/base")],
  };
  for (const [k, pts] of Object.entries(defs)) {
    const o = S.dyn[k]; o.geometry.dispose();
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    o.geometry = new THREE.TubeGeometry(curve, 48, k[0] === "T" ? 0.002 : 0.0022, 6, false);
  }
}

// ------------------------------------------------------------------------------------------------ air / electrical view
function ghostSetup() {
  const keepAir = /^(vt|y3|y4|dv|frl|gripper|rot_g|fit_|ext_frl|cap_dv|cap_vt|line:T)/;
  const keepElec = /^(b\d|cam|kf1|xd1|tb1|fc1|stack|estop|buttons|con_|gland_|line:[WX]|dv|y3|y4)/;
  for (const m of S.ghostable) {
    m.userData.mat0 = m.material;
    const inst = m.userData.inst || "";
    m.userData.keepAir = keepAir.test(inst); m.userData.keepElec = keepElec.test(inst);
  }
}
function applyViewMode() {
  const on = S.air || S.elec;
  for (const m of S.ghostable) {
    const keep = (S.air && m.userData.keepAir) || (S.elec && m.userData.keepElec);
    m.material = on && !keep ? ghostOf(m.userData.mat0) : m.userData.mat0;
  }
  if (S.sel) highlight(S.sel);
}
function colourLines(f) {
  const st = f.lines.split(",");
  TUBES.forEach((k, i) => {
    for (const o of S.tubes[k] || []) o.traverse((m) => {
      if (!m.isMesh) return;
      if (S.air) { const c = COL[st[i]] ?? COL.vent; m.material.color.setHex(c); m.material.emissive?.setHex(st[i] === "vent" ? 0 : c); if (m.material.emissive) m.material.emissiveIntensity = st[i] === "blow" ? 0.6 + 0.4 * Math.sin(performance.now() / 60) : 0.7; }
      else { m.material.color.copy(m.userData.base.color); m.material.emissive?.setHex(0); }
    });
  });
  const io = (n) => f.io[IOI[n]] === "1";
  const sigOf = {
    W05: io("G_PART"), W06: io("G_OPEN"), W07: io("PART_IN"), W08: io("PART_OUT"), W09: io("CLOSE_G") || io("OPEN_G") || io("Y_GATE"),
    W10: io("ESTOP_OK"), W11: io("START") || io("RESET"), W12: io("H_GREEN") || io("H_AMBER") || io("H_RED"), W13: io("CAM_TRIG") || io("PART_OK") || io("PART_NG"),
    W15: io("GATE_OPEN"), W16: io("AIR_OK") || io("Y_AIR"), W20: ["R_RUN", "R_PICK", "R_ORIENT90", "R_READY", "R_NEST_CLEAR", "R_DONE", "R_ERROR"].some(io), W21: true,
  };
  for (const [id, list] of Object.entries(S.cables)) {
    const base = id.replace(/_\d+$/, ""), core = (id.match(/_(\d+)$/) || [])[1];
    let c = null;
    if (S.elec) {
      if (core === "1") c = COL.p24; else if (core === "3") c = COL.m0;
      else if (id.startsWith("X")) c = COL.p24;
      else c = sigOf[base] ? COL.sig : COL.off;
    }
    for (const o of list) o.traverse((m) => {
      if (!m.isMesh) return;
      if (c !== null) { m.material.color.setHex(c); m.material.emissive?.setHex(c === COL.off ? 0 : c); if (m.material.emissive) m.material.emissiveIntensity = 0.6; }
      else { m.material.color.copy(m.userData.base.color); m.material.emissive?.setHex(0); }
    });
  }
}

// ------------------------------------------------------------------------------------------------ selection
function highlight(inst) {
  for (const m of S.pick) {
    const sel = m.userData.inst === inst;
    if (sel && !m.userData.hl) { m.userData.hl = m.material; m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xb08a00); m.material.emissiveIntensity = 0.9; m.material.opacity = 1; m.material.transparent = false; m.material.depthWrite = true; }
    else if (!sel && m.userData.hl) { m.material = m.userData.hl; m.userData.hl = null; }
  }
}
function select(inst) {
  if (S.sel) { for (const m of S.pick) if (m.userData.hl) { m.material = m.userData.hl; m.userData.hl = null; } }
  S.sel = inst; highlight(inst); S.iso.highlight(inst);
  showTab("part"); $("tab-part").innerHTML = partHtml(inst);
  const q = QUIZ[S.quiz];
  if (q && $("tab-quiz").dataset.active === "1") checkQuiz(inst);
}
function partHtml(inst) {
  if (!inst) return "";
  if (inst.startsWith("line:")) {
    const id = inst.slice(5);
    const tube = LINES_INFO[id];
    const cable = { W05: "W05: -BG5 G_PART -> T3 user wiring (arm 2) -> robot In 8", W06: "W06: -BG6 G_OPEN -> T3 user wiring -> robot In 9",
      W09: "W09: manifold multipole cable -> cabinet (QM3 coils from robot Out 8/9, QM4 coil from PLC DO8)", W12: "W12: stack light -PF1 -> cabinet",
      W13: "W13: smart camera -BF1 (trigger, OK, NG, 24 V) -> cabinet", W20: "W20: T3 standard I/O cable -> cabinet: PLC DO0-DO2 -> robot inputs, robot Out 0-3 -> PLC DI0-DI3",
      W21: "W21: T3 mains supply (AC 200-240 V)", W07: "W07: -BG7 PART_IN", W08: "W08: -BG8 PART_OUT", W10: "W10: -SF1 E-stop", W11: "W11: -SF2 START / RESET",
      W15: "W15: -BG11 GATE_OPEN", W16: "W16: -QM6 coil and AIR_OK pressure switch" }[id.replace(/_\d+$/, "")];
    return `<h3>${esc(id)}</h3><p>${esc(tube || cable || "cable core")}</p>`;
  }
  if (inst.startsWith("fastener:")) {
    const n = inst.slice(9), m = n.match(/_(M\d+)x?(\d+)?/);
    return `<h3>${esc(n)}</h3><p>${n[0] === "N" ? "T-nut for the profile slot" : "Socket head cap screw ISO 4762"}${m ? `, ${m[1]}${m[2] ? " x " + m[2] : ""}` : ""}.</p>`;
  }
  const p = PARTS[inst];
  if (!p) return `<h3>${esc(inst)}</h3><p class="dim">FabKit component (unchanged from the M1 station).</p>`;
  return `<h3>${p[0] ? `<span class="tag">${esc(p[0])}</span> ` : ""}${esc(p[1])}</h3><p>${esc(p[2])}</p><p class="dim">instance: ${esc(inst)}</p>`;
}
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || e.button !== 0) return;
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(S.pick.filter((m) => m.visible && !(m.material.transparent && m.material.opacity < 0.2)), false);
  if (hits.length) select(hits[0].object.userData.inst);
});

// ------------------------------------------------------------------------------------------------ runs and frames
async function loadRun(id) {
  S.run = RUNS.find((r) => r.id === id);
  const res = simulate(id);
  S.frames = res.frames; S.events = res.events; S.meta = res.meta;
  S.t = 0; S.lastStep = -1; S.playing = false; $("play").textContent = "Play";
  $("bannerLabel").textContent = S.run.label; $("bannerLabel").classList.toggle("fault", !!S.run.fault && !S.run.fault.misload);
  $("bannerText").textContent = S.run.explain;
  renderRunLog(); renderSeq();
  applyFrame(0);
}
function frameAt(t) {
  const n = S.frames.length, u = Math.min(n - 1, Math.max(0, t / FRAME_DT)), i = Math.min(n - 2, Math.floor(u)), s = u - i;
  const a = S.frames[i], b = S.frames[i + 1] || a;
  if (!b || s <= 0) return a;
  const L = (x, y) => x + (y - x) * s;
  return { ...a, q: a.q.map((v, k) => L(v, b.q[k])), grip: L(a.grip, b.grip), gate: L(a.gate, b.gate), pSup: L(a.pSup, b.pSup),
    parts: a.parts.map((p, k) => (Math.abs(p[0] - b.parts[k][0]) > 0.05 ? p : p.map((v, j) => L(v, b.parts[k][j])))) };
}
const ioOf = (f) => (n) => f.io[IOI[n]] === "1";
function applyFrame(t) {
  S.t = Math.max(0, Math.min(t, S.meta.duration));
  const f = frameAt(S.t), io = ioOf(f);
  setRobot(f.q, f.grip);
  // gate flap about the drive axis (local z of the rotary table)
  S.flap.rotation.y = -f.gate * deg;                 // the free (downstream, -x) end of the flap drops
  f.parts.forEach((p, i) => {
    const o = S.partPivots[i];
    o.position.set(p[0], p[1], p[2]);
    o.quaternion.setFromEuler(new THREE.Euler(0, p[4], p[3], "ZYX"));
  });
  for (const L of S.lamps) {
    const on = L.sig === "CAM" ? f.cam : io(L.sig);
    L.m.material.emissiveIntensity = on ? L.k : 0.02;
  }
  M.led.emissiveIntensity = io("R_RUN") && !io("R_ERROR") ? 2 : 0;
  const door = S.named.get("cab/door"); if (door) door.visible = !S.door;
  updateDynLines(); colourLines(f); applyExplode();
  S.iso.update(isoState(f, io));
  updateUI(f, io);
}
function isoState(f, io) {
  const st = f.lines.split(",");
  return { pSup: f.pSup, dv: io("Y_AIR"), airOk: io("AIR_OK"), y3: f.y3, y3Coil12: io("CLOSE_G"), y3Coil14: io("OPEN_G"),
    y4: f.y4, y4Coil14: io("Y_GATE"), lines: Object.fromEntries(TUBES.map((k, i) => [k, st[i]])), grip: f.grip,
    gPart: io("G_PART"), gOpen: io("G_OPEN"), gate: f.gate, gateOpen: io("GATE_OPEN"),
    fault: { swap: S.run.fault?.swap || null, unplug: S.run.fault?.unplug || null } };
}

// ------------------------------------------------------------------------------------------------ explode
function applyExplode() {
  const k = S.explode;
  if (!S.exBase) {
    S.exBase = [];
    const c = V(0, 0, 0.15);
    for (const o of world.children) {
      const n = o.userData.name || "";
      if (o.userData.noExplode || /^(plate|table)\//.test(n) || o === robot.quill || /^line_/.test(n) || o.isMesh && o.geometry.type === "TubeGeometry") continue;
      const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) continue;
      const ctr = world.worldToLocal(b.getCenter(V()));
      S.exBase.push({ o, p0: o.position.clone(), d: ctr.sub(c).multiplyScalar(0.9) });
    }
  }
  let robotD = null;
  for (const e of S.exBase) { e.o.position.copy(e.p0).addScaledVector(e.d, k); if (e.o === robot.root) robotD = e.d; }
  if (robotD) robot.quill.position.addScaledVector(robotD, k);
  for (const list of [...Object.values(S.tubes), ...Object.values(S.cables)]) for (const o of list) o.visible = k < 0.01;
}

// ------------------------------------------------------------------------------------------------ UI
const PRESETS = {
  overview: [[-0.80, -0.85, 0.90], [-0.07, 0.0, 0.15]],   // from the chute side: the robot base does not hide the line
  robot: [[0.55, -0.75, 0.55], [-0.05, -0.08, 0.25]],
  gripper: null,
  camera: [[0.16, -0.22, 0.42], [-0.05, 0.06, 0.18]],
  "valve terminal": [[0.30, -0.18, 0.52], [0.11, 0.17, 0.28]],
  cabinet: [[0.35, -0.45, 0.35], [0.10, 0.19, 0.13]],
  chute: [[-0.05, -0.55, 0.35], [-0.32, 0.0, 0.0]],
};
function setPreset(name) {
  let p = PRESETS[name];
  if (name === "gripper") { const t = fk(frameAt(S.t || 0).q).tcp; p = [[t[0] - 0.24, t[1] - 0.10, t[2] + 0.12], [t[0], t[1], t[2] + 0.03]]; }
  if (name === "cabinet" && !S.door) { S.door = true; $("tDoor").classList.add("on"); }
  camera.position.copy(Z2Y(p[0])); controls.target.copy(Z2Y(p[1])); controls.update();
}
function showTab(name) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((d) => d.classList.toggle("on", d.id === `tab-${name}`));
  $("tab-quiz").dataset.active = name === "quiz" ? "1" : "0";
}
function setupUI() {
  for (const r of RUNS) $("runSel").add(new Option(r.label, r.id));
  $("runSel").onchange = () => loadRun($("runSel").value);
  const tog = (id, key, after) => { $(id).onclick = () => { S[key] = !S[key]; $(id).classList.toggle("on", S[key]); after && after(); applyFrame(S.t); }; };
  tog("tAir", "air", applyViewMode); tog("tElec", "elec", applyViewMode);
  tog("tDoor", "door"); $("tDoor").onclick = () => { S.door = !S.door; $("tDoor").classList.toggle("on", S.door); $("tDoor").textContent = S.door ? "Show cabinet door" : "Hide cabinet door"; applyFrame(S.t); };
  $("tPid").onclick = () => $("pid").classList.toggle("hidden"); $("pidClose").onclick = () => $("pid").classList.add("hidden");
  $("explode").oninput = (e) => { S.explode = +e.target.value; applyFrame(S.t); };
  for (const name of Object.keys(PRESETS)) { const b = document.createElement("button"); b.textContent = name[0].toUpperCase() + name.slice(1); b.onclick = () => setPreset(name); $("presets").append(b); }
  document.querySelectorAll("#tabs button").forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
  $("play").onclick = togglePlay;
  $("nextStep").onclick = () => {
    const i0 = Math.round(S.t / FRAME_DT), s0 = S.frames[Math.min(i0, S.frames.length - 1)].step;
    const j = S.frames.findIndex((f, i) => i > i0 && f.step !== s0);
    applyFrame(j < 0 ? S.meta.duration : S.frames[j].t);
  };
  $("speed").onchange = (e) => { S.speed = +e.target.value; };
  $("scrub").oninput = (e) => { S.playing = false; $("play").textContent = "Play"; applyFrame(+e.target.value / 1000 * S.meta.duration); };
  $("isoFit").onclick = () => S.iso.fit();
  $("isoBig").onclick = () => { $("dock").classList.toggle("big"); $("isoBig").textContent = $("dock").classList.contains("big") ? "Shrink" : "Enlarge"; setTimeout(() => S.iso.fit(), 50); };
  window.addEventListener("keydown", (e) => { if (e.code === "Space" && e.target.tagName !== "SELECT") { e.preventDefault(); togglePlay(); } });
  buildIoTab(); buildRobotTab(); renderQuiz();
}
function togglePlay() {
  if (S.t >= S.meta.duration - 1e-6) S.t = 0;
  S.playing = !S.playing; $("play").textContent = S.playing ? "Pause" : "Play";
}
function buildIoTab() {
  const cell = (r, out) => `<div class="io ${out ? "out" : ""}" data-io="${r[0]}" title="${esc(r[3])}"><span>${r[0]}</span><span class="a">${r[1]}</span></div>`;
  $("tab-io").innerHTML = `<h4>PLC -KF1 inputs</h4><div class="iogrid">${PLC_IO.filter((r) => r[2] === "DI").map((r) => cell(r)).join("")}</div>
    <h4>PLC -KF1 outputs</h4><div class="iogrid">${PLC_IO.filter((r) => r[2] === "DO").map((r) => cell(r, true)).join("")}</div>
    <h4>Robot controller -KF2 (T3 standard I/O)</h4><div class="iogrid">${ROBOT_IO.map((r) => cell(r, r[2] === "Out")).join("")}</div>
    <p class="dim">Hover a signal for its wiring. The robot switches the gripper valve itself; the PLC owns the camera, the gate and the sequence.</p>`;
  S.ioCells = [...document.querySelectorAll("[data-io]")];
}
function buildRobotTab() {
  $("tab-robot").innerHTML = `<h4>SPEL+ program (illustrative)</h4><div class="prog" id="prog">${PROGRAM.map(([, s], i) => `<div data-l="${i}">${esc(s)}</div>`).join("")}</div>
    <h4>Joints</h4><div class="joints" id="joints"></div><div class="kv" id="tcp"></div>
    <p class="dim">Points: P_park beside the chute, P_nest and P_land at TCP z ${(T3.zPick * 1000).toFixed(0)} mm; Z_SAFE = ${(T3.zSafe * 1000).toFixed(0)} mm. Speed 60, Accel 60 (illustrative motion profiles, not Epson's).</p>`;
  S.progLines = [...document.querySelectorAll("#prog div")];
  $("joints").innerHTML = ["J1", "J2", "J3", "J4"].map((j) => `<span>${j}</span><div class="bar"><i id="bar${j}"></i></div><span class="mono" id="val${j}"></span>`).join("");
}
function renderSeq() {
  $("tab-seq").innerHTML = `<h4>PLC sequence</h4><table class="seq">${PLC_SEQ.map((r) => `<tr data-s="${r[0]}"><td class="tag">${r[0]}</td><td>${esc(r[1])}<br><span class="dim">wait ${esc(r[2])}</span> <span class="dim">${esc(r[3])}</span></td></tr>`).join("")}</table>`;
  S.seqRows = [...document.querySelectorAll("#tab-seq tr")];
}
function renderRunLog() {
  const m = S.meta;
  $("tab-run").innerHTML = `<h3>${esc(m.label)}</h3><p>${esc(m.explain)}</p>
    <div class="kv"><span class="k">Completed</span><span>${m.completed ? "yes, 6 cycles" : "no"}</span>
    <span class="k">Cycle time</span><span>${m.cycleTime ? m.cycleTime.toFixed(3) + " s (simulated; M1 with pneumatic axes: 4.756 s)" : "-"}</span>
    <span class="k">Counters</span><span>GOOD ${m.good}, REJECT ${m.reject}</span>
    ${m.fault ? `<span class="k">Stop</span><span>${esc(m.fault)}</span>` : ""}
    ${m.robotError ? `<span class="k">Robot</span><span>error ${m.robotError.code}: ${esc(m.robotError.text)}</span>` : ""}</div>
    <h4>Events</h4><div class="events">${S.events.map((e) => `<div data-t="${e.t}" class="${e.kind}"><span class="t">${e.t.toFixed(2)} s</span>${esc(e.text)}</div>`).join("")}</div>`;
  $("tab-run").querySelectorAll(".events div").forEach((d) => { d.onclick = () => applyFrame(+d.dataset.t); });
}
function renderQuiz() {
  const q = QUIZ[S.quiz];
  $("tab-quiz").innerHTML = `<p class="dim">Answer by clicking the component in the 3D view or in the ISO 1219 diagram. ${S.quizDone.size} / ${QUIZ.length} solved.</p>
    <div class="quizq ${S.quizDone.has(S.quiz) ? "ok" : ""}"><b>Q${S.quiz + 1}.</b> ${esc(q.q)}<div id="quizFb" class="dim"></div>
    <div class="quizbtns"><button id="qHint">Hint</button><button id="qNext">Next question</button></div></div>`;
  $("qHint").onclick = () => { $("quizFb").textContent = q.hint; };
  $("qNext").onclick = () => { S.quiz = (S.quiz + 1) % QUIZ.length; renderQuiz(); showTab("quiz"); };
}
function checkQuiz(inst) {
  const q = QUIZ[S.quiz]; showTab("quiz");
  if (q.answer.includes(inst)) { S.quizDone.add(S.quiz); renderQuiz(); $("quizFb").innerHTML = `<span style="color:var(--sig)">Correct.</span> ${esc(q.explain)}`; }
  else $("quizFb").textContent = `Not ${PARTS[inst]?.[0] || inst}. Try again or take a hint.`;
}
function updateUI(f, io) {
  $("time").textContent = `${S.t.toFixed(2)} s`;
  $("scrub").value = String(Math.round(S.t / S.meta.duration * 1000));
  $("stepName").textContent = f.fault ? `${STEPS[f.step]}  ·  ${f.fault}` : STEPS[f.step];
  $("stepName").style.color = f.fault ? "#ff8a8a" : "";
  for (const c of S.ioCells) c.classList.toggle("on", io(c.dataset.io));
  S.progLines.forEach((d, i) => { d.classList.toggle("cur", i === f.line && !f.err); d.classList.toggle("err", i === f.line && !!f.err); });
  const lim = T3.lim;
  ["J1", "J2", "J3", "J4"].forEach((j, i) => {
    const v = f.q[i], frac = i === 2 ? -v / lim[2] : (v / lim[i] + 1) / 2;
    $(`bar${j}`).style.left = `calc(${(frac * 100).toFixed(1)}% - 1px)`;
    $(`val${j}`).textContent = i === 2 ? `${(v * 1000).toFixed(1)} mm` : `${(v / deg).toFixed(1)}°`;
  });
  const k = fk(f.q);
  $("tcp").innerHTML = `<span class="k">TCP x, y</span><span class="mono">${(k.tcp[0] * 1000).toFixed(1)}, ${(k.tcp[1] * 1000).toFixed(1)} mm</span>
    <span class="k">TCP z, U</span><span class="mono">${(k.tcp[2] * 1000).toFixed(1)} mm, ${(((k.yaw / deg + 540) % 360) - 180).toFixed(1)}°</span>`;
  const plcStep = f.plc;
  S.seqRows.forEach((r) => r.classList.toggle("cur", r.dataset.s === plcStep));
  $("hud").innerHTML = `<span class="lamp g ${io("H_GREEN") ? "on" : ""}"></span><span class="lamp a ${io("H_AMBER") ? "on" : ""}"></span><span class="lamp r ${io("H_RED") ? "on" : ""}"></span>
    &nbsp;GOOD <b>${f.good}</b> · REJECT <b>${f.reject}</b><br>robot: ${f.err ? `<span style="color:#ff8a8a">error ${f.err}</span>` : io("R_READY") ? "ready" : io("R_RUN") ? "running" : "stopped"}
    · air ${(f.pSup * 6).toFixed(1)} bar`;
  const evs = $("tab-run").querySelectorAll(".events div");
  evs.forEach((d) => d.classList.toggle("past", +d.dataset.t > S.t));
}

// ------------------------------------------------------------------------------------------------ loop
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.playing && S.meta) {
    let t = S.t + dt * S.speed;
    if (t >= S.meta.duration) { t = S.meta.duration; S.playing = false; $("play").textContent = "Play"; }
    applyFrame(t);
  }
  controls.update(); renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
window.__demo = { S, applyFrame, loadRun, setPreset, select, robot, camera, controls, renderer };
init().catch((e) => { console.error(e); $("loading").textContent = "Failed to load: " + e.message; });
