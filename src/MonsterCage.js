/**
 * MonsterCage - procedural steel containment cage that holds the monster near the player spawn.
 *
 * Local axes: +Z is the cage FRONT (the door side), the group is rotated so that +Z faces `facePoint`.
 * Everything is procedural (zero extra assets): instanced bars, hinged door, padlock debris, warning sign,
 * flickering emergency lamp and invisible box colliders so the player cannot walk through the bars.
 */
import * as THREE from 'three';

export const CAGE_CONFIG = {
  width: 4.6,        // interior X
  depth: 5.2,        // interior Z
  height: 3.7,       // total height above slab bottom
  slabH: 0.22,
  doorWidth: 2.3,    // wide enough for the 1.3x monster to walk out
  barSpacing: 0.27,
  openAngle: 1.85,   // rad (~106 deg), swings OUTWARD
  exitDistance: 3.4, // how far in front of the door the monster is walked before hunting starts
};

/**
 * Pure layout helper (unit-testable, no THREE objects needed besides Vector3 math).
 * @param {{x:number,z:number}} center  world XZ of cage center
 * @param {number} groundY
 * @param {number} yaw  rotation.y of the cage group (local +Z -> (sin yaw, cos yaw))
 */
export function computeCageLayout(center, groundY, yaw, cfg = CAGE_CONFIG) {
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)); // local +X in world
  const c = new THREE.Vector3(center.x, groundY, center.z);
  const doorPos = c.clone().addScaledVector(fwd, cfg.depth / 2);
  const exitPoint = doorPos.clone().addScaledVector(fwd, cfg.exitDistance);
  const monsterPos = c.clone().addScaledVector(fwd, 0.45);
  monsterPos.y = groundY + cfg.slabH;
  return { forward: fwd, right, center: c, doorPos, exitPoint, monsterPos };
}

