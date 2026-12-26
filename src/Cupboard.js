import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Hiding cupboards. Placed only inside the rooms (see CUPBOARD_SPOTS); the player presses E next to one to climb in,
 * peeks out through the gap between the two doors, and presses E again to climb out.
 */
export const CUPBOARD_CONFIG = {
  url: '/models/cupboard.glb',
  height: 2.4,            // metres: clearly taller than the player (eye height ~1.7 m)
  hideRange: 1.9,         // how close to the front the player must be to use it (m)
  frontReach: 1.05,       // exit spot distance in front of the door plane (m)
  openAngle: 1.85,        // doors fully open (rad)
  crackAngle: 0.20,       // doors while hiding: a thin slit in the middle to peek through (rad)
  yawRange: 0.85,         // how far the head may turn left/right while hiding (rad)
  pitchMin: -0.50,
  pitchMax: 0.55,
  eyeForward: 0.08,       // eye position inside, measured from the cupboard centre towards the door (m)
  wallGap: 0.02,          // gap between the cupboard back and the wall (m)
};

/**
 * Cupboard spots per room: [wallX, floorY, wallZ, facingX, facingZ].
 * The first two coordinates are the point on the WALL surface the back of the cupboard touches; facing is the
 * unit direction the doors point (into the room). The cupboard centre is derived from the real model depth.
 * Placement follows how a person would furnish the room: flush against flat wall runs, in tidy pairs / bank
 * rows or tucked near corners, never in the middle of the floor. Wall runs were found by a mesh-raycast scan
 * (flat to 2.5 m, 1.5 m clear in front, level floor) and every spot was checked in screenshots.
 */
export const CUPBOARD_SPOTS = {
  sector5: [[391.0, 30, 394.4, 1, 0], [391.0, 30, 396.1, 1, 0], [407.6, 30, 412.0, 0, -1]],
  turbine: [[690.4, 30, 423.7, 0, -1], [692.1, 30, 423.7, 0, -1], [713.7, 30, 385.0, -1, 0]],
  room4: [[832.6, 30, 400.4, 1, 0], [847.0, 30, 390.95, 0, 1], [848.7, 30, 390.95, 0, 1]],
  room2: [[998.6, 30, 390.95, 0, 1], [1000.3, 30, 390.95, 0, 1], [1017.4, 30, 400.0, -1, 0]],
  reactor: [],   // filled below (dome ring wall + corridor wall)
};
// Reactor: two round domes (centre/radius from a circle fit of the wall) + the straight corridor between them.
const DOMES = { top: { c: [550.0, 383.15], r: 9.82 }, bot: { c: [549.86, 416.86], r: 9.82 } };
const ringSpot = (dome, deg) => {
  const a = (deg * Math.PI) / 180, dx = Math.cos(a), dz = Math.sin(a);
  return [+(dome.c[0] + dx * dome.r).toFixed(3), 30, +(dome.c[1] + dz * dome.r).toFixed(3), +(-dx).toFixed(5), +(-dz).toFixed(5)];
};
CUPBOARD_SPOTS.reactor = [ringSpot(DOMES.top, 252), ringSpot(DOMES.top, 288), ringSpot(DOMES.bot, 99), [547.3, 30, 396.2, 1, 0]];

/** Yaw (rotation.y) that turns local +Z (the door side) towards world direction (fx, fz). */
export function yawToFacing(fx, fz) { return Math.atan2(fx, fz); }

/** Camera yaw (PlayerController convention: yaw = atan2(-dx, -dz)) for looking along (fx, fz). */
export function lookYawForDirection(fx, fz) { return Math.atan2(-fx, -fz); }

/**
 * Pure layout maths for one cupboard (testable without a GL context).
 * @returns {{front:{x:number,z:number}, inside:{x:number,z:number}, exit:{x:number,z:number}, lookYaw:number, yaw:number}}
 */
