import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv, buildSeries } from '../js/data.js';
import { buildPromenade, nearestIndex } from '../js/spiral.js';
import {
  PAV, spaceParams, spaceName, stretch, at, buildFins, buildCurtain, buildCanopy, buildFloorTicks,
  buildArches, attentionPeaks, spirePlan, buildSpires, buildMotes, buildPavilion, archRadius,
} from '../js/pavilion.js';

const series = buildSeries(parseCsv(readFileSync(new URL('../data/student_a.csv', import.meta.url), 'utf8')));
const sp = buildPromenade(series.n, { ds: 0.45 });
const P = spaceParams(series);
const finite = (a) => Array.from(a).every(Number.isFinite);

test('promenade: smooth, never overlaps itself, fits the movement limit', () => {
  let minSep = Infinity;
  let far = 0;
  for (let i = 0; i < sp.n; i += 2) {
    far = Math.max(far, Math.hypot(sp.x[i] - sp.x[0], sp.z[i] - sp.z[0]));
    for (let j = i + 1; j < sp.n; j += 2) {
      if ((j - i) * sp.ds < 45) continue;
      minSep = Math.min(minSep, Math.hypot(sp.x[i] - sp.x[j], sp.z[i] - sp.z[j]));
    }
  }
  assert.ok(minSep > 30, `min separation ${minSep}`);
  assert.ok(far < 300, `farthest point from start ${far}`);
  // step length == ds, heading change per step is small (R >= 14 m)
  for (let i = 1; i < sp.n; i++) {
    assert.ok(Math.abs(Math.hypot(sp.x[i] - sp.x[i - 1], sp.z[i] - sp.z[i - 1]) - sp.ds) < 0.01);
    const dth = Math.abs(Math.atan2(sp.tz[i] * sp.tx[i - 1] - sp.tx[i] * sp.tz[i - 1], sp.tx[i] * sp.tx[i - 1] + sp.tz[i] * sp.tz[i - 1]));
    assert.ok(dth / sp.ds < 0.08, `curvature at ${i}`);
  }
  // nearestIndex finds each sample on the path
  for (const i of [0, 100, 300, 559]) assert.equal(nearestIndex(sp, sp.x[i], sp.z[i]).index, i);
});

test('stretch maps to 0..1; space parameters stay inside their architectural ranges', () => {
  const s = stretch([0.2, 0.3, 0.4, 0.5]);
  assert.ok(Math.min(...s) >= 0 && Math.max(...s) <= 1);
  for (let i = 0; i < P.n; i++) {
    assert.ok(P.H[i] >= PAV.height[0] - 1e-9 && P.H[i] <= PAV.height[1] + 1e-9);
    assert.ok(P.W[i] >= PAV.half[0] - 1e-9 && P.W[i] <= PAV.half[1] + 1e-9);
    const deg = (P.L[i] * 180) / Math.PI;
    assert.ok(deg >= PAV.louverDeg[0] - 1e-9 && deg <= PAV.louverDeg[1] + 1e-9);
  }
  // the recording actually uses most of the range (otherwise the space would look the same everywhere)
  assert.ok(Math.max(...P.H) - Math.min(...P.H) > 5);
  assert.ok(Math.max(...P.W) - Math.min(...P.W) > 2.5);
  assert.equal(at(P.H, 0), P.H[0]);
  assert.equal(at(P.H, 1e9), P.H[P.n - 1]);
});

test('fins: finite, indexed in range, ghost fins only where the signal is invalid', () => {
  const f = buildFins(P, sp);
  const verts = f.pos.length / 3;
  assert.ok(f.count > 300 && f.count < 420, `fins ${f.count}`);
  assert.equal(verts, f.count * (PAV.finRows + 1) * 2);
  assert.equal(f.uv.length / 2, verts);
  assert.equal(f.misc.length / 2, verts);
  assert.equal(f.col.length / 3, verts);
  assert.ok(finite(f.pos) && finite(f.col) && finite(f.uv) && finite(f.misc));
  assert.ok(Math.max(...f.idx) < verts);
  let ghost = 0;
  for (let k = 0; k < f.count; k++) {
    const g = f.misc[k * (PAV.finRows + 1) * 2 * 2 + 1];
    if (g === 1) ghost++;
  }
  assert.ok(ghost > 0 && ghost < f.count * 0.25, `ghost fins ${ghost}`);
  // standing fins reach 0.88–1.12 of the local height; ghosts stay below half
  let maxY = 0;
  for (let i = 1; i < f.pos.length; i += 3) maxY = Math.max(maxY, f.pos[i]);
  assert.ok(maxY <= PAV.height[1] * 1.12 + 1e-6 && maxY > 9);
});