export function yawToFace(from, to) {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

function makeStripeTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 32;
  const g = cv.getContext('2d');
  g.fillStyle = '#c9a100'; g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#121212';
  for (let x = -32; x < 288; x += 32) {
    g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSignTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 320;
  const g = cv.getContext('2d');
  g.fillStyle = '#b5120f'; g.fillRect(0, 0, 512, 320);
  g.fillStyle = '#e8e2d0'; g.fillRect(14, 14, 484, 292);
  g.fillStyle = '#b5120f'; g.fillRect(14, 14, 484, 76);
  g.fillStyle = '#f4efe0'; g.font = 'bold 54px monospace'; g.textAlign = 'center';
  g.fillText('DANGER', 256, 70);
  g.fillStyle = '#1b1b1b'; g.font = 'bold 30px monospace';
  g.fillText('CONTAINMENT UNIT 07', 256, 138);
  g.font = 'bold 24px monospace';
  g.fillText('BIOLOGICAL SPECIMEN', 256, 180);
  g.fillText('DO NOT OPEN. DO NOT RUN.', 256, 222);
  g.fillStyle = '#7a0d0b'; g.font = 'bold 20px monospace';
  g.fillText('SECTOR 09 // AUTH: LEVEL 5 ONLY', 256, 274);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class MonsterCage {
  /**
   * @param {THREE.Scene} scene
   * @param {{ x:number, z:number, groundY:number, yaw:number }} opts
   */
  constructor(scene, { x, z, groundY, yaw }, cfg = CAGE_CONFIG) {
    this.scene = scene;
    this.cfg = cfg;
    this.layout = computeCageLayout({ x, z }, groundY, yaw, cfg);
    this.groundY = groundY;
    this.yaw = yaw;

    this.group = new THREE.Group();
    this.group.name = 'MonsterCage';
    this.group.position.set(x, groundY, z);
    this.group.rotation.y = yaw;
    scene.add(this.group);

    this.colliders = [];
    this.doorCollider = null;
    this.isOpen = false;
    this.isOpening = false;
    this.openTime = 0;
    this.agitation = 0;          // 0..1, drives door rattle
    this.lampMode = 'idle';      // 'idle' | 'alarm' | 'off'
    this._lampPhase = Math.random() * 10;
    this._debris = [];
    this._rattleKick = 0;
    this._registry = null;

    this._build();
    this.group.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------- build
  _build() {
    const { width: W, depth: D, height: H, slabH, doorWidth, barSpacing } = this.cfg;
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3733, metalness: 0.8, roughness: 0.48 });
    const rust = new THREE.MeshStandardMaterial({ color: 0x4a2f20, metalness: 0.55, roughness: 0.8 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x57544f, metalness: 0.0, roughness: 0.95 });
    this._mats = [steel, rust, concrete];

    // Slab
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.7, slabH, D + 0.9), concrete);
    slab.position.set(0, slabH / 2, 0.2);
    slab.receiveShadow = true;
    slab.name = 'CageSlab';
    this.group.add(slab);
    this.colliders.push(slab);

    // Hazard stripe along the slab's front edge
    const stripeTex = makeStripeTexture();
    stripeTex.repeat.set(5, 1);
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 0.7, 0.2),
      new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.9 })
    );
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, slabH + 0.004, D / 2 + 0.52);
    this.group.add(stripe);

    const wallH = H - slabH;
    const y0 = slabH;
    const halfW = W / 2;
    const halfD = D / 2;

    // Corner + door posts
    const postGeo = new THREE.BoxGeometry(0.16, wallH, 0.16);
    const postPos = [
      [-halfW, -halfD], [halfW, -halfD], [-halfW, halfD], [halfW, halfD],
      [-doorWidth / 2 - 0.08, halfD], [doorWidth / 2 + 0.08, halfD],
    ];
    for (const [px, pz] of postPos) {
      const p = new THREE.Mesh(postGeo, rust);
      p.position.set(px, y0 + wallH / 2, pz);
      p.castShadow = true;
      this.group.add(p);
    }

    // Vertical bars (instanced)
    const barGeo = new THREE.CylinderGeometry(0.024, 0.024, wallH, 6);
    const barXforms = [];
    const addBars = (x0, z0, x1, z1, skip = null) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / barSpacing));
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const bx = x0 + (x1 - x0) * t;
        const bz = z0 + (z1 - z0) * t;
        if (skip && skip(bx, bz)) continue;
        barXforms.push([bx, bz]);
      }
    };
    addBars(-halfW, -halfD, halfW, -halfD);                                   // back
    addBars(-halfW, -halfD, -halfW, halfD);                                   // left
    addBars(halfW, -halfD, halfW, halfD);                                     // right
    addBars(-halfW, halfD, halfW, halfD, (bx) => Math.abs(bx) < doorWidth / 2 + 0.12); // front minus door
    const bars = new THREE.InstancedMesh(barGeo, steel, barXforms.length);
    const m4 = new THREE.Matrix4();
    barXforms.forEach(([bx, bz], i) => {
      m4.makeTranslation(bx, y0 + wallH / 2, bz);
      bars.setMatrixAt(i, m4);
    });
    bars.castShadow = true;
    bars.frustumCulled = false;
    this.group.add(bars);

    // Horizontal rails (instanced boxes, length via scale.x / scale.z)
    const railGeo = new THREE.BoxGeometry(1, 0.07, 0.07);
    const rails = [];
    const railY = [y0 + 0.32, y0 + 1.65, H - 0.06];
    for (const ry of railY) {
      rails.push({ x: 0, y: ry, z: -halfD, len: W, rotY: 0 });
      rails.push({ x: -halfW, y: ry, z: 0, len: D, rotY: Math.PI / 2 });
      rails.push({ x: halfW, y: ry, z: 0, len: D, rotY: Math.PI / 2 });
      const fl = (W - doorWidth) / 2 - 0.08;
      rails.push({ x: -(doorWidth / 2 + 0.08 + fl / 2), y: ry, z: halfD, len: fl, rotY: 0 });
      rails.push({ x: (doorWidth / 2 + 0.08 + fl / 2), y: ry, z: halfD, len: fl, rotY: 0 });
    }
    // door header
    rails.push({ x: 0, y: H - 0.06, z: halfD, len: doorWidth + 0.2, rotY: 0 });
    // roof cross bars
    for (let rz = -halfD + 0.45; rz < halfD; rz += 0.62) {
      rails.push({ x: 0, y: H - 0.02, z: rz, len: W, rotY: 0 });
    }
    const railMesh = new THREE.InstancedMesh(railGeo, rust, rails.length);
    const q = new THREE.Quaternion(); const s = new THREE.Vector3(); const p = new THREE.Vector3();
    rails.forEach((r, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.rotY);
      s.set(r.len, 1, 1); p.set(r.x, r.y, r.z);
      m4.compose(p, q, s);
      railMesh.setMatrixAt(i, m4);
    });
    railMesh.castShadow = true;
    railMesh.frustumCulled = false;
    this.group.add(railMesh);

    // ---- Door (hinged on local -X side of the opening, swings outward toward +Z)
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-doorWidth / 2, y0, halfD);
    this.group.add(this.doorPivot);
    const leafH = wallH - 0.1;
    const leafW = doorWidth;
    const frameMat = rust;
    const addDoorBox = (w, h, d, x, y, z) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
      b.position.set(x, y, z); b.castShadow = true; this.doorPivot.add(b);
    };
    addDoorBox(0.1, leafH, 0.1, 0.05, leafH / 2, 0);                  // hinge stile
    addDoorBox(0.1, leafH, 0.1, leafW - 0.05, leafH / 2, 0);          // latch stile
    addDoorBox(leafW, 0.1, 0.1, leafW / 2, 0.05, 0);                  // bottom rail
    addDoorBox(leafW, 0.1, 0.1, leafW / 2, leafH - 0.05, 0);          // top rail
    addDoorBox(leafW, 0.08, 0.08, leafW / 2, leafH * 0.5, 0);         // mid rail
    const doorBarGeo = new THREE.CylinderGeometry(0.024, 0.024, leafH, 6);
    const nDoorBars = Math.round(leafW / barSpacing);
    const doorBars = new THREE.InstancedMesh(doorBarGeo, steel, nDoorBars - 1);
    for (let i = 1; i < nDoorBars; i++) {
      m4.makeTranslation((leafW * i) / nDoorBars, leafH / 2, 0);
      doorBars.setMatrixAt(i - 1, m4);
    }
    doorBars.frustumCulled = false;
    this.doorPivot.add(doorBars);

    // Padlock + chain on the latch side
    this.lock = new THREE.Group();
    const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.09), new THREE.MeshStandardMaterial({ color: 0x8a6f2a, metalness: 0.9, roughness: 0.35 }));
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 12, Math.PI), steel);
    shackle.position.y = 0.1;
    this.lock.add(lockBody, shackle);
    this.lock.position.set(leafW - 0.16, leafH * 0.5 - 0.02, 0.12);
    this.doorPivot.add(this.lock);
    this.chainLinks = [];
    for (let i = 0; i < 5; i++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 5, 8), steel);
      link.position.set(leafW - 0.16 - (i + 1) * 0.1, leafH * 0.5 - 0.02 - (i % 2) * 0.03, 0.12);
      link.rotation.set(i % 2 ? Math.PI / 2 : 0, 0.3 * i, 0);
      this.doorPivot.add(link);
      this.chainLinks.push(link);
    }

    // ---- Colliders (invisible boxes) ----
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    const addCol = (w, h, d, x, y, z, parent = this.group) => {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), colMat);
      c.position.set(x, y, z);
      parent.add(c);
      this.colliders.push(c);
      return c;
    };
    const cy = y0 + wallH / 2;
    addCol(W + 0.2, wallH, 0.2, 0, cy, -halfD);                        // back
    addCol(0.2, wallH, D + 0.2, -halfW, cy, 0);                        // left
    addCol(0.2, wallH, D + 0.2, halfW, cy, 0);                         // right
    const fl = (W - doorWidth) / 2;
    addCol(fl, wallH, 0.2, -(doorWidth / 2 + fl / 2), cy, halfD);     // front left of door
    addCol(fl, wallH, 0.2, (doorWidth / 2 + fl / 2), cy, halfD);      // front right of door
    this.doorCollider = addCol(doorWidth, wallH, 0.2, 0, cy, halfD);  // the door itself

    // ---- Warning sign on a post (front-left of cage) ----
    const signGroup = new THREE.Group();
    const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), steel);
    signPost.position.y = 1.0;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.56),
      new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.7, emissive: 0x111111 })
    );
    sign.position.set(0, 1.85, 0.04);
    signGroup.add(signPost, sign);
    signGroup.position.set(-(W / 2 + 0.9), 0, D / 2 + 0.55);
    signGroup.rotation.y = 0.35;
    this.group.add(signGroup);

    // ---- Emergency lamp over the door ----
    const lampArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.7), steel);
    lampArm.position.set(0, H + 0.12, halfD + 0.25);
    this.group.add(lampArm);
    this.lampBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a14, emissiveIntensity: 2.0 })
    );
    this.lampBulb.position.set(0, H + 0.05, halfD + 0.55);
    this.group.add(this.lampBulb);
    this.lamp = new THREE.PointLight(0xff3a1c, 6.0, 15, 2.0);
    this.lamp.position.set(0, H - 0.2, halfD + 0.7);
    this.group.add(this.lamp);
    this._lampBase = 6.0;
  }

  // ---------------------------------------------------------------- world helpers
  get doorWorldPos() { return this.layout.doorPos; }
  get exitPoint() { return this.layout.exitPoint; }
  get monsterRestPos() { return this.layout.monsterPos; }
  get forward() { return this.layout.forward; }

  /** Is world XZ point inside the cage footprint (+margin)? */
  containsXZ(x, z, margin = 0) {
    const dx = x - this.layout.center.x;
    const dz = z - this.layout.center.z;
    const lx = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw);
    const lz = dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw);
    return Math.abs(lx) <= this.cfg.width / 2 + margin && Math.abs(lz) <= this.cfg.depth / 2 + margin;
  }

  // ---------------------------------------------------------------- state
  /** Slam the door open (idempotent). Returns true if it started opening. */
  open() {
    if (this.isOpen || this.isOpening) return false;
    this.isOpening = true;
    this.openTime = 0;
    // remove the door's collider NOW so the monster can pass; the swinging door visual finishes within ~0.5 s
    this._setDoorColliderActive(false);
    this._spawnDebris();
    return true;
  }

  /**
   * Add every cage collider to the game's shared collider list (MapLoader.colliders). The cage keeps the
   * reference so opening/closing the door updates the SAME array the player and monster raycast against.
   * @param {THREE.Object3D[]} registry
   */
  attachColliders(registry) {
    this._registry = registry;
    for (const c of this.colliders) if (!registry.includes(c)) registry.push(c);
  }

  _setDoorColliderActive(active) {
    const c = this.doorCollider;
    if (!c) return;
    const lists = [this.colliders];
    if (this._registry) lists.push(this._registry);
    for (const list of lists) {
      const i = list.indexOf(c);
      if (active && i < 0) list.push(c);
      if (!active && i >= 0) list.splice(i, 1);
    }
  }

  /** Close + relock the cage (used on game restart). */
  reset() {
    this.isOpen = false;
    this.isOpening = false;
    this.openTime = 0;
    this.agitation = 0;
    this.lampMode = 'idle';
    this.doorPivot.rotation.y = 0;
    this._setDoorColliderActive(true);
    for (const d of this._debris) this.group.remove(d.mesh);
    this._debris.length = 0;
    this.lock.visible = true;
    this.chainLinks.forEach((l) => { l.visible = true; });
  }

  _spawnDebris() {
    this.lock.visible = false;
    this.chainLinks.forEach((l) => { l.visible = false; });
    const { doorWidth, height, slabH } = this.cfg;
    const wallH = height - slabH;
    const base = new THREE.Vector3(doorWidth / 2 - 0.16, slabH + wallH * 0.45, this.cfg.depth / 2 + 0.1);
    const mk = (geo, mat, off, vel) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(base).add(off);
      this.group.add(mesh);
      this._debris.push({ mesh, vel, spin: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6), rest: false });
    };
    const gold = new THREE.MeshStandardMaterial({ color: 0x8a6f2a, metalness: 0.9, roughness: 0.35 });
    mk(new THREE.BoxGeometry(0.16, 0.2, 0.09), gold, new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.5, 3.0, 2.8));
    for (let i = 0; i < 5; i++) {
      mk(new THREE.TorusGeometry(0.05, 0.012, 5, 8), this._mats[0], new THREE.Vector3(-i * 0.08, 0.02 * i, 0),
        new THREE.Vector3(Math.random() * 3 - 1.5, 2 + Math.random() * 2, 1.5 + Math.random() * 2.5));
    }
  }

  // ---------------------------------------------------------------- per-frame
  /** @param {number} dt @param {number} time elapsed seconds @param {number} agitation 0..1 */
  update(dt, time, agitation = 0) {
    this.agitation = THREE.MathUtils.damp(this.agitation, agitation, 4, dt);

    // Door swing
    if (this.isOpening) {
      this.openTime += dt;
      const t = this.openTime;
      const A = this.cfg.openAngle;
      const ang = A * (1 - Math.exp(-8 * t) * Math.cos(11 * t));
      this.doorPivot.rotation.y = -Math.min(ang, A * 1.08);
      if (t > 1.6) { this.isOpening = false; this.isOpen = true; this.doorPivot.rotation.y = -A; }
    } else if (!this.isOpen) {
      // rattle: door jitters harder with agitation; occasional heavy kick
      this._rattleKick = Math.max(0, this._rattleKick - dt * 3.0);
      const a = this.agitation;
      const jitter = a * 0.012 * Math.sin(time * 47.0) * Math.sin(time * 11.0 + 1.3) + this._rattleKick * 0.04 * Math.sin(time * 61.0);
      this.doorPivot.rotation.y = jitter;
    }

    // Debris ballistics
    for (const d of this._debris) {
      if (d.rest) continue;
      d.vel.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      const floor = 0.06; // local y of ground just outside slab
      if (d.mesh.position.y < floor) {
        d.mesh.position.y = floor;
        if (Math.abs(d.vel.y) > 1.2) { d.vel.y *= -0.35; d.vel.x *= 0.6; d.vel.z *= 0.6; d.spin.multiplyScalar(0.5); }
        else { d.rest = true; }
      }
    }

    // Lamp
    this._lampPhase += dt;
    let k = 1;
    if (this.lampMode === 'idle') {
      k = 0.75 + 0.25 * Math.sin(this._lampPhase * 1.7) + (Math.random() < 0.015 ? -0.55 : 0);
    } else if (this.lampMode === 'alarm') {
      k = (Math.sin(this._lampPhase * 14.0) > 0 ? 1.6 : 0.12);
    } else if (this.lampMode === 'off') {
      k = 0;
    }
    this.lamp.intensity = this._lampBase * Math.max(0, k);
    this.lampBulb.material.emissiveIntensity = 0.2 + 2.2 * Math.max(0, Math.min(1.6, k));
  }

  /** Heavy single kick on the door (called by the monster when it slams the bars). */
  kick() { this._rattleKick = 1; }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !Array.isArray(o.material)) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
}