export function computeCupboardLayout(spot, depth = 0.85, cfg = CUPBOARD_CONFIG) {
  const [x, , z, fx, fz] = spot;
  const half = depth / 2;
  return {
    yaw: yawToFacing(fx, fz),
    lookYaw: lookYawForDirection(fx, fz),
    front: { x: x + fx * (half + 0.55), z: z + fz * (half + 0.55) },          // spot where the player stands to use it
    approach: { x: x + fx * (half + 0.8), z: z + fz * (half + 0.8) },         // where the hide animation starts the reach
    threshold: { x: x + fx * (half * 0.55), z: z + fz * (half * 0.55) },      // just inside the doorway
    inYaw: Math.atan2(fx, fz),                                                  // yaw while looking INTO the cupboard
    inside: { x: x + fx * cfg.eyeForward, z: z + fz * cfg.eyeForward },
    exit: { x: x + fx * (half + cfg.frontReach), z: z + fz * (half + cfg.frontReach) },
  };
}

/** Is a point close enough, and in front of the door side, to use the cupboard? */
export function isInUseRange(spot, px, pz, depth = 0.85, cfg = CUPBOARD_CONFIG) {
  const [x, , z, fx, fz] = spot;
  const dx = px - x, dz = pz - z;
  const along = dx * fx + dz * fz;                 // distance in front of the cupboard centre
  const lateral = Math.abs(dx * -fz + dz * fx);    // sideways offset
  return along > depth / 2 - 0.05 && along < depth / 2 + cfg.hideRange && lateral < 1.0;
}

let _templatePromise = null;
/** Loads cupboard.glb once, normalised: height 2 m, floor at y=0, centred, doors facing +Z, hinged door pivots. */
export function loadCupboardTemplate(cfg = CUPBOARD_CONFIG) {
  if (_templatePromise) return _templatePromise;
  _templatePromise = new GLTFLoader().loadAsync(cfg.url).then((gltf) => {
    const src = gltf.scene;
    const wrap = new THREE.Group();           // rotates the model's +X (door side) onto +Z
    wrap.rotation.y = -Math.PI / 2;
    wrap.add(src);
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(wrap);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = cfg.height / size.y;
    const tpl = new THREE.Group();
    tpl.add(wrap);
    wrap.scale.setScalar(s);
    wrap.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    tpl.updateMatrixWorld(true);
    const finalBox = new THREE.Box3().setFromObject(tpl);
    const dims = finalBox.getSize(new THREE.Vector3());

    // Hinged doors: reparent each door node under a pivot placed at its hinge, rotating about the vertical axis.
    const doors = [];
    for (const name of ['Cube104_6', 'Cube098_11']) {
      const node = src.getObjectByName(name);
      if (!node) continue;
      const hingeWorld = new THREE.Vector3();
      node.getWorldPosition(hingeWorld);
      const pivot = new THREE.Group();
      pivot.position.copy(tpl.worldToLocal(hingeWorld.clone()));
      tpl.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(node);
      const doorBox = new THREE.Box3().setFromObject(node);
      const c = doorBox.getCenter(new THREE.Vector3());
      const lateral = tpl.worldToLocal(c).x - pivot.position.x;      // free edge is on the side of the door centre
      doors.push({ pivot, sign: lateral > 0 ? -1 : 1 });               // swing the free edge towards +Z (out of the cupboard)
    }
    tpl.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = true;
      if (!o.material) return;
      // gentle self-illumination so the wood stays readable in the far, dim corners of a room
      o.material = o.material.clone(); o.material.side = THREE.DoubleSide;
      const m = o.material;
      if (m.map) { m.emissiveMap = m.map; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = 0.2; }
      else if (m.color) { m.emissive = m.color.clone(); m.emissiveIntensity = 0.2; }
    });
    return { tpl, doors, width: dims.x, depth: dims.z, height: dims.y };
  });
  return _templatePromise;
}

