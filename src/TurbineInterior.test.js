import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  TurbineInterior,
  TURBINE_FLOOD_ZONE,
  isPointInTurbineFloodZone,
  isPointInTurbineLiveWireTrap,
} from './TurbineInterior.js';
import { PlayerController } from './PlayerController.js';

function withDummyCanvasDocument(fn) {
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
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

test('TurbineInterior Flooded East Aisle & Live-Wire Trap bounds exclude dry floor and upper pedestal', () => {
  // Center of flooded zone & right on severed wire
  assert.equal(isPointInTurbineFloodZone(709.1, 405.45, 30.0), true);
  assert.equal(isPointInTurbineLiveWireTrap(709.1, 405.45, 30.0), true);

  // Inside flood puddle edge, outside energized wire shock radius
  assert.equal(isPointInTurbineFloodZone(711.9, 402.3, 30.0), true);
  assert.equal(isPointInTurbineLiveWireTrap(711.9, 402.3, 30.0), false);

  // Same XZ coordinates on upper pedestal deck (Y = 31.8 > maxFloorY) must NOT trigger floor flood/shock
  assert.equal(isPointInTurbineFloodZone(709.1, 405.45, 31.8), false);
  assert.equal(isPointInTurbineLiveWireTrap(709.1, 405.45, 31.8), false);

  // Dry South entrance floor is outside flood zone
  assert.equal(isPointInTurbineFloodZone(700.0, 380.5, 30.0), false);
});

test('TurbineInterior live-wire spark trap emits unshadowed pulses and PlayerController water splash in flood zone', () => {
  const turb = withDummyCanvasDocument(() => {
    const scene = new THREE.Scene();
    const colliders = [];
    return new TurbineInterior(scene, colliders);
  });

  assert.ok(turb.liveWireSparkLight, 'Severed cable must build a PointLight for spark flashes');
  assert.equal(turb.liveWireSparkLight.castShadow, false, 'Live wire spark light must not cast shadows for FPS');
  assert.equal(turb.liveWireSparkArcs.length, 3, 'Live wire trap should include animated electric arc spikes');

  // Step through multiple delta ticks to verify spark flash alternation
  let maxSparkIntensity = 0;
  for (let i = 0; i < 60; i++) {
    turb.update(0.05, i * 0.05);
    maxSparkIntensity = Math.max(maxSparkIntensity, turb.liveWireSparkLight.intensity);
  }
  assert.ok(maxSparkIntensity > 1.0, `Expected high-voltage spark pulse > 1.0, got ${maxSparkIntensity}`);

  // PlayerController stepping through Turbine East flooded zone emits water_splash noise and audio
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  let splashCalls = 0;
  const dummyAudio = {
    playFootstep: () => {},
    playWaterSplash: () => { splashCalls++; },
    updateStaminaPanting: () => {},
  };
  turb.group.visible = true;
  const controller = new PlayerController(
    camera,
    dummyDom,
    { colliders: [], turbineInterior: turb, playerSpawn: new THREE.Vector3(0, 0, 0), isCatwalkSurface: () => false },
    dummyAudio
  );
  controller.isInsideSector3 = true;
  controller.teleport(new THREE.Vector3(TURBINE_FLOOD_ZONE.wireX, 30.0, TURBINE_FLOOD_ZONE.minZ + 0.5), Math.PI);
  controller.keys.forward = true;
  for (let i = 0; i < 40; i++) {
    controller.update(0.05);
  }

  assert.ok(splashCalls > 0, 'Walking in Turbine flooded zone must call playWaterSplash');
  assert.equal(controller.lastNoiseEvent?.type, 'water_splash');
  assert.equal(controller.lastNoiseEvent?.zoneName, 'TurbineEastFloodZone');
  assert.ok(turb.ripples.length > 0, 'Walking in Turbine flooded zone must spawn water splash ripples');

  // Advancing time expands and cleans up ripples
  for (let i = 0; i < 20; i++) {
    turb.update(0.05, 5.0 + i * 0.05);
  }
  assert.equal(turb.ripples.length, 0, 'Expired water splash ripples should be disposed cleanly');
});
