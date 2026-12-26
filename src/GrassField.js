import * as THREE from 'three';

/**
 * Instanced grass for the green exterior ground.
 *
 * - Scatters tufts over the up-facing triangles of the map's grass mesh (area weighted, seeded -> identical every load).
 * - Keeps clear of buildings, props and the sand/gravel/concrete paths (rasterised exclusion grid).
 * - Dead / dry / green patches from low-frequency noise so it reads as neglected ground, not a lawn.
 * - Night-desaturated palette; blades dark at the root (ambient occlusion) and lighter at the tip.
 * - GPU wind sway, blades bend away from the player when walked through, distance fade (no popping).
 * - 16 m cells: frustum culled and distance culled; a dense near layer, a sparse tall far layer and some tall dead weeds.
 */

export const GRASS_CONFIG = {
  cell: 16,
  seed: 1337,
  nearDensity: 4.6,        // tufts per m^2 (halved on low-end devices)
  farDensity: 0.5,
  weedDensity: 0.10,
  nearFade: [20, 33],      // metres: start shrinking / fully gone
  midDensity: 1.4,
  midFade: [34, 60],
  midFadeIn: [18, 30],
  farFadeIn: [40, 56],
  farFade: [60, 95],
  weedFade: [30, 55],
  rasterRes: 0.5,
  blockMargin: 0.35,
  bounds: { minX: -82, maxX: 80, minZ: -132, maxZ: 130 },
};

/**
 * Low-end / thermally limited devices (phones, tablets, <=4 cores, <=4 GB): no wind sway, half density, no mid layer.
 * `?quality=high|low` and `?sway=on|off` override the detection. `env` is injectable for tests.
 */
export function isLowEndDevice(env = {}) {
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : {});
  const search = env.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const q = new URLSearchParams(search).get('quality');
  if (q === 'high') return false;
  if (q === 'low') return true;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(nav.userAgent || '');
  const cores = nav.hardwareConcurrency, mem = nav.deviceMemory;
  const weak = (typeof cores === 'number' && cores <= 4) || (typeof mem === 'number' && mem <= 4);
  return !!(env.mobile || mobileUA || weak);
}
export function wantsSway(lowEnd, search = (typeof window !== 'undefined' ? window.location.search : '')) {
  const q = new URLSearchParams(search).get('sway');
  if (q === 'on') return true;
  if (q === 'off') return false;
  return !lowEnd;
}

export function makeRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
const sstep = (t) => t * t * (3 - 2 * t);
export function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  const u = sstep(xf), v = sstep(zf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** 0..1 patchiness: big dead patches + medium variation. */
export function deadness(x, z) {
  const n = valueNoise(x * 0.045, z * 0.045) * 0.65 + valueNoise(x * 0.17 + 40, z * 0.17 - 12) * 0.35;
  return Math.max(0, Math.min(1, (n - 0.46) * 2.4));
}

/** Exclusion grid in world XZ. */
export class ExclusionGrid {
  constructor(bounds, res) {
    this.b = bounds; this.res = res;
    this.w = Math.ceil((bounds.maxX - bounds.minX) / res); this.h = Math.ceil((bounds.maxZ - bounds.minZ) / res);
    this.cells = new Uint8Array(this.w * this.h);
  }
  _ix(x) { return Math.floor((x - this.b.minX) / this.res); }
  _iz(z) { return Math.floor((z - this.b.minZ) / this.res); }
  blockRect(x0, z0, x1, z1, margin = 0) {
    const ix0 = Math.max(0, this._ix(x0 - margin)), ix1 = Math.min(this.w - 1, this._ix(x1 + margin));
    const iz0 = Math.max(0, this._iz(z0 - margin)), iz1 = Math.min(this.h - 1, this._iz(z1 + margin));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) this.cells[iz * this.w + ix] = 1;
  }
  blockTriangle(ax, az, bx, bz, cx, cz, margin = 0) {
    const minX = Math.min(ax, bx, cx) - margin, maxX = Math.max(ax, bx, cx) + margin, minZ = Math.min(az, bz, cz) - margin, maxZ = Math.max(az, bz, cz) + margin;
    const ix0 = Math.max(0, this._ix(minX)), ix1 = Math.min(this.w - 1, this._ix(maxX)), iz0 = Math.max(0, this._iz(minZ)), iz1 = Math.min(this.h - 1, this._iz(maxZ));
    const sgn = (px, pz, x1, z1, x2, z2) => (px - x2) * (z1 - z2) - (x1 - x2) * (pz - z2);
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const px = this.b.minX + (ix + 0.5) * this.res, pz = this.b.minZ + (iz + 0.5) * this.res;
      const d1 = sgn(px, pz, ax, az, bx, bz), d2 = sgn(px, pz, bx, bz, cx, cz), d3 = sgn(px, pz, cx, cz, ax, az);
      const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
      let inside = !(neg && pos);
      if (!inside && margin > 0) {                       // within `margin` of an edge also counts
        const near = (x1, z1, x2, z2) => { const dx = x2 - x1, dz = z2 - z1; const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz)) <= margin; };
        inside = near(ax, az, bx, bz) || near(bx, bz, cx, cz) || near(cx, cz, ax, az);
      }
      if (inside) this.cells[iz * this.w + ix] = 1;
    }
  }
  isBlocked(x, z) {
    const ix = this._ix(x), iz = this._iz(z);
    if (ix < 0 || iz < 0 || ix >= this.w || iz >= this.h) return true;
    return this.cells[iz * this.w + ix] === 1;
  }
}