/** One placed cupboard. */
export class Cupboard {
  constructor(template, spot, roomKey, cfg = CUPBOARD_CONFIG) {
    this.cfg = cfg; this.roomKey = roomKey;
    this.wallSpot = spot;
    const [wx, wy, wz, fx0, fz0] = spot; const fl = Math.hypot(fx0, fz0) || 1; const fx = fx0 / fl, fz = fz0 / fl;
    const off = template.depth / 2 + (cfg.wallGap ?? 0.02);
    spot = [wx + fx * off, wy, wz + fz * off, fx, fz];       // centre of the cupboard footprint
    this.spot = spot;
    this.layout = computeCupboardLayout(spot, template.depth, cfg);
    this.group = new THREE.Group();
    this.group.name = `Cupboard_${roomKey}`;
    const inst = template.tpl.clone(true);
    // clone() shares geometry/materials; rebuild door pivots on the clone by name-independent index lookup
    this.model = inst;
    this.doors = template.doors.map((d) => ({ sign: d.sign, pivot: null, ref: d.pivot }));
    this._mapDoorPivots(template.tpl, inst);
    this.group.add(inst);
    this.group.rotation.y = this.layout.yaw;
    this.groundY = spot[1];
    this.center = new THREE.Vector3(spot[0], spot[1], spot[2]);
    this.depth = template.depth; this.width = template.width; this.height = template.height;
    this.doorAngle = 0; this.doorTarget = 0;
    this.collider = null;
  }

  _mapDoorPivots(srcTpl, inst) {
    // find each pivot's index path in the source template and follow it in the clone
    const pathOf = (root, node) => { const p = []; let n = node; while (n && n !== root) { p.unshift(n.parent.children.indexOf(n)); n = n.parent; } return p; };
    for (const d of this.doors) {
      let n = inst; for (const i of pathOf(srcTpl, d.ref)) n = n.children[i];
      d.pivot = n;
    }
  }

  /** Adds the world transform + an invisible box collider. `parent` is the room group, `colliders` the shared array. */
  attach(parent, colliders) {
    parent.updateMatrixWorld(true);
    const local = parent.worldToLocal(this.center.clone());
    this.group.position.copy(local);
    // the room group may itself be rotated/offset; keep world yaw
    parent.add(this.group);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(this.width * 0.98, this.height, this.depth * 0.98),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    box.position.set(0, this.height / 2, 0);
    box.name = `CupboardCollider_${this.roomKey}`;
    box.userData.cupboard = this;
    this.group.add(box);
    this.collider = box;
    if (colliders) colliders.push(box);
    this.group.updateMatrixWorld(true);
  }

  setDoorTarget(angle) { this.doorTarget = angle; }

  update(dt) {
    this.doorAngle = THREE.MathUtils.damp(this.doorAngle, this.doorTarget, 9, Math.min(dt, 0.1));
    for (const d of this.doors) if (d.pivot) d.pivot.rotation.y = d.sign * this.doorAngle;
  }

  /** World eye position (x,z of floor spot used for the player's feet). */
  get insideFeet() { return new THREE.Vector3(this.layout.inside.x, this.groundY, this.layout.inside.z); }
  get exitFeet() { return new THREE.Vector3(this.layout.exit.x, this.groundY, this.layout.exit.z); }
}

// ---------------------------------------------------------------------------------------------------------------
// Hide / leave choreography (pure maths, testable): camera pose, hand pose and door targets over time.
// ---------------------------------------------------------------------------------------------------------------
export const HIDE_TIMING = { walk: 0.55, reach: 0.55, step: 0.75, turn: 0.85, close: 0.8, open: 0.55, out: 0.8 };

