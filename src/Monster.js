/**
 * Monster - the caged "Human Deer" entity: animated model + hunting AI.
 *
 * States:  CAGED -> RELEASING -> HUNT <-> SEARCH <-> PROWL ,  HUNT -> CATCH (jumpscare)
 *  - CAGED     idles in the cage; bars rattle / lamp flickers more the closer a player is.
 *  - RELEASING a player came within `triggerRadius`: lamp alarm, door slams open, monster walks out, roars.
 *  - HUNT      runs at the NEAREST valid target (path-finds around buildings/trucks), fast-turns when out-flanked.
 *  - SEARCH    lost the target: walks to the last known position / noise, then scans with turn animations.
 *  - PROWL     wanders the yard around the cage listening for footsteps ('player-noise') and watching.
 *  - CATCH     lunges at the player: Jumpscare clip, camera locked on its face, then `onCaught`.
 *
 * Animation clips come from monster.glb: Idle, Walk, Run, TurnLeft90/Right90/Left180/Right180, Jumpscare.
 * Turn clips bake the root yaw about the model origin, so on finish the yaw is committed to `root.rotation.y`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GridNavigator } from './MonsterNavigator.js';

export const MS = Object.freeze({
  CAGED: 'caged', RELEASING: 'releasing', HUNT: 'hunt', SEARCH: 'search', PROWL: 'prowl', CATCH: 'catch',
});

const SCALE = 1.55;
export const MONSTER_CONFIG = {
  modelUrl: '/models/monster.glb',
  scale: SCALE,
  // ground speed (m/s) each baked clip is authored for, at scale 1 -> multiplied by SCALE
  walkClipSpeed: 1.14 * SCALE,
  runClipSpeed: 5.25 * SCALE,
  chaseSpeed: 6.2,           // player sprints at 5.5 m/s (only ~5 s of stamina) -> monster wins in the open
  searchSpeed: 2.0,
  prowlSpeed: 1.5,
  radius: 0.9,
  locked: true,              // true = monster stays in the cage forever (inspection mode); set false to enable the chase
  eye: { x: 0.0, y: 0.0, z: 0.0, spread: 0.085, radius: 0.012, glowSize: 0.17,
         lightIntensity: 3.2, lightDistance: 8, fillIntensity: 1.4 },   // glowing red eyes (head-bone space)
  triggerRadius: 10,         // player this close to the cage frees the monster
  catchDistance: 4.0,        // lunges when this close with a clear line
  jumpscareDistance: 3.65,   // monster origin this far from the camera at lunge start (clip ends with the face ~0.75 m away)
  sightRange: 32,
  sightHalfFov: THREE.MathUtils.degToRad(62),
  senseRadius: 3.5,          // always notices a player this close, even crouched / behind it
  aggroRange: 60,
  loseRange: 80,
  prowlRadius: 18,
  turnRateHunt: 4.6,
  turnRateCalm: 2.4,
  navCell: 1.25,
  probeBudget: 4,            // fresh nav-cell probes per frame
  groundTolerance: [-0.65, 0.55],
};

// ------------------------------------------------------------------ pure helpers (unit-tested)
export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
/** Shortest signed rotation from yaw `from` to yaw `to` (positive = turn LEFT). */
export function angleDiff(from, to) { return wrapAngle(to - from); }
/** Yaw that makes the model (which faces -Z) point along world XZ vector (dx, dz). */
export function yawToward(dx, dz) { return Math.atan2(-dx, -dz); }

/**
 * Pick which baked turn clip to play for a heading error (positive = target is to the LEFT).
 * Returns null when the error is small enough to just steer while walking.
 */
export function chooseTurn(err, threshold = 0.9) {
  const a = Math.abs(err);
  if (a < threshold) return null;
  const left = err > 0;
  if (a >= 2.35) return { name: left ? 'TurnLeft180' : 'TurnRight180', yaw: left ? Math.PI : -Math.PI };
  return { name: left ? 'TurnLeft90' : 'TurnRight90', yaw: left ? Math.PI / 2 : -Math.PI / 2 };
}

/** Nearest valid (outdoor, alive) target within maxRange of `from` ({x,z}). */
export function pickNearestTarget(targets, from, maxRange = Infinity) {
  let best = null; let bestD = maxRange;
  for (const t of targets) {
    if (!t || !t.isOutdoors || t.isDead || t.isHidden) continue;
    const d = Math.hypot(t.position.x - from.x, t.position.z - from.z);
    if (d <= bestD) { bestD = d; best = t; }
  }
  return best ? { target: best, distance: bestD } : null;
}

/**
 * How the monster reacts to a footstep noise event.
 * @returns {'ignore'|'investigate'|'hunt'}
 */
export function classifyNoise(noise, from, hearingScale = 1) {
  if (!noise || !(noise.radius > 0)) return 'ignore';
  const d = Math.hypot(noise.x - from.x, noise.z - from.z);
  const r = noise.radius * hearingScale;
  if (d > r) return 'ignore';
  return d <= r * 0.5 ? 'hunt' : 'investigate';
}

/** Sight check without raycasts: range + field-of-view. (Line of sight is added by the caller.) */
export function inVisionCone(from, yaw, to, range, halfFov) {
  const dx = to.x - from.x; const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d < 1e-3) return true;
  return Math.abs(angleDiff(yaw, yawToward(dx, dz))) <= halfFov;
}

