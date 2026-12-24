import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ROOM2_CONFIG,
  Room2Interior,
  isPointInRoom2Water,
  getRoom2NoiseRadius,
  computeRoom2FlickerIntensity,
} from './Room2Interior.js';
import { PlayerController } from './PlayerController.js';
import { CullingSystem } from './CullingSystem.js';

test('Room2 pure helpers detect water zones, monster hearing radius, and lamp flicker curve', () => {
  const ox = ROOM2_CONFIG.origin.x;
  const oy = ROOM2_CONFIG.origin.y;
  const oz = ROOM2_CONFIG.origin.z;

  // Inside central flooded drainage trench
  const trenchWater = isPointInRoom2Water(ox, oz, oy - 0.32);
  assert.equal(trenchWater.inWater, true);
  assert.equal(trenchWater.zoneName, 'CenterDrainageTrench');

  // Inside entrance seepage puddle
  const entrancePuddle = isPointInRoom2Water(ox - 10.0, oz + 5.0, oy);
  assert.equal(entrancePuddle.inWater, true);
  assert.equal(entrancePuddle.zoneName, 'EntranceSeepagePuddle');

  // Elevated catwalk deck above Y = 30.8 must register dry (no water splash)
  const onCatwalk = isPointInRoom2Water(ox, oz - 7.2, oy + 3.2);
  assert.equal(onCatwalk.inWater, false);

  // Dry concrete aisle away from puddles
  const dryAisle = isPointInRoom2Water(ox - 15.0, oz + 5.0, oy);
  assert.equal(dryAisle.inWater, false);

  // Monster hearing radius scales dramatically in water and with sprint vs crouch
  const sprintSplash = getRoom2NoiseRadius(true, false, true);
  const walkSplash = getRoom2NoiseRadius(false, false, true);
  const crouchSplash = getRoom2NoiseRadius(false, true, true);
  const walkDry = getRoom2NoiseRadius(false, false, false);
  const crouchDry = getRoom2NoiseRadius(false, true, false);

  assert.ok(sprintSplash > walkSplash);
  assert.ok(walkSplash > walkDry);
  assert.ok(walkSplash > crouchSplash);
  assert.ok(crouchSplash > crouchDry);

  // Flicker curve is smooth (no strobing), bounded, and never drops near black
  let prev = computeRoom2FlickerIntensity(0), lo = prev, hi = prev, maxStep = 0;
  for (let i = 1; i <= 120 * 60; i++) {
    const v = computeRoom2FlickerIntensity(i / 60);
    maxStep = Math.max(maxStep, Math.abs(v - prev)); lo = Math.min(lo, v); hi = Math.max(hi, v); prev = v;
  }
  assert.ok(lo > 1.0 && hi < 2.3, `range ${lo}..${hi}`);
  assert.ok(maxStep < 0.05, `max per-frame step ${maxStep}`);
});

