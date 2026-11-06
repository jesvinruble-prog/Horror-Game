import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DogCompanion } from './DogCompanion.js';

test('DogCompanion initializes at requested coordinates (-3.1, 6.4, 94.4)', () => {
  const scene = new THREE.Scene();
  const dog = new DogCompanion(scene, null, new THREE.Vector3(-3.1, 6.4, 94.4));

  assert.equal(dog.position.x, -3.1, 'X coordinate must be -3.1');
  assert.equal(dog.position.y, 6.4, 'Y coordinate must be 6.4');
  assert.equal(dog.position.z, 94.4, 'Z coordinate must be 94.4');

  // Verify group is added to scene
  assert.equal(scene.children.includes(dog.group), true, 'Dog group must be attached to scene');

  // Verify distance calculation
  const dist = dog.getDistanceTo(new THREE.Vector3(-3.1, 6.4, 94.4));
  assert.equal(Math.round(dist), 0, 'Distance to own coordinate should be 0');

  const playerPos = new THREE.Vector3(0, 6.46, 95);
  const distToGate = dog.getDistanceTo(playerPos);
  assert.ok(distToGate < 4.0, 'Dog should be near gate access road');
});

test('DogCompanion.selectRandomAnimationIndex returns valid index and avoids exact repeat', () => {
  const totalCount = 5;

  // Test across multiple runs
  for (let i = 0; i < 20; i++) {
    const prev = i % 5;
    const chosen = DogCompanion.selectRandomAnimationIndex(totalCount, prev);
    assert.ok(chosen >= 0 && chosen < totalCount, 'Chosen index must be within range [0, 4]');
    assert.notEqual(chosen, prev, 'Chosen index must differ from previous index to guarantee different refresh animation');
  }

  // Single count edge case
  assert.equal(DogCompanion.selectRandomAnimationIndex(1, 0), 0);
  assert.equal(DogCompanion.selectRandomAnimationIndex(0, null), 0);
});
