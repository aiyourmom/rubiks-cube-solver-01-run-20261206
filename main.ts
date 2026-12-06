// Rubik's Cube 3x3 solver — Kociemba two-phase, written from scratch.
// Node 22, no dependencies, no network, no clock reads. Search budget is
// counted in nodes (deterministic), never in wall time.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

// ---- Cube model: cp/co (8 corners), ep/eo (12 edges) -----------------------
// Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB; edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR.
// Face turns U R F D L B (kit cube.mjs BASIC header), quarter turns.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
// Phase-2 (G1 = <U,D,R2,L2,F2,B2>) move indices, in fixed order.
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const G1_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

// Facelet tables (Kociemba order U,R,F,D,L,B, 9 facelets each).
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
function Cnk(n, k) {
  if (k < 0 || k > n || n < 0) return 0;
  return FACT[n] / (FACT[k] * FACT[n - k]);
}

// ---- Coordinate encode / decode -------------------------------------------
function encodeTwist(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function decodeTwist(t, co) {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function encodeFlip(eo) { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
function decodeFlip(f, eo) {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
}
function encodeSlice(ep) {
  let idx = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { idx += Cnk(i, k + 1); k++; }
  return 494 - idx;
}
function decodeSlice(idx, ep) {
  idx = 494 - idx;
  const pos = [0, 0, 0, 0];
  let r = idx;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (Cnk(n + 1, k) <= r) n++;
    pos[k - 1] = n;
    r -= Cnk(n, k);
  }
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let si = 0;
  for (let i = 0; i < 12; i++) ep[i] = -1;
  for (let k = 0; k < 4; k++) ep[pos[k]] = 8 + k;
  for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = rest[si++];
}
function encodePerm8(p) {
  let idx = 0;
  for (let i = 0; i < 7; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[7 - i];
  }
  return idx;
}
function decodePerm8(idx, p) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i], q = (idx / f) | 0;
    idx -= q * f;
    p[i] = avail[q];
    avail.splice(q, 1);
  }
}
function encodeSlicePerm(ep) {
  const p = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  let idx = 0;
  for (let i = 0; i < 3; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[3 - i];
  }
  return idx;
}
function decodeSlicePerm(idx, ep) {
  const avail = [8, 9, 10, 11];
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i], q = (idx / f) | 0;
    idx -= q * f;
    ep[8 + i] = avail[q];
    avail.splice(q, 1);
  }
  for (let i = 0; i < 8; i++) ep[i] = i;
}

// Apply move m to a cubie state (arrays mutated in place).
function applyMove(cp, co, ep, eo, m) {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let to = 0; to < 8; to++) { const fr = face.cp[to]; ncp[to] = cp[fr]; nco[to] = (co[fr] + face.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const fr = face.ep[to]; nep[to] = ep[fr]; neo[to] = (eo[fr] + face.eo[to]) % 2; }
    for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
    for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
  }
}
function solvedCubie() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// ---- Parse a 54-letter facelet string into cubie coordinates --------------
function parseFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f0 = s[CORNER_FACELET[i][0]], f1 = s[CORNER_FACELET[i][1]], f2 = s[CORNER_FACELET[i][2]];
    let p = -1;
    for (let q = 0; q < 8; q++) {
      const c = CORNER_COLOR[q];
      if ((c[0] === f0 || c[0] === f1 || c[0] === f2) && (c[1] === f0 || c[1] === f1 || c[1] === f2) && (c[2] === f0 || c[2] === f1 || c[2] === f2)) { p = q; break; }
    }
    cp[i] = p;
    const n = CORNER_COLOR[p].indexOf(f0);
    co[i] = (3 - n) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const f0 = s[EDGE_FACELET[i][0]], f1 = s[EDGE_FACELET[i][1]];
    let p = -1;
    for (let q = 0; q < 12; q++) {
      const c = EDGE_COLOR[q];
      if ((c[0] === f0 || c[0] === f1) && (c[1] === f0 || c[1] === f1)) { p = q; break; }
    }
    ep[i] = p;
    eo[i] = EDGE_COLOR[p].indexOf(f0);
  }
  return { cp, co, ep, eo };
}

// ---- Move tables (built at runtime from decode -> apply -> encode) ---------
let twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove;
let p1a, p1b, p1c, p2a, p2b;