export const smooth = (t) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
export const lerp = (a, b, t) => a + (b - a) * t;
/** Signed shortest rotation from `from` to `to` (rad, in [-PI, PI]). */
export function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Enter sequence: walk square to the doors -> reach for the handles and pull the doors open -> step inside ->
 * turn 180 degrees on the spot -> reach out and pull the doors shut behind you.
 * `start` = {x, z, yaw}; returns { duration, sample(t) } where sample gives
 * { x, z, yaw, pitch, bob, hands: { reach, sep }, doorTarget, phase, moving }.
 */
export function buildEnterTimeline(layout, start, cfg = CUPBOARD_CONFIG, T = HIDE_TIMING) {
  const A = layout.approach, S = layout.threshold, I = layout.inside;
  const yawIn = layout.inYaw, yawOut = layout.lookYaw;
  const yawStart = start.yaw;
  const yawWalkEnd = yawStart + shortestAngle(yawStart, yawIn);
  const t1 = T.walk, t2 = t1 + T.reach, t3 = t2 + T.step, t4 = t3 + T.turn, t5 = t4 + T.close;
  const sample = (t) => {
    const o = { x: A.x, z: A.z, yaw: yawIn, pitch: -0.05, bob: 0, hands: { reach: 0, sep: 0.07 }, doorTarget: 0, phase: 'walk', moving: false };
    if (t < t1) {                                                     // 1. walk / turn to face the doors
      const k = smooth(t / T.walk);
      o.x = lerp(start.x, A.x, k); o.z = lerp(start.z, A.z, k); o.yaw = lerp(yawStart, yawWalkEnd, k);
      o.moving = Math.hypot(A.x - start.x, A.z - start.z) > 0.15; o.bob = o.moving ? Math.sin(t * 14) * 0.012 : 0;
    } else if (t < t2) {                                              // 2. reach for the handles, pull the doors apart
      const k = (t - t1) / T.reach; o.phase = 'reach';
      o.yaw = yawWalkEnd;
      o.hands.reach = smooth(k / 0.5); o.hands.sep = k < 0.5 ? 0.07 : lerp(0.07, 0.52, smooth((k - 0.5) / 0.5));
      o.x = A.x - (A.x - S.x) * 0.08 * smooth(k); o.z = A.z - (A.z - S.z) * 0.08 * smooth(k);
      o.pitch = -0.05 - 0.05 * Math.sin(k * Math.PI);
      o.doorTarget = k > 0.35 ? cfg.openAngle : 0;
    } else if (t < t3) {                                              // 3. step into the cupboard
      const k = smooth((t - t2) / T.step); o.phase = 'step'; o.moving = true; o.yaw = yawWalkEnd;
      const x0 = A.x - (A.x - S.x) * 0.08, z0 = A.z - (A.z - S.z) * 0.08;
      o.x = lerp(x0, S.x, k); o.z = lerp(z0, S.z, k); o.bob = Math.sin((t - t2) * 12) * 0.014;
      o.hands.reach = 1 - smooth(k * 1.6); o.hands.sep = 0.52; o.doorTarget = cfg.openAngle;
    } else if (t < t4) {                                              // 4. turn on the spot to face out
      const k = smooth((t - t3) / T.turn); o.phase = 'turn';
      o.x = lerp(S.x, I.x, k); o.z = lerp(S.z, I.z, k);
      o.yaw = yawWalkEnd + Math.PI * k; o.pitch = lerp(-0.05, 0.02, k);
      o.doorTarget = cfg.openAngle; o.hands.reach = 0;
    } else {                                                          // 5. reach out and pull the doors shut
      const k = Math.min(1, (t - t4) / T.close); o.phase = 'close';
      o.x = I.x; o.z = I.z; o.yaw = yawWalkEnd + Math.PI; o.pitch = 0.0;   // same heading as yawOut, kept continuous
      o.hands.reach = k < 0.75 ? smooth(k / 0.3) : 1 - smooth((k - 0.75) / 0.25);
      o.hands.sep = k < 0.3 ? 0.55 : lerp(0.55, 0.08, smooth((k - 0.3) / 0.45));
      o.doorTarget = k > 0.3 ? cfg.crackAngle : cfg.openAngle;
      o.bob = k > 0.7 && k < 0.85 ? -0.02 : 0;
    }
    return o;
  };
  return { duration: t5, sample, yawWalkEnd, events: { open: t1 + T.reach * 0.35, close: t4 + T.close * 0.3, thud: t4 + T.close * 0.62 } };
}

