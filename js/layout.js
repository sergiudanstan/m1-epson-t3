// Station layout of the T3 variant. Metres, Z up, machine frame of the FabKit M1 model
// (origin at the centre of the base plate top, +x towards the magazine, -y towards the operator).
export const deg = Math.PI / 180;

export const STATION = {
  vtPivot: [0.11, 0.19, 0.254],           // valve terminal plate centre, lying on the cabinet top
  nest: [-0.05, 0.026],                    // pick nest centre (part axis)
  nestTop: 0.042,                          // part seat height in the nest (part bottom)
  land: [-0.25, 0.026],                    // chute landing: where the old X axis placed the part
  landBottom: 0.0416,                      // part bottom on the landing (chute h0)
  part: { d: 0.040, h: 0.025 },
  gripBelow: 0.010,                        // part bottom is 10 mm below the fingertips when held
  camPost: [-0.05, 0.098],                 // 20x20 profile behind the nest carrying the camera
  // chute (FabKit gravity_chute_D40): 13 deg incline, gate between s = 23 and 70 mm, exit at s = 108 mm
  chute: { slope: 13 * deg, mu: 0.12, gateFrom: 0.023, gateTo: 0.070, dropAt: 0.040, exit: 0.108 },
  tote: { c: [-0.270, -0.040], floor: -0.105 },   // good tote (-WB1)
  bin: { c: [-0.434, -0.040], floor: -0.105 },    // reject bin (-WB2)
};

// Epson T3-401S on a 145 mm riser in front of the line, facing +y (towards the nest).
// Arm lengths, stroke and joint limits from Epson's specification; heights from Epson's CAD (see praline-cell-pro).
export const T3 = {
  x: 0.06, y: -0.13, face: 90 * deg,
  L1: 0.225, L2: 0.175, stroke: 0.150,
  lim: [132 * deg, 141 * deg, 0.150, 360 * deg],
  riser: 0.145,
  shaftEnd0: 0.1607,                       // shaft end above the T3 mounting face at J3 = 0
  shaftLen: 0.330,
  tool: 0.115,                             // shaft end to fingertip centre (25 mm clamp + 90 mm FabKit gripper stack)
  arm1: [0.1923, 0.2273], arm2: [0.2362, 0.4127],   // link heights above the mounting face
  zSafe: 0.130,                            // TCP travel height (LimZ): fingertips 130 mm, as the old Z axis up (127 mm)
  zPick: 0.052,                            // TCP at pick and place (same as the old Z axis down)
};
T3.zTop = T3.riser + T3.shaftEnd0 - T3.tool;        // TCP z at J3 = 0  (0.1907)
T3.zBottom = T3.zTop - T3.stroke;                   // TCP z at full stroke (0.0407)

export const POINTS = {                    // taught points: TCP x, y, z and tool yaw U (world, rad)
  park: [-0.20, -0.07, T3.zSafe, 0],       // over the chute side, out of the camera view
  nest: [STATION.nest[0], STATION.nest[1], T3.zPick, 0],
  land: [STATION.land[0], STATION.land[1], T3.zPick, 0],
};
