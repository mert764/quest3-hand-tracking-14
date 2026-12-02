// chamber.js — NAVE: the 560-second EEG-derived recording as an open, walkable promenade.
//
// THE SPACE (details and maths: pavilion.js). Position along the route = time (0.45 m per second):
//   where you stand is when you are.
//
//   Fins (two luminous colonnades) .. height ← attention · set-back ← meditation · louver angle ← arousal
//   Data curtain (drifting strata) .. ripple + colour ← arousal · glow ← attention
//   Canopy slats overhead ........... only while attention is LOW (open sky when it is high)
//   Spires of light ................. one per attention peak (≥ 75)
//   Arches .......................... one per recorded minute
//   Floor ticks ..................... one per second (brightness ← attention)
//   Scent motes ..................... lemon · rose · orange · almond hues — symbolic, NOT data
//   invalid / poor signal ........... low pale outline fins, motionless curtain (no value is claimed)
//   Light orb ....................... replays the original recording in real time (1 s = 1 s)
//   Fog (the visitor's second) ...... distance ← attention · tint ← arousal
//   Polished black floor ............ everything is mirrored below y = 0 (cheap fake reflection; ?mirror=0 turns it off)

import * as THREE from 'three';
import { SIGNALS, sampleAt, formatTime } from './data.js';
import { buildPromenade, pointAt } from './spiral.js';
import { SHELL, tone } from './shell.js';
import { PAV, buildPavilion, spaceName } from './pavilion.js';

export const MAPPING = Object.freeze({ ds: 0.45, particles: PAV.motes });

const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const MIRROR = QS.get('mirror') !== '0';
const MIRROR_MUL = 0.5;
const ORDER = { mirror: 1, floor: 2, real: 3 };

const FOG_COLD = new THREE.Color('#070b1a');
const FOG_WARM = new THREE.Color('#240a22');

/** Uniforms shared by every custom material (time + distance fade, kept in sync with scene.fog). */
export const FX = { uTime: { value: 0 }, uFogNear: { value: 4 }, uFogFar: { value: 60 } };

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const FIN_VERT = /* glsl */ `
  attribute vec3 aCol;
  attribute vec3 aCol2;
  attribute vec2 aUV;
  attribute vec2 aMisc;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vCol;
  varying vec3 vCol2;
  varying vec2 vUV;
  varying vec2 vMisc;
  varying float vFade;
  varying vec3 vViewPos;
  void main() {
    vCol = aCol;
    vCol2 = aCol2;
    vUV = aUV;
    vMisc = aMisc;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    // fins stack up toward the vanishing point, so they also fall off exponentially with distance
    vFade = (1.0 - smoothstep(uFogNear, uFogFar, -mv.z)) * exp(-max(-mv.z - 6.0, 0.0) / 26.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FIN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uMul;
  varying vec3 vCol;
  varying vec3 vCol2;
  varying vec2 vUV;
  varying vec2 vMisc;
  varying float vFade;
  varying vec3 vViewPos;
  void main() {
    float t = vUV.y;
    float u = vUV.x;
    float edgeU = smoothstep(0.86, 1.0, max(u, 1.0 - u));
    float baseGlow = exp(-t * 4.5);
    float topBand = smoothstep(0.93, 1.0, t);
    float pulse = 0.5 + 0.5 * sin(t * 16.0 - uTime * 1.5 + vMisc.x * 6.2831);
    float a = 0.05 + 0.25 * baseGlow + 0.34 * topBand + 0.06 * pulse * (1.0 - topBand) + 0.11 * edgeU * (0.4 + 0.6 * (1.0 - t));
    vec3 c = mix(vCol, vCol2, smoothstep(0.0, 0.85, t)) * (1.0 + 0.45 * topBand);
    if (vMisc.y > 0.5) {
      a = 0.24 * (topBand + 0.8 * edgeU + 0.5 * exp(-t * 10.0));
      c = vec3(0.7, 0.7, 0.8);
    }
    // blades seen edge-on stack up deeply: fade them, so a row of fins does not blow out to white
    vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
    float facing = abs(dot(n, normalize(vViewPos)));
    a *= 0.22 + 0.78 * smoothstep(0.0, 0.55, facing);
    gl_FragColor = vec4(c, a * vFade * uMul);
    #include <colorspace_fragment>
  }
`;

const PT_VERT = /* glsl */ `
  attribute vec3 aPos;
  attribute vec4 aCol;
  attribute vec4 aDyn;
  attribute float aSz;
  uniform float uTime;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec4 vCol;
  varying vec2 vCorner;
  varying float vFade;
  void main() {
    float ph = aDyn.w;
    float w = sin(uTime * 0.9 + ph + aPos.y * 0.55);
    vec3 p = aPos;
    p.x += aDyn.x * aDyn.z * w;
    p.z += aDyn.y * aDyn.z * w;
    p.y += aDyn.z * 0.35 * cos(uTime * 0.7 + ph * 1.7);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vFade = 1.0 - smoothstep(uFogNear, uFogFar, -mv.z);
    float tw = 0.78 + 0.22 * sin(uTime * 1.3 + ph * 5.0);
    vCol = vec4(aCol.rgb, aCol.a * tw);
    vCorner = position.xy;
    mv.xy += position.xy * aSz;
    gl_Position = projectionMatrix * mv;
  }
`;

