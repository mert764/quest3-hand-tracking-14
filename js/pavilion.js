// pavilion.js — NAVE promenade: pure geometry/data maths (no THREE, unit-tested).
//
// The recording is no longer extruded into one continuous tube. It becomes an open, walkable
// sequence of spaces along a river-like route (0.45 m per second of recording):
//
//   FINS      two colonnades of tall luminous blades flanking the route
//               height ........ attention   3 → 11 m   (low = a low, intimate passage; high = a hall)
//               set-back ...... meditation  2.6 → 7.2 m (calm = a wide court)
//               louver angle .. arousal     14° → 64°   (calm = shingled, near-solid wall; aroused = open slats)
//   CURTAIN   16 strata of drifting light-points behind the fins (a "data painting" wall)
//               ripple amplitude + colour ← arousal, glow ← attention
//   CANOPY    light slats roof the route ONLY while attention is low (open sky when attention is high)
//   SPIRES    every attention peak (≥ 75, local max) stands as a tower of light beside the route
//   ARCHES    one stone-white half-ring per recorded minute (the reflection completes the circle)
//   FLOOR     a tick per second across the floor: brightness ← attention, length ← meditation
//   MOTES     scent motes in four symbolic hues — lemon · rose · orange · almond (hue is not data)
//   invalid / poor signal → the fin becomes a low, pale outline and the curtain stops moving: no value is claimed
//
// All coordinates are real metres. Path conventions come from spiral.js (yaw 0 = looking −Z).

import { movingAverage } from './data.js';
import { paletteAt, tone } from './shell.js';

export const PAV = Object.freeze({
  height: [3.0, 11.0],
  half: [2.6, 7.2],
  louverDeg: [14, 64],
  finEvery: 3, // samples between fins (1.35 m)
  finLen: 2.8,
  finRows: 6,
  curtain: { offset: 2.6, levels: 18, step: 0.4, bulge: 1.1 },
  canopy: { open: 0.55, closed: 0.15, every: 2, thick: 0.07 },
  arch: { segments: 48 },
  spire: { offset: 7.2, minAtt: 75, base: 13, extra: 16 },
  motes: 3200,
  // symbolic scent hues (linear-ish RGB): lemon, rose, orange, almond
  scents: Object.freeze([
    [0.95, 0.9, 0.25],
    [0.95, 0.25, 0.55],
    [1.0, 0.5, 0.12],
    [0.9, 0.72, 0.5],
  ]),
});

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Linear interpolation of a per-sample array at fractional index x. */
export function at(arr, x) {
  const n = arr.length;
  const i = Math.max(0, Math.min(n - 1, x));
  const i0 = Math.floor(i);
  const i1 = Math.min(n - 1, i0 + 1);
  return arr[i0] + (arr[i1] - arr[i0]) * (i - i0);
}

/** Path frame at fractional index: position, unit tangent, right normal (−tz, tx). */
export function frameAt(sp, x) {
  const i0 = Math.max(0, Math.min(sp.n - 2, Math.floor(x)));
  const f = Math.max(0, Math.min(1, x - i0));
  const px = lerp(sp.x[i0], sp.x[i0 + 1], f);
  const pz = lerp(sp.z[i0], sp.z[i0 + 1], f);
  let tx = lerp(sp.tx[i0], sp.tx[i0 + 1], f);
  let tz = lerp(sp.tz[i0], sp.tz[i0 + 1], f);
  const l = Math.hypot(tx, tz) || 1;
  tx /= l;
  tz /= l;
  return { px, pz, tx, tz, rx: -tz, rz: tx };
}

/** 3rd–97th percentile stretch to 0..1 so each recording uses the full architectural range. */
export function stretch(arr) {
  const s = Array.from(arr).sort((a, b) => a - b);
  const lo = s[Math.floor(0.03 * (s.length - 1))];
  const hi = s[Math.ceil(0.97 * (s.length - 1))];
  const out = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) out[i] = hi > lo ? clamp01((arr[i] - lo) / (hi - lo)) : 0.5;
  return out;
}

/** Per-sample spatial parameters. att/med/aro are smoothed (5 s + 5 s) and stretched, 0..1. */
export function spaceParams(series) {
  const n = series.n;
  const prep = (a) => stretch(movingAverage(a, 5));
  const att = prep(series.smooth.attention);
  const med = prep(series.smooth.meditation);
  const aro = prep(series.smooth.arousal);
  const H = new Float64Array(n);
  const W = new Float64Array(n);
  const L = new Float64Array(n); // louver angle, radians
  for (let i = 0; i < n; i++) {
    H[i] = lerp(PAV.height[0], PAV.height[1], att[i]);
    W[i] = lerp(PAV.half[0], PAV.half[1], med[i]);
    L[i] = (lerp(PAV.louverDeg[0], PAV.louverDeg[1], aro[i]) * Math.PI) / 180;
  }
  return { n, att, med, aro, H, W, L, valid: series.valid };
}

