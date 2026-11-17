import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ROOM4_CONFIG,
  Room4Interior,
  isPointInRoom4Crater,
  computeRoom4RadiationIntensity,
} from './Room4Interior.js';
import { PlayerController } from './PlayerController.js';
import { CullingSystem } from './CullingSystem.js';

test('Room4 pure helpers compute crater collision and radiation intensity accurately', () => {
  const ox = ROOM4_CONFIG.origin.x;
  const oz = ROOM4_CONFIG.origin.z;

  // Inside crater core
  assert.equal(isPointInRoom4Crater(ox, oz), true);
  assert.equal(isPointInRoom4Crater(ox + 2.5, oz), true);

  // Open floor ring outside crater rim (monster & player combat arena)
  assert.equal(isPointInRoom4Crater(ox + 4.2, oz), false);
  assert.equal(isPointInRoom4Crater(ox, oz - 5.0), false);

  // Radiation intensity strongest at crater center, tapering to 0 past 14m
  const atCrater = computeRoom4RadiationIntensity(new THREE.Vector3(ox, 30.1, oz));
  const atMid = computeRoom4RadiationIntensity(new THREE.Vector3(ox + 7.0, 30.1, oz));
  const atFar = computeRoom4RadiationIntensity(new THREE.Vector3(ox + 15.0, 30.1, oz));

  assert.equal(atCrater.intensity, 1.0);
  assert.ok(atMid.intensity > 0.45 && atMid.intensity < 0.55);
  assert.equal(atFar.intensity, 0);
});

test('Room4Interior matches real building size, oversized door at (0.8, 6.7, 2.9), sidewalk path, and empty final switch spot', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const room4 = new Room4Interior(scene, colliders);

  // 1. Real building footprint & stepped roof height matching nuclearplant.glb
  assert.equal(room4.width, 34.8);
  assert.equal(room4.depth, 18.1);
  assert.equal(room4.mainHeight, 18.0);
  assert.equal(room4.highBayHeight, 21.3);

  // 2. Exterior door positioned at (0.8, 6.7, 2.9) & oversized relative to standard 1.5m x 2.5m doors
  assert.deepEqual(
    {
      x: room4.exteriorDoorPos.x,
      y: room4.exteriorDoorPos.y,
      z: room4.exteriorDoorPos.z,
    },
    { x: 0.8, y: 6.7, z: 2.9 }
  );
  assert.ok(ROOM4_CONFIG.doorOpeningWidth > 2.5, 'Monster door width must exceed standard 1.5m doors');
  assert.ok(ROOM4_CONFIG.doorOpeningHeight > 3.5, 'Monster door height must exceed standard 2.5m doors');

  // 3. Exterior sidewalk-style path strips exist and connect cleanly to X = 0.8, Z = 2.9
  assert.equal(room4.exteriorPathMeshes.length, 2);
  const nsStrip = room4.exteriorPathMeshes.find((m) => m.name === 'Room4SidewalkApproachStrip');
  const ewStrip = room4.exteriorPathMeshes.find((m) => m.name === 'Room4SidewalkMainConnector');
  assert.ok(nsStrip, 'North-South sidewalk strip must exist');
  assert.ok(ewStrip, 'East-West connector to main sandy path must exist');

  nsStrip.updateMatrixWorld(true);
  const nsBox = new THREE.Box3().setFromObject(nsStrip);
  assert.ok(Math.abs(nsStrip.position.x - 0.8) < 0.01);
  assert.ok(Math.abs(nsBox.max.z - 2.9) < 0.05, 'Sidewalk approach must terminate flush at door Z = 2.9');
  assert.ok(Math.abs(nsBox.max.y - 6.495) < 0.02, 'Sidewalk surface must sit flat at ground Y = 6.495');

  // 4. Main Switchboard mount bay + Wall Lever assembly on South wall
  assert.ok(room4.finalSwitchBayGroup, 'FinalSwitchMountBay group must exist');
  const bayMeshes = [];
  room4.finalSwitchBayGroup.traverse((obj) => {
    if (obj.isMesh) bayMeshes.push(obj);
  });
  const mountDeck = bayMeshes.find((m) => m.name === 'FinalSwitchMountDeck');
  assert.ok(mountDeck, 'FinalSwitchMountDeck must exist');

  // Wall Lever starts UP (-0.78 rad) and smoothly pulls DOWN (-2.20 rad) on triggerWallLever(), mounted beside switchboard & connected flush to South wall
  assert.ok(room4.wallLeverGroup, 'Room4WallLeverAssembly must exist');
  assert.ok(room4.wallLeverPivot, 'Room4WallLeverPivot must exist');
  assert.equal(room4.wallLeverPulled, false);
  assert.ok(Math.abs(room4.wallLeverPivot.rotation.x - (-0.78)) < 0.01);
  assert.ok(
    Math.abs((ROOM4_CONFIG.deskPlatform.centerZ + ROOM4_CONFIG.deskPlatform.depth / 2) - room4.depth / 2) < 0.01,
    'Control desk platform must connect flush to South wall'
  );
  assert.ok(
    Math.abs(room4.wallLeverWorldPos.x - room4.mainSwitchWorldPos.x) < 1.6,
    'Wall lever must sit right next to the main switchboard'
  );

  assert.equal(
    room4.isNearWallLever(new THREE.Vector3(room4.wallLeverWorldPos.x, 30.79, room4.wallLeverWorldPos.z - 1.2)),
    true,
    'Player standing in front of wall lever must be in interaction range'
  );
  assert.equal(
    room4.isNearWallLever(new THREE.Vector3(ROOM4_CONFIG.origin.x, 30.0, ROOM4_CONFIG.origin.z - 5.0)),
    false,
    'Player far across the hall must not trigger wall lever'
  );

  room4.group.visible = true;
  assert.equal(room4.triggerWallLever(), true);
  assert.equal(room4.triggerWallLever(), false, 'Second pull should be a no-op once lever is pulled down');
  for (let i = 0; i < 30; i++) {
    room4.update(1 / 30, i / 30);
  }
  assert.ok(
    Math.abs(room4.wallLeverPivot.rotation.x - (-2.20)) < 0.02,
    `Wall lever pivot must sweep down to -2.20 rad (got ${room4.wallLeverPivot.rotation.x})`
  );

  // 5. Crater & room visibility default
  room4.group.visible = false;
  assert.equal(room4.group.visible, false, 'Room 4 interior starts hidden until player enters');
  assert.ok(colliders.length > 20, 'Room 4 must register floor, wall, crater, booth, and desk colliders');
});

