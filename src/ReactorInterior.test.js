import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ReactorInterior,
  REACTOR_VALVE_HOLD_SECONDS,
  REACTOR_STEAM_EMITTERS,
  computeReactorSteamHissIntensity,
} from './ReactorInterior.js';

test('ReactorInterior mounts Double-Lock Valves A & B on opposite pipes with 5.0s hold-to-lock and release decay', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const reactor = new ReactorInterior(scene, colliders);

  assert.equal(REACTOR_VALVE_HOLD_SECONDS, 5.0);
  assert.ok(reactor.valves.A && reactor.valves.B, 'Both Double-Lock Valves A & B must be initialized');
  assert.notEqual(
    Math.sign(reactor.valves.A.worldPos.z - 400.0),
    Math.sign(reactor.valves.B.worldPos.z - 400.0),
    'Valves A and B must sit on opposite North/South chambers of the Reactor Containment complex'
  );
  assert.equal(reactor.areBothValvesVented(), false);

  // Proximity detection at Valve A and Valve B
  const standA = new THREE.Vector3(reactor.valves.A.worldPos.x - 1.2, 30.1, reactor.valves.A.worldPos.z);
  const standB = new THREE.Vector3(reactor.valves.B.worldPos.x + 1.2, 30.1, reactor.valves.B.worldPos.z);
  assert.equal(reactor.getNearbyValve(standA), 'A');
  assert.equal(reactor.getNearbyValve(standB), 'B');
  assert.equal(reactor.getNearbyValve(new THREE.Vector3(550.0, 30.1, 400.0)), null);

  // Partial hold for 2.5s reaches 50% without locking, then decays when released
  reactor.setValveHoldState('A', true, 2.5);
  assert.ok(Math.abs(reactor.valves.A.progress - 0.5) < 0.01);
  assert.equal(reactor.valves.A.locked, false);

  reactor.setValveHoldState('A', false, 0);
  reactor.update(1.0);
  assert.ok(reactor.valves.A.progress < 0.25, `Released incomplete valve should decay (got ${reactor.valves.A.progress})`);

  // Full 5.0s continuous hold locks Valve A permanently
  reactor.setValveHoldState('A', true, 5.0);
  assert.equal(reactor.valves.A.progress, 1.0);
  assert.equal(reactor.valves.A.locked, true);
  reactor.setValveHoldState('A', false, 0);
  reactor.update(2.0);
  assert.equal(reactor.valves.A.locked, true, 'Locked valve must remain vented after release');
  assert.equal(reactor.areBothValvesVented(), false, 'Venting requires both A and B');

  // Lock Valve B as well
  reactor.setValveHoldState('B', true, 5.0);
  assert.equal(reactor.areBothValvesVented(), true);
});

test('ReactorInterior steam emitters animate and compute accurate Geiger-masking intensity', () => {
  const scene = new THREE.Scene();
  const colliders = [];
  const reactor = new ReactorInterior(scene, colliders);

  assert.equal(REACTOR_STEAM_EMITTERS.length, 3);
  assert.equal(reactor.steamPlumes.length, 9, '3 steam jet cones per emitter (9 plumes total)');

  // Standing directly beside Emitter 1 produces strong Geiger masking (~1.0)
  const nearEmitter = new THREE.Vector3(
    REACTOR_STEAM_EMITTERS[0].x,
    30.1,
    REACTOR_STEAM_EMITTERS[0].z
  );
  const highIntensity = computeReactorSteamHissIntensity(nearEmitter);
  assert.ok(highIntensity > 0.9, `Expected high steam masking near pipe leak, got ${highIntensity}`);
  assert.equal(reactor.getSteamHissIntensity(nearEmitter), highIntensity);

  // Standing outside Dome 1 vestibule airlock produces 0 steam masking
  const airlockPos = new THREE.Vector3(538.5, 30.1, 416.92);
  assert.equal(computeReactorSteamHissIntensity(airlockPos), 0);

  // Per-frame update animates plume opacities without error
  reactor.update(0.1);
  assert.ok(reactor.steamPlumes[0].mat.opacity > 0.05);
});