/** Name of the space the visitor is standing in (shown in the panel / VR HUD). */
export function spaceName(P, idx) {
  const i = Math.max(0, Math.min(P.n - 1, Math.round(idx)));
  if (!P.valid[i]) return 'Ghost · no signal';
  const a = P.att[i];
  const m = P.med[i];
  if (a >= 0.6 && m >= 0.6) return 'Great hall';
  if (a >= 0.66) return 'Spire hall';
  if (m >= 0.66) return 'Court';
  if (a < 0.35 && m < 0.4) return 'Crevice';
  if (a < 0.35) return 'Low passage';
  return 'Passage';
}

const hue = (P, i, lighten, out = [0, 0, 0], shift = 0) => {
  const r = P.aro[Math.max(0, Math.min(P.n - 1, Math.round(i)))];
  paletteAt(Math.max(0, Math.min(1, tone(r) + shift)), out);
  // deepen before lightening: the sRGB output curve and additive stacking wash pastel colours toward white
  for (let c = 0; c < 3; c++) out[c] = Math.pow(out[c], 1.45) * (1 - lighten) + lighten;
  return out;
};
const GHOST = [0.66, 0.66, 0.76];
const isValid = (P, x) => !!P.valid[Math.max(0, Math.min(P.n - 1, Math.round(x)))];

/* ------------------------------------------------------------------ */
/* FINS                                                                */
/* ------------------------------------------------------------------ */

/**
 * Tall blades on both sides. Each blade is a (rows+1) × 2 vertex strip, outer end → inner end.
 * Inner end stands ahead of the outer end (chevron), and leans lower than the outer end, so the
 * skyline reads as a flowing, inward-bending crest.
 */
export function buildFins(P, sp) {
  const rows = PAV.finRows;
  const per = (rows + 1) * 2;
  const pos = [];
  const col = [];
  const col2 = [];
  const uv = [];
  const misc = [];
  const idx = [];
  let fin = 0;
  const rgb = [0, 0, 0];
  const rgb2 = [0, 0, 0];
  for (const side of [1, -1]) {
    for (let x = side > 0 ? 0 : PAV.finEvery / 2; x <= P.n - 1; x += PAV.finEvery) {
      const ok = isValid(P, x);
      const F = frameAt(sp, x);
      const W = at(P.W, x);
      const H = at(P.H, x);
      const A = at(P.L, x);
      const ox = F.rx * side;
      const oz = F.rz * side;
      // outer → inner vector in plan
      const vx = Math.cos(A) * F.tx - Math.sin(A) * ox;
      const vz = Math.cos(A) * F.tz - Math.sin(A) * oz;
      const cx = F.px + ox * W;
      const cz = F.pz + oz * W;
      const hl = PAV.finLen / 2;
      const ends = [
        [cx - vx * hl, cz - vz * hl],
        [cx + vx * hl, cz + vz * hl],
      ];
      const heights = ok ? [H * 1.12, H * 0.88] : [H * 0.34, H * 0.3];
      if (ok) {
        hue(P, x, 0.04, rgb, 0.2); // base glows warmer…
        hue(P, x, 0.12, rgb2, -0.14); // …crest runs cooler
      } else {
        for (let c = 0; c < 3; c++) { rgb[c] = GHOST[c]; rgb2[c] = GHOST[c]; }
      }
      const phase = mulberry32(fin * 7919 + 13)();
      const v0 = fin * per;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        for (let e = 0; e < 2; e++) {
          pos.push(ends[e][0], t * heights[e], ends[e][1]);
          col.push(rgb[0], rgb[1], rgb[2]);
          col2.push(rgb2[0], rgb2[1], rgb2[2]);
          uv.push(e, t);
          misc.push(phase, ok ? 0 : 1);
        }
      }
      for (let r = 0; r < rows; r++) {
        const a = v0 + r * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      fin++;
    }
  }
  return {
    count: fin,
    pos: Float32Array.from(pos),
    col: Float32Array.from(col),
    col2: Float32Array.from(col2),
    uv: Float32Array.from(uv),
    misc: Float32Array.from(misc),
    idx: Uint32Array.from(idx),
  };
}

