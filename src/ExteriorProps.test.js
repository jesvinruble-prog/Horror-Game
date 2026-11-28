import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ExteriorPropsManager,
  STUN_PANEL_COOLDOWN_SECONDS,
  FLOODLIGHT_TOWER_CONFIGS,
  WALL_STUN_PANEL_CONFIGS,
  ESCAPE_TRUCK_CONFIG,
  isPointOnExteriorGravel,
  getExteriorFootstepNoiseRadius,
  computeEscapeTruckTailgateWorldPos,
} from './ExteriorProps.js';
import { PlayerController } from './PlayerController.js';

test('Exterior gravel zones classify paths & substation yard and emit gravel_crunch footsteps', () => {
  // Substation yard gravel beside Sector 5
  const yardGravel = isPointOnExteriorGravel(38.0, 28.0);
  assert.equal(yardGravel.onGravel, true);
  assert.equal(yardGravel.zoneName, 'SubstationGravelYard');

  // South concrete delivery pad at Escape Truck is NOT gravel
  const concretePad = isPointOnExteriorGravel(39.5, 53.5);
  assert.equal(concretePad.onGravel, false);

  // Noise radius rules: crouch = 0m, gravel walk/sprint > concrete
  assert.equal(getExteriorFootstepNoiseRadius(false, true, true), 0);
  assert.ok(getExteriorFootstepNoiseRadius(false, false, true) > getExteriorFootstepNoiseRadius(false, false, false));
  assert.ok(getExteriorFootstepNoiseRadius(true, false, true) > getExteriorFootstepNoiseRadius(false, false, true));

  // PlayerController exterior gravel footstep integration
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  let gravelCalls = 0;
  let normalCalls = 0;
  const dummyAudio = {
    playFootstep: () => { normalCalls++; },
    playGravelFootstep: () => { gravelCalls++; },
    updateStaminaPanting: () => {},
  };
  const controller = new PlayerController(
    camera,
    dummyDom,
    { colliders: [], usingFallback: true, playerSpawn: new THREE.Vector3(38.0, 6.43, 28.0), isCatwalkSurface: () => false },
    dummyAudio
  );
  controller.teleport(new THREE.Vector3(38.0, 6.43, 28.0), 0);
  controller.keys.forward = true;
  for (let i = 0; i < 35; i++) {
    controller.update(0.05);
  }
  assert.ok(gravelCalls > 0, 'Walking in exterior gravel yard must invoke playGravelFootstep');
  assert.equal(controller.lastNoiseEvent?.type, 'gravel_crunch');
  assert.equal(controller.lastNoiseEvent?.radius, 14.0);
  assert.equal(normalCalls, 0);
});

test('ExteriorPropsManager builds 3 shadow-casting 90-degree City Streetlights (Standby -> ON -> Blackout) with infinite range until blocked', () => {
  const parentGroup = new THREE.Group();
  const colliders = [];
  const props = new ExteriorPropsManager(parentGroup, colliders);

  assert.equal(props.floodlightTowers.length, FLOODLIGHT_TOWER_CONFIGS.length);
  assert.equal(props.floodlightTowers.length, 3);
  assert.equal(props.floodlightsActive, false);
  assert.equal(props.isBlackout, false);

  for (const t of props.floodlightTowers) {
    assert.equal(t.light.isSpotLight, true, 'Streetlight must use a directional downward SpotLight');
    assert.ok(
      t.light.intensity > 25.0 && t.light.intensity < 90.0,
      `Streetlight must start in dim horror standby pool (got ${t.light.intensity})`
    );
    assert.equal(t.light.castShadow, true, 'Streetlight must cast shadows so light stops at walls');
    assert.equal(t.light.distance, 0, 'Streetlight distance must be 0 (infinite until blocked)');
    assert.equal(t.coneMeshes.length, 0, 'Streetlight must not render fake translucent cone meshes');
    assert.ok(t.lensMats[0].emissiveIntensity > 1.0);
  }

  props.setYardFloodlightsActive(true);
  assert.equal(props.floodlightsActive, true);
  for (const t of props.floodlightTowers) {
    assert.ok(t.light.intensity > 100.0, 'Streetlight SpotLight must illuminate strongly when powered ON');
    assert.ok(t.lensMats[0].emissiveIntensity > 2.5);
  }

  props.setBlackout(true);
  assert.equal(props.isBlackout, true);
  for (const t of props.floodlightTowers) {
    assert.equal(t.light.intensity, 0.0, 'Streetlight must cut completely during Blackout');
    assert.equal(t.lensMats[0].emissiveIntensity, 0.0);
  }

  props.setBlackout(false);
  props.setYardFloodlightsActive(false);
  for (const t of props.floodlightTowers) {
    assert.ok(t.light.intensity > 25.0 && t.light.intensity < 90.0);
  }
});