const PT_FRAG = /* glsl */ `
  uniform float uMul;
  varying vec4 vCol;
  varying vec2 vCorner;
  varying float vFade;
  void main() {
    float d = dot(vCorner, vCorner);
    if (d > 1.0) discard;
    float a = 1.0 - d;
    a *= a;
    gl_FragColor = vec4(vCol.rgb, vCol.a * a * vFade * uMul);
    #include <colorspace_fragment>
  }
`;

export const SHADERS = Object.freeze({ FIN_VERT, FIN_FRAG, PT_VERT, PT_FRAG });

const shaderUniforms = (mul) => ({ uTime: FX.uTime, uFogNear: FX.uFogNear, uFogFar: FX.uFogFar, uMul: { value: mul } });

const additive = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending };
const finMaterial = (mul) => new THREE.ShaderMaterial({ vertexShader: FIN_VERT, fragmentShader: FIN_FRAG, uniforms: shaderUniforms(mul), ...additive });
const pointMaterial = (mul) => new THREE.ShaderMaterial({ vertexShader: PT_VERT, fragmentShader: PT_FRAG, uniforms: shaderUniforms(mul), ...additive });
const flatMaterial = (mul) => new THREE.MeshBasicMaterial({ vertexColors: true, opacity: mul, ...additive });

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

function finGeometry(f) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(f.pos, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(f.col, 3));
  g.setAttribute('aCol2', new THREE.BufferAttribute(f.col2, 3));
  g.setAttribute('aUV', new THREE.BufferAttribute(f.uv, 2));
  g.setAttribute('aMisc', new THREE.BufferAttribute(f.misc, 2));
  g.setIndex(new THREE.BufferAttribute(f.idx, 1));
  return g;
}

function flatGeometry({ pos, col, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function instanceGeometry(inst) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(inst.pos, 3));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(inst.col, 4));
  g.setAttribute('aDyn', new THREE.InstancedBufferAttribute(inst.dyn, 4));
  g.setAttribute('aSz', new THREE.InstancedBufferAttribute(inst.sz, 1));
  g.instanceCount = inst.count;
  return g;
}

