import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  Flashlight,
  FLASHLIGHT_MAX_INTENSITY,
  FLASHLIGHT_MAX_DISTANCE,
  FLASHLIGHT_MIN_DISTANCE,
  FLASHLIGHT_PENUMBRA,
  FLASHLIGHT_DECAY,
  computeFlashlightBeamState,
  computeWallSafeBeamOrigin,
} from './Flashlight.js';

test('computeFlashlightBeamState models physical inverse-square attenuation, battery radius shrink, and cutoffs', () => {
  const full = computeFlashlightBeamState({ isOn: true, battery: 100 });
  assert.equal(full.active, true);
  assert.equal(full.intensity, FLASHLIGHT_MAX_INTENSITY);
  assert.equal(full.distance, FLASHLIGHT_MAX_DISTANCE);
  assert.ok(full.spillIntensity > 0.5);

  const half = computeFlashlightBeamState({ isOn: true, battery: 50 });
  assert.ok(half.intensity < full.intensity);
  assert.ok(half.distance < full.distance && half.distance > FLASHLIGHT_MIN_DISTANCE);

  const low = computeFlashlightBeamState({ isOn: true, battery: 5 });
  assert.ok(low.intensity < half.intensity && low.intensity > 0);
  assert.ok(low.distance < half.distance);

  const flicker = computeFlashlightBeamState({ isOn: true, battery: 10, isFlickering: true });
  assert.ok(flicker.intensity < low.intensity);

  const off = computeFlashlightBeamState({ isOn: false, battery: 100 });
  assert.equal(off.active, false);
  assert.equal(off.intensity, 0);
  assert.equal(off.spillIntensity, 0);

  const empty = computeFlashlightBeamState({ isOn: true, battery: 0 });
  assert.equal(empty.active, false);
  assert.equal(empty.intensity, 0);

  const carryingFuse = computeFlashlightBeamState({ isOn: true, battery: 100, isCarryingFuse: true });
  assert.equal(carryingFuse.active, false);
  assert.equal(carryingFuse.intensity, 0);
});

test('computeWallSafeBeamOrigin uses exact nozzle position when clear and clamps safely before walls', () => {
  const eye = new THREE.Vector3(0, 1.6, 0);
  const nozzle = new THREE.Vector3(0.2, 1.4, -0.6);

  // Clear air -> exact 3D flashlight nozzle position
  const clearOrigin = computeWallSafeBeamOrigin(eye, nozzle, null);
  assert.ok(clearOrigin.distanceTo(nozzle) < 1e-6);

  // Distant hit past nozzle -> exact nozzle position
  const farOrigin = computeWallSafeBeamOrigin(eye, nozzle, 2.5);
  assert.ok(farOrigin.distanceTo(nozzle) < 1e-6);

  // Wall closer than nozzle (0.35m) -> pulls origin back before wall to prevent bleed
  const clampedOrigin = computeWallSafeBeamOrigin(eye, nozzle, 0.35);
  const clampedDist = clampedOrigin.distanceTo(eye);
  assert.ok(clampedDist < 0.35 && clampedDist > 0.1, `Expected origin pulled in front of wall, got ${clampedDist}`);
});

test('Flashlight attaches SpotLight and nozzle spill in world scene space and tracks 3D nozzle anchor in 1st & 3rd person', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.08, 300);
  scene.add(camera);
  camera.position.set(10, 8, 20);
  camera.updateMatrixWorld(true);

  const flashlight = new Flashlight(camera, { playFlashlightClick: () => {} }, { scene });

  // World-space attachment so exterior culling never hides the beam and 3rd person aims from hand
  assert.equal(flashlight.worldLightGroup.parent, scene);
  assert.equal(flashlight.spotLight.parent, flashlight.worldLightGroup);
  assert.equal(flashlight.spotLightTarget.parent, flashlight.worldLightGroup);
  assert.equal(flashlight.ambientSpill.parent, flashlight.worldLightGroup);

  // Physical fade tuning (inverse-square decay = 2.0, soft radial penumbra, finite radius)
  assert.equal(flashlight.spotLight.decay, FLASHLIGHT_DECAY);
  assert.equal(flashlight.spotLight.penumbra, FLASHLIGHT_PENUMBRA);
  assert.equal(flashlight.spotLight.distance, FLASHLIGHT_MAX_DISTANCE);

  // Sync to a custom 3D held-flashlight nozzle anchor anywhere in the world
  const handGroup = new THREE.Group();
  handGroup.position.set(35.5, 7.6, 64.2);
  scene.add(handGroup);
  const nozzleAnchor = new THREE.Object3D();
  nozzleAnchor.position.set(0.15, 0.1, -0.25);
  handGroup.add(nozzleAnchor);

  const aimForward = new THREE.Vector3(0, 0, -1);
  flashlight.syncWorldBeam({
    nozzleAnchor,
    camera,
    viewMode: 'third',
    aimOrigin: new THREE.Vector3(35.0, 7.8, 65.0),
    aimForward,
  });

  const expectedNozzle = new THREE.Vector3();
  nozzleAnchor.getWorldPosition(expectedNozzle);
  assert.ok(flashlight.spotLight.position.distanceTo(expectedNozzle) < 1e-5);
  assert.ok(flashlight.ambientSpill.position.distanceTo(expectedNozzle) < 1e-5);
  assert.ok(flashlight.spotLightTarget.position.z < expectedNozzle.z - 10);

  // Toggling OFF cuts intensity strictly to 0 and back ON restores beam
  flashlight.turnOff();
  assert.equal(flashlight.spotLight.intensity, 0);
  assert.equal(flashlight.ambientSpill.intensity, 0);
  flashlight.turnOn();
  assert.equal(flashlight.spotLight.intensity, FLASHLIGHT_MAX_INTENSITY);
});