/* ------------------------------------------------------------------ */
/* CURTAIN (instanced light-points)                                    */
/* ------------------------------------------------------------------ */

/** Instance attribute set shared by curtain, motes and plumes: aPos(3) aCol(4) aDyn(4: dirX dirZ amp phase) aSz(1). */
class Instances {
  constructor() { this.pos = []; this.col = []; this.dyn = []; this.sz = []; }
  push(x, y, z, r, g, b, a, dx, dz, amp, phase, size) {
    this.pos.push(x, y, z);
    this.col.push(r, g, b, a);
    this.dyn.push(dx, dz, amp, phase);
    this.sz.push(size);
  }
  get count() { return this.sz.length; }
  done() {
    return {
      count: this.count,
      pos: Float32Array.from(this.pos),
      col: Float32Array.from(this.col),
      dyn: Float32Array.from(this.dyn),
      sz: Float32Array.from(this.sz),
    };
  }
}

export function buildCurtain(P, sp) {
  const { levels, step, offset, bulge } = PAV.curtain;
  const out = new Instances();
  const rgb = [0, 0, 0];
  const rng = mulberry32(31);
  for (const side of [1, -1]) {
    for (let x0 = 0; x0 <= P.n - 1 + 1e-9; x0 += step) {
      const x = Math.min(P.n - 1, x0);
      const ok = isValid(P, x);
      const F = frameAt(sp, x);
      const ox = F.rx * side;
      const oz = F.rz * side;
      const W = at(P.W, x) + offset + bulge * Math.sin(x * 0.085 + side * 1.9);
      const Hs = at(P.H, x) * 1.2 + 2.0;
      const att = at(P.att, x);
      const aro = at(P.aro, x);
      for (let j = 0; j < levels; j++) {
        const v = j / (levels - 1);
        const y = Math.max(0.05, Math.pow(v, 1.35) * Hs + 0.05 + (rng() - 0.5) * 0.5);
        const jl = (rng() - 0.5) * 0.6; // lateral grain: the sheet is dust, not a grid
        const jx = (rng() - 0.5) * step * 0.45;
        if (ok) hue(P, x, 0.02 + 0.3 * v, rgb, 0.18 - 0.4 * v); else { rgb[0] = GHOST[0]; rgb[1] = GHOST[1]; rgb[2] = GHOST[2]; }
        const a = ok ? (0.55 + 0.45 * att) * (1 - 0.3 * v) : 0.16;
        out.push(
          F.px + ox * (W + jl) + F.tx * jx * sp.ds, y, F.pz + oz * (W + jl) + F.tz * jx * sp.ds,
          rgb[0], rgb[1], rgb[2], a * (0.55 + 0.45 * rng()),
          ox, oz, ok ? 0.25 + 1.1 * aro : 0, x * 0.55 + side * 1.7,
          (0.045 + 0.03 * v) * (0.6 + 0.8 * rng()),
        );
      }
    }
  }
  return out.done();
}

/* ------------------------------------------------------------------ */
/* Flat glow geometry (MeshBasic vertex-colour, RGBA)                  */
/* ------------------------------------------------------------------ */

class Flat {
  constructor() { this.pos = []; this.col = []; this.idx = []; this.n = 0; }
  v(x, y, z, r, g, b, a) { this.pos.push(x, y, z); this.col.push(r, g, b, a); return this.n++; }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, c, b, b, c, d); }
  done() { return { pos: Float32Array.from(this.pos), col: Float32Array.from(this.col), idx: Uint32Array.from(this.idx) }; }
}

/** Light slats overhead, only where attention is low. Arched across the route. */
export function buildCanopy(P, sp) {
  const f = new Flat();
  const S = 12;
  const { open, closed, every } = PAV.canopy;
  const rgb = [0, 0, 0];
  for (let x = 0; x <= P.n - 1; x += every) {
    const c = smoothstep(open, closed, at(P.att, x));
    if (c < 0.04 || !isValid(P, x)) continue;
    const F = frameAt(sp, x);
    const E = at(P.W, x) + 0.3;
    const yTop = at(P.H, x) * 0.98 + 0.2;
    hue(P, x, 0.12, rgb, -0.1);
    let prev = null;
    for (let s = 0; s <= S; s++) {
      const u = (s / S) * 2 - 1;
      const lat = u * E;
      const y = yTop + 0.55 * (1 - u * u);
      const a = 0.5 * c * (0.45 + 0.55 * (1 - Math.abs(u)));
      const bx = F.px + F.rx * lat;
      const bz = F.pz + F.rz * lat;
      const th = PAV.canopy.thick;
      const i0 = f.v(bx - F.tx * th, y, bz - F.tz * th, rgb[0], rgb[1], rgb[2], a);
      const i1 = f.v(bx + F.tx * th, y, bz + F.tz * th, rgb[0], rgb[1], rgb[2], a);
      if (prev) f.quad(prev[0], prev[1], i0, i1);
      prev = [i0, i1];
    }
  }
  return f.done();
}

