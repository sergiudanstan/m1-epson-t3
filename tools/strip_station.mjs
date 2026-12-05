// Builds assets/station.glb from the FabKit M1 machine model (CC BY 4.0, https://fabkit.dev):
// removes the pneumatic X/Z axes and the orienting turntable, moves the valve terminal, camera,
// stack light and gripper to their T3-variant positions, and compresses the result.
// Usage: node tools/strip_station.mjs <FabKit_M1_machine.glb>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, meshopt, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { writeFileSync } from "node:fs";
import { STATION } from "../js/layout.js";

const src = process.argv[2];
if (!src) { console.error("usage: node tools/strip_station.mjs <FabKit_M1_machine.glb>"); process.exit(2); }
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(src);
const root = doc.getRoot();
const zup = root.listNodes().find((n) => n.getName() === "ZupToYup");
const kids = zup.listChildren();
const inst = (n) => n.getName().replace(/\/.*$/, "");

// ---------------------------------------------------------------- what goes
const REMOVE = new Set([
  "post_r", "beam", "cap_beam_a", "cap_beam_b", "br_rb_in", "br_rb_out", "br_lt_in", "br_lt_out", "br_rt_in", "br_rt_out",
  "rail_x", "cplate", "cyl_base", "foot_xr", "foot_xf", "cyl_x", "fj_x", "drive_br", "cyl_z", "grip_ad", "chain", "chain_br",
  "rot_n", "b9_rn0", "b10_rn90", "sp1", "y1", "y2", "y5",
  "b1_x_ret", "b2_x_ext", "b3_z_up", "b4_z_dn",
  "cam_r", "cam_x", "cap_cx", "br_xa_l", "br_xa_r", "cam_a", "cam_d", "cap_ca_f", "cap_ca_b", "cap_cd",
  "br_cr_a", "br_cr_b", "br_ra_f", "br_ra_b", "br_ad", "cam_br",
  "c1", "c2", "c3", "c5", "c6", "c8", "c11", "c12", "c13",
  "fit_T02_from", "fit_T02_to", "fit_T03_from", "fit_T03_to", "fit_T04_from", "fit_T04_to", "fit_T05_from", "fit_T05_to",
  "fit_T08_from", "fit_T08_to", "fit_T09_from", "fit_T09_to",
  "con_W01", "con_W02", "con_W03", "con_W04", "con_W14", "con_W14a", "con_W14b",
  "gland_W01", "gland_W02", "gland_W03", "gland_W04", "gland_W05", "gland_W06", "gland_W14",
]);
// Lines redrawn by the page (new routes) or belonging to removed devices.
const REMOVE_LINE = /^line_(T0[1-9]|T1[01]|W0[1-6](_|$)|W09$|W12$|W13$|W14)/;
const isFastener = (n) => /^(F\d{3}_|N\d{3}_|tie_)/.test(n);

// ---------------------------------------------------------------- moved groups (Z-up machine frame)
const GROUP = {
  vt: ["vt_plate", "vt", "y3", "y4", "cap_vt_r3", "cap_vt_r5", "con_W09", "fit_T01_to", "fit_T06_from", "fit_T07_from", "fit_T10_from", "fit_T11_from"],
  cam: ["cam", "con_W13"],
  stack: ["stack", "con_W12"],
  tool: ["gripper", "finger_l", "finger_r", "b5_g_part", "b6_g_open", "con_W05", "con_W06", "fit_T06_to", "fit_T07_to"],
};
const groupOf = {};
for (const [g, list] of Object.entries(GROUP)) for (const i of list) groupOf[i] = g;