test('ExteriorPropsManager places 4 Wall Stun Panels with 120s cooldown, arc flash, and lever throw', () => {
  const parentGroup = new THREE.Group();
  const colliders = [];
  const props = new ExteriorPropsManager(parentGroup, colliders);

  assert.equal(props.stunPanels.length, WALL_STUN_PANEL_CONFIGS.length);
  assert.equal(props.stunPanels.length, 4);

  const panel = props.stunPanels[0];
  const standNear = new THREE.Vector3(panel.worldPos.x, panel.worldPos.y - 1.45, panel.worldPos.z + 1.1);
  assert.equal(props.getNearbyStunPanel(standNear)?.id, panel.id);

  // Trigger armed panel -> enters 120s cooldown & fires flash light
  const first = props.triggerStunPanel(panel.id);
  assert.equal(first.triggered, true);
  assert.equal(first.cooldownRemaining, STUN_PANEL_COOLDOWN_SECONDS);
  assert.ok(panel.flashLight.intensity > 3.0);

  // Retriggering while recharging fails
  const second = props.triggerStunPanel(panel.id);
  assert.equal(second.triggered, false);

  // Lever sweeps down & arc flash decays over 0.7s
  for (let i = 0; i < 14; i++) {
    props.update(0.05);
  }
  assert.equal(panel.flashLight.intensity, 0);
  assert.ok(panel.leverPivot.rotation.x > 1.8, `Stun lever should swing down (got ${panel.leverPivot.rotation.x})`);

  // Advance remaining cooldown to 0 -> re-arms lever back up
  props.update(120.0);
  assert.equal(panel.cooldownRemaining, 0);
  for (let i = 0; i < 14; i++) {
    props.update(0.05);
  }
  assert.ok(panel.leverPivot.rotation.x < 0.85, 'Re-armed stun lever should return upward');
});

test('ExteriorPropsManager places Area 5 White Escape Truck with tailgate zone, collider, and rear door animation', () => {
  const parentGroup = new THREE.Group();
  const colliders = [];
  const props = new ExteriorPropsManager(parentGroup, colliders);

  assert.ok(props.escapeTruckGroup, 'Escape Truck group must be built');
  assert.ok(
    Math.hypot(
      props.escapeTruckGroup.position.x - ESCAPE_TRUCK_CONFIG.pos.x,
      props.escapeTruckGroup.position.z - ESCAPE_TRUCK_CONFIG.pos.z
    ) < 0.01
  );

  // Tailgate boarding zone accuracy
  const tailgate = computeEscapeTruckTailgateWorldPos(ESCAPE_TRUCK_CONFIG.pos.y);
  assert.equal(props.isNearEscapeTruckTailgate(tailgate), true);
  assert.equal(props.isNearEscapeTruckTailgate(new THREE.Vector3(0, 6.43, 0)), false);

  // Truck chassis registered collider
  assert.ok(
    colliders.some((c) => c.parent === props.escapeTruckGroup),
    'Escape truck must register a solid body collider'
  );

  // Verify no artificial CircleGeometry shadow disc under the Escape Truck
  let hasCircleShadowDisc = false;
  props.escapeTruckGroup.traverse((obj) => {
    if (obj.isMesh && obj.geometry && obj.geometry.type === 'CircleGeometry') {
      hasCircleShadowDisc = true;
    }
  });
  assert.equal(hasCircleShadowDisc, false, 'Escape truck must not contain a flat CircleGeometry shadow disc');

  // Unlocking switches beacon green and swings rear doors open
  assert.equal(props.escapeTruckUnlocked, false);
  props.setEscapeTruckUnlocked(true);
  assert.equal(props.escapeTruckUnlocked, true);
  assert.equal(props.escapeBeaconLight.color.getHex(), 0x22c55e);

  for (let i = 0; i < 20; i++) {
    props.update(0.05);
  }
  assert.ok(props.rearDoorOpenProgress > 0.99);
  assert.ok(props.escapeTruckRearDoorLeft.rotation.y < -1.5);
  assert.ok(props.escapeTruckRearDoorRight.rotation.y > 1.5);
});