/** Leave sequence: push the doors open, step out into the room, doors swing shut behind. */
export function buildLeaveTimeline(layout, start, cfg = CUPBOARD_CONFIG, T = HIDE_TIMING) {
  const I = layout.inside, E = layout.exit; const yawOut = layout.lookYaw;
  const yawStart = start.yaw;
  const t1 = T.open, t2 = t1 + T.out;
  const sample = (t) => {
    const o = { x: I.x, z: I.z, yaw: yawOut, pitch: 0, bob: 0, hands: { reach: 0, sep: 0.1 }, doorTarget: cfg.crackAngle, phase: 'open', moving: false };
    if (t < t1) {
      const k = t / T.open; o.yaw = lerp(yawStart, yawOut, smooth(k * 2));
      o.hands.reach = smooth(k / 0.5); o.hands.sep = k < 0.4 ? 0.08 : lerp(0.08, 0.5, smooth((k - 0.4) / 0.6));
      o.doorTarget = k > 0.3 ? cfg.openAngle : cfg.crackAngle;
    } else {
      const k = smooth(Math.min(1, (t - t1) / T.out)); o.phase = 'out'; o.moving = true;
      o.x = lerp(I.x, E.x, k); o.z = lerp(I.z, E.z, k); o.bob = Math.sin((t - t1) * 12) * 0.014;
      o.hands.reach = 1 - smooth(Math.min(1, k * 1.5)); o.hands.sep = 0.5; o.doorTarget = cfg.openAngle;
    }
    return o;
  };
  return { duration: t2, sample, events: { open: 0.15 } };
}

/** First-person arms: only visible while the hide animation reaches for the doors. */
export class HideHands {
  constructor(camera) {
    this.camera = camera;
    this.group = new THREE.Group(); this.group.name = 'HideHands'; this.group.visible = false;
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x3d4a3e, roughness: 0.95, metalness: 0, emissive: 0x3d4a3e, emissiveIntensity: 0.45 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.8, metalness: 0.05, emissive: 0x24201c, emissiveIntensity: 0.55 });
    this.arms = [-1, 1].map((side) => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.058, 1, 10), sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), glove); hand.scale.set(1, 0.8, 1.25);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.05, 4, 6), glove);
      this.group.add(arm, hand, thumb);
      for (const m of [arm, hand, thumb]) { m.renderOrder = 999; m.frustumCulled = false; }
      return { side, arm, hand, thumb };
    });
    this.light = new THREE.PointLight(0xffe0b8, 0.9, 1.8, 2); this.light.position.set(0, -0.1, -0.1); this.group.add(this.light);   // faint glow so the arms read in the dark
    this._v0 = new THREE.Vector3(); this._v1 = new THREE.Vector3(); this._q = new THREE.Quaternion();
    camera.add(this.group);
  }

  /** hands = { reach 0..1, sep }  (sep = half distance between the hands, m) */
  set(hands) {
    const visible = hands.reach > 0.02;
    this.group.visible = visible; if (!visible) return;
    for (const a of this.arms) {
      const sh = this._v0.set(a.side * 0.34, -0.8, 0.12);
      const tip = this._v1.set(a.side * hands.sep, lerp(-0.66, -0.10, hands.reach), lerp(-0.28, -0.62, hands.reach));
      const dir = tip.clone().sub(sh); const len = dir.length();
      a.arm.position.copy(sh).addScaledVector(dir, 0.5 - 0.06 / len);
      a.arm.scale.set(1, Math.max(0.01, len - 0.1), 1);
      a.arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      a.hand.position.copy(tip);
      a.hand.rotation.z = a.side * 0.35;
      a.thumb.position.set(tip.x - a.side * 0.05, tip.y + 0.02, tip.z - 0.02); a.thumb.rotation.z = a.side * 0.9;
    }
  }
  hide() { this.group.visible = false; }
}

