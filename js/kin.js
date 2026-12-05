// Epson T3-401S kinematics and point-to-point profiles. Pure functions, shared by the simulator, the page and the tests.
import { T3 } from "./layout.js";

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// q = [j1, j2 (rad), j3 (m, 0 at the top, negative down), j4 (rad)]
export function fk(q) {
  const p1 = T3.face + q[0], p2 = p1 + q[1];
  const j2 = [T3.x + T3.L1 * Math.cos(p1), T3.y + T3.L1 * Math.sin(p1)];
  const j3 = [j2[0] + T3.L2 * Math.cos(p2), j2[1] + T3.L2 * Math.sin(p2)];
  return { j2, tcp: [j3[0], j3[1], T3.zTop + q[2]], yaw: p2 + q[3], p1, p2 };
}

// Elbow branch: sign of j2. The cell uses j2 < 0 throughout: the elbow stays on the operator side, away from the cabinet and the camera post.
export const ELBOW = -1;
export function ik([x, y, z, yaw], elbow = ELBOW) {
  const dx = x - T3.x, dy = y - T3.y;
  const c2 = (dx * dx + dy * dy - T3.L1 ** 2 - T3.L2 ** 2) / (2 * T3.L1 * T3.L2);
  if (Math.abs(c2) > 1) return null;
  const q2 = elbow * Math.acos(c2);
  const p1 = Math.atan2(dy, dx) - Math.atan2(T3.L2 * Math.sin(q2), T3.L1 + T3.L2 * Math.cos(q2));
  const q1 = wrap(p1 - T3.face), q3 = z - T3.zTop, q4 = wrap(yaw - p1 - q2);
  return [q1, q2, q3, q4];
}
export function withinLimits(q, eps = 1e-9) {
  return Math.abs(q[0]) <= T3.lim[0] + eps && Math.abs(q[1]) <= T3.lim[1] + eps &&
    q[2] <= eps && q[2] >= -T3.lim[2] - eps && Math.abs(q[3]) <= T3.lim[3] + eps;
}

// Joint speed / acceleration at Speed 60, Accel 60 (illustrative, below the T3-401S maxima).
export const JOINT = {
  v: [250 * Math.PI / 180, 350 * Math.PI / 180, 0.60, 1200 * Math.PI / 180],
  a: [1500 * Math.PI / 180, 2000 * Math.PI / 180, 6.0, 6000 * Math.PI / 180],
};

// Time-optimal trapezoid for distance d with limits v, a: returns {T, ta}.
function trap(d, v, a) {
  d = Math.abs(d);
  if (d < 1e-12) return { T: 0, ta: 0 };
  const ta = v / a;
  if (a * ta * ta >= d) { const t = Math.sqrt(d / a); return { T: 2 * t, ta: t }; }
  return { T: 2 * ta + (d - a * ta * ta) / v, ta };
}
// Normalised trapezoid s(t) in [0, 1] for total time T with accel time ta.
function sOf(t, T, ta) {
  if (T <= 0) return 1;
  t = Math.min(Math.max(t, 0), T);
  const vp = 1 / (T - ta);                    // peak normalised speed
  if (t < ta) return 0.5 * vp / ta * t * t;
  if (t > T - ta) { const r = T - t; return 1 - 0.5 * vp / ta * r * r; }
  return 0.5 * vp * ta + vp * (t - ta);
}
// Synchronised PTP for the given joints (indices); other joints stay. Returns a segment.
export function ptp(q0, q1, joints = [0, 1, 2, 3]) {
  let best = { T: 0, ta: 0 };
  for (const i of joints) {
    const p = trap(q1[i] - q0[i], JOINT.v[i], JOINT.a[i]);
    if (p.T > best.T) best = p;
  }
  const q1s = q0.map((v, i) => (joints.includes(i) ? q1[i] : v));
  return { q0: q0.slice(), q1: q1s, T: best.T, ta: best.ta };
}
export function evalSeg(seg, t) {
  const s = sOf(t, seg.T, seg.ta);
  return seg.q0.map((v, i) => v + (seg.q1[i] - v) * s);
}
