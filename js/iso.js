// iso.js - live ISO 1219-1 circuit diagram + P&ID overview (plain ES module, no deps)
const NS = 'http://www.w3.org/2000/svg';
const C = { air: '#22d3ee', exh: '#c084fc', vent: '#3b4a63', blow: '#fb923c', coil: '#facc15', on: '#4ade80',
  off: '#1f2a3d', dim: '#8b9bb4', txt: '#cbd5e1', sym: '#94a3b8', mute: '#2b3850', act: '#e2e8f0' };
const W = 1420, H = 385;
const col = s => C[s] || C.vent;
const exs = s => (s === 'exh' ? C.exh : C.vent);
const T = (x, y, s, c = 't', a = 'start') => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}">${s}</text>`;
const P = (d, extra = '') => `<path d="${d}" class="sym" ${extra}/>`;
const coil = (x, y, r) => `<rect data-r="${r}" x="${x}" y="${y}" width="12" height="18" fill="${C.off}" stroke="${C.sym}"/><path d="M${x},${y + 18}L${x + 12},${y}" class="sym"/>`;
const spring = (x, y) => P(`M${x + 14},${y}l-2,-4 -3,8 -3,-8 -3,8 -3,-8 -0,4`.replace(' -0,4', ' 0,4').replace('-0', '0'));
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="${C.sym}"/>`;
const sil = (x, y) => P(`M${x},${y}v4`) + `<rect x="${x - 4}" y="${y + 4}" width="8" height="8" fill="url(#hatch)" class="sym"/>` + P(`M${x},${y + 12}v3`) + `<path d="M${x - 4},${y + 15}h8l-4,7z" class="sym"/>`;
const exh = (x, y) => P(`M${x},${y}v4`) + `<path d="M${x - 4},${y + 4}h8l-4,7z" class="sym"/>`;
const arr = (r, d) => `<path data-r="${r}" d="${d}" fill="none" stroke="${C.mute}" stroke-width="1.6" marker-end="url(#ah)"/>`;

// ---- 5/2 valve (window at x,y; squares 44x40; ports 4,2 top; 5,1,3 bottom; buses at y+85 / y+57)
function v52(r, x, y, o) {
  const left = o.spring ? spring(-14, 20) : coil(-12, 11, r + 'c12');
  const lb = (a, l, xx, c) => l.map((s, i) => T(xx, -20 + i * 11, s, c, a)).join('');
  return `<g transform="translate(${x},${y})">
  ${P('M22,40V85')}${P('M9,40V57')}${P('M35,40V57')}
  <path data-r="${r}s1" d="M22,40V85" fill="none" stroke-width="1.8"/><path data-r="${r}s5" d="M9,40V57" fill="none" stroke-width="1.8"/><path data-r="${r}s3" d="M35,40V57" fill="none" stroke-width="1.8"/>
  ${dot(9, 57)}${dot(35, 57)}${dot(22, 85)}
  <g data-r="${r}p">
   <rect data-r="${r}A" width="44" height="40" class="sq"/><rect data-r="${r}B" x="44" width="44" height="40" class="sq"/>
   ${arr(r + 'a12', 'M22,38L33,3')}${arr(r + 'a45', 'M11,2L9,37')}${arr(r + 'a14', 'M66,38L55,3')}${arr(r + 'a23', 'M77,2L79,37')}
   ${left}${coil(88, 11, r + 'c14')}${o.detent ? `<path d="M37,40v4h14v-4M40,44l4,-3 4,3" class="sym"/>` : ''}
  </g>
  ${lb('end', o.l, -10, 'd')}${o.r ? lb('start', o.r, 50, 'd') : ''}
  ${T(9, -5, '4', 'p', 'end')}${T(35, -5, '2', 'p')}${T(1, 55 - 2, '5', 'p', 'end')}${T(24, 53, '1', 'p')}${T(37, 53, '3', 'p')}
  ${T(52, 53, o.tag, 'g')}${o.sub ? T(52, 63, o.sub, 'd') : ''}</g>`;
}

// ---- world geometry
const LP = { // line variants (d), clickable per tube
  T00: { n: 'M270,290H332V241' }, T01: { n: 'M340,205V165H455V290H470' },
  T06: { n: 'M588,205V98H1195V80H1215', s: 'M588,205V98H1160V45H1288V60', u: 'M588,205V98H1170' },
  T07: { n: 'M566,205V78H1180V45H1288V60', s: 'M566,205V78H1175V98H1195V80H1215' },
  T10: { n: 'M756,205V125H1120V252H1160' }, T11: { n: 'M778,205V140H1100V278H1160' } };
const HR = { // highlight / hit rectangles per instance
  frl: [56, 210, 216, 128], dv: [300, 118, 205, 150], vt: [470, 150, 565, 185], y3: [472, 172, 215, 92], y4: [690, 172, 170, 92],
  t3: [983, 36, 175, 74], gripper: [1205, 52, 155, 58], b5_g_part: [1262, 102, 22, 14], b6_g_open: [1226, 102, 22, 14],
  rot_g: [1150, 222, 105, 88], b11_gop: [1255, 252, 20, 18] };
const grp = (k, inner) => `<g data-inst="${k}"><rect class="hit" x="${HR[k][0]}" y="${HR[k][1]}" width="${HR[k][2]}" height="${HR[k][3]}"/>${inner}</g>`;
const sens = (r, x, y) => `<rect data-r="${r}" x="${x}" y="${y}" width="16" height="9" rx="2" fill="${C.off}" stroke="${C.dim}"/><circle cx="${x + 8}" cy="${y + 4.5}" r="1.8" fill="${C.sym}"/>`;

function build() {
  const az = (d) => `<path data-r="az" d="${d}" fill="none" stroke-width="2.2"/>`;
  const frl = grp('frl', `
   <rect x="58" y="212" width="210" height="123" rx="4" fill="none" stroke="#64748b" stroke-dasharray="5 3"/>
   ${T(66, 226, '-AZ1 FRL service unit', 'g')}
   ${az('M58,290H75')}${az('M103,290H145')}${az('M165,290H190')}${az('M216,290H270')}${az('M240,290V271')}
   <rect x="75" y="248" width="28" height="28" class="sq"/><rect x="75" y="276" width="28" height="28" class="sq" stroke="${C.act}"/>
   ${P('M80,254v14M80,261h-5')}${P('M96,262v-14')}${exh(96, 248).replace(/M96,248v4/, 'M96,248v-3')}
   <path d="M78,290H100" stroke="${C.air}" stroke-width="1.6" fill="none" marker-end="url(#ah)"/>
   ${P('M89,304v5M83,309h12')}<rect x="84" y="311" width="10" height="8" rx="1" class="sym"/><path d="M86,311v-3a3,3 0 0 1 6,0v3" class="sym"/>
   <path d="M145,290l10,-10 10,10 -10,10z" class="sym"/>${P('M155,281v18', 'stroke-dasharray="2 2"')}
   <rect x="190" y="277" width="26" height="26" class="sq"/>${P('M203,277v-2l-4,-2 8,-3 -8,-3 8,-3 -4,-2')}<path d="M203,300V282" stroke="${C.sym}" stroke-width="1.5" fill="none" marker-end="url(#ah)"/>
   <circle cx="240" cy="262" r="9" class="sym"/>${P('M240,262l5,-5')}${T(240, 280, 'p', 'p', 'middle')}
   ${T(62, 330, '3/2 lockable', 'd')}${T(143, 330, 'filter', 'd')}${T(182, 330, 'regulator', 'd')}${T(228, 330, 'gauge', 'd')}`);
  const supply = `<circle cx="28" cy="290" r="9" class="sym"/><path d="M24,285l9,5 -9,5z" fill="${C.sym}"/>${az('M37,290H58')}${T(10, 313, 'air supply', 'd')}`;
  const dv = grp('dv', `
   ${T(334, 180, '-QM6', 'g', 'end')}${T(334, 191, '3/2 soft-start / dump', 'd', 'end')}${T(350, 192, 'DO10 Y_AIR (PLC)', 'd')}
   <g transform="translate(322,205)">
    ${P('M26,36V44')}<path data-r="dvs3" d="M26,36V44" fill="none" stroke-width="1.8"/>${sil(26, 44).replace(/M26,44v4/, 'M26,44v0')}
    <g data-r="dvp">
     <rect data-r="dvA" width="36" height="36" class="sq"/><rect data-r="dvB" x="36" width="36" height="36" class="sq"/>
     ${arr('dva23', 'M18,2L26,34')}${P('M10,36V29M6,29H14')}${arr('dva12', 'M46,34L54,2')}${P('M62,36V29M58,29H66')}
     ${spring(-14, 18)}${coil(72, 9, 'dvc')}
    </g>
    ${T(13, 54, '1', 'p')}${T(29, 52, '3', 'p')}${T(21, -5, '2', 'p')}
   </g>
   <path d="M410,165V148" class="sym"/><rect data-r="ps" x="401" y="134" width="18" height="14" rx="2" fill="${C.off}" stroke="${C.dim}"/><path d="M404,145l6,-7h5" class="sym"/>
   ${T(424, 139, 'pressure switch', 'd')}${T(424, 149, 'DI17 AIR_OK', 'd')}${dot(410, 165)}`);
  const vt = grp('vt', `
   <rect x="470" y="150" width="565" height="185" rx="4" fill="none" stroke="#64748b" stroke-dasharray="5 3"/>
   ${T(478, 329, '-QM0 valve manifold (ISO 15407-1)', 'g')}
   <path data-r="busS" d="M470,290H955" fill="none"/><path data-r="busE" d="M500,262H955" fill="none"/>
   ${P('M500,262H492')}<rect x="484" y="257" width="8" height="10" fill="url(#hatch)" class="sym"/><path d="M484,257v10l-8,-5z" class="sym"/>
   ${T(962, 266, '3/5 exhaust', 'd')}${T(962, 294, '1 supply', 'd')}
   ${[875, 900, 925].map(x => `<rect x="${x}" y="205" width="22" height="40" fill="url(#hatch)" class="sym"/>`).join('')}
   ${T(875, 171, 'stations 3-5: blanking plates', 'd')}${T(875, 182, 'spare (was -QM1 / -QM2 / -QM5)', 'd')}`);
  const t3 = grp('t3', `<rect x="985" y="38" width="170" height="70" rx="4" fill="none" stroke="#fb923c" stroke-dasharray="5 3" opacity=".8"/>
   ${T(992, 50, '-MR1 Epson T3-401S:', 'g')}${T(992, 61, 'internal air lines Ø6', 'd')}${T(992, 71, '(base → arm 2)', 'd')}`);
  const y3 = grp('y3', `${v52('y3', 555, 205, { detent: 1, l: ['12 · Out 8', 'CLOSE_G (robot)'], r: ['14 · Out 9', 'OPEN_G (robot)'], tag: '-QM3', sub: '5/2 double solenoid, detent' })}`);
  const y4 = grp('y4', `${v52('y4', 745, 205, { spring: 1, l: [], r: ['14 · DO8', 'Y_GATE (PLC)'], tag: '-QM4', sub: '5/2 single solenoid, spring' })}`);
  const lines = Object.entries(LP).map(([k, v]) => `<g data-line="${k}">${Object.entries(v).map(([m, d]) =>
    `<path class="lh" d="${d}"/><path data-r="L${k}${m}" d="${d}" fill="none" stroke-linejoin="round"${m === 'n' ? '' : ' display="none"'}/>`).join('')}</g>`).join('');
  const tubes = T(282, 284, 'T00') + T(362, 160, 'T01') + T(571, 72, 'T07') + T(593, 92, 'T06') + T(761, 119, 'T10') + T(783, 134, 'T11') + T(1127, 120, 'T10') + T(1107, 135, 'T11');
  const grip = grp('gripper', `
   <rect data-r="chA" x="1215" y="60" width="20" height="40" /><rect data-r="chB" x="1255" y="60" width="40" height="40"/>
   <rect x="1215" y="60" width="80" height="40" class="sym"/>
   <rect data-r="pis" x="1235" y="63" width="6" height="34" fill="#64748b"/><path data-r="rod" d="M1241,80H1312" class="sym" stroke-width="2.2"/>
   <path data-r="brk" d="M1312,56V104" class="sym" stroke-width="2.2"/>
   <rect data-r="jU" x="1312" y="54" width="36" height="12" class="sq" stroke="${C.act}"/><rect data-r="jL" x="1312" y="94" width="36" height="12" class="sq" stroke="${C.act}"/>
   <rect data-r="part" x="1322" y="73" width="18" height="14" rx="2" fill="#64748b" opacity=".85" display="none"/>
   ${T(1219, 74, 'A', 'p')}${T(1281, 74, 'B', 'p')}${T(1203, 112, 'close', 'd', 'end')}${T(1288, 116, 'open', 'd', 'middle')}
   ${T(1400, 40, '-MM3 parallel gripper, double acting', 'g', 'end')}`);
  const bgs = grp('b5_g_part', sens('b5', 1264, 104) + P('M1272,113v10')) + grp('b6_g_open', sens('b6', 1228, 104) + P('M1236,113v10'))
    + T(1250, 134, '-BG6', 'g', 'end') + T(1250, 145, 'In 9 G_OPEN (robot)', 'd', 'end') + T(1262, 134, '-BG5', 'g') + T(1262, 145, 'In 8 G_PART (robot)', 'd');
  const rot = grp('rot_g', `
   <rect x="1160" y="230" width="90" height="70" rx="6" class="sym"/>${P('M1160,252h-5M1160,278h-5')}
   ${T(1166, 249, 'A', 'p')}${T(1166, 275, 'B', 'p')}
   <path d="M1171,264a9,9 0 0 1 18,0" class="sym" marker-start="url(#ah)" marker-end="url(#ah)" stroke="${C.sym}"/>
   <path d="M1229,288A34,34 0 0 0 1224,270" fill="none" stroke="#64748b" stroke-dasharray="2 2"/>
   <path data-r="needle" d="M1195,288L1227,288" stroke="${C.act}" stroke-width="2.4" stroke-linecap="round"/><circle cx="1195" cy="288" r="3" fill="${C.act}"/>
   ${T(1245, 243, '', 'd', 'end').replace('></text>', ' data-r="gtxt"></text>')}${T(1234, 297, '0°', 'p')}${T(1226, 266, '40°', 'p')}
   ${T(1160, 322, '-MM5 semi-rotary actuator', 'g')}${T(1160, 333, 'rotary table, chute trapdoor gate', 'd')}`);
  const b11 = grp('b11_gop', sens('b11', 1257, 255) + P('M1250,260h7')) + T(1280, 260, '-BG11', 'g') + T(1280, 271, 'DI16 GATE_OPEN', 'd');
  const faults = `${T(1160, 175, 'T06 / T07 swapped at -MM3', 'o').replace('<text', '<text data-r="fSwap" display="none"')}
   ${T(1160, 175, 'T06 unplugged', 'o').replace('<text', '<text data-r="fUnp" display="none"')}
   <g data-r="fUnpG" display="none"><circle cx="1173" cy="98" r="3" fill="none" stroke="${C.blow}"/><path d="M1178,93l7,-5M1179,98h9M1178,103l7,5" stroke="${C.blow}" fill="none"/><path d="M1195,98V80H1215" fill="none" stroke="${C.vent}" stroke-width="1.6"/>
   ${P('M1189,92l5,5M1194,92l-5,5')}</g>`;
  const hl = Object.entries(HR).map(([k, r]) => `<rect data-r="hl_${k}" x="${r[0] - 3}" y="${r[1] - 3}" width="${r[2] + 6}" height="${r[3] + 6}" rx="5" fill="none" stroke="#facc15" stroke-width="2" display="none" style="filter:drop-shadow(0 0 4px #facc15)"/>`).join('');
  return `<style>
   .iso text{font-family:system-ui,-apple-system,sans-serif;pointer-events:none}.iso .t{fill:#cbd5e1;font-size:10px}.iso .d{fill:#8b9bb4;font-size:8.5px}
   .iso .g{fill:#e2e8f0;font-size:10.5px;font-weight:600}.iso .o{fill:#fb923c;font-size:10.5px;font-weight:600}.iso .p{fill:#8b9bb4;font-size:8px}
   .iso .sym{fill:none;stroke:#94a3b8;stroke-width:1.3}.iso .sq{fill:#0b1220;stroke:#4b5a73;stroke-width:1.4}.iso .hit{fill:#000;fill-opacity:0;pointer-events:all}
   .iso .lh{fill:none;stroke:#000;stroke-opacity:0;stroke-width:11;pointer-events:stroke}.iso [data-inst],.iso [data-line]{cursor:pointer}
  </style>
  <defs><marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0L6,3L0,6z" fill="context-stroke"/></marker>
  <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0,4L4,0" stroke="#64748b" stroke-width=".8"/></pattern></defs>
  <rect width="${W}" height="${H}" fill="#0b1220"/><g id="vp">
  ${supply}${frl}${dv}${vt}${t3}${y3}${y4}${grip}${bgs}${rot}${b11}${lines}${tubes}${faults}${hl}</g>`;
}

export function createIso(container, { onPick } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'iso'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
  svg.style.cssText = 'display:block;touch-action:none;user-select:none';
  svg.innerHTML = build(); container.appendChild(svg);
  const R = n => svg.querySelector(`[data-r="${n}"]`);
  const set = (e, a, v) => { const c = e._c || (e._c = {}); if (c[a] !== v) { c[a] = v; e.setAttribute(a, v); } };
  const txt = (e, s) => { if (e._t !== s) { e._t = s; e.textContent = s; } };
  const show = (e, on) => set(e, 'display', on ? 'inline' : 'none');
  // refs
  const V = r => { const v = { tx: 0 }; for (const k of ['p', 'A', 'B', 'a12', 'a45', 'a14', 'a23', 'c12', 'c14', 's1', 's3', 's5']) v[k] = R(r + k); return v; };
  const y3 = V('y3'), y4 = V('y4');
  const az = [...svg.querySelectorAll('[data-r="az"]')], busS = R('busS'), busE = R('busE');
  const lineEls = {}; for (const [k, v] of Object.entries(LP)) lineEls[k] = Object.keys(v).map(m => ({ m, e: R('L' + k + m) }));
  const dvp = R('dvp'), dvA = R('dvA'), dvB = R('dvB'), dva23 = R('dva23'), dva12 = R('dva12'), dvc = R('dvc'), dvs3 = R('dvs3'), dvTx = { tx: 0 };
  let last = performance.now(), dvX = 0;
  const upV = (v, sq, tx, coils, l2, l4, busC, dt) => {
    v.tx += (tx - v.tx) * Math.min(1, dt * 16); set(v.p, 'transform', `translate(${v.tx.toFixed(2)},0)`);
    const L = tx === 0, f = (e, a) => { set(e, 'stroke', a ? C.act : '#4b5a73'); set(e, 'fill', a ? '#16213a' : '#0b1220'); };
    f(v.A, L); f(v.B, !L);
    set(v.a12, 'stroke', L ? col(l2) : C.mute); set(v.a45, 'stroke', L ? col(l4) : C.mute);
    set(v.a14, 'stroke', L ? C.mute : col(l4)); set(v.a23, 'stroke', L ? C.mute : col(l2));
    set(v.s1, 'stroke', busC); set(v.s5, 'stroke', L ? exs(l4) : C.vent); set(v.s3, 'stroke', L ? C.vent : exs(l2));
    if (v.c12) set(v.c12, 'fill', coils[0] ? C.coil : C.off); set(v.c14, 'fill', coils[1] ? C.coil : C.off);
    return (L ? exs(l4) : exs(l2)) !== C.vent;
  };
  const gp = { chA: R('chA'), chB: R('chB'), pis: R('pis'), rod: R('rod'), brk: R('brk'), jU: R('jU'), jL: R('jL'), part: R('part') };
  let gripC = 0, gateC = 0;

  function update(st) {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now;
    const L = st.lines || {}, f = st.fault || {}, sup = st.pSup >= 0.5, busC = sup ? C.air : C.vent;
    const flick = 0.55 + 0.45 * Math.sin(now / 55) * Math.sin(now / 31 + 1);
    for (const k in lineEls) {
      const s = (L[k] || (k === 'T00' ? 'air' : 'vent')), sw = f.swap && (k === 'T06' || k === 'T07'), un = f.unplug === k;
      for (const { m, e } of lineEls[k]) {
        show(e, m === (un && m === 'u' ? 'u' : sw ? 's' : 'n') || (un && m === 'u'));
        if (m === 'n' && un) show(e, false);
        set(e, 'stroke', col(s)); set(e, 'stroke-width', s === 'vent' ? 1.6 : 2.2); set(e, 'opacity', s === 'blow' ? flick.toFixed(2) : 1);
      }
    }
    az.forEach(e => { set(e, 'stroke', col(L.T00 || 'air')); });
    // QM6
    const dvT = st.dv ? -36 : 0; dvX += (dvT - dvX) * Math.min(1, dt * 16); set(dvp, 'transform', `translate(${dvX.toFixed(2)},0)`);
    set(dvA, 'stroke', st.dv ? '#4b5a73' : C.act); set(dvB, 'stroke', st.dv ? C.act : '#4b5a73');
    set(dvA, 'fill', st.dv ? '#0b1220' : '#16213a'); set(dvB, 'fill', st.dv ? '#16213a' : '#0b1220');
    set(dva23, 'stroke', st.dv ? C.mute : exs(L.T01)); set(dva12, 'stroke', st.dv ? col(L.T01) : C.mute);
    set(dvc, 'fill', st.dv ? C.coil : C.off); set(dvs3, 'stroke', st.dv ? C.vent : exs(L.T01));
    set(R('ps'), 'fill', st.airOk ? C.on : C.off);
    // manifold
    const y3t = st.y3 === 'close' ? 0 : -44, y4t = st.y4 === 'open' ? -44 : 0;
    const e3 = upV(y3, 0, y3t, [st.y3Coil12, st.y3Coil14], L.T06, L.T07, busC, dt);
    const e4 = upV(y4, 0, y4t, [0, st.y4Coil14], L.T11, L.T10, busC, dt);
    set(busS, 'stroke', busC); set(busS, 'stroke-width', sup ? 2.2 : 1.6);
    set(busE, 'stroke', e3 || e4 ? C.exh : C.vent); set(busE, 'stroke-width', e3 || e4 ? 2.2 : 1.6);
    // gripper (jaws animated toward target)
    gripC += ((st.grip || 0) - gripC) * Math.min(1, dt * 12);
    const px = 1235 + gripC * 40, g = 28 - 14 * gripC, cA = f.unplug === 'T06' ? 'vent' : (f.swap ? L.T07 : L.T06), cB = f.swap ? L.T06 : L.T07;
    set(gp.pis, 'x', px.toFixed(1)); set(gp.chA, 'width', (px - 1215).toFixed(1)); set(gp.chB, 'x', (px + 6).toFixed(1)); set(gp.chB, 'width', (1295 - px - 6).toFixed(1));
    for (const [e, s] of [[gp.chA, cA], [gp.chB, cB]]) { set(e, 'fill', col(s)); set(e, 'fill-opacity', !s || s === 'vent' ? 0.1 : 0.3); }
    set(gp.rod, 'd', `M${(px + 6).toFixed(1)},80H1312`);
    set(gp.jU, 'y', (80 - g / 2 - 12).toFixed(1)); set(gp.jL, 'y', (80 + g / 2).toFixed(1));
    set(gp.brk, 'd', `M1312,${(80 - g / 2 - 12).toFixed(1)}V${(80 + g / 2 + 12).toFixed(1)}`);
    show(gp.part, !!st.gPart);
    const sn = (r, on) => { set(R(r), 'fill', on ? C.on : C.off); set(R(r), 'stroke', on ? C.on : C.dim); };
    sn('b5', st.gPart); sn('b6', st.gOpen); sn('b11', st.gateOpen);
    // gate
    gateC += ((st.gate || 0) - gateC) * Math.min(1, dt * 12);
    const a = gateC * Math.PI / 180; set(R('needle'), 'd', `M1195,288L${(1195 + 32 * Math.cos(a)).toFixed(1)},${(288 - 32 * Math.sin(a)).toFixed(1)}`);
    txt(R('gtxt'), `gate ${Math.round(gateC)}°`);
    // faults
    show(R('fSwap'), !!f.swap); show(R('fUnp'), f.unplug === 'T06');
    show(R('fUnpG'), f.unplug === 'T06'); const puff = R('fUnpG'); set(puff, 'opacity', L.T06 === 'blow' ? flick.toFixed(2) : 0.8);
  }

  function highlight(inst) {
    for (const k in HR) show(R('hl_' + k), k === inst);
    svg.querySelectorAll('[data-line]').forEach(g => { g.style.filter = inst === 'line:' + g.dataset.line ? 'drop-shadow(0 0 3px #facc15) drop-shadow(0 0 5px #facc15)' : ''; });
  }

  // zoom / pan via viewBox
  let vb = [0, 0, W, H];
  const apply = () => svg.setAttribute('viewBox', vb.map(n => +n.toFixed(2)).join(' '));
  const fit = () => { vb = [0, 0, W, H]; apply(); };
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet'); fit();
  const toWorld = (cx, cy) => { const p = new DOMPoint(cx, cy).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  svg.addEventListener('wheel', e => {
    e.preventDefault(); const [mx, my] = toWorld(e.clientX, e.clientY), k = Math.exp(e.deltaY * 0.0015);
    const nw = Math.min(W * 1.5, Math.max(W / 25, vb[2] * k)), s = nw / vb[2];
    vb = [mx - (mx - vb[0]) * s, my - (my - vb[1]) * s, nw, vb[3] * s]; apply();
  }, { passive: false });
  let down = null;
  svg.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, vb: vb.slice(), moved: false, t: e.target, id: e.pointerId }; });
  svg.addEventListener('pointermove', e => {
    if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) > 4) { down.moved = true; try { svg.setPointerCapture(down.id); } catch (_) {} }
    if (down.moved) { const k = svg.getScreenCTM().a; vb = [down.vb[0] - dx / k, down.vb[1] - dy / k, down.vb[2], down.vb[3]]; apply(); }
  });
  const up = e => {
    if (!down) return; const d = down; down = null; if (d.moved || e.type === 'pointercancel') return;
    const el = d.t.closest && d.t.closest('[data-line],[data-inst]'); if (!el || !onPick) return;
    onPick(el.dataset.line ? 'line:' + el.dataset.line : el.dataset.inst);
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  update({ pSup: 0, lines: { T00: 'air' }, y3: 'open', y4: 'closed' });
  return { update, highlight, fit };
}

// ---- P&ID / control overview
export function pidSvg() {
  const A = C.air, G = C.on;
  const bx = (x, y, w, h, ti, subs = [], o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#111a2e" stroke="${o.s || '#64748b'}" stroke-width="1.4"${o.d ? ' stroke-dasharray="6 4"' : ''}/>`
    + T(x + 8, y + 17, ti, 'g') + subs.map((s, i) => T(x + 8, y + 31 + i * 12, s, 'd')).join('');
  const ln = (x1, y1, x2, y2, c, lab, lx, ly) => `<path d="M${x1},${y1}L${x2},${y2}" stroke="${c}" stroke-width="1.8" fill="none" marker-end="url(#pm)"/>` + (lab ? T(lx ?? (x1 + 6), ly ?? (y1 - 6), lab, 'd') : '');
  const air = (x1, y1, x2, y2, lab, lx, ly) => ln(x1, y1, x2, y2, A, lab, lx, ly);
  const sig = (x1, y1, x2, y2) => ln(x1, y1, x2, y2, G);
  const rob = [['Remote Start', 'DO0 R_RUN', 1], ['In 0 PICK_REQ', 'DO1 R_PICK', 1], ['In 1 ORIENT90', 'DO2 R_ORIENT90', 1], ['Out 0 READY', 'DI0 R_READY', 0], ['Out 1 NEST_CLEAR', 'DI1 NEST_CLEAR', 0], ['Out 2 DONE', 'DI2 DONE', 0], ['Out 3 ERROR', 'DI3 ERROR', 0]];
  const fld = [['-BG7  PART_IN', 'DI6', 0], ['-BG8  PART_OUT', 'DI7', 0], ['-SF2  START / RESET', 'DI8 / DI9', 0], ['-SF1  ESTOP_OK', 'DI10', 0],
    ['-BF1 smart camera  PART_OK / PART_NG', 'DI11 / DI12', 0], ['-BF1 smart camera  CAM_TRIG', 'DO7', 1], ['-BG11  GATE_OPEN', 'DI16', 0],
    ['-QM6  AIR_OK (pressure switch)', 'DI17', 0], ['-QM6  Y_AIR (dump valve coil)', 'DO10', 1], ['-QM4  Y_GATE (coil 14)', 'DO8', 1], ['-PF1 stack light  H_GREEN / H_AMBER / H_RED', 'DO4 / DO5 / DO6', 1]];
  const rf = [['-BG5', 'G_PART', 'In 8', 0], ['-BG6', 'G_OPEN', 'In 9', 0], ['-QM3 coil 12', 'CLOSE_G', 'Out 8', 1], ['-QM3 coil 14', 'OPEN_G', 'Out 9', 1]];
  return `<svg xmlns="${NS}" viewBox="0 0 1400 800" width="100%" style="display:block;background:#0b1220" class="pid">
  <style>.pid text{font-family:system-ui,-apple-system,sans-serif}.pid .t{fill:#cbd5e1;font-size:11px}.pid .d{fill:#8b9bb4;font-size:10px}.pid .g{fill:#e2e8f0;font-size:11.5px;font-weight:600}
  .pid .sym{fill:none;stroke:#94a3b8;stroke-width:1.4}.pid .h{fill:#e2e8f0;font-size:15px;font-weight:600}</style>
  <defs><marker id="pm" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0L8,4L0,8z" fill="context-stroke"/></marker></defs>
  <rect width="1400" height="800" fill="#0b1220"/>
  ${T(24, 30, 'M1 x Epson T3 - P&amp;ID / control overview', 'h')}
  <path d="M1020,24h30" stroke="${A}" stroke-width="2"/>${T(1056, 28, 'compressed air (tube)', 'd')}<path d="M1190,24h30" stroke="${G}" stroke-width="2"/>${T(1226, 28, 'electrical signal', 'd')}
  <circle cx="40" cy="150" r="12" class="sym"/><path d="M35,144l12,6 -12,6z" fill="${C.sym}"/>${T(14, 182, 'air supply', 'd')}
  ${air(52, 150, 95, 150)}${bx(95, 105, 150, 90, '-AZ1', ['FRL service unit', 'lockable 3/2 shut-off,', 'filter, regulator, gauge'])}
  ${air(245, 150, 290, 150, 'T00', 256, 143)}${bx(290, 105, 150, 90, '-QM6', ['soft-start / dump valve', '3/2 solenoid, spring return', 'pressure switch → AIR_OK'])}
  ${air(440, 150, 490, 150, 'T01', 454, 143)}${bx(490, 60, 130, 180, '-QM0', ['valve manifold', 'ISO 15407-1', 'stn 1: -QM3', 'stn 2: -QM4', 'stn 3-5: spare'], { d: 1 })}
  ${air(620, 105, 690, 105)}${bx(690, 75, 140, 60, '-QM3', ['5/2 double solenoid, detent'])}
  ${air(620, 205, 690, 205)}${bx(690, 175, 140, 60, '-QM4', ['5/2 single solenoid, spring'])}
  ${air(830, 100, 1130, 100, 'T07 (open)', 840, 94)}${air(830, 122, 1130, 122, 'T06 (close)', 840, 135)}
  ${bx(900, 45, 170, 100, '-MR1 Epson T3-401S', ['internal air lines Ø6', 'base → arm 2'], { d: 1, s: '#fb923c' })}
  ${bx(1130, 75, 200, 70, '-MM3 parallel gripper', ['double acting, A = close (T06)', 'B = open (T07)'])}
  ${air(830, 195, 1130, 195, 'T10 (turn = open)', 840, 189)}${air(830, 217, 1130, 217, 'T11 (return = close)', 840, 230)}
  ${bx(1130, 170, 200, 62, '-MM5 semi-rotary actuator', ['rotary table, chute trapdoor gate', '-BG11 GATE_OPEN → DI16'])}
  ${T(24, 268, 'Control and signals', 'h')}
  ${bx(40, 290, 300, 280, '-KF2 Epson T3 integrated controller', [])}
  ${rob.map(([a, , d], i) => T(330, 352 + i * 32, a, 't', 'end')).join('')}
  ${bx(560, 290, 300, 460, '-KF1 PLC', [])}
  ${rob.map(([, b], i) => T(570, 352 + i * 32, b, 't')).join('')}
  ${rob.map(([, , d], i) => d ? sig(345, 348 + i * 32, 555, 348 + i * 32) : sig(555, 348 + i * 32, 345, 348 + i * 32)).join('')}
  ${fld.map(([a, b, o], i) => bx(1000, 308 + i * 38 - 4, 340, 30, a, []).replace(/<text[^>]*class="g"/, m => m.replace('y="', 'y="')) + T(850, 326 + i * 38, b, 't', 'end') + (o ? sig(865, 322 + i * 38, 995, 322 + i * 38) : sig(995, 322 + i * 38, 865, 322 + i * 38))).join('')}
  ${T(40, 608, 'robot field I/O (at -MM3 / -QM3)', 'd')}
  ${rf.map(([a, b, c, o], i) => bx(40 + i * 77, 620, 70, 64, a, [b, c]).replace(/class="g"/, 'class="g" style="font-size:10px"') + (o ? sig(75 + i * 77, 575, 75 + i * 77, 616) : sig(75 + i * 77, 616, 75 + i * 77, 575))).join('')}
  ${T(560, 775, 'PLC DI/DO per I/O list; robot signals via the controller remote I/O and standard I/O', 'd')}
  </svg>`;
}