/** One tick per second across the floor (brightness ← attention); minute marks are brighter and wider. */
export function buildFloorTicks(P, sp) {
  const f = new Flat();
  const rgb = [0, 0, 0];
  for (let i = 0; i < P.n; i++) {
    const ok = !!P.valid[i];
    const minute = i % 60 === 0;
    const F = frameAt(sp, i);
    const W = P.W[i] * (minute ? 0.95 : 0.9);
    const hw = minute ? 0.09 : 0.03;
    if (ok) hue(P, i, minute ? 0.5 : 0.05, rgb); else { rgb[0] = GHOST[0]; rgb[1] = GHOST[1]; rgb[2] = GHOST[2]; }
    const aMid = minute ? 0.7 : ok ? 0.04 + 0.26 * P.att[i] : 0.03;
    const aEdge = minute ? 0.12 : 0;
    const row = [-1, 0, 1].map((u) => {
      const lat = u * W;
      const a = u === 0 ? aMid : aEdge;
      return [
        f.v(F.px + F.rx * lat - F.tx * hw, 0.02, F.pz + F.rz * lat - F.tz * hw, rgb[0], rgb[1], rgb[2], a),
        f.v(F.px + F.rx * lat + F.tx * hw, 0.02, F.pz + F.rz * lat + F.tz * hw, rgb[0], rgb[1], rgb[2], a),
      ];
    });
    f.quad(row[0][0], row[0][1], row[1][0], row[1][1]);
    f.quad(row[1][0], row[1][1], row[2][0], row[2][1]);
  }
  return f.done();
}

/** Arch radius at sample x: stays inside the inner ends of the fins. */
export function archRadius(P, x) {
  return Math.max(1.4, at(P.W, x) - 0.5 * PAV.finLen * Math.sin(at(P.L, x)) - 0.25);
}

/** One half-ring arch per recorded minute. Returns geometry + label anchors. */
export function buildArches(P, sp) {
  const f = new Flat();
  const K = PAV.arch.segments;
  const profile = [[-0.45, 0], [-0.1, 0.5], [0.1, 0.5], [0.45, 0]];
  const labels = [];
  for (let m = 0; m * 60 <= P.n - 1; m++) {
    const x = m * 60;
    const F = frameAt(sp, x);
    const R = archRadius(P, x);
    let prev = null;
    for (let k = 0; k <= K; k++) {
      const phi = (k / K) * Math.PI;
      const cl = Math.cos(phi);
      const sl = Math.sin(phi);
      const row = profile.map(([d, a]) => {
        const r = R + d;
        return f.v(F.px + F.rx * cl * r, sl * r, F.pz + F.rz * cl * r, 1.0, 0.86, 0.96, a);
      });
      if (prev) for (let q = 0; q < 3; q++) f.quad(prev[q], prev[q + 1], row[q], row[q + 1]);
      prev = row;
    }
    labels.push({ minute: m, x: F.px, y: R + 0.9, z: F.pz, idx: x });
  }
  return { ...f.done(), labels };
}

/* ------------------------------------------------------------------ */
/* SPIRES (attention peaks)                                            */
/* ------------------------------------------------------------------ */

/** Local attention maxima (valid, ≥ minAtt on the raw 0–100 scale, ±4 s window, > 4 s apart). */
export function attentionPeaks(series, minAtt = PAV.spire.minAtt) {
  const att = series.raw.attention;
  const peaks = [];
  for (let i = 0; i < series.n; i++) {
    if (!series.valid[i] || att[i] < minAtt) continue;
    let isMax = true;
    for (let j = Math.max(0, i - 4); j <= Math.min(series.n - 1, i + 4); j++) {
      if (series.valid[j] && att[j] > att[i]) { isMax = false; break; }
    }
    if (isMax && (!peaks.length || i - peaks[peaks.length - 1] > 4)) peaks.push(i);
  }
  return peaks;
}