/** One tuft: `blades` tapered, leaning, curved blades. Attribute aH = height fraction 0..1 (wind / colour). */
export function makeTuftGeometry({ blades = 7, height = 0.45, width = 0.028, radius = 0.1, lean = 0.22, seed = 7 } = {}) {
  const rng = makeRng(seed); const pos = [], hh = [], ph = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius, bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const la = a + (rng() - 0.5) * 1.6, L = lean * (0.35 + rng() * 0.9), H = height * (0.55 + rng() * 0.7), W = width * (0.7 + rng() * 0.7);
    const yaw = rng() * Math.PI, cx = Math.cos(yaw), sz = Math.sin(yaw), phase = rng() * 6.283;
    const levels = [0, 0.38, 0.72, 1.0]; const base = pos.length / 3;
    levels.forEach((t, i) => {
      const w = W * (1 - t * t * 0.92) * (i === levels.length - 1 ? 0 : 1);       // tapers to a point
      const bend = t * t * L;
      const cxp = bx + Math.cos(la) * bend, czp = bz + Math.sin(la) * bend, y = t * H * (1 - t * 0.08);
      pos.push(cxp - cx * w, y, czp - sz * w, cxp + cx * w, y, czp + sz * w); hh.push(t, t); ph.push(phase, phase);
    });
    for (let i = 0; i < levels.length - 1; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
  g.setIndex(idx);
  return g;
}

/** A tall dead stalk with a seed head — sparse "weed" layer. */
export function makeWeedGeometry(seed = 11) {
  const rng = makeRng(seed); const pos = [], hh = [], ph = [], idx = [];
  const stalks = 3;
  for (let s = 0; s < stalks; s++) {
    const a = rng() * 6.283, off = 0.06 * rng(), bx = Math.cos(a) * off, bz = Math.sin(a) * off, H = 0.85 + rng() * 0.55, lean = 0.12 + rng() * 0.22, la = rng() * 6.283, phase = rng() * 6.283, W = 0.012;
    const levels = [0, 0.3, 0.6, 0.85, 1.0]; const base = pos.length / 3;
    levels.forEach((t, i) => {
      const w = i === levels.length - 1 ? 0.0 : W * (1 - t * 0.5) + (t > 0.78 ? 0.012 : 0);   // thicker seed head near the top
      const bend = t * t * lean;
      pos.push(bx + Math.cos(la) * bend - w, t * H, bz + Math.sin(la) * bend, bx + Math.cos(la) * bend + w, t * H, bz + Math.sin(la) * bend);
      hh.push(t, t); ph.push(phase, phase);
    });
    for (let i = 0; i < levels.length - 1; i++) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
  g.setIndex(idx);
  return g;
}

function makeMaterial(uniforms, fade, { weed = false, fadeIn = null } = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uPlayer = uniforms.uPlayer;
    sh.uniforms.uFade = { value: new THREE.Vector2(fade[0], fade[1]) };
    sh.uniforms.uFadeIn = { value: new THREE.Vector2(fadeIn ? fadeIn[0] : 0, fadeIn ? fadeIn[1] : 0) };
    sh.uniforms.uSway = uniforms.uSway;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 iOffset; attribute vec4 iData; attribute float aH; attribute float aPhase;
        uniform float uTime; uniform vec3 uPlayer; uniform vec2 uFade; uniform vec2 uFadeIn; uniform float uSway;
        varying float vH; varying float vDead; varying float vTint;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
        float cy = cos(iData.x), sy = sin(iData.x);
        vec3 p = position; p.xz = vec2(cy * p.x - sy * p.z, sy * p.x + cy * p.z);
        vec3 wp = iOffset;
        float dist = length(wp.xz - uPlayer.xz);
        float sc = iData.y * (1.0 - smoothstep(uFade.x, uFade.y, dist));
        if (uFadeIn.y > 0.0) sc *= smoothstep(uFadeIn.x, uFadeIn.y, dist);
        p *= sc;
        float h2 = aH * aH;
        float gust = sin(uTime * 0.45 + wp.x * 0.05 + wp.z * 0.04) * 0.5 + 0.5;
        float sway = sin(uTime * 1.5 + wp.x * 0.35 + wp.z * 0.27 + aPhase) * 0.6 + sin(uTime * 3.1 + wp.x * 0.8 + aPhase * 2.0) * 0.2;
        p.x += uSway * sway * h2 * (0.05 + 0.09 * gust) * sc;
        p.z += uSway * cos(uTime * 1.2 + wp.z * 0.3 + aPhase) * h2 * 0.05 * sc;
        vec2 away = wp.xz - uPlayer.xz; float d = length(away);
        float push = smoothstep(1.5, 0.0, d);
        p.xz += (away / max(d, 0.001)) * push * h2 * 0.6 * sc;
        p.y -= push * h2 * 0.28 * sc;
        vec3 transformed = p + wp;
        vH = aH; vDead = iData.w; vTint = iData.z;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n varying float vH; varying float vDead; varying float vTint;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dA = clamp(vDead * 2.0, 0.0, 1.0), dB = clamp(vDead * 2.0 - 1.0, 0.0, 1.0);
        vec3 gBase = mix(mix(vec3(0.040, 0.085, 0.028), vec3(0.12, 0.095, 0.045), dA), vec3(0.085, 0.060, 0.036), dB);
        vec3 gTip  = mix(mix(vec3(0.19, 0.31, 0.105), vec3(0.50, 0.43, 0.21), dA), vec3(${weed ? '0.30, 0.22, 0.12' : '0.33, 0.24, 0.13'}), dB);
        diffuseColor.rgb = mix(gBase, gTip, smoothstep(0.0, 1.0, vH)) * (0.80 + 0.40 * vTint);`);
  };
  mat.customProgramCacheKey = () => (weed ? 'grass-weed' : 'grass-tuft') + (fadeIn ? '-in' : '');
  return mat;
}

/**
 * Builds the exclusion grid from the map's real geometry (not bounding boxes):
 *  - walkable paving (sand / gravel / concrete / road ...) : its up-facing triangles are rasterised, so paths and
 *    sandy areas stay bare — only the green ground gets grass
 *  - everything else near ground level (trunks, bushes, walls, machines, fences): every triangle that touches the
 *    0..1.3 m band above the ground is projected onto the grid; high canopies / roofs do not block the grass below.
 */
export function buildExclusionGrid(colliders, cfg = GRASS_CONFIG) {
  const grid = new ExclusionGrid(cfg.bounds, cfg.rasterRes);
  const box = new THREE.Box3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const GROUND = 6.36;
  for (const m of colliders) {
    if (!m.isMesh || !m.geometry) continue;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const name = `${mats.map((x) => x && x.name).join(' ')} ${m.name}`.toLowerCase();
    if (/grass|herbe|pelouse|earth|dirt|soil|terre/.test(name)) continue;
    m.updateWorldMatrix(true, false); box.setFromObject(m);
    if (!isFinite(box.min.x) || box.max.x < cfg.bounds.minX || box.min.x > cfg.bounds.maxX || box.max.z < cfg.bounds.minZ || box.min.z > cfg.bounds.maxZ) continue;
    if (box.max.y < GROUND - 0.6 || box.min.y > GROUND + 1.3) continue;
    const isPaving = /sand|sable|gravel|gravier|concrete|beton|asphalt|road|path|pave|tile/.test(name);
    const pos = m.geometry.attributes.position, idx = m.geometry.index; const n = (idx ? idx.count : pos.count) / 3;
    for (let i = 0; i < n; i++) {
      const a = idx ? idx.getX(i * 3) : i * 3, b = idx ? idx.getX(i * 3 + 1) : i * 3 + 1, c = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
      A.fromBufferAttribute(pos, a).applyMatrix4(m.matrixWorld); B.fromBufferAttribute(pos, b).applyMatrix4(m.matrixWorld); C.fromBufferAttribute(pos, c).applyMatrix4(m.matrixWorld);
      const minY = Math.min(A.y, B.y, C.y), maxY = Math.max(A.y, B.y, C.y);
      if (maxY < GROUND - 0.05 || minY > GROUND + 1.3) continue;
      if (isPaving) {
        e1.subVectors(B, A); e2.subVectors(C, A); e1.cross(e2);
        if (e1.y / (e1.length() || 1) < 0.5 || minY > GROUND + 0.9) continue;       // only the walkable top surface
        grid.blockTriangle(A.x, A.z, B.x, B.z, C.x, C.z, 0.3);
      } else if (maxY > GROUND + 0.06) {                                           // sticks up out of the ground
        grid.blockTriangle(A.x, A.z, B.x, B.z, C.x, C.z, cfg.blockMargin);
      }
    }
  }
  return grid;
}

export class GrassField {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Object3D[]} colliders   map colliders (the grass mesh is found by material name)
   * @param {{mobile?: boolean, cfg?: object}} [opts]
   */
  constructor(scene, colliders, opts = {}) {
    this.scene = scene; this.cfg = { ...GRASS_CONFIG, ...(opts.cfg || {}) };
    this.lowEnd = opts.lowEnd ?? isLowEndDevice({ mobile: opts.mobile });
    this.sway = opts.sway ?? wantsSway(this.lowEnd);
    this.uniforms = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3(1e4, 0, 1e4) }, uSway: { value: this.sway ? 1 : 0 } };
    this.group = new THREE.Group(); this.group.name = 'GrassField';
    this.cells = [];
    this.stats = { tufts: 0, mid: 0, far: 0, weeds: 0, cells: 0, lowEnd: this.lowEnd, sway: this.sway };
    this._build(colliders);
    scene.add(this.group);
  }

  _grassTriangles(colliders) {
    const tris = []; const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (const m of colliders) {
      if (!m.isMesh || !m.geometry) continue;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (!/grass|herbe|pelouse/i.test(mats.map((x) => x && x.name).join(' '))) continue;
      m.updateWorldMatrix(true, false);
      const pos = m.geometry.attributes.position, idx = m.geometry.index; const cnt = (idx ? idx.count : pos.count) / 3;
      for (let i = 0; i < cnt; i++) {
        const a = idx ? idx.getX(i * 3) : i * 3, b = idx ? idx.getX(i * 3 + 1) : i * 3 + 1, c = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
        A.fromBufferAttribute(pos, a).applyMatrix4(m.matrixWorld); B.fromBufferAttribute(pos, b).applyMatrix4(m.matrixWorld); C.fromBufferAttribute(pos, c).applyMatrix4(m.matrixWorld);
        n.subVectors(B, A); e2.subVectors(C, A); n.cross(e2); const area = n.length() / 2;
        if (area < 1e-4 || n.y / (2 * area) < 0.8 || A.y < 5.5) continue;
        tris.push([A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z, area]);
      }
    }
    return tris;
  }

  _build(colliders) {
    const cfg = this.cfg; const rng = makeRng(cfg.seed);
    const tris = this._grassTriangles(colliders);
    if (!tris.length) { console.warn('[grass] no grass triangles found'); return; }
    const grid = buildExclusionGrid(colliders, cfg);
    const mob = this.lowEnd ? 0.5 : 1;
    const layers = [
      { key: 'near', density: cfg.nearDensity * mob, fade: cfg.nearFade, geo: makeTuftGeometry({ blades: 7, height: 0.40, radius: 0.1, lean: 0.2, seed: 7 }), scale: [0.75, 1.3], weed: false },
      ...(this.lowEnd ? [] : [{ key: 'mid', density: cfg.midDensity, fade: cfg.midFade, fadeIn: cfg.midFadeIn, geo: makeTuftGeometry({ blades: 5, height: 0.52, width: 0.04, radius: 0.14, lean: 0.26, seed: 14 }), scale: [0.8, 1.3], weed: false }]),
      { key: 'far', density: cfg.farDensity * mob, fade: cfg.farFade, fadeIn: cfg.farFadeIn, geo: makeTuftGeometry({ blades: 9, height: 0.85, width: 0.05, radius: 0.22, lean: 0.4, seed: 21 }), scale: [0.8, 1.35], weed: false },
      { key: 'weed', density: cfg.weedDensity * mob, fade: cfg.weedFade, geo: makeWeedGeometry(), scale: [0.8, 1.3], weed: true },
    ];
    for (const L of layers) {
      const buckets = new Map();
      for (const t of tris) {
        let nExp = t[9] * L.density, n = Math.floor(nExp); if (rng() < nExp - n) n++;
        for (let i = 0; i < n; i++) {
          let u = rng(), v = rng(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
          const w = 1 - u - v;
          const x = t[0] * w + t[3] * u + t[6] * v, y = t[1] * w + t[4] * u + t[7] * v, z = t[2] * w + t[5] * u + t[8] * v;
          if (grid.isBlocked(x, z)) continue;
          const dead = deadness(x, z);
          if (L.weed && dead < 0.35 + rng() * 0.4) continue;            // dead weeds only grow in the dead patches
          const dd = Math.max(0, Math.min(1, dead * 0.85 + (rng() - 0.5) * 0.35));
          const key = `${Math.floor(x / cfg.cell)}_${Math.floor(z / cfg.cell)}`;
          let b = buckets.get(key); if (!b) { b = []; buckets.set(key, b); }
          b.push(x, y - 0.02, z, rng() * Math.PI * 2, L.scale[0] + rng() * (L.scale[1] - L.scale[0]) * (1 - dd * 0.25), rng(), dd);
        }
      }
      const mat = makeMaterial(this.uniforms, L.fade, { weed: L.weed, fadeIn: L.fadeIn });
      for (const [key, arr] of buckets) {
        const count = arr.length / 7; const off = new Float32Array(count * 3), data = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) { off[i * 3] = arr[i * 7]; off[i * 3 + 1] = arr[i * 7 + 1]; off[i * 3 + 2] = arr[i * 7 + 2]; data[i * 4] = arr[i * 7 + 3]; data[i * 4 + 1] = arr[i * 7 + 4]; data[i * 4 + 2] = arr[i * 7 + 5]; data[i * 4 + 3] = arr[i * 7 + 6]; }
        const g = new THREE.InstancedBufferGeometry(); g.index = L.geo.index;
        for (const name of ['position', 'aH', 'aPhase']) g.setAttribute(name, L.geo.getAttribute(name));
        g.setAttribute('iOffset', new THREE.InstancedBufferAttribute(off, 3)); g.setAttribute('iData', new THREE.InstancedBufferAttribute(data, 4));
        g.instanceCount = count;
        const [cx, cz] = key.split('_').map(Number); const mx = (cx + 0.5) * cfg.cell, mz = (cz + 0.5) * cfg.cell;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(mx, 6.8, mz), cfg.cell * 0.75 + 2);
        const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = true; mesh.castShadow = false; mesh.receiveShadow = false; mesh.matrixAutoUpdate = false;
        mesh.name = `Grass_${L.key}_${key}`;
        this.group.add(mesh);
        this.cells.push({ mesh, cx: mx, cz: mz, reach: L.fade[1] + cfg.cell * 0.75 });
        this.stats[L.key === 'near' ? 'tufts' : L.key === 'weed' ? 'weeds' : L.key] += count;
      }
    }
    this.stats.cells = this.cells.length;
  }

  update(time, playerPos) {
    if (this.sway) this.uniforms.uTime.value = time;
    if (playerPos) this.uniforms.uPlayer.value.set(playerPos.x, playerPos.y, playerPos.z);
    const px = playerPos ? playerPos.x : 0, pz = playerPos ? playerPos.z : 0;
    for (const c of this.cells) c.mesh.visible = Math.hypot(c.cx - px, c.cz - pz) < c.reach;
  }

  setVisible(v) { this.group.visible = v; }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}