function buildMoveTables() {
  twistMove = new Int16Array(2187 * 18);
  flipMove = new Int16Array(2048 * 18);
  sliceMove = new Int16Array(495 * 18);
  cornerMove = new Int32Array(40320 * 10);
  edgeMove = new Int32Array(40320 * 10);
  slicePermMove = new Int8Array(24 * 10);
  const st = solvedCubie();
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const clone = (a) => a.slice();
  for (let t = 0; t < 2187; t++) {
    decodeTwist(t, co);
    for (let m = 0; m < 18; m++) {
      const c2 = clone(st.cp), o2 = clone(co), e2 = clone(st.ep), f2 = clone(st.eo);
      applyMove(c2, o2, e2, f2, m);
      twistMove[t * 18 + m] = encodeTwist(o2);
    }
  }
  for (let f = 0; f < 2048; f++) {
    decodeFlip(f, eo);
    for (let m = 0; m < 18; m++) {
      const c2 = clone(st.cp), o2 = clone(st.co), e2 = clone(st.ep), f2 = clone(eo);
      applyMove(c2, o2, e2, f2, m);
      flipMove[f * 18 + m] = encodeFlip(f2);
    }
  }
  for (let s = 0; s < 495; s++) {
    decodeSlice(s, ep);
    for (let m = 0; m < 18; m++) {
      const c2 = clone(st.cp), o2 = clone(st.co), e2 = clone(ep), f2 = clone(st.eo);
      applyMove(c2, o2, e2, f2, m);
      sliceMove[s * 18 + m] = encodeSlice(e2);
    }
  }
  for (let c = 0; c < 40320; c++) {
    decodePerm8(c, cp);
    for (let g = 0; g < 10; g++) {
      const c2 = clone(cp), o2 = clone(st.co), e2 = clone(st.ep), f2 = clone(st.eo);
      applyMove(c2, o2, e2, f2, G1[g]);
      cornerMove[c * 10 + g] = encodePerm8(c2);
    }
  }
  for (let e = 0; e < 40320; e++) {
    decodePerm8(e, ep);
    for (let g = 0; g < 10; g++) {
      const c2 = clone(st.cp), o2 = clone(st.co), e2 = clone(ep), f2 = clone(st.eo);
      applyMove(c2, o2, e2, f2, G1[g]);
      edgeMove[e * 10 + g] = encodePerm8(e2);
    }
  }
  for (let s = 0; s < 24; s++) {
    decodeSlicePerm(s, ep);
    for (let g = 0; g < 10; g++) {
      const c2 = clone(st.cp), o2 = clone(st.co), e2 = clone(ep), f2 = clone(st.eo);
      applyMove(c2, o2, e2, f2, G1[g]);
      slicePermMove[s * 10 + g] = encodeSlicePerm(e2);
    }
  }
}