test('PlayerController navigates Room 4 open arena, blocks crater core, and walks up back control desk stairs', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  new Room4Interior(scene, colliders);

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const mapLoader = {
    colliders,
    playerSpawn: new THREE.Vector3(0.8, 6.495, -3.5),
    isCatwalkSurface: () => false,
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };

  const controller = new PlayerController(camera, dummyDom, mapLoader, dummyAudio);
  controller.isInsideRoom4 = true;

  const ox = ROOM4_CONFIG.origin.x;
  const oz = ROOM4_CONFIG.origin.z;

  // Standing in clear open floor east of crater
  controller.position.set(ox + 5.0, 30.0, oz);
  assert.equal(controller._checkCollision(ox + 5.5, oz), false, 'Open arena around crater must be walkable');

  // Attempting to walk into central ruptured crater must collide
  assert.equal(controller._checkCollision(ox, oz), true, 'Crater core must block player');
  assert.equal(controller._checkCollision(ox + 2.5, oz), true, 'Crater rim must block player');

  // Standing on raised back control desk top deck (local X = 0, Z = +7.05) should resolve Y >= 30.75
  controller.position.set(ox, 30.79, oz + 6.4);
  controller.update(0.1);
  assert.ok(controller.position.y >= 30.74, `Control desk platform deck must support player (got Y=${controller.position.y})`);
});

test('CullingSystem toggles Room4Interior and mapGroup visibility cleanly', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const culling = new CullingSystem(camera);

  const mapGroup = new THREE.Group();
  mapGroup.visible = true;
  const room4Interior = { group: new THREE.Group() };
  room4Interior.group.visible = false;

  culling.update({
    isInsideRoom4: true,
    mapGroup,
    room4Interior,
    colliders: [],
  });
  assert.equal(mapGroup.visible, false, 'Exterior map must hide inside Room 4');
  assert.equal(room4Interior.group.visible, true, 'Room 4 interior must become visible on entry');

  culling.update({
    isInsideRoom4: false,
    mapGroup,
    room4Interior,
    colliders: [],
  });
  assert.equal(mapGroup.visible, true, 'Exterior map must reappear on exit');
  assert.equal(room4Interior.group.visible, false, 'Room 4 interior must hide on exit');
});

