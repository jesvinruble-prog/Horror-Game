import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Hiding cupboards. Placed only inside the rooms (see CUPBOARD_SPOTS); the player presses E next to one to climb in,
 * peeks out through the gap between the two doors, and presses E again to climb out.
 */
export const CUPBOARD_CONFIG = {
  url: '/models/cupboard.glb',
  height: 2.0,            // metres (the source model is ~8.25 units tall, scaled to this)
  hideRange: 1.9,         // how close to the front the player must be to use it (m)
  frontReach: 1.05,       // exit spot distance in front of the door plane (m)
  openAngle: 1.85,        // doors fully open (rad)
  crackAngle: 0.20,       // doors while hiding: a thin slit in the middle to peek through (rad)
  yawRange: 0.85,         // how far the head may turn left/right while hiding (rad)
  pitchMin: -0.50,
  pitchMax: 0.55,
  eyeForward: 0.08,       // eye position inside, measured from the cupboard centre towards the door (m)
};

/**
 * Cupboard spots per room: [worldX, floorY, worldZ, facingX, facingZ]; facing = direction the doors point (into the room).
 * Found by scanning each room for flat, free floor against a wall with clear space in front (see tools notes in repo history).
 */
export const CUPBOARD_SPOTS = {
  sector5: [[407.8, 30, 408.8, 0, 1], [407.8, 30, 391.3, 0, -1], [406.8, 30, 399.8, -1, 0]],
  turbine: [[712.8, 30, 376.8, 0, 1], [686.8, 30, 422.8, 1, 0], [686.8, 30, 392.3, 1, 0]],
  room4: [[835.9, 30, 392.25, 0, 1], [863.9, 30, 407.75, 0, -1], [855.4, 30, 392.25, 0, 1]],
  room2: [[983.9, 30, 407.75, 0, -1], [1014.4, 30, 392.25, 0, 1], [994.4, 30, 392.25, 0, 1]],
  reactor: [[546.8, 30, 377.8, 0, -1], [551.3, 30, 420.8, 0, 1], [547.8, 30, 399.3, 1, 0]],
};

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
    tpl.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; if (o.material) o.material.side = THREE.DoubleSide; } });
    return { tpl, doors, width: dims.x, depth: dims.z, height: dims.y };
  });
  return _templatePromise;
}

/** One placed cupboard. */
export class Cupboard {
  constructor(template, spot, roomKey, cfg = CUPBOARD_CONFIG) {
    this.cfg = cfg; this.roomKey = roomKey; this.spot = spot;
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

/** Creates every cupboard, runs the enter / hide / leave sequence. */
export class CupboardManager {
  /**
   * @param {object} p
   * @param {import('./MapLoader.js').MapLoader} p.mapLoader
   * @param {object} p.playerController
   * @param {object} [p.audioManager]
   * @param {() => void} [p.onEnter] called when the player is fully hidden
   * @param {() => void} [p.onLeave] called when the player is back out
   */
  constructor({ mapLoader, playerController, audioManager, onHideStart, onHideEnd, cfg = CUPBOARD_CONFIG }) {
    this.cfg = cfg; this.mapLoader = mapLoader; this.pc = playerController; this.audio = audioManager;
    this.onHideStart = onHideStart; this.onHideEnd = onHideEnd;
    this.cupboards = [];
    this.state = 'idle';       // idle | entering | hidden | leaving
    this.active = null;
    this._t = 0; this._swapped = false;
    this._fade = typeof document !== 'undefined' ? this._makeFade() : null;
  }

  _makeFade() {
    const el = document.createElement('div');
    el.id = 'hide-fade';
    el.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:18;transition:none;';
    document.body.appendChild(el);
    const slit = document.createElement('div');
    slit.id = 'hide-vignette';
    slit.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:13;opacity:0;transition:opacity .4s;' +
      'background:radial-gradient(ellipse 22% 60% at 50% 50%, rgba(0,0,0,0) 40%, rgba(0,0,0,.85) 100%);';
    document.body.appendChild(slit);
    this._slit = slit;
    return el;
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

  _setFade(a) { if (this._fade) this._fade.style.opacity = String(Math.max(0, Math.min(1, a))); }

  _startEnter(c) {
    this.active = c; this.state = 'entering'; this._t = 0; this._swapped = false;
    this.pc.freeze();
    c.setDoorTarget(this.cfg.openAngle);
    this.audio?.playCupboardCreak?.();
  }

  _startLeave() {
    this.state = 'leaving'; this._t = 0; this._swapped = false;
    this.active.setDoorTarget(this.cfg.openAngle);
    this.audio?.playCupboardCreak?.();
  }

  update(dt) {
    for (const c of this.cupboards) c.update(dt);
    if (this.state === 'idle' || this.state === 'hidden') return;
    this._t += dt;
    const c = this.active;
    if (this.state === 'entering') {
      const t = this._t;
      if (t < 0.45) this._setFade((t - 0.25) / 0.2);
      else if (!this._swapped) {
        this._swapped = true;
        const f = c.insideFeet;
        this.pc.hideLock = { yaw: c.layout.lookYaw, yawRange: this.cfg.yawRange, pitchMin: this.cfg.pitchMin, pitchMax: this.cfg.pitchMax };
        this.pc.teleport(f, c.layout.lookYaw, 0);
        c.setDoorTarget(this.cfg.crackAngle);
        this.audio?.playCupboardThud?.();
        this.onHideStart?.(c);
        if (this._slit) this._slit.style.opacity = '1';
        this._setFade(1);
      } else {
        this._setFade(1 - (t - 0.45) / 0.35);
        if (t >= 0.8) { this._setFade(0); this.state = 'hidden'; }
      }
    } else if (this.state === 'leaving') {
      const t = this._t;
      if (t < 0.35) this._setFade((t - 0.15) / 0.2);
      else if (!this._swapped) {
        this._swapped = true;
        this.pc.hideLock = null;
        this.pc.teleport(c.exitFeet, c.layout.lookYaw, 0);
        this.pc.unfreeze();
        if (this._slit) this._slit.style.opacity = '0';
        this.onHideEnd?.(c);
        this._setFade(1);
      } else {
        this._setFade(1 - (t - 0.35) / 0.3);
        if (t >= 0.65) {
          this._setFade(0);
          if (t >= 1.6) { c.setDoorTarget(0); this.audio?.playCupboardThud?.(); this.state = 'idle'; this.active = null; }
        }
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
    this._setFade(0);
    if (this._slit) this._slit.style.opacity = '0';
    this.state = 'idle'; this.active = null;
  }
}