/** Creates every cupboard, runs the enter / hide / leave sequence. */
export class CupboardManager {
  /**
   * @param {object} p
   * @param {import('./MapLoader.js').MapLoader} p.mapLoader
   * @param {object} p.playerController
   * @param {object} [p.audioManager]
   * @param {(c: Cupboard) => void} [p.onHideStart] called when the hide animation begins (hide held items, force first person)
   * @param {(c: Cupboard) => void} [p.onHideEnd] called when the player is fully back out
   */
  constructor({ mapLoader, playerController, audioManager, onHideStart, onHideEnd, cfg = CUPBOARD_CONFIG }) {
    this.cfg = cfg; this.mapLoader = mapLoader; this.pc = playerController; this.audio = audioManager;
    this.onHideStart = onHideStart; this.onHideEnd = onHideEnd;
    this.cupboards = [];
    this.state = 'idle';       // idle | entering | hidden | leaving
    this.active = null;
    this._t = 0; this._tl = null; this._ev = {};
    this.animMoving = false;   // true while the body is walking (drives the third-person walk cycle)
    this._slit = typeof document !== 'undefined' ? this._makeSlit() : null;
    this.hands = null;
  }

  _makeSlit() {
    const slit = document.createElement('div');
    slit.id = 'hide-vignette';
    slit.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:13;opacity:0;transition:opacity .5s;' +
      'background:radial-gradient(ellipse 22% 60% at 50% 50%, rgba(0,0,0,0) 40%, rgba(0,0,0,.85) 100%);';
    document.body.appendChild(slit);
    return slit;
  }

  get isHidden() { return this.state === 'hidden' || this.state === 'entering'; }
  get isBusy() { return this.state === 'entering' || this.state === 'leaving'; }

  async load() {
    const tpl = await loadCupboardTemplate(this.cfg);
    const ml = this.mapLoader;
    const rooms = { sector5: ml.sector5Interior, turbine: ml.turbineInterior, room4: ml.room4Interior, room2: ml.room2Interior, reactor: ml.reactorInterior };
    for (const [key, spots] of Object.entries(CUPBOARD_SPOTS)) {
      const room = rooms[key];
      if (!room?.group) continue;
      for (const spot of spots) {
        const c = new Cupboard(tpl, spot, key, this.cfg);
        c.attach(room.group, ml.colliders);
        this.cupboards.push(c);
      }
    }
    return this.cupboards.length;
  }