export function spirePlan(series, P, sp) {
  return attentionPeaks(series).map((x, k) => {
    const side = k % 2 === 0 ? 1 : -1;
    const F = frameAt(sp, x);
    const lat = side * (at(P.W, x) + PAV.spire.offset);
    return {
      x,
      side,
      cx: F.px + F.rx * lat,
      cz: F.pz + F.rz * lat,
      height: PAV.spire.base + PAV.spire.extra * at(P.att, x),
      raw: series.raw.attention[x],
      yaw: Math.atan2(F.tz, F.tx),
    };
  });
}

/** Three crossing, tapering blades + a faint beam into the sky; returns Flat geometry. */
export function buildSpires(plan, P) {
  const f = new Flat();
  const rgb = [0, 0, 0];
  const rows = 10;
  for (const s of plan) {
    hue(P, s.x, 0.25, rgb, -0.1);
    for (let b = 0; b < 3; b++) {
      const th = s.yaw + (b * Math.PI) / 3;
      const dx = Math.cos(th);
      const dz = Math.sin(th);
      let prev = null;
      const stations = [];
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        stations.push({ y: t * s.height, w: 1.3 * (1 - 0.88 * t), a: 0.55 * Math.pow(1 - t, 1.5) + 0.12 + 0.7 * smoothstep(0.92, 1, t) });
      }
      for (let r = 1; r <= 4; r++) { // beam into the sky
        const t = r / 4;
        stations.push({ y: s.height + t * 26, w: 0.12, a: 0.35 * (1 - t) });
      }
      for (const st of stations) {
        const l = f.v(s.cx - dx * st.w / 2, st.y, s.cz - dz * st.w / 2, rgb[0], rgb[1], rgb[2], st.a);
        const r2 = f.v(s.cx + dx * st.w / 2, st.y, s.cz + dz * st.w / 2, rgb[0], rgb[1], rgb[2], st.a);
        if (prev) f.quad(prev[0], prev[1], l, r2);
        prev = [l, r2];
      }
    }
  }
  return f.done();
}

/* ------------------------------------------------------------------ */
/* MOTES (scent) + spire plumes                                        */
/* ------------------------------------------------------------------ */

export function buildMotes(series, P, sp, plan, count = PAV.motes, seed = 7) {
  const rng = mulberry32(seed);
  const out = new Instances();
  const rgb = [0, 0, 0];
  for (let k = 0; k < count; k++) {
    const x = rng() * (P.n - 1);
    const F = frameAt(sp, x);
    const near = rng() < 0.7;
    const W = at(P.W, x);
    const lat = (rng() * 2 - 1) * (near ? W + 2.2 : W + 16);
    const y = near ? 0.3 + rng() * at(P.H, x) : rng() * 26;
    const sc = PAV.scents[Math.floor(rng() * PAV.scents.length)];
    hue(P, x, 0.3, rgb);
    const ok = isValid(P, x);
    const th = rng() * Math.PI * 2;
    out.push(
      F.px + F.rx * lat, y, F.pz + F.rz * lat,
      ok ? sc[0] * 0.75 + rgb[0] * 0.25 : GHOST[0], ok ? sc[1] * 0.75 + rgb[1] * 0.25 : GHOST[1], ok ? sc[2] * 0.75 + rgb[2] * 0.25 : GHOST[2],
      ok ? 0.28 + 0.6 * at(P.att, x) : 0.1,
      Math.cos(th), Math.sin(th), 0.2 + rng() * 0.35, rng() * Math.PI * 2,
      0.04 + rng() * 0.06,
    );
  }
  // spire plumes: points spiralling up each tower
  for (const s of plan) {
    hue(P, s.x, 0.5, rgb);
    for (let k = 0; k < 130; k++) {
      const q = k / 130;
      const ang = q * 18 + s.x;
      const r = 0.4 + 0.9 * Math.sin(q * Math.PI) * (1 - 0.5 * q);
      out.push(
        s.cx + Math.cos(ang) * r, q * (s.height + 3), s.cz + Math.sin(ang) * r,
        rgb[0], rgb[1], rgb[2], 0.35 + 0.5 * (1 - q),
        -Math.sin(ang), Math.cos(ang), 0.25, ang,
        0.05,
      );
    }
  }
  return out.done();
}

/** Everything the scene needs, computed once per recording. */
export function buildPavilion(series, sp) {
  const P = spaceParams(series);
  const plan = spirePlan(series, P, sp);
  return {
    P,
    plan,
    fins: buildFins(P, sp),
    curtain: buildCurtain(P, sp),
    canopy: buildCanopy(P, sp),
    floor: buildFloorTicks(P, sp),
    arches: buildArches(P, sp),
    spires: buildSpires(plan, P),
    motes: buildMotes(series, P, sp, plan),
  };
}