test('Room2Interior matches real building footprint, stepped roof, door at (0.7, 6.6, -15.8), empty Fuse #3 trench spot, and anchored cables', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const room2 = new Room2Interior(scene, colliders);

  // 1. Real building footprint & stepped roof height matching piscine_et_maintenance_réacteur_B001
  assert.equal(room2.width, 34.8);
  assert.equal(room2.depth, 18.1);
  assert.equal(room2.mainHeight, 18.0);
  assert.equal(room2.highBayHeight, 21.3);

  // 2. Exterior door at exact user coordinates (0.7, 6.6, -15.8)
  assert.deepEqual(
    {
      x: room2.exteriorDoorPos.x,
      y: room2.exteriorDoorPos.y,
      z: room2.exteriorDoorPos.z,
    },
    { x: 0.7, y: 6.6, z: -15.8 }
  );

  // 3. Central open drainage trench + EMPTY Fuse #3 mounting bay (verify NO fuse mesh added)
  const fuseBay = room2.group.getObjectByName('Room2Fuse3EmptySpot');
  assert.ok(fuseBay, 'Room2Fuse3EmptySpot group must exist in drainage trench');
  let foundFuseMesh = false;
  fuseBay.traverse((obj) => {
    if (obj.name && /cartridge|fusemodel|fuse_mesh/i.test(obj.name)) {
      foundFuseMesh = true;
    }
  });
  assert.equal(foundFuseMesh, false, 'Fuse #3 spot must remain empty (no fuse model added)');

  // 4. Sagged hanging cables must all have BOTH endpoints anchored cleanly to cable trays (Y = 4.6)
  const cables = [];
  room2.group.traverse((obj) => {
    if (obj.isMesh && obj.name && obj.name.startsWith('Room2CableLoop_')) {
      cables.push(obj);
    }
  });
  assert.equal(cables.length, 4);
  cables.forEach((wire) => {
    const [startPt, endPt] = wire.userData.endpoints;
    assert.ok(Math.abs(startPt.y - 4.6) < 0.01 && Math.abs(endPt.y - 4.6) < 0.01, `${wire.name} must anchor both ends at cable tray height Y = 4.6`);
  });

  // 5. Catwalk staircase stringers & handrails slope upward (+Y as +X increases toward deck at -9.5)
  const catGroup = room2.group.getObjectByName('Room2CatwalkAndStairs');
  assert.ok(catGroup, 'Room2CatwalkAndStairs group must exist');
  const stringers = [];
  const slopedRails = [];
  catGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    if (obj.visible && obj.geometry.type === 'BoxGeometry' && Math.abs(obj.rotation.z) > 0.2) {
      stringers.push(obj);
    }
    if (obj.geometry.type === 'CylinderGeometry' && obj.position.x < -9.5 && Math.abs(obj.rotation.z) > 0.2) {
      slopedRails.push(obj);
    }
  });
  assert.equal(stringers.length, 2, 'Staircase must have 2 sloped stringers');
  stringers.forEach((s) => {
    assert.ok(s.rotation.z > 0 && s.rotation.z < Math.PI / 2, `Stair stringer must slope upward toward +X (got ${s.rotation.z})`);
  });
  assert.equal(slopedRails.length, 4, 'Staircase must have 4 sloped handrails (top & mid on both sides)');
  slopedRails.forEach((r) => {
    // Cylinder +Y rotated by -(PI/2 - pitch) points along (+cos(pitch), +sin(pitch))
    assert.ok(r.rotation.z < 0 && r.rotation.z > -Math.PI / 2, `Stair handrail must slope upward toward +X (got ${r.rotation.z})`);
  });

  // 6. Starts hidden until player enters
  assert.equal(room2.group.visible, false);
  assert.ok(room2.catwalkMeshes.size > 10, 'Room 2 must register grate bridges, stair treads, and catwalk deck');
});

test('PlayerController walks into Room 2 flooded trench/puddles, triggers water splash + monster hearing noise, and climbs catwalk stairs', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const room2 = new Room2Interior(scene, colliders);
  room2.group.visible = true;

  const splashCalls = [];
  const dryStepCalls = [];

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const mapLoader = {
    colliders,
    room2Interior: room2,
    playerSpawn: new THREE.Vector3(35, 6.46, 65),
    isCatwalkSurface: (mesh) => room2.catwalkMeshes.has(mesh),
  };
  const dummyAudio = {
    playFootstep: (sprinting, catwalk) => dryStepCalls.push({ sprinting, catwalk }),
    playWaterSplash: (sprinting, crouched) => splashCalls.push({ sprinting, crouched }),
  };

  const controller = new PlayerController(camera, dummyDom, mapLoader, dummyAudio);
  controller.isInsideRoom2 = true;

  const ox = ROOM2_CONFIG.origin.x;
  const oz = ROOM2_CONFIG.origin.z;

  // Walk through entrance seepage puddle -> triggers water splash & monster noise radius
  controller.teleport(new THREE.Vector3(ox - 10.0, 30.0, oz + 5.0), 0.0);
  controller.keys.forward = true;
  for (let i = 0; i < 45; i++) {
    controller.update(1 / 30);
  }
  controller.keys.forward = false;

  assert.ok(splashCalls.length >= 1, 'Walking through Room 2 puddle must play water splash sound');
  assert.ok(controller.lastNoiseEvent, 'Moving in Room 2 must emit lastNoiseEvent for monster hearing');
  assert.equal(controller.lastNoiseEvent.type, 'water_splash');
  assert.equal(controller.lastNoiseEvent.radius, 15.0);

  // Standing inside recessed drainage trench settles at Y = 29.68 without bouncing back to 30.0
  controller.teleport(new THREE.Vector3(ox - 2.5, 29.7, oz), 0.0);
  for (let i = 0; i < 20; i++) {
    controller.update(1 / 60);
  }
  assert.ok(
    Math.abs(controller.position.y - (30.0 + ROOM2_CONFIG.drainageTrench.floorY)) < 0.03,
    `Player inside drainage trench should stand cleanly at sunken trench floor Y ~29.68 (got ${controller.position.y.toFixed(3)})`
  );

  // Standing on North catwalk deck at Y = 33.2 settles at Y = 33.2 and steps cleanly without water splash
  controller.teleport(new THREE.Vector3(ox + 1.0, 33.25, oz - 7.2), -Math.PI / 2);
  for (let i = 0; i < 20; i++) {
    controller.update(1 / 60);
  }
  assert.ok(Math.abs(controller.position.y - 33.2) < 0.05, `Catwalk deck must support player at Y=33.2 (got ${controller.position.y})`);
});