function softSprite(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

function labelTexture(text) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.shadowColor = 'rgba(255,120,200,0.9)';
  g.shadowBlur = 14;
  g.fillStyle = '#ffffff';
  g.font = '300 46px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------------ */
/* DataChamber                                                         */
/* ------------------------------------------------------------------ */

export class DataChamber {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'nave';
    this.series = null;
    this.path = null;
    this.spiral = null; // alias of `path` (main.js / older code call it `spiral`)
    this.pav = null;
    this._disposables = [];
    this._textures = [];
    this.beacon = null;
  }

  /** Real mesh (+ mirrored twin below the floor). */
  _layer(geometry, makeMaterial, name, { mirror = true } = {}) {
    const real = new THREE.Mesh(geometry, makeMaterial(1));
    real.name = name;
    real.frustumCulled = false;
    real.renderOrder = ORDER.real;
    this.root.add(real);
    this._disposables.push(real);
    if (MIRROR && mirror) {
      const twin = new THREE.Mesh(geometry, makeMaterial(MIRROR_MUL));
      twin.name = `${name}-reflection`;
      twin.frustumCulled = false;
      twin.scale.y = -1;
      twin.renderOrder = ORDER.mirror;
      this.root.add(twin);
      this._disposables.push(twin);
    }
    return real;
  }

  /** Turns the series into space (clears the previous one). Coordinates are real metres. */
  setSeries(series) {
    this.clear();
    this.series = series;
    const sp = (this.path = this.spiral = buildPromenade(series.n, { ds: MAPPING.ds }));
    const pav = (this.pav = buildPavilion(series, sp));
    const root = this.root;

    /* ---- polished black floor: dark veil over the reflections ---- */
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < sp.n; i++) { cx += sp.x[i]; cz += sp.z[i]; }
    cx /= sp.n;
    cz /= sp.n;
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(340, 72).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x04050c, transparent: true, opacity: MIRROR ? 0.6 : 1, depthWrite: false }),
    );
    floor.name = 'floor';
    floor.position.set(cx, 0, cz);
    floor.renderOrder = ORDER.floor;
    root.add(floor);
    this._disposables.push(floor);

    /* ---- architecture ---- */
    this._layer(finGeometry(pav.fins), finMaterial, 'fins');
    this._layer(instanceGeometry(pav.curtain), pointMaterial, 'curtain');
    this._layer(flatGeometry(pav.canopy), flatMaterial, 'canopy');
    this._layer(flatGeometry(pav.floor), flatMaterial, 'floor-ticks', { mirror: false });
    this._layer(flatGeometry(pav.arches), flatMaterial, 'arches');
    if (pav.plan.length) this._layer(flatGeometry(pav.spires), flatMaterial, 'spires');
    this._layer(instanceGeometry(pav.motes), pointMaterial, 'motes');

    /* ---- minute labels on the arches ---- */
    for (const lb of pav.arches.labels) {
      const tex = labelTexture(`${lb.minute}:00`);
      this._textures.push(tex);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      label.scale.set(2.1, 0.79, 1);
      label.position.set(lb.x, lb.y, lb.z);
      label.renderOrder = ORDER.real;
      root.add(label);
      this._disposables.push(label);
    }

    /* ---- light orb: the original recording replayed in real time ---- */
    const orbTex = softSprite(128);
    this._textures.push(orbTex);
    const orb = new THREE.Sprite(new THREE.SpriteMaterial({
      map: orbTex, color: 0xffd6ee, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    orb.scale.set(1.1, 1.1, 1);
    orb.renderOrder = ORDER.real;
    const shaftGeo = new THREE.CylinderGeometry(0.015, 0.015, 6, 8);
    shaftGeo.translate(0, 3, 0);
    const shaft = new THREE.Mesh(shaftGeo, new THREE.MeshBasicMaterial({
      color: 0xffb0dc, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    shaft.renderOrder = ORDER.real;
    this._disposables.push(orb, shaft);
    this.beacon = new THREE.Group();
    orb.position.y = 1.5;
    this.beacon.add(orb, shaft);
    root.add(this.beacon);
    this.setBeacon(0);
    return this;
  }

  setBeacon(idx) {
    if (!this.beacon || !this.path) return;
    const p = pointAt(this.path, idx);
    this.beacon.position.set(p.x, 0, p.z);
  }

  /** Every frame: advance the shared shader clock (motes drift, curtain ripples, fins pulse). */
  update(dt) {
    FX.uTime.value += Math.min(Math.max(dt, 0), 0.1);
  }

  /** Start pose: 3 m before the first arch, facing along the route. { x, z, yawDeg } (real metres). */
  startPose() {
    const p = pointAt(this.path, 0);
    const tx = this.path.tx[0];
    const tz = this.path.tz[0];
    return { x: p.x - tx * 3, z: p.z - tz * 3, yawDeg: (p.yaw * 180) / Math.PI };
  }

  pointAt(idx) {
    return pointAt(this.path, idx);
  }

  /** Name of the space at a (fractional) sample index. */
  spaceAt(idx) {
    return this.pav ? spaceName(this.pav.P, idx) : '–';
  }

  clear() {
    for (const o of this._disposables) {
      if (o.parent) o.parent.remove(o);
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    }
    this._disposables = [];
    for (const t of this._textures) t.dispose();
    this._textures = [];
    if (this.beacon && this.beacon.parent) this.beacon.parent.remove(this.beacon);
    this.beacon = null;
    this.pav = null;
  }

  dispose() {
    this.clear();
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}

/* ------------------------------------------------------------------ */
/* Atmosphere: fog from the data at the visitor's second               */
/* ------------------------------------------------------------------ */

export class Atmosphere {
  constructor(scene, hemi, sun) {
    this.scene = scene;
    this.cur = { att: 0.5, med: 0.5, aro: 0.5 };
    this.color = new THREE.Color().copy(FOG_COLD);
    scene.background = new THREE.Color().copy(FOG_COLD);
    scene.fog = new THREE.Fog(this.color.getHex(), 4, 60);
    // hands are lit (MeshStandard): constant, soft light in the dark
    hemi.intensity = 1.2;
    hemi.color.set(0xcdbdff);
    hemi.groundColor.set(0x2a1840);
    sun.intensity = 0.6;
    sun.color.set(0xffd8ee);
  }

  /** @param {object} series  @param {number} idx fractional index  @param {number} dt seconds  @param {boolean} snap jump at once */
  update(series, idx, dt, snap = false) {
    const k = snap ? 1 : 1 - Math.exp(-Math.max(0, dt) / 0.7);
    const t = {
      att: sampleAt(series, 'attention', idx),
      med: sampleAt(series, 'meditation', idx),
      aro: sampleAt(series, 'arousal', idx),
    };
    for (const key of ['att', 'med', 'aro']) this.cur[key] += (t[key] - this.cur[key]) * k;

    this.color.copy(FOG_COLD).lerp(FOG_WARM, tone(this.cur.aro));
    this.scene.background.copy(this.color);
    this.scene.fog.color.copy(this.color);
    this.scene.fog.near = 4;
    this.scene.fog.far = 38 + 80 * this.cur.att; // attention high → you see far
    FX.uFogNear.value = this.scene.fog.near;
    FX.uFogFar.value = this.scene.fog.far;
    return this.cur;
  }
}

export { SIGNALS, formatTime, SHELL };
