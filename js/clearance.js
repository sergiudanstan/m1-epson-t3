// Coarse clearance model: T3 links and tool as vertical prisms (capsules / cylinders) against station boxes.
// Conservative envelopes; dimensions from the T3-401S outline drawing and the FabKit part bounding boxes.
import { T3, STATION } from "./layout.js";
import { fk } from "./kin.js";

// Static obstacles [name, [x0, y0, z0], [x1, y1, z1]] after the T3-variant moves (machine frame, metres).
export const OBSTACLES = [
  ["camera -BF1", [-0.072, 0.073, 0.256], [-0.028, 0.144, 0.327]],
  ["camera post", [-0.060, 0.088, 0.0], [-0.040, 0.108, 0.258]],
  ["cabinet +UC1", [-0.144, 0.112, 0.0], [0.338, 0.269, 0.25]],
  ["valve terminal -QM0", [0.025, 0.165, 0.25], [0.195, 0.215, 0.31]],
  ["left post, FRL, dump valve, stack", [-0.46, 0.046, 0.0], [-0.34, 0.18, 0.61]],
  ["buttons -SF2", [0.164, -0.26, 0.0], [0.236, -0.128, 0.068]],
  ["E-stop -SF1", [0.294, -0.236, 0.0], [0.366, -0.152, 0.089]],
  ["feed lane -WG1 (above the parts)", [-0.03, -0.009, 0.0], [0.221, 0.061, 0.103]],
  ["chute -WG2", [-0.362, -0.009, 0.0], [-0.275, 0.061, 0.074]],
  ["gate drive -MM5", [-0.309, 0.056, 0.012], [-0.235, 0.074, 0.042]],
];

function segRectDist(a, b, lo, hi) {           // 2D: segment a-b to axis-aligned rectangle
  const inside = (p) => p[0] >= lo[0] && p[0] <= hi[0] && p[1] >= lo[1] && p[1] <= hi[1];
  if (inside(a) || inside(b)) return 0;
  let best = Infinity;
  for (let i = 0; i <= 24; i++) {
    const s = i / 24, p = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
    const dx = Math.max(lo[0] - p[0], 0, p[0] - hi[0]), dy = Math.max(lo[1] - p[1], 0, p[1] - hi[1]);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}
function prismBox(pr, box) {
  const h = Math.max(0, segRectDist(pr.a, pr.b, box[1], box[2]) - pr.r);
  const v = Math.max(0, box[1][2] - pr.z1, pr.z0 - box[2][2]);
  return Math.hypot(h, v);
}

// Moving prisms for joint vector q. The tool prisms below the gripper body are left out near the nest and
// the landing: there the fingers and the part are meant to touch the fixture.
export function prisms(q, held = false) {
  const k = fk(q), R = T3.riser, j1 = [T3.x, T3.y], j3 = k.tcp;
  const u = [(j3[0] - k.j2[0]) / T3.L2, (j3[1] - k.j2[1]) / T3.L2];
  const z = k.tcp[2];
  const list = [
    { name: "arm 1", a: j1, b: k.j2, r: 0.039, z0: R + T3.arm1[0], z1: R + T3.arm1[1] },
    { name: "arm 2", a: [k.j2[0] - u[0] * 0.005, k.j2[1] - u[1] * 0.005], b: [j3[0] - u[0] * 0.017, j3[1] - u[1] * 0.017], r: 0.065, z0: R + T3.arm2[0], z1: R + T3.arm2[1] },
    { name: "shaft", a: j3, b: j3, r: 0.008, z0: z + T3.tool, z1: z + T3.tool + T3.shaftLen },
    { name: "clamp", a: j3, b: j3, r: 0.025, z0: z + 0.090, z1: z + T3.tool },
    { name: "gripper", a: j3, b: j3, r: 0.037, z0: z + 0.035, z1: z + 0.090, tool: true },
    { name: held ? "fingers + part" : "fingers", a: j3, b: j3, r: held ? 0.021 : 0.030, z0: z - (held ? STATION.gripBelow : 0), z1: z + 0.035, tool: true, low: true },
  ];
  return list;
}
const nearFixture = (p) => [STATION.nest, STATION.land].some((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.03);

// Minimum clearance over a list of joint vectors; returns {mm, where}.
export function minClearance(qs, heldFlags = []) {
  let best = { mm: Infinity, where: "" };
  qs.forEach((q, i) => {
    const tcp = fk(q).tcp, near = nearFixture(tcp);
    for (const pr of prisms(q, heldFlags[i])) {
      for (const box of OBSTACLES) {
        if (pr.low && near) continue;
        if (pr.tool && near && /lane|chute|gate/.test(box[0])) continue;
        const d = prismBox(pr, box) * 1000;
        if (d < best.mm) best = { mm: d, where: `${pr.name} - ${box[0]}`, i };
      }
    }
  });
  return best;
}