// ---- Pruning tables: BFS from solved over coordinate pairs -----------------
// Inline loops (no per-transition closures): the p1c table alone needs ~80M
// transitions, and a closure call per transition costs minutes in JS.
function buildPruning() {
  let dist, q, head, tail, s, d, f, t, sl, c, e, sp;
  // p1a: flip*495 + slice, 18 moves
  dist = new Int8Array(2048 * 495); dist.fill(-1);
  q = new Int32Array(2048 * 495); head = 0; tail = 0;
  dist[0] = 0; q[tail++] = 0;
  while (head < tail) {
    s = q[head++]; d = dist[s];
    f = (s / 495) | 0; sl = s % 495;
    const fb = f * 18, sb = sl * 18;
    for (let m = 0; m < 18; m++) {
      const ns = flipMove[fb + m] * 495 + sliceMove[sb + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  p1a = dist;
  // p1b: twist*495 + slice, 18 moves
  dist = new Int8Array(2187 * 495); dist.fill(-1);
  q = new Int32Array(2187 * 495); head = 0; tail = 0;
  dist[0] = 0; q[tail++] = 0;
  while (head < tail) {
    s = q[head++]; d = dist[s];
    t = (s / 495) | 0; sl = s % 495;
    const tb = t * 18, sb = sl * 18;
    for (let m = 0; m < 18; m++) {
      const ns = twistMove[tb + m] * 495 + sliceMove[sb + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  p1b = dist;
  // p1c: twist*2048 + flip, 18 moves (4,478,976 states)
  dist = new Int8Array(2187 * 2048); dist.fill(-1);
  q = new Int32Array(2187 * 2048); head = 0; tail = 0;
  dist[0] = 0; q[tail++] = 0;
  while (head < tail) {
    s = q[head++]; d = dist[s];
    t = (s / 2048) | 0; f = s % 2048;
    const tb = t * 18, fb = f * 18;
    for (let m = 0; m < 18; m++) {
      const ns = twistMove[tb + m] * 2048 + flipMove[fb + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  p1c = dist;
  // p2a: cornerPerm*24 + slicePerm, 10 G1 moves
  dist = new Int8Array(40320 * 24); dist.fill(-1);
  q = new Int32Array(40320 * 24); head = 0; tail = 0;
  dist[0] = 0; q[tail++] = 0;
  while (head < tail) {
    s = q[head++]; d = dist[s];
    c = (s / 24) | 0; sp = s % 24;
    const cb = c * 10, sb = sp * 10;
    for (let g = 0; g < 10; g++) {
      const ns = cornerMove[cb + g] * 24 + slicePermMove[sb + g];
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  p2a = dist;
  // p2b: edgePerm*24 + slicePerm, 10 G1 moves
  dist = new Int8Array(40320 * 24); dist.fill(-1);
  q = new Int32Array(40320 * 24); head = 0; tail = 0;
  dist[0] = 0; q[tail++] = 0;
  while (head < tail) {
    s = q[head++]; d = dist[s];
    e = (s / 24) | 0; sp = s % 24;
    const eb = e * 10, sb = sp * 10;
    for (let g = 0; g < 10; g++) {
      const ns = edgeMove[eb + g] * 24 + slicePermMove[sb + g];
      if (dist[ns] < 0) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  p2b = dist;
}

// ---- Search: IDA* two-phase, fixed move order, node budget -----------------
const BUDGET_CUBE = 15000000;
const BUDGET_ATTEMPT = 12000000;
const BUDGET = Symbol('budget');
let nodesCube = 0;
let nodesAttempt = 0;
let nodesGlobal = 0;
let initCube = null;
let path1 = [];
let path2 = [];
let solution = null;

function countNode() {
  if ((++nodesAttempt & 2047) === 0) {
    nodesCube += 2048;
    nodesGlobal += 2048;
    if (nodesAttempt > BUDGET_ATTEMPT || nodesCube > BUDGET_CUBE) throw BUDGET;
  }
}
function dfs2(depth, limit, c, e, s, prevFace) {
  countNode();
  const ha = p2a[c * 24 + s], hb = p2b[e * 24 + s];
  const h = ha > hb ? ha : hb;
  if (h === 0) return true;
  if (depth + h > limit || depth === limit) return false;
  for (let g = 0; g < 10; g++) {
    const face = G1_FACE[g];
    if (face === prevFace) continue;
    if ((prevFace === 0 && face === 3) || (prevFace === 1 && face === 4) || (prevFace === 2 && face === 5)) continue;
    path2.push(G1[g]);
    if (dfs2(depth + 1, limit, cornerMove[c * 10 + g], edgeMove[e * 10 + g], slicePermMove[s * 10 + g], face)) return true;
    path2.pop();
  }
  return false;
}
function tryPhase2Path(path, limit) {
  const st = solvedCubie();
  const cp = st.cp, co = st.co, ep = st.ep, eo = st.eo;
  for (let i = 0; i < 8; i++) { cp[i] = initCube.cp[i]; co[i] = initCube.co[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = initCube.ep[i]; eo[i] = initCube.eo[i]; }
  for (const m of path) applyMove(cp, co, ep, eo, m);
  path2 = [];
  if (dfs2(0, limit, encodePerm8(cp), encodePerm8(ep), encodeSlicePerm(ep), -1)) {
    solution = path.concat(path2);
    return true;
  }
  return false;
}
function dfs1(depth, T, D1, t, f, s, prevFace) {
  countNode();
  const ha = p1a[f * 495 + s], hb = p1b[t * 495 + s], hc = p1c[t * 2048 + f];
  const h = ha > hb ? (ha > hc ? ha : hc) : (hb > hc ? hb : hc);
  if (h === 0) {
    // In G1: try phase 2 here only. Never extend phase 1 from inside G1:
    // a shortest path to any G1 state never passes through G1 earlier.
    if (tryPhase2Path(path1, T - depth)) return true;
    return false;
  }
  if (depth === D1) return false;
  if (depth + h > D1) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    path1.push(m);
    if (dfs1(depth + 1, T, D1, twistMove[t * 18 + m], flipMove[f * 18 + m], sliceMove[s * 18 + m], face)) return true;
    path1.pop();
  }
  return false;
}
// One attempt at total length T. Returns 'found' | 'exhausted' | 'budget'.
function attempt(T, t0, f0, s0) {
  nodesAttempt = 0;
  path1 = [];
  path2 = [];
  solution = null;
  try {
    if (dfs1(0, T, T < 12 ? T : 12, t0, f0, s0, -1)) return 'found';
    return 'exhausted';
  } catch (e) {
    if (e === BUDGET) return 'budget';
    throw e;
  }
}
function solveCube(facelets) {
  const cube = parseFacelets(facelets.trim());
  initCube = cube;
  const t0 = encodeTwist(cube.co), f0 = encodeFlip(cube.eo), s0 = encodeSlice(cube.ep);
  if (t0 === 0 && f0 === 0 && s0 === 0 && encodePerm8(cube.cp) === 0 && encodePerm8(cube.ep) === 0) return [];
  nodesCube = 0;
  let best = null;
  let T = 22;
  let guard = 0;
  const improve = nodesGlobal < 80000000;
  while (guard++ < 30) {
    const st = attempt(T, t0, f0, s0);
    if (st === 'found') {
      best = solution.slice();
      if (!improve) break;
      if (best.length <= 1) break;
      T = best.length - 1;
      continue;
    }
    if (st === 'exhausted') {
      if (best === null && T === 22) { T = 26; continue; }
      break;
    }
    // budget: keep best; if nothing found yet, one looser retry.
    if (best === null && T === 22) { T = 26; continue; }
    break;
  }
  if (best === null) return null;
  return best;
}

// ---- Entrypoint -------------------------------------------------------------
const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
buildMoveTables();
buildPruning();
for (const id of readdirSync(IN).sort()) {
  const facelets = readFileSync(join(IN, id, 'cube.txt'), 'utf8');
  const moves = solveCube(facelets);
  const dir = join(OUT, id);
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o755);
  const text = moves === null ? '\n' : moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n';
  writeFileSync(join(dir, 'solution.txt'), text);
}
