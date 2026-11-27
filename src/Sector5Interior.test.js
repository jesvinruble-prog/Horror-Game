import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Sector5Interior } from './Sector5Interior.js';
import { PlayerController } from './PlayerController.js';
import { FuseManager } from './FuseManager.js';

test('Sector5Interior mounts wall lever beside fusebox and sweeps smoothly downward on triggerWallLever()', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const s5 = new Sector5Interior(scene, colliders);

  assert.equal(s5.group.visible, false, 'Sector 5 interior starts hidden until player enters');
  assert.ok(s5.wallLeverGroup, 'Sector5WallLeverAssembly must exist');
  assert.ok(s5.wallLeverPivot, 'Sector5WallLeverPivot must exist');
  assert.equal(s5.wallLeverPulled, false);
  assert.ok(
    Math.abs(s5.wallLeverPivot.rotation.x - 0.78) < 0.01,
    `Wall lever pivot must start angled UP & OUT (+0.78 rad), got ${s5.wallLeverPivot.rotation.x}`
  );
  assert.ok(
    Math.abs(s5.wallLeverWorldPos.x - s5.fuseboxWorldPos.x) < 1.5,
    'Wall lever must sit right next to the Sector 5 fusebox'
  );

  // Proximity checks
  assert.equal(
    s5.isNearWallLever(new THREE.Vector3(399.3, 30.1, 390.6)),
    true,
    'Player standing directly in front of lever/fusebox must be in range'
  );
  assert.equal(
    s5.isNearWallLever(new THREE.Vector3(400.0, 30.1, 405.0)),
    false,
    'Player near South aisle/exit must not trigger wall lever'
  );

  // LED initial state (Red armed bright, Green engaged dim)
  assert.ok(s5.wallLeverArmedLedMat.emissiveIntensity > 1.5);
  assert.ok(s5.wallLeverEngagedLedMat.emissiveIntensity < 0.5);

  // Trigger lever once; second trigger is a no-op
  s5.group.visible = true;
  assert.equal(s5.triggerWallLever(), true);
  assert.equal(s5.triggerWallLever(), false, 'Second trigger must return false once pulled');
  assert.equal(s5.wallLeverPulled, true);
  assert.ok(s5.wallLeverArmedLedMat.emissiveIntensity < 0.5, 'Armed red LED must dim after pull');
  assert.ok(s5.wallLeverEngagedLedMat.emissiveIntensity > 2.0, 'Engaged green LED must illuminate after pull');

  // Advance update loop through full sweep (~0.32s+) and settle
  for (let i = 0; i < 30; i++) {
    s5.update(1 / 30, i / 30);
  }
  assert.ok(
    Math.abs(s5.wallLeverPivot.rotation.x - 2.20) < 0.02,
    `Wall lever pivot must sweep down to +2.20 rad (got ${s5.wallLeverPivot.rotation.x})`
  );
  assert.ok(s5.wallLeverEngagedAge > 0.4, 'wallLeverEngagedAge should accumulate after sweep finishes');
});

test('PlayerController blocks Sector 5 North fusebox/lever wall housing while keeping front approach walkable', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  new Sector5Interior(scene, colliders);

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const mapLoader = {
    colliders,
    playerSpawn: new THREE.Vector3(40.38, 6.46, 31.2),
    isCatwalkSurface: () => false,
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };

  const controller = new PlayerController(camera, dummyDom, mapLoader, dummyAudio);
  controller.isInsideSector5 = true;
  controller.position.set(399.5, 30.1, 391.0);

  // Walking in front of the lever, fusebox, and 3-fuse receptacle is unobstructed
  assert.equal(controller._checkCollision(399.3, 390.6), false, 'Floor directly in front of lever must be walkable');
  assert.equal(controller._checkCollision(401.42, 390.5), false, 'Floor directly in front of 3-fuse receptacle must be walkable');

  // Walking directly into the wall lever / fusebox / receptacle backing cabinet collides
  assert.equal(controller._checkCollision(398.95, 389.5), true, 'Wall lever housing must block player');
  assert.equal(controller._checkCollision(400.1, 389.5), true, 'Fusebox housing must block player');
  assert.equal(controller._checkCollision(401.42, 389.5), true, '3-fuse receptacle housing must block player');

  // Radioactive bund shifted East to X:[402.3..406.5] still blocks player at (403.5, 392.0)
  assert.equal(controller._checkCollision(403.5, 392.0), true, 'Shifted radioactive staging bund must still collide');
});

