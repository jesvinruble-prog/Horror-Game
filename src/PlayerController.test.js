import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerController } from './PlayerController.js';

test('PlayerController blocks movement into Sector 5 pallet rack hitbox', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const dummyMapLoader = {
    colliders: [],
    playerSpawn: new THREE.Vector3(400, 30.1, 400),
    isCatwalkSurface: () => false
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };

  const controller = new PlayerController(camera, dummyDom, dummyMapLoader, dummyAudio);
  controller.isInsideSector5 = true;
  controller.position.set(403.0, 30.1, 400.0); // Standing in center warehouse aisle facing East

  // 1. Moving inside center aisle (X: 403 -> 406): should NOT collide
  assert.equal(
    controller._checkCollision(406.0, 400.0),
    false,
    'Player moving in aisle must not collide'
  );

  // 2. Moving into Pallet Rack structure at East wall (X: 407.3, Z: 400.0): MUST collide!
  assert.equal(
    controller._checkCollision(407.3, 400.0),
    true,
    'Player must collide with Pallet Rack structure at X: 407.3'
  );

  // 3. Moving deep into Pallet Rack (X: 408.0, Z: 402.0): MUST collide!
  assert.equal(
    controller._checkCollision(408.0, 402.0),
    true,
    'Player must collide when attempting to step into pallet rack shelves'
  );

  // 4. Moving into Radioactive waste drum bund (X: 403.5, Z: 392.0): MUST collide!
  assert.equal(
    controller._checkCollision(403.5, 392.0),
    true,
    'Player must collide with radioactive drum staging'
  );

  // 5. Ground elevation in Sector 5 is strictly locked to concrete floor at Y = 30.1
  controller.update(0.1);
  assert.equal(controller.position.y, 30.1, 'Floor elevation in Sector 5 must remain 30.1');
});

test('PlayerController applies fast mouse flicks immediately without snapping back and rejects bogus pointer-warp spikes', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const dummyMapLoader = {
    colliders: [],
    playerSpawn: new THREE.Vector3(35, 6.46, 65),
    isCatwalkSurface: () => false
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };

  const controller = new PlayerController(camera, dummyDom, dummyMapLoader, dummyAudio);
  controller.isLocked = true;
  controller.yaw = 0;
  controller.pitch = 0;
  controller._updateCameraRotation();

  // Fast legitimate flick (4x 300px events = ~151 deg)
  for (let i = 0; i < 4; i++) {
    controller._onMouseMove({ movementX: 300, movementY: -40 });
  }
  const expectedYaw = -4 * 300 * controller.mouseSensitivity;
  assert.ok(Math.abs(controller.yaw - expectedYaw) < 1e-6, 'Fast mouse flicks must accumulate full yaw immediately');

  // Tick frame update: yaw must NEVER drift or snap back
  controller.update(0.016);
  assert.ok(Math.abs(controller.yaw - expectedYaw) < 1e-6, 'Yaw must stay steady after update() without snapping back');

  // Bogus Chromium pointer-lock recenter edge-warp spike (+1440px in a single event) must be ignored
  controller._onMouseMove({ movementX: 1440, movementY: 0 });
  assert.ok(Math.abs(controller.yaw - expectedYaw) < 1e-6, 'Bogus >700px single-event pointer-warp spike must be ignored');
});