  /** Nearest usable cupboard for a player standing at `pos` (feet), or null. */
  getNearby(pos) {
    if (!pos) return null;
    let best = null, bd = Infinity;
    for (const c of this.cupboards) {
      if (!c.group.parent?.visible) continue;
      if (Math.abs(pos.y - c.groundY) > 1.5) continue;
      if (!isInUseRange(c.spot, pos.x, pos.z, c.depth, this.cfg)) continue;
      const d = Math.hypot(pos.x - c.spot[0], pos.z - c.spot[2]);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /** E pressed. Returns true if the press was consumed. */
  interact() {
    if (this.isBusy) return true;
    if (this.state === 'hidden') { this._startLeave(); return true; }
    const c = this.getNearby(this.pc.position);
    if (!c) return false;
    this._startEnter(c);
    return true;
  }

  _ensureHands() { if (!this.hands && this.pc?.camera) this.hands = new HideHands(this.pc.camera); return this.hands; }

  _startEnter(c) {
    this.active = c; this.state = 'entering'; this._t = 0; this._ev = {};
    this.pc.freeze();
    this._ensureHands();
    this._tl = buildEnterTimeline(c.layout, { x: this.pc.position.x, z: this.pc.position.z, yaw: this.pc.yaw }, this.cfg);
    this.onHideStart?.(c);
  }

  _startLeave() {
    const c = this.active;
    this.state = 'leaving'; this._t = 0; this._ev = {};
    this.pc.hideLock = null;                       // free the head for the turn-out
    this._ensureHands();
    this._tl = buildLeaveTimeline(c.layout, { x: this.pc.position.x, z: this.pc.position.z, yaw: this.pc.yaw }, this.cfg);
    if (this._slit) this._slit.style.opacity = '0';
  }

  _applyPose(c, s) {
    this.pc.teleport({ x: s.x, y: c.groundY, z: s.z }, s.yaw, s.pitch);
    // freeze-safe: teleport placed the camera at eye height; add the walking bob
    this.pc.camera.position.y += s.bob;
    c.setDoorTarget(s.doorTarget);
    this.hands?.set(s.hands);
    this.animMoving = s.moving;
  }

  update(dt) {
    for (const c of this.cupboards) c.update(dt);
    if (this.state === 'closing') {                  // player is already out; wait for the doors to shut behind them
      this._closeTimer -= dt;
      if (this._closeTimer <= 0) { this.audio?.playCupboardThud?.(); this.state = 'idle'; this.active = null; }
      return;
    }
    if (this.state === 'idle' || this.state === 'hidden') return;
    const c = this.active; const tl = this._tl;
    this._t += Math.min(dt, 0.1);
    const t = Math.min(this._t, tl.duration);
    const s = tl.sample(t);
    this._applyPose(c, s);
    const ev = tl.events || {};
    if (this.state === 'entering') {
      if (!this._ev.open && t >= ev.open) { this._ev.open = true; this.audio?.playCupboardCreak?.(); }
      if (!this._ev.close && t >= ev.close) { this._ev.close = true; this.audio?.playCupboardCreak?.(); }
      if (!this._ev.thud && t >= ev.thud) { this._ev.thud = true; this.audio?.playCupboardThud?.(); }
      if (this._t >= tl.duration) {
        this.pc.hideLock = { yaw: c.layout.lookYaw, yawRange: this.cfg.yawRange, pitchMin: this.cfg.pitchMin, pitchMax: this.cfg.pitchMax };
        this.pc.teleport(c.insideFeet, c.layout.lookYaw, 0);
        this.hands?.hide(); this.animMoving = false;
        c.setDoorTarget(this.cfg.crackAngle);
        if (this._slit) this._slit.style.opacity = '1';
        this.state = 'hidden'; this._tl = null;
      }
    } else if (this.state === 'leaving') {
      if (!this._ev.open && t >= ev.open) { this._ev.open = true; this.audio?.playCupboardCreak?.(); }
      if (this._t >= tl.duration) {
        this.hands?.hide(); this.animMoving = false;
        this.pc.teleport(c.exitFeet, c.layout.lookYaw, 0);
        this.pc.unfreeze();
        this.onHideEnd?.(c);
        c.setDoorTarget(0);                         // doors swing shut behind the player
        this._closeTimer = 0.55; this.state = 'closing'; this._tl = null;
      }
    }
  }

  /** Force the player out immediately (death, restart, interior change). */
  forceExit() {
    if (this.state === 'idle') return;
    const c = this.active;
    this.pc.hideLock = null;
    if (c) this.pc.teleport(c.exitFeet, c.layout.lookYaw, 0);
    this.pc.unfreeze();
    this.onHideEnd?.(c);
    if (c) c.setDoorTarget(0);
    this.hands?.hide(); this.animMoving = false;
    if (this._slit) this._slit.style.opacity = '0';
    this.state = 'idle'; this.active = null; this._tl = null;
  }
}