export function clipTimeScale(speed, clipSpeed) { return Math.max(0.2, speed / clipSpeed); }

// ------------------------------------------------------------------ class
const _ray = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _head = new THREE.Vector3();

export class Monster {
  /**
   * @param {Object} o
   * @param {THREE.Scene} o.scene
   * @param {import('./MonsterCage.js').MonsterCage} o.cage
   * @param {{colliders: THREE.Object3D[]}} o.mapLoader
   * @param {import('./AudioManager.js').AudioManager} [o.audioManager]
   * @param {THREE.Camera} [o.camera]
   * @param {() => Array} o.getTargets  returns [{id, position:Vector3, isCrouched, isOutdoors, isDead, controller?}]
   */
  constructor({ scene, cage, mapLoader, audioManager = null, camera = null, getTargets, config = {} }) {
    this.cfg = { ...MONSTER_CONFIG, ...config };
    this.scene = scene; this.cage = cage; this.mapLoader = mapLoader; this.audio = audioManager; this.camera = camera;
    this.getTargets = getTargets || (() => []);
    this.baseY = cage.groundY;

    this.root = new THREE.Group();
    this.root.name = 'Monster';
    scene.add(this.root);

    this.state = MS.CAGED;
    this.stateTime = 0;
    this.time = 0;
    this.isLoaded = false;
    this.usingFallback = false;
    this.mixer = null;
    this.actions = {};
    this.current = null;
    this.turning = null;
    this.target = null;
    this.lastKnown = new THREE.Vector3();
    this.hasLastKnown = false;

    this.nav = new GridNavigator({
      cellSize: this.cfg.navCell,
      isCellWalkable: (ix, iz, cx, cz) => this._probeCell(cx, cz),
    });
    this.search = null;
    this.path = null;
    this.pathIdx = 0;
    this.pathGoal = new THREE.Vector3();
    this._repathTimer = 0;
    this._moveSpeed = 0;
    this._stuckTimer = 0;
    this._lastProgressPos = new THREE.Vector3();
    this._progressTimer = 0;
    this._sidestep = 0;
    this._sidestepDir = 1;

    this._senseTimer = 0;
    this._noiseQueue = null;
    this._growlTimer = 3;
    this._rattleTimer = 2;
    this._heartTimer = 0;
    this._prevClipTime = 0;
    this._releaseFlags = {};
    this._searchLook = null;
    this._prowlPause = 0;
    this._prowlGoal = null;

    this._catch = null;
    this.onJumpscareStart = null;  // (target) => void
    this.onCaught = null;          // (target) => void
    this.onStateChange = null;     // (newState, oldState) => void
    this.stats = { pathsFound: 0, pathsFailed: 0, stuckEvents: 0, turnsPlayed: 0 };

    this._onNoise = (e) => this._handleNoise(e.detail);
    if (typeof window !== 'undefined') window.addEventListener('player-noise', this._onNoise);

    this.placeInCage();
    this.loadPromise = this.load();
  }

  // ------------------------------------------------------------------ loading
  load() {
    return new Promise((resolve) => {
      new GLTFLoader().load(
        this.cfg.modelUrl,
        (gltf) => { this._onModel(gltf); resolve(true); },
        undefined,
        (err) => {
          console.warn('[Monster] monster.glb failed to load, using procedural stand-in.', err?.message || err);
          this._buildFallback();
          resolve(false);
        }
      );
    });
  }

  _onModel(gltf) {
    const model = gltf.scene;
    model.scale.setScalar(this.cfg.scale);
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;   // skinned mesh bounds don't follow the animation
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.model = model;
    this.root.add(model);
    this._buildEyes(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      const oneShot = /^(Turn|Jumpscare)/.test(clip.name);
      a.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
      a.clampWhenFinished = oneShot;
      this.actions[clip.name] = a;
    }
    this.mixer.addEventListener('finished', (e) => this._onClipFinished(e));
    this.isLoaded = true;
    this._hardPlay('Idle');
  }

