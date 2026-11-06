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

  // 1. Moving inside center aisle (X: 403 -> 404): should NOT collide
  assert.equal(
    controller._checkCollision(404.0, 400.0),
    false,
    'Player moving in aisle must not collide'
  );

  // 2. Moving into Pallet Rack structure (X: 405.5, Z: 400.0): MUST collide!
  assert.equal(
    controller._checkCollision(405.5, 400.0),
    true,
    'Player must collide with Pallet Rack structure at X: 405.5'
  );

  // 3. Moving deep into Pallet Rack (X: 406.4, Z: 402.0): MUST collide!
  assert.equal(
    controller._checkCollision(406.4, 402.0),
    true,
    'Player must collide when attempting to step into pallet rack shelves'
  );

  // 4. Moving into Radioactive waste drum bund (X: 403.5, Z: 392.0): MUST collide!
  assert.equal(
    controller._checkCollision(403.5, 392.0),
    true,
    'Player must collide with radioactive drum staging'
  );
});