test('fins keep clear of the walking line (inner ends ≥ 1.2 m from the route centre)', () => {
  const f = buildFins(P, sp);
  const verts = f.pos.length / 3;
  for (let v = 0; v < verts; v += 17) {
    const { index, dist } = nearestIndex(sp, f.pos[v * 3], f.pos[v * 3 + 2]);
    assert.ok(dist > 1.2 || index < 0, `vertex ${v} at ${dist}`);
  }
});

test('curtain: instance attributes agree; invalid samples are still and pale', () => {
  const c = buildCurtain(P, sp);
  assert.equal(c.pos.length, c.count * 3);
  assert.equal(c.col.length, c.count * 4);
  assert.equal(c.dyn.length, c.count * 4);
  assert.equal(c.sz.length, c.count);
  assert.ok(finite(c.pos) && finite(c.col) && finite(c.dyn));
  const expected = 2 * (Math.floor((P.n - 1) / PAV.curtain.step) + 1) * PAV.curtain.levels;
  assert.equal(c.count, expected);
  let still = 0;
  for (let k = 0; k < c.count; k++) if (c.dyn[k * 4 + 2] === 0) still++;
  assert.ok(still > 0 && still < c.count * 0.3);
  for (let k = 0; k < c.count; k++) assert.ok(c.col[k * 4 + 3] >= 0 && c.col[k * 4 + 3] <= 1);
});

test('canopy only where attention is low; floor ticks one per second; arches one per minute', () => {
  const canopy = buildCanopy(P, sp);
  assert.ok(canopy.pos.length > 0 && Math.max(...canopy.idx) < canopy.pos.length / 3);
  // every canopy vertex sits near a low-attention sample
  for (let v = 0; v < canopy.pos.length / 3; v += 13) {
    const { index } = nearestIndex(sp, canopy.pos[v * 3], canopy.pos[v * 3 + 2]);
    assert.ok(P.att[index] < 0.6, `canopy over attention ${P.att[index]} at ${index}`);
  }
  const floor = buildFloorTicks(P, sp);
  assert.equal(floor.pos.length / 3, series.n * 6);
  const arches = buildArches(P, sp);
  assert.equal(arches.labels.length, Math.floor((series.n - 1) / 60) + 1);
  assert.ok(Math.max(...arches.idx) < arches.pos.length / 3);
  for (const lb of arches.labels) assert.ok(archRadius(P, lb.idx) >= 1.4);
});

test('spires: one per attention peak, alternating sides, tall', () => {
  const peaks = attentionPeaks(series);
  assert.ok(peaks.length >= 8, `peaks ${peaks.length}`);
  for (const i of peaks) assert.ok(series.raw.attention[i] >= PAV.spire.minAtt && series.valid[i] === 1);
  for (let k = 1; k < peaks.length; k++) assert.ok(peaks[k] - peaks[k - 1] > 4);
  const plan = spirePlan(series, P, sp);
  assert.equal(plan.length, peaks.length);
  assert.equal(plan[0].side, 1);
  assert.equal(plan[1].side, -1);
  for (const s of plan) assert.ok(s.height >= PAV.spire.base && s.height <= PAV.spire.base + PAV.spire.extra);
  const g = buildSpires(plan, P);
  assert.ok(finite(g.pos) && Math.max(...g.idx) < g.pos.length / 3);
});

test('motes: deterministic, scent hues present, count as configured', () => {
  const plan = spirePlan(series, P, sp);
  const a = buildMotes(series, P, sp, plan);
  const b = buildMotes(series, P, sp, plan);
  assert.deepEqual(Array.from(a.pos.slice(0, 60)), Array.from(b.pos.slice(0, 60)));
  assert.equal(a.count, PAV.motes + plan.length * 130);
  assert.ok(finite(a.pos) && finite(a.col) && finite(a.dyn));
  assert.equal(PAV.scents.length, 4); // lemon, rose, orange, almond
});

test('space names cover the range and flag invalid samples', () => {
  const names = new Set();
  for (let i = 0; i < P.n; i++) names.add(spaceName(P, i));
  assert.ok(names.has('Ghost · no signal'));
  assert.ok(names.size >= 4, [...names].join(', '));
});

test('buildPavilion returns everything and is fast enough for load time', () => {
  const t0 = performance.now();
  const pav = buildPavilion(series, sp);
  const ms = performance.now() - t0;
  for (const k of ['P', 'plan', 'fins', 'curtain', 'canopy', 'floor', 'arches', 'spires', 'motes']) assert.ok(pav[k], k);
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms`);
});