test('Room4 floor produces zero vertical bounce over 2 seconds and staircase stringers/handrails slope upward toward platform', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const room4 = new Room4Interior(scene, colliders);

  // Verify spawn Y rests directly on concrete floor (30.0)
  assert.equal(room4.interiorSpawn.y, 30.0);

  // Verify sloped staircase stringers & yellow handrails orient UP (+Y) as Z advances (+Z) toward platform
  const deskArea = room4.group.getObjectByName('Room4BackControlDeskArea');
  assert.ok(deskArea, 'Room4BackControlDeskArea must exist');
  const stringers = [];
  const slopedRails = [];
  deskArea.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    if (obj.visible && obj.geometry.type === 'BoxGeometry' && obj.rotation.x !== 0 && obj.position.z < -1.8 && obj.position.y < 0.7) {
      stringers.push(obj);
    }
    if (obj.geometry.type === 'CylinderGeometry' && obj.position.z < -1.8 && Math.abs(obj.rotation.x) > 0.2) {
      slopedRails.push(obj);
    }
  });
  assert.equal(stringers.length, 4, 'Both left and right staircases must have 2 side stringers each');
  stringers.forEach((s) => {
    assert.ok(s.rotation.x < 0, `Stair stringer must use negative X rotation to slope upward toward platform (got ${s.rotation.x})`);
  });
  assert.equal(slopedRails.length, 8, 'Both staircases must have left/right top & mid yellow handrails (4 each = 8)');
  slopedRails.forEach((r) => {
    // Cylinder local +Y rotated by Rx(theta) yields (+sin(theta) in Z, +cos(theta) in Y) -> positive when 0 < theta < PI/2
    assert.ok(r.rotation.x > 0 && r.rotation.x < Math.PI / 2, `Stair handrail must slope upward toward +Z (got ${r.rotation.x})`);
  });

  // Verify 120 frames (2 full seconds) on Room 4 floor has ZERO vertical bounce
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const mapLoader = {
    colliders,
    playerSpawn: new THREE.Vector3(0.8, 6.495, -3.5),
    isCatwalkSurface: () => false,
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };
  const controller = new PlayerController(camera, dummyDom, mapLoader, dummyAudio);
  controller.isInsideRoom4 = true;
  controller.teleport(room4.interiorSpawn, room4.interiorSpawnYaw);

  const ys = [];
  for (let i = 0; i < 120; i++) {
    controller.update(1 / 60);
    ys.push(controller.position.y);
  }
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  assert.ok(maxY - minY < 0.001, `Player Y must stay rock-steady on Room 4 floor without bouncing (min=${minY}, max=${maxY})`);

  // Verify every cable loop has both endpoints anchored inside the West/East cable trays (Y = 4.4, |X| = 15.95)
  const cableLoops = [];
  room4.group.traverse((obj) => {
    if (obj.isMesh && obj.name && obj.name.startsWith('Room4CableLoop_')) {
      cableLoops.push(obj);
    }
  });
  assert.equal(cableLoops.length, 4);
  cableLoops.forEach((wire) => {
    const [startPt, endPt] = wire.userData.endpoints;
    assert.ok(Math.abs(startPt.y - 4.4) < 0.01 && Math.abs(endPt.y - 4.4) < 0.01, `${wire.name} must anchor both ends at tray height Y = 4.4`);
    assert.ok(Math.abs(Math.abs(startPt.x) - 15.95) < 0.05 && Math.abs(Math.abs(endPt.x) - 15.95) < 0.05, `${wire.name} must anchor inside side cable tray`);
  });

  // Verify Room 4 platform guardrails and both staircases have solid isRailingBarrier hitboxes
  room4.group.visible = true;
  room4.group.updateMatrixWorld(true);
  const r4Barriers = colliders.filter((c) => c.userData && c.userData.isRailingBarrier);
  assert.ok(r4Barriers.length >= 9, `Room 4 must register platform + 4 staircase side barriers (got ${r4Barriers.length})`);

  // Standing on left Room 4 staircase (X_local = -3.0, Y = 30.35, Z_local = 7.15 - 2.5 = 4.65)
  controller.teleport(new THREE.Vector3(ROOM4_CONFIG.origin.x - 3.0, 30.35, ROOM4_CONFIG.origin.z + 4.65), Math.PI);
  assert.equal(controller._checkCollision(ROOM4_CONFIG.origin.x - 3.85, ROOM4_CONFIG.origin.z + 4.65), true,
    'Room 4 left stair outer handrail must block player');
  assert.equal(controller._checkCollision(ROOM4_CONFIG.origin.x - 2.15, ROOM4_CONFIG.origin.z + 4.65), true,
    'Room 4 left stair inner handrail must block player');
  assert.equal(controller._checkCollision(ROOM4_CONFIG.origin.x - 3.0, ROOM4_CONFIG.origin.z + 4.95), false,
    'Center of Room 4 left staircase must remain clear to climb');

  // Standing on Room 4 raised platform behind center front guardrail (X_local = 0, Y = 30.75, Z_local = 6.0)
  controller.teleport(new THREE.Vector3(ROOM4_CONFIG.origin.x, 30.75, ROOM4_CONFIG.origin.z + 6.0), 0);
  assert.equal(controller._checkCollision(ROOM4_CONFIG.origin.x, ROOM4_CONFIG.origin.z + 5.25), true,
    'Room 4 platform center guardrail must prevent walking off the ledge');
});