// ---------------------------------------------------------------- world AABBs, to give each fastener an owner
function mat(n) { return n.getMatrix(); }
function apply(m, p) {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}
function aabb(n) {
  const mesh = n.getMesh(); if (!mesh) return null;
  const m = mat(n), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const prim of mesh.listPrimitives()) {
    const a = prim.getAttribute("POSITION"), mn = a.getMin([]), mx = a.getMax([]);
    for (const x of [mn[0], mx[0]]) for (const y of [mn[1], mx[1]]) for (const z of [mn[2], mx[2]]) {
      const w = apply(m, [x, y, z]);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
    }
  }
  return { lo, hi };
}
const boxes = [];
for (const n of kids) {
  const name = n.getName();
  if (isFastener(name) || name.startsWith("line_") || ["plate", "table"].includes(inst(n))) continue;
  const b = aabb(n); if (b) boxes.push({ inst: inst(n), ...b, vol: (b.hi[0] - b.lo[0]) * (b.hi[1] - b.lo[1]) * (b.hi[2] - b.lo[2]) });
}
function owner(n) {
  const c = n.getTranslation(), pad = 0.004;
  let best = null;
  for (const b of boxes) {
    if ([0, 1, 2].every((k) => c[k] >= b.lo[k] - pad && c[k] <= b.hi[k] + pad) && (!best || b.vol < best.vol)) best = b;
  }
  return best ? best.inst : null;
}

// ---------------------------------------------------------------- rigid moves
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qRot = (q, v) => { const p = qMul(qMul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [p[0], p[1], p[2]]; };
const qAxis = (ax, deg) => { const h = deg * Math.PI / 360, s = Math.sin(h); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(h)]; };
const MOVE = {
  // valve terminal: plate horizontal on the cabinet top, ports to the front (-y)
  vt: { pivot: [-0.2495, 0.164, 0.408], q: qMul(qAxis([0, 0, 1], 180), qAxis([1, 0, 0], 90)), to: STATION.vtPivot },
  // camera: mirrored about the nest's vertical axis (looks at the nest from behind), raised 10 mm, moved back 12 mm
  cam: { pivot: [-0.05, 0.026, 0], q: qAxis([0, 0, 1], 180), to: [-0.05, 0.026 + 0.012, 0.010] },
  // stack light: from the removed beam onto the top of the left post
  stack: { pivot: [0, 0, 0], q: [0, 0, 0, 1], to: [0, -0.035, -0.040] },
  // tool: into TCP coordinates (fingertip centre at the origin, the page parents it to the T3 quill)
  tool: { pivot: [-0.05, 0.026, 0.127], q: [0, 0, 0, 1], to: [0, 0, 0] },
};

let removed = 0, moved = 0;
for (const n of kids) {
  const name = n.getName(), i = inst(n);
  let g = groupOf[i];
  if (isFastener(name)) {
    const o = owner(n);
    // no owner box: screwed into the plate or the table, keep it; ties belonged to the old cable bundles
    if ((o !== null && REMOVE.has(o)) || /^tie_/.test(name)) { n.dispose(); removed++; continue; }
    g = groupOf[o];
  } else if (REMOVE.has(i) || REMOVE_LINE.test(name)) { n.dispose(); removed++; continue; }
  if (g) {
    const mv = MOVE[g], t = n.getTranslation(), r = n.getRotation();
    const rel = [t[0] - mv.pivot[0], t[1] - mv.pivot[1], t[2] - mv.pivot[2]], w = qRot(mv.q, rel);
    n.setTranslation([w[0] + mv.to[0], w[1] + mv.to[1], w[2] + mv.to[2]]);
    n.setRotation(qMul(mv.q, r));
    n.setExtras({ ...(n.getExtras() || {}), group: g });
    moved++;
  }
}
// no quantize(): it bakes offsets into node transforms, and the page rotates parts and the gate flap about their own origins
await doc.transform(prune(), dedup(), weld(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
const out = new URL("../assets/station.glb", import.meta.url);
writeFileSync(out, await io.writeBinary(doc));
const left = doc.getRoot().listNodes().length;
console.log(`station.glb: removed ${removed} nodes, moved ${moved}, ${left} nodes left`);