test('Sector5Interior 3-fuse receptacle + wall lever power yard floodlights & consumeHeldFuse restores flashlight', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const s5 = new Sector5Interior(scene, colliders);

  const callbackStates = [];
  s5.onFloodlightsPoweredChange = (on) => callbackStates.push(on);

  assert.equal(s5.insertedFuseCount, 0);
  assert.equal(s5.getAct1PowerState().yardFloodlightsActive, false);
  assert.equal(s5.isNearFuseReceptacle(new THREE.Vector3(401.42, 30.1, 390.5)), true);

  // Pull lever before fuses are all socketed -> floodlights stay OFF
  s5.triggerWallLever();
  assert.equal(s5.getAct1PowerState().leverPulled, true);
  assert.equal(s5.getAct1PowerState().yardFloodlightsActive, false);
  assert.equal(callbackStates.length, 0);

  // Insert fuses 1, 2, then 3 -> floodlights power ON upon 3rd fuse
  assert.equal(s5.insertNextFuse(), 0);
  assert.equal(s5.getAct1PowerState().yardFloodlightsActive, false);
  assert.equal(s5.insertNextFuse(), 1);
  assert.equal(s5.getAct1PowerState().yardFloodlightsActive, false);
  assert.equal(s5.insertNextFuse(), 2);
  assert.equal(s5.insertedFuseCount, 3);
  assert.equal(s5.getAct1PowerState().yardFloodlightsActive, true);
  assert.deepEqual(callbackStates, [true]);
  assert.equal(s5.insertNextFuse(), -1, 'Fourth fuse insert must return -1 when bays are full');

  // Verify FuseManager.consumeHeldFuse switches heldItem from fuse back to flashlight
  const dummyFlashlight = {
    viewmodelGroup: { visible: false },
    _updateLightIntensity: () => {},
  };
  const fakeFuseMgr = {
    heldItem: 'fuse',
    fuseViewmodelGroup: { visible: true },
    audioManager: { playFlashlightClick: () => {} },
  };
  const consumed = FuseManager.prototype.consumeHeldFuse.call(fakeFuseMgr, dummyFlashlight);
  assert.equal(consumed, true);
  assert.equal(fakeFuseMgr.heldItem, 'flashlight');
  assert.equal(fakeFuseMgr.fuseViewmodelGroup.visible, false);
  assert.equal(dummyFlashlight.viewmodelGroup.visible, true);
  assert.equal(FuseManager.prototype.consumeHeldFuse.call(fakeFuseMgr, dummyFlashlight), false);
});

test('Sector5Interior Safe-Room Scrubber drains 90s battery and animates South airlock blast shutter', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const s5 = new Sector5Interior(scene, colliders);

  assert.equal(s5.scrubberActive, false);
  assert.equal(s5.scrubberBatterySeconds, 90.0);
  assert.equal(s5.isNearScrubberPanel(new THREE.Vector3(401.9, 30.1, 410.5)), true);
  assert.ok(Math.abs(s5.scrubberBlastDoorMesh.position.y - 3.65) < 0.02, 'Blast shutter starts raised open');

  const sealed = s5.toggleSafeRoomScrubber();
  assert.equal(sealed.active, true);
  assert.equal(sealed.changed, true);

  // Simulate 10 seconds active: battery drains to 80s and shutter lowers to closed height 1.17
  for (let i = 0; i < 20; i++) {
    s5.update(0.5, i * 0.5);
  }
  assert.ok(Math.abs(s5.scrubberBatterySeconds - 80.0) < 0.01, `Expected 80s battery left, got ${s5.scrubberBatterySeconds}`);
  assert.ok(Math.abs(s5.scrubberBlastDoorMesh.position.y - 1.17) < 0.02, 'Blast shutter must lower to sealed position');

  // Drain remaining 80s -> scrubber auto-opens at 0s and refuses re-arm
  for (let i = 0; i < 165; i++) {
    s5.update(0.5, 10 + i * 0.5);
  }
  assert.equal(s5.scrubberBatterySeconds, 0);
  assert.equal(s5.scrubberActive, false);
  assert.ok(Math.abs(s5.scrubberBlastDoorMesh.position.y - 3.65) < 0.05, 'Blast shutter must reopen once battery depletes');
  const retry = s5.toggleSafeRoomScrubber();
  assert.equal(retry.changed, false);
  assert.equal(retry.active, false);
});