  /**
   * Glowing red eyes + a red light on the skull + a faint fill light so the player can actually read the creature.
   * Positions are in the head bone's local space (measured from the skinned skull vertices: the skull runs along +X (snout tip at x=0.5),
   * local Y is left/right; eye sockets were located by raycasting the posed skull: x~0.08, y~+-0.05).
   */
  _buildEyes(model) {
    const head = model.getObjectByName('Bone_032');
    if (!head) return;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const cx = c.getContext('2d');
    const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,120,90,1)'); gr.addColorStop(0.12, 'rgba(255,30,15,0.85)');
    gr.addColorStop(0.5, 'rgba(255,0,0,0.25)'); gr.addColorStop(1, 'rgba(255,0,0,0)');
    cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(c);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3a22, toneMapped: false });
    this.eyes = { sprites: [], meshes: [], mats: [] };
    const e = this.cfg.eye;
    for (const side of [-1, 1]) {
      const pos = new THREE.Vector3(e.x, e.y + side * e.spread, e.z);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(e.radius, 10, 8), eyeMat);
      mesh.position.copy(pos);
      const sm = new THREE.SpriteMaterial({ map: glowTex, color: 0xff2a14, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const sp = new THREE.Sprite(sm);
      sp.position.copy(pos); sp.scale.setScalar(e.glowSize);
      head.add(mesh, sp);
      this.eyes.sprites.push(sp); this.eyes.meshes.push(mesh); this.eyes.mats.push(sm);
    }
    this.eyes.eyeMat = eyeMat;
    this.eyeLight = new THREE.PointLight(0xff1608, 0, e.lightDistance, 1.6);
    this.eyeLight.position.set(e.x + 0.12, e.y, e.z + 0.05);
    head.add(this.eyeLight);
    // faint cold fill from above/front so details (skull, antlers, hands) stay readable while it is caged
    this.fillLight = new THREE.PointLight(0xb7a8ff, 0, 9, 1.8);
    this.fillLight.position.set(0, 3.6, -1.4);
    this.root.add(this.fillLight);
    this._eyeLevel = 0.5;
  }

  _updateEyes(dt) {
    if (!this.eyes) return;
    const e = this.cfg.eye;
    let target = 0.5;
    switch (this.state) {
      case MS.CAGED: target = 0.55; break;
      case MS.RELEASING: target = 0.9; break;
      case MS.HUNT: target = 1.0; break;
      case MS.SEARCH: case MS.PROWL: target = 0.7; break;
      case MS.CATCH: target = 1.5; break;
    }
    this._eyeLevel = THREE.MathUtils.damp(this._eyeLevel, target, 6, dt);
    const t = this.time;
    // slow breathing pulse + rare fast flicker/blink (hunting: pulses with an angry heartbeat rhythm)
    const rate = this.state === MS.HUNT || this.state === MS.CATCH ? 7.0 : 1.6;
    let k = 0.85 + 0.15 * Math.sin(t * rate);
    const blink = Math.sin(t * 0.9 + 1.3) * Math.sin(t * 2.31);
    if (blink > 0.93) k *= 0.15;                       // brief blink-out
    const lvl = this._eyeLevel * k;
    this.eyeLight.intensity = e.lightIntensity * lvl;
    this.eyes.eyeMat.color.setRGB(1.0, 0.16 + 0.1 * lvl, 0.08).multiplyScalar(0.6 + 1.1 * lvl);
    for (const m of this.eyes.mats) m.opacity = Math.min(1, 0.35 + 0.65 * lvl);
    for (const sp of this.eyes.sprites) sp.scale.setScalar(e.glowSize * (0.8 + 0.5 * lvl));
    this.fillLight.intensity = this.state === MS.CAGED ? e.fillIntensity : 0;
  }

  /** Procedural stand-in so the AI still works (and is visible) if the GLB is missing. */
  _buildFallback() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8), mat);
    body.rotation.x = Math.PI / 2; body.position.set(0, 1.0, -0.2);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), mat);
    head.position.set(0, 1.25, -0.9);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2200 });
    for (const sx of [-0.08, 0.08]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), eyeMat);
      e.position.set(sx, 1.3, -1.08); g.add(e);
    }
    g.add(body, head);
    g.scale.setScalar(this.cfg.scale);
    this.model = g; this.root.add(g);
    this.usingFallback = true;
    this.isLoaded = true;
  }

  // ------------------------------------------------------------------ animation helpers
  _clipDuration(name) { return this.actions[name]?.getClip().duration ?? 1; }

  /** Instantly play `name` at full weight, cancelling everything else (no cross-fade). */
  _hardPlay(name, timeScale = 1) {
    if (!this.mixer) return;
    this.mixer.stopAllAction();
    const a = this.actions[name];
    if (!a) return;
    a.reset(); a.setEffectiveTimeScale(timeScale); a.setEffectiveWeight(1); a.play();
    this.current = a;
    this._prevClipTime = 0;
  }

  /** Cross-fade into a looping locomotion clip (ignored while a turn / one-shot is playing). */
  _setLoco(name, timeScale = 1, fade = 0.25) {
    if (!this.mixer || this.turning || this.state === MS.CATCH) return;
    const a = this.actions[name];
    if (!a) return;
    if (this.current === a) { a.setEffectiveTimeScale(timeScale); return; }
    a.reset(); a.setEffectiveTimeScale(timeScale); a.setEffectiveWeight(1); a.play();
    if (this.current) this.current.crossFadeTo(a, fade, false);
    this.current = a;
    this._prevClipTime = 0;
  }

  _startTurn(choice, timeScale = 1) {
    const a = this.actions[choice.name];
    if (!a || this.turning) return false;
    a.reset(); a.setEffectiveTimeScale(timeScale); a.setEffectiveWeight(1); a.play();
    if (this.current && this.current !== a) this.current.crossFadeTo(a, 0.12, false);
    this.current = a;
    this.turning = { name: choice.name, yaw: choice.yaw };
    this._moveSpeed = 0;
    this.stats.turnsPlayed++;
    return true;
  }

  _onClipFinished(e) {
    const name = e.action.getClip().name;
    if (this.turning && name === this.turning.name) {
      // Commit the baked yaw and snap to a neutral Idle pose with NO cross-fade (a fade would blend the
      // baked root rotation back out and visibly spin the model).
      this.root.rotation.y = wrapAngle(this.root.rotation.y + this.turning.yaw);
      this.turning = null;
      this._hardPlay('Idle');
    } else if (name === 'Jumpscare' && this._catch) {
      this._catch.clipDone = true;
    }
  }

  // ------------------------------------------------------------------ geometry queries (raycasts)
  get colliders() { return this.mapLoader?.colliders || []; }

  /** Highest walkable ground at (x,z) at or below refY+2. Returns y or null. */
  _groundAt(x, z, refY) {
    _o.set(x, refY + 2.0, z);
    _ray.set(_o, _down); _ray.near = 0; _ray.far = 4.5;
    const hits = _ray.intersectObjects(this.colliders, true);
    for (const h of hits) {
      if (!h.face) continue;
      _n.copy(h.face.normal).transformDirection(h.object.matrixWorld);
      if (_n.y > 0.5) return h.point.y;
    }
    return null;
  }

  /** True if a wall/obstacle lies within `len` from (x, y, z) along unit dir (dx,dz). */
  _wallAhead(x, y, z, dx, dz, len) {
    _o.set(x, y, z); _d.set(dx, 0, dz);
    _ray.set(_o, _d); _ray.near = 0; _ray.far = len;
    const hits = _ray.intersectObjects(this.colliders, true);
    for (const h of hits) {
      if (!h.face) continue;
      _n.copy(h.face.normal).transformDirection(h.object.matrixWorld);
      if (Math.abs(_n.y) < 0.6 && h.distance < len) return true;
    }
    return false;
  }

  /** Nav-cell probe: yard-level ground present and no wall within body radius on 4 axes. */
  _probeCell(cx, cz) {
    const gy = this._groundAt(cx, cz, this.baseY);
    const [lo, hi] = this.cfg.groundTolerance;
    if (gy === null || gy < this.baseY + lo || gy > this.baseY + hi) return false;
    const r = this.cfg.radius + 0.1;
    const y = gy + 0.9;
    return !(this._wallAhead(cx, y, cz, 1, 0, r) || this._wallAhead(cx, y, cz, -1, 0, r)
      || this._wallAhead(cx, y, cz, 0, 1, r) || this._wallAhead(cx, y, cz, 0, -1, r));
  }

  /** Line of sight between two points at body height (walls only). */
  _lineOfSight(ax, az, bx, bz, h = 1.3) {
    const dx = bx - ax; const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.01) return true;
    return !this._wallAhead(ax, this.root.position.y + h, az, dx / dist, dz / dist, dist - 0.2);
  }

  /** Wide LOS: centre + two shoulder-offset rays, so a pillar edge doesn't fool us. */
  _wideLineOfSight(bx, bz) {
    const p = this.root.position;
    const dx = bx - p.x; const dz = bz - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const px = -dz / d * this.cfg.radius; const pz = dx / d * this.cfg.radius;
    return this._lineOfSight(p.x, p.z, bx, bz)
      && this._lineOfSight(p.x + px, p.z + pz, bx, bz)
      && this._lineOfSight(p.x - px, p.z - pz, bx, bz);
  }

  // ------------------------------------------------------------------ public control
  placeInCage() {
    const p = this.cage.monsterRestPos;
    this.root.position.copy(p);
    this.root.rotation.set(0, wrapAngle(this.cage.yaw + Math.PI), 0);
    this.root.updateMatrixWorld(true);
  }

  /** Back to the locked cage, door shut, idle. */
  reset() {
    this._previewing = null;
    this.turning = null;
    this._catch = null;
    this.target = null;
    this.path = null; this.search = null; this.hasLastKnown = false;
    this._searchLook = null; this._prowlGoal = null;
    this._releaseFlags = {};
    this.cage.reset();
    this.placeInCage();
    this._setState(MS.CAGED);
    this._hardPlay('Idle');
  }

  /** Debug / scripted trigger. */
  forceRelease() { if (this.state === MS.CAGED && !this.cfg.locked) this._beginRelease(); }

  /** Inspection mode: cycle through every animation inside the cage (loops). Returns the clip name. */
  previewNext() {
    if (this.state !== MS.CAGED || !this.mixer) return null;
    const names = Object.keys(this.actions);
    this._previewIdx = ((this._previewIdx ?? -1) + 1) % names.length;
    const name = names[this._previewIdx];
    this._hardPlay(name, 1);
    this.actions[name].setLoop(THREE.LoopRepeat, Infinity);
    this.actions[name].clampWhenFinished = false;
    this._previewing = name;
    return name;
  }

  get position() { return this.root.position; }
  get yaw() { return this.root.rotation.y; }
  /** Heading of the model as a world XZ unit vector. */
  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  _setState(s) {
    if (s === this.state) return;
    const old = this.state;
    this.state = s;
    this.stateTime = 0;
    this._releaseFlags = {};
    if (this.onStateChange) this.onStateChange(s, old);
  }

  // ------------------------------------------------------------------ perception
  _handleNoise(n) {
    if (!n || this.state === MS.CAGED || this.state === MS.RELEASING || this.state === MS.CATCH) return;
    const verdict = classifyNoise(n, this.root.position, 1.0);
    if (verdict === 'ignore') return;
    if (this.state === MS.HUNT) {
      if (this.target) { this.lastKnown.set(n.x, n.y ?? this.baseY, n.z); this.hasLastKnown = true; }
      return;
    }
    this.lastKnown.set(n.x, n.y ?? this.baseY, n.z);
    this.hasLastKnown = true;
    if (verdict === 'hunt') this._noiseQueue = { hunt: true };
    else this._noiseQueue = { hunt: false };
  }

  _sense(dt) {
    this._senseTimer -= dt;
    if (this._senseTimer > 0) return;
    this._senseTimer = 0.2;
    const targets = this.getTargets();
    const me = this.root.position;

    // proximity / sight
    for (const t of targets) {
      if (!t.isOutdoors || t.isDead || t.isHidden) continue;
      const d = Math.hypot(t.position.x - me.x, t.position.z - me.z);
      if (d <= this.cfg.senseRadius) { this._noticed(t, 'proximity'); return; }
      const range = this.cfg.sightRange * (t.isCrouched ? 0.55 : 1.0);
      if (inVisionCone(me, this.yaw, t.position, range, this.cfg.sightHalfFov) && this._wideLineOfSight(t.position.x, t.position.z)) {
        this._noticed(t, 'sight'); return;
      }
    }
    // hearing (queued by the noise event)
    if (this._noiseQueue) {
      const q = this._noiseQueue; this._noiseQueue = null;
      if (q.hunt) {
        const near = pickNearestTarget(targets, me, this.cfg.aggroRange);
        if (near) { this._noticed(near.target, 'sound'); return; }
      }
      this._beginSearch(this.lastKnown, 'noise');
    }
  }

  _noticed(target, why) {
    this.target = target;
    this.lastKnown.copy(target.position); this.hasLastKnown = true;
    if (this.state !== MS.HUNT) {
      this._setState(MS.HUNT);
      this._repathTimer = 0;
      this._searchLook = null;
      if (this.audio && this.camera) {
        this.audio.playMonsterRoar?.(this.audio._monsterVol(this.root.position.distanceTo(this.camera.position), 90));
      }
    }
  }

  // ------------------------------------------------------------------ state machine
  update(dt, time) {
    this.time = time ?? (this.time + dt);
    this.stateTime += dt;
    if (!this.isLoaded) return;
    if (this.mixer) this.mixer.update(dt);

    switch (this.state) {
      case MS.CAGED: this._updateCaged(dt); break;
      case MS.RELEASING: this._updateReleasing(dt); break;
      case MS.HUNT: this._updateHunt(dt); break;
      case MS.SEARCH: this._updateSearch(dt); break;
      case MS.PROWL: this._updateProwl(dt); break;
      case MS.CATCH: this._updateCatch(dt); break;
    }

    if (this.state !== MS.CAGED && this.state !== MS.CATCH) this._snapToGround(dt);
    if (this.state === MS.CAGED || this.state === MS.RELEASING) this._snapToGround(dt);
    this._footsteps();
    this._ambient(dt);
    this._updateEyes(dt);
    this.root.updateMatrixWorld(true);
  }

  // ---- CAGED
  _nearestTargetInfo() {
    return pickNearestTarget(this.getTargets(), this.cage.layout.center, Infinity);
  }

  _updateCaged(dt) {
    if (this.cfg.locked) {            // inspection mode: calm, silent, never released
      this.cage.update(dt, this.time, 0);
      if (!this._previewing) this._setLoco('Idle', 1);
      return;
    }
    const near = this._nearestTargetInfo();
    const d = near ? near.distance : 999;
    const agitation = THREE.MathUtils.clamp(1 - (d - this.cfg.triggerRadius) / 26, 0, 1);
    this.cage.update(dt, this.time, agitation);
    this._setLoco('Idle', 1);

    // restless rattling + growls that get more frequent as the player approaches
    if (agitation > 0.05) {
      this._rattleTimer -= dt * (0.4 + agitation * 2.2);
      if (this._rattleTimer <= 0) {
        this._rattleTimer = 2.5 + Math.random() * 3.5;
        this.cage.kick();
        this.audio?.playCageRattle?.(this._vol(60) * (0.4 + agitation * 0.6));
        if (Math.random() < 0.6) this.audio?.playMonsterGrowl?.(this._vol(45) * (0.4 + agitation * 0.5), agitation);
      }
    }
    if (near && near.distance <= this.cfg.triggerRadius) this._beginRelease();
  }

  _beginRelease() {
    this.target = this._nearestTargetInfo()?.target || null;
    this._setState(MS.RELEASING);
    this.cage.lampMode = 'alarm';
    this.audio?.playCageClang?.(this._vol(70));
  }

  _updateReleasing(dt) {
    const t = this.stateTime;
    this.cage.update(dt, this.time, 1);
    const f = this._releaseFlags;
    if (t < 0.9) {
      if (!f.snarl && t > 0.35) { f.snarl = true; this.audio?.playMonsterGrowl?.(this._vol(70), 1); }
      this._setLoco('Idle', 1);
      return;
    }
    if (!f.open) {
      f.open = true;
      this.cage.open();
      this.audio?.playCageClang?.(this._vol(90));
      this.audio?.playCageRattle?.(this._vol(60));
    }
    if (t < 1.25) return;
    if (!f.roar) {
      f.roar = true;
      this.audio?.playMonsterRoar?.(this._vol(90));
    }
    // scripted walk out through the door (cage colliders can't be pathed through)
    const ex = this.cage.exitPoint;
    const p = this.root.position;
    const dx = ex.x - p.x; const dz = ex.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.7 || t > 6) {
      this.cage.lampMode = 'idle';
      const near = this._nearestTargetInfo();
      if (near) this._noticed(near.target, 'release'); else this._setState(MS.PROWL);
      return;
    }
    const speed = 2.3;
    this._setLoco('Walk', clipTimeScale(speed, this.cfg.walkClipSpeed));
    const want = yawToward(dx, dz);
    this.root.rotation.y = wrapAngle(this.root.rotation.y + THREE.MathUtils.clamp(angleDiff(this.yaw, want), -3 * dt, 3 * dt));
    const fw = this.forward;
    p.x += fw.x * speed * dt; p.z += fw.z * speed * dt;
  }

  // ---- HUNT
  _updateHunt(dt) {
    const me = this.root.position;
    // choose the NEAREST valid target (re-evaluated continuously so it switches if another is closer)
    const near = pickNearestTarget(this.getTargets(), me, this.cfg.loseRange);
    if (!near || near.distance > this.cfg.aggroRange * 1.4) {
      this.target = null;
      this._beginSearch(this.hasLastKnown ? this.lastKnown : me, 'lost');
      return;
    }
    this.target = near.target;
    const tp = this.target.position;
    const dist = near.distance;
    this.lastKnown.copy(tp); this.hasLastKnown = true;

    // catch
    if (!this.turning && dist <= this.cfg.catchDistance && (dist < 2.0 || this._wideLineOfSight(tp.x, tp.z))) {
      this._beginCatch(this.target);
      return;
    }

    this._moveToward(dt, tp, this.cfg.chaseSpeed, 'Run', { fastTurn: true, chase: true });
  }

  // ---- SEARCH
  _beginSearch(point, why) {
    if (this.state !== MS.SEARCH) this._setState(MS.SEARCH);
    this.stateTime = 0;
    this._searchGoal = new THREE.Vector3(point.x, this.baseY, point.z);
    this._searchLook = null;
    this.path = null; this.search = null; this._repathTimer = 0;
    if (why === 'lost' && this.audio) this.audio.playMonsterGrowl?.(this._vol(60), 0.8);
  }

  _updateSearch(dt) {
    this._sense(dt);
    if (this.state !== MS.SEARCH) return;
    // new noise pulls the search point
    if (this._noiseQueue === null && this.hasLastKnown && !this._searchLook) {
      // keep current goal
    }
    const me = this.root.position;
    const g = this._searchGoal;
    const dist = Math.hypot(g.x - me.x, g.z - me.z);

    if (!this._searchLook) {
      if (dist <= 1.6) {
        // arrived: scan with turn animations (left, right-180, left) with idle beats between
        this._searchLook = { step: 0, wait: 0.8 };
        this._setLoco('Idle', 1);
        this.audio?.playMonsterGrowl?.(this._vol(50), 0.4);
      } else {
        this._moveToward(dt, g, this.cfg.searchSpeed, 'Walk', { fastTurn: false, chase: false });
      }
      return;
    }
    const L = this._searchLook;
    this._setLoco('Idle', 1);
    if (this.turning) return;
    L.wait -= dt;
    if (L.wait > 0) return;
    const seq = [
      { name: 'TurnLeft90', yaw: Math.PI / 2 },
      { name: 'TurnRight180', yaw: -Math.PI },
      { name: 'TurnLeft90', yaw: Math.PI / 2 },
    ];
    if (L.step >= seq.length) {
      this._searchLook = null;
      this._startProwl();
      return;
    }
    this._startTurn(seq[L.step], 1.0);
    L.step++; L.wait = 1.2 + Math.random() * 1.2;
  }

  // ---- PROWL
  _startProwl() {
    this._setState(MS.PROWL);
    this._prowlGoal = null;
    this._prowlPause = 1.5 + Math.random() * 2;
    this.path = null; this.search = null;
  }

  _updateProwl(dt) {
    this._sense(dt);
    if (this.state !== MS.PROWL) return;
    const me = this.root.position;
    if (!this._prowlGoal) {
      this._setLoco('Idle', 1);
      this._prowlPause -= dt;
      if (this._prowlPause > 0) return;
      const c = this.cage.layout.center;
      const ang = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * (this.cfg.prowlRadius - 6);
      this._prowlGoal = new THREE.Vector3(c.x + Math.cos(ang) * r, this.baseY, c.z + Math.sin(ang) * r);
      this.path = null; this.search = null; this._repathTimer = 0;
    }
    const g = this._prowlGoal;
    if (Math.hypot(g.x - me.x, g.z - me.z) <= 1.6 || this.stateTime > 40 && false) {
      this._prowlGoal = null; this._prowlPause = 2 + Math.random() * 3;
      return;
    }
    this._moveToward(dt, g, this.cfg.prowlSpeed, 'Walk', { fastTurn: false, chase: false });
    // give up on unreachable goals
    this._prowlTimeout = (this._prowlTimeout || 0) + dt;
    if (this._prowlTimeout > 25) { this._prowlTimeout = 0; this._prowlGoal = null; this._prowlPause = 1; }
  }

  // ------------------------------------------------------------------ locomotion core
  /**
   * Steer + move toward a world point using LOS-direct steering or A* waypoints.
   */
  _moveToward(dt, goal, speed, clip, { fastTurn, chase }) {
    const me = this.root.position;
    const gx = goal.x; const gz = goal.z;

    // ---- decide steering point: direct if clear, otherwise follow nav path
    this._repathTimer -= dt;
    const direct = this._wideLosCached(dt, gx, gz);
    let sx = gx; let sz = gz;
    if (!direct) {
      this._advancePathSearch(gx, gz);
      if (this.path && this.pathIdx < this.path.length) {
        let wp = this.path[this.pathIdx];
        while (this.pathIdx < this.path.length - 1 && Math.hypot(wp.x - me.x, wp.z - me.z) < 1.0) {
          this.pathIdx++; wp = this.path[this.pathIdx];
        }
        sx = wp.x; sz = wp.z;
      }
    } else {
      this.path = null;
    }

    // ---- heading error + turn clips
    let want = yawToward(sx - me.x, sz - me.z);
    if (this._sidestep > 0) { this._sidestep -= dt; want = wrapAngle(this.yaw + this._sidestepDir * 1.2); }
    const err = angleDiff(this.yaw, want);

    if (!this.turning) {
      const farEnough = Math.hypot(gx - me.x, gz - me.z) > (chase ? 6 : 1.5);
      const choice = farEnough ? chooseTurn(err, fastTurn ? 1.9 : 0.9) : null;
      if (choice) {
        this._startTurn(choice, fastTurn ? 2.1 : 1.0);
        return;
      }
    } else {
      return; // turning clip is in control (in-place)
    }

    // smooth steering
    const rate = (fastTurn ? this.cfg.turnRateHunt : this.cfg.turnRateCalm) * dt;
    this.root.rotation.y = wrapAngle(this.yaw + THREE.MathUtils.clamp(err, -rate, rate));
    const align = Math.max(0.25, Math.cos(Math.min(Math.abs(angleDiff(this.yaw, want)), 1.4)));
    const v = speed * align;
    this._setLoco(clip, clipTimeScale(v, clip === 'Run' ? this.cfg.runClipSpeed : this.cfg.walkClipSpeed), chase ? 0.18 : 0.3);
    this._moveSpeed = v;

    // ---- integrate with wall sliding
    const fw = this.forward;
    const step = v * dt;
    if (!this._tryStep(fw.x * step, fw.z * step)) {
      if (!this._tryStep(fw.x * step, 0) && !this._tryStep(0, fw.z * step)) {
        this._moveSpeed = 0;
      }
    }
    this._trackProgress(dt, speed);
  }

  _tryStep(dx, dz) {
    if (dx === 0 && dz === 0) return true;
    const me = this.root.position;
    const len = Math.hypot(dx, dz);
    const ux = dx / len; const uz = dz / len;
    const y = me.y + 0.9;
    const reach = this.cfg.radius + len;
    // forward + two angled feelers
    const c = Math.cos(0.7); const s = Math.sin(0.7);
    if (this._wallAhead(me.x, y, me.z, ux, uz, reach)) return false;
    if (this._wallAhead(me.x, y, me.z, ux * c - uz * s, ux * s + uz * c, reach * 0.9)) return false;
    if (this._wallAhead(me.x, y, me.z, ux * c + uz * s, -ux * s + uz * c, reach * 0.9)) return false;
    me.x += dx; me.z += dz;
    return true;
  }

  _wideLosCached(dt, gx, gz) {
    this._losTimer = (this._losTimer ?? 0) - dt;
    if (this._losTimer <= 0 || this._losGoalX === undefined || Math.hypot(gx - this._losGoalX, gz - this._losGoalZ) > 2) {
      this._losTimer = 0.2;
      this._losGoalX = gx; this._losGoalZ = gz;
      this._losResult = this._wideLineOfSight(gx, gz);
    }
    return this._losResult;
  }

  _advancePathSearch(gx, gz) {
    const me = this.root.position;
    const goalMoved = this.pathGoal.distanceTo(_head.set(gx, 0, gz).setY(this.pathGoal.y)) > 3.0;
    if (!this.search && (this._repathTimer <= 0 || goalMoved || !this.path)) {
      this._repathTimer = 0.8;
      this.pathGoal.set(gx, 0, gz);
      this.search = this.nav.startSearch(me.x, me.z, gx, gz);
    }
    if (this.search) {
      const st = this.search.step(this.cfg.probeBudget);
      if (st === 'found') {
        this.path = this.search.path; this.pathIdx = 0; this.search = null;
        this.stats.pathsFound++;
      } else if (st === 'failed') {
        this.search = null; this.path = null;
        this.stats.pathsFailed++;
        this._repathTimer = 1.5;
      }
    }
  }

  /** Detect being wedged against geometry: little progress while we want to move. */
  _trackProgress(dt, wantSpeed) {
    this._progressTimer += dt;
    if (this._progressTimer < 0.7) return;
    const moved = this.root.position.distanceTo(this._lastProgressPos);
    const expected = wantSpeed * this._progressTimer;
    this._lastProgressPos.copy(this.root.position);
    this._progressTimer = 0;
    if (moved < expected * 0.15 && !this.turning) {
      this.stats.stuckEvents++;
      this._sidestep = 0.55;
      this._sidestepDir = Math.random() < 0.5 ? -1 : 1;
      this.search = null; this.path = null; this._repathTimer = 0;
      // the cell we are stuck in is evidently not walkable: teach the nav grid
      const [ix, iz] = this.nav.toCell(this.root.position.x + this.forward.x * 1.2, this.root.position.z + this.forward.z * 1.2);
      this.nav.setCell(ix, iz, false);
    }
  }

  _snapToGround(dt) {
    const p = this.root.position;
    if (this._groundTimer === undefined) this._groundTimer = 0;
    this._groundTimer -= dt;
    if (this._groundTimer > 0 && this._groundY !== undefined) {
      p.y = THREE.MathUtils.damp(p.y, this._groundY, 14, dt);
      return;
    }
    this._groundTimer = 0.05;
    const gy = this._groundAt(p.x, p.z, Math.max(p.y, this.baseY));
    if (gy !== null && gy > this.baseY - 1.5 && gy < this.baseY + 1.0) this._groundY = gy;
    if (this._groundY !== undefined) p.y = THREE.MathUtils.damp(p.y, this._groundY, 14, dt);
  }

  // ------------------------------------------------------------------ CATCH / jumpscare
  _beginCatch(target) {
    this._setState(MS.CATCH);
    this.target = target;
    const me = this.root.position;
    const eye = (target.eyePosition || this._camEye(target));
    // place the monster exactly jumpscareDistance from the player, facing them
    const dx = me.x - target.position.x; const dz = me.z - target.position.z;
    const d = Math.hypot(dx, dz) || 1;
    me.x = target.position.x + (dx / d) * this.cfg.jumpscareDistance;
    me.z = target.position.z + (dz / d) * this.cfg.jumpscareDistance;
    this.root.rotation.y = yawToward(-dx / d, -dz / d);
    this.turning = null;
    this.path = null; this.search = null;

    target.controller?.freeze?.();
    this._catch = {
      t: 0, clipDone: false, finished: false,
      camBase: this.camera ? this.camera.position.clone() : eye.clone(),
    };
    this.cage.lampMode = 'alarm';
    if (this.actions.Jumpscare) {
      this.mixer.stopAllAction();
      const a = this.actions.Jumpscare;
      a.reset(); a.setEffectiveTimeScale(1); a.setEffectiveWeight(1); a.play();
      this.current = a;
    } else {
      this._catch.clipDone = true; // fallback model: no clip, just hold
    }
    this.audio?.playJumpscareStinger?.();
    this.audio?.playMonsterRoar?.(1);
    if (this.onJumpscareStart) this.onJumpscareStart(target);
  }

  _camEye(target) { return _head.copy(target.position).setY(target.position.y + 1.7); }

  _updateCatch(dt) {
    const c = this._catch;
    if (!c) return;
    c.t += dt;
    // lock the camera on the monster's face, with growing shake
    const head = this.model?.getObjectByName?.('Bone_032');
    if (head && this.target?.controller) {
      head.getWorldPosition(_head);
      this.target.controller.lookAt(_head, Math.min(1, dt * 14));
    } else if (this.target?.controller) {
      this.target.controller.lookAt(_head.copy(this.root.position).setY(this.root.position.y + 2.2), Math.min(1, dt * 14));
    }
    if (this.camera) {
      const amp = 0.012 + Math.min(c.t, 1.5) * 0.03;
      this.camera.position.set(
        c.camBase.x + (Math.random() - 0.5) * amp,
        c.camBase.y + (Math.random() - 0.5) * amp,
        c.camBase.z + (Math.random() - 0.5) * amp
      );
    }
    if (!c.finished && c.clipDone && c.t > 1.0) {
      c.finished = true;
      if (this.onCaught) this.onCaught(this.target);
    }
  }

  // ------------------------------------------------------------------ audio helpers
  _vol(maxDist = 60) {
    if (!this.audio || !this.camera) return 0;
    return this.audio._monsterVol(this.root.position.distanceTo(this.camera.position), maxDist);
  }

  _footsteps() {
    const a = this.current;
    if (!a || !this.audio) return;
    const name = a.getClip().name;
    const table = name === 'Run' ? [[0.0, 1.0], [0.45, 0.9]] : name === 'Walk' ? [[0.0, 0.55], [0.25, 0.4], [0.5, 0.55], [0.75, 0.4]] : null;
    if (!table || a.getEffectiveWeight() < 0.4) { this._prevClipTime = a.time; return; }
    const dur = a.getClip().duration;
    const prev = this._prevClipTime / dur; const cur = (a.time % dur) / dur;
    for (const [ph, w] of table) {
      const crossed = prev <= cur ? (prev < ph && cur >= ph) : (ph > prev || ph <= cur);
      if (crossed) this.audio.playMonsterStep?.(this._vol(45), w);
    }
    this._prevClipTime = a.time % dur;
  }

  _ambient(dt) {
    if (!this.audio || !this.camera) return;
    const dist = this.root.position.distanceTo(this.camera.position);
    if (this.state === MS.HUNT) {
      this._growlTimer -= dt;
      if (this._growlTimer <= 0) {
        this._growlTimer = 3 + Math.random() * 2.5;
        this.audio.playMonsterGrowl?.(this._vol(50), 0.9);
      }
      if (dist < 30) {
        const closeness = 1 - dist / 30;
        this._heartTimer -= dt;
        if (this._heartTimer <= 0) {
          this._heartTimer = 0.95 - closeness * 0.55;
          this.audio.playHeartbeat?.(0.35 + closeness * 0.65);
        }
      }
    } else if (this.state === MS.PROWL || this.state === MS.SEARCH) {
      this._growlTimer -= dt;
      if (this._growlTimer <= 0) {
        this._growlTimer = 6 + Math.random() * 6;
        this.audio.playMonsterGrowl?.(this._vol(35), 0.3);
      }
    }
  }

  getDebugInfo() {
    return {
      state: this.state, pos: this.root.position.toArray().map((v) => +v.toFixed(2)), yaw: +this.yaw.toFixed(2),
      clip: this.current?.getClip().name, turning: this.turning?.name || null,
      pathLen: this.path?.length || 0, searching: !!this.search, navProbes: this.nav.probeCount,
      target: this.target?.id ?? null, ...this.stats,
    };
  }

  dispose() {
    if (typeof window !== 'undefined') window.removeEventListener('player-noise', this._onNoise);
    this.scene.remove(this.root);
  }
}