test('CullingSystem toggles Room2Interior, exterior door, and mapGroup visibility cleanly', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const culling = new CullingSystem(camera);

  const mapGroup = new THREE.Group();
  mapGroup.visible = true;
  const room2Interior = {
    group: new THREE.Group(),
    exteriorDoorGroup: new THREE.Group(),
  };
  room2Interior.group.visible = false;
  room2Interior.exteriorDoorGroup.visible = true;

  culling.update({
    isInsideRoom2: true,
    mapGroup,
    room2Interior,
    colliders: [],
  });
  assert.equal(mapGroup.visible, false, 'Exterior map must hide inside Room 2');
  assert.equal(room2Interior.group.visible, true, 'Room 2 interior must become visible on entry');
  assert.equal(room2Interior.exteriorDoorGroup.visible, false, 'Exterior door prop must hide inside Room 2');

  culling.update({
    isInsideRoom2: false,
    mapGroup,
    room2Interior,
    colliders: [],
  });
  assert.equal(mapGroup.visible, true, 'Exterior map must reappear on exit');
  assert.equal(room2Interior.group.visible, false, 'Room 2 interior must hide on exit');
  assert.equal(room2Interior.exteriorDoorGroup.visible, true, 'Exterior door prop must reappear outside');
});

test('Room2Fuse3EmptySpot hinged door sits flush on front-left housing corner and interior railings block falling off stairs/catwalks', async () => {
  const { TurbineInterior } = await import('./TurbineInterior.js');
  const { ReactorInterior } = await import('./ReactorInterior.js');

  // 1. Verify Room2Fuse3EmptySpot door hinge pivot aligns directly with front-left enclosure wall
  const scene2 = new THREE.Scene();
  const colliders2 = [];
  const room2 = new Room2Interior(scene2, colliders2);
  room2.group.visible = true;
  room2.group.updateMatrixWorld(true);

  const fuseBay = room2.group.getObjectByName('Room2Fuse3EmptySpot');
  const hinge = fuseBay.getObjectByName('Room2Fuse3DoorHinge');
  const doorLeaf = fuseBay.getObjectByName('Room2Fuse3DoorLeaf');
  assert.ok(hinge, 'Room2Fuse3DoorHinge pivot group must exist');
  assert.ok(doorLeaf, 'Room2Fuse3DoorLeaf mesh must exist');
  assert.ok(Math.abs(hinge.position.x - (-0.38)) < 0.01 && Math.abs(hinge.position.z - 0.13) < 0.01,
    'Door hinge pivot must attach cleanly to the front-left corner (-0.38, +0.13) of the fuse box housing');
  assert.ok(Math.abs(doorLeaf.position.x - 0.38) < 0.01,
    'Door leaf center must be offset by half-width from the hinge edge so closed rotation seals flush');

  // 2. Verify Room2 staircase & catwalk railing barriers stop player from walking off edge
  const r2Barriers = colliders2.filter((c) => c.userData && c.userData.isRailingBarrier);
  assert.ok(r2Barriers.length >= 13, `Room2 must register catwalk + dual staircase barriers (got ${r2Barriers.length})`);

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const dummyAudio = { playFootstep: () => {}, playWaterSplash: () => {}, updateStaminaPanting: () => {} };
  const ctrl2 = new PlayerController(
    camera,
    dummyDom,
    { colliders: colliders2, room2Interior: room2, playerSpawn: new THREE.Vector3(0, 0, 0), isCatwalkSurface: () => false },
    dummyAudio
  );
  ctrl2.isInsideRoom2 = true;
  const ox = ROOM2_CONFIG.origin.x;
  const oz = ROOM2_CONFIG.origin.z;

  // Standing mid-staircase (X_local = -11.9, Y = 31.6, Z_local = -7.2): walking North/South toward stair handrail must collide
  ctrl2.teleport(new THREE.Vector3(ox - 11.9, 31.6, oz - 7.2), 0);
  assert.equal(ctrl2._checkCollision(ox - 11.9, oz - 7.95), true, 'Room 2 North stair railing must block player');
  assert.equal(ctrl2._checkCollision(ox - 11.9, oz - 6.45), true, 'Room 2 South stair railing must block player');
  assert.equal(ctrl2._checkCollision(ox - 11.6, oz - 7.2), false, 'Walking cleanly up center of Room 2 stairs must remain clear');

  // Standing on Room 2 North catwalk (X_local = 0, Y = 33.2, Z_local = -7.2): walking through South catwalk railing must collide
  ctrl2.teleport(new THREE.Vector3(ox, 33.2, oz - 7.2), Math.PI);
  assert.equal(ctrl2._checkCollision(ox, oz - 6.4), true, 'Room 2 catwalk guardrail must block walking off edge');

  // 3. Verify Sector 3 TurbineInterior staircase & catwalk railing barriers block falling off
  const prevDoc = globalThis.document;
  const dummyCtx = new Proxy(
    { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', globalAlpha: 1 },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => ({ addColorStop: () => {} });
        }
        if (prop === 'createImageData') {
          return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
        }
        if (prop === 'measureText') {
          return () => ({ width: 20 });
        }
        return () => {};
      },
    }
  );
  globalThis.document = {
    createElement: () => ({ width: 128, height: 128, getContext: () => dummyCtx }),
  };
  let turb;
  const colliders3 = [];
  try {
    const scene3 = new THREE.Scene();
    turb = new TurbineInterior(scene3, colliders3);
  } finally {
    globalThis.document = prevDoc;
  }
  turb.group.visible = true;
  turb.group.updateMatrixWorld(true);
  const tBarriers = colliders3.filter((c) => c.userData && c.userData.isRailingBarrier);
  assert.ok(tBarriers.length >= 20, `TurbineInterior must register stair, landing, pedestal, and catwalk barriers (got ${tBarriers.length})`);

  const ctrl3 = new PlayerController(
    camera,
    dummyDom,
    { colliders: colliders3, playerSpawn: new THREE.Vector3(0, 0, 0), isCatwalkSurface: () => false },
    dummyAudio
  );
  ctrl3.isInsideSector3 = true;
  const tOx = turb.origin.x;
  const tOz = turb.origin.z;
  // Mid West pedestal staircase (X_local = -7.35, Y = 30.9, Z_local = -14.4): trying to step sideways off stairs must collide
  ctrl3.teleport(new THREE.Vector3(tOx - 7.35, 30.9, tOz - 14.4), 0);
  assert.equal(ctrl3._checkCollision(tOx - 8.15, tOz - 14.4), true, 'Turbine West stair outer railing must block player');
  assert.equal(ctrl3._checkCollision(tOx - 6.55, tOz - 14.4), true, 'Turbine West stair inner railing must block player');
  assert.equal(ctrl3._checkCollision(tOx - 7.35, tOz - 14.0), false, 'Center of Turbine West staircase must remain walkable');

  // 4. Verify Sector 2 ReactorInterior handrail barriers exist while preserving spent-fuel bridge path
  const sceneR = new THREE.Scene();
  const collidersR = [];
  const reactor = new ReactorInterior(sceneR, collidersR);
  reactor.group.visible = true;
  reactor.group.updateMatrixWorld(true);
  const rBarriers = collidersR.filter((c) => c.userData && c.userData.isRailingBarrier);
  assert.ok(rBarriers.length >= 16, `ReactorInterior must register pit and pool handrail barriers (got ${rBarriers.length})`);
});

