import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerController } from './PlayerController.js';
import { Sector5Interior } from './Sector5Interior.js';
import { ReactorInterior } from './ReactorInterior.js';
import { TurbineInterior } from './TurbineInterior.js';
import { Room4Interior } from './Room4Interior.js';
import { Room2Interior } from './Room2Interior.js';

async function withBrowserStubs(fn) {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevRequest = globalThis.Request;

  const dummyCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    fillText() {},
    measureText(str) {
      return { width: String(str || '').length * 8 };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    getImageData() {
      return { data: new Uint8ClampedArray(16) };
    },
    putImageData() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
  };

  globalThis.document = {
    createElement: (tag) => {
      if (tag === 'canvas') {
        return { width: 64, height: 64, getContext: () => dummyCtx };
      }
      return {};
    },
  };
  globalThis.Request = class DummyRequest {
    constructor(url) {
      this.url = url;
    }
  };
  globalThis.fetch = () => Promise.reject(new Error('offline test stub'));

  try {
    await fn();
    await new Promise((resolve) => setTimeout(resolve, 25));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevRequest === undefined) delete globalThis.Request;
    else globalThis.Request = prevRequest;
  }
}

function createTestController() {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const dummyDom = { addEventListener: () => {}, removeEventListener: () => {} };
  const dummyMapLoader = {
    colliders: [],
    playerSpawn: new THREE.Vector3(35, 6.46, 65),
    isCatwalkSurface: () => false,
  };
  const dummyAudio = { playFootstep: () => {}, updateStaminaPanting: () => {} };
  return { camera, controller: new PlayerController(camera, dummyDom, dummyMapLoader, dummyAudio) };
}

function getCameraPlanarForward(camera) {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  fwd.y = 0;
  return fwd.normalize();
}

test('All interior room exits place player outside door facing outward (away from door)', async () => {
  await withBrowserStubs(() => {
    const scene = new THREE.Scene();
    const colliders = [];
    const { camera, controller } = createTestController();

    const interiors = [
      { name: 'Sector 5 Warehouse', instance: new Sector5Interior(scene, colliders), minExitDist: 1.5 },
      { name: 'Sector 2 Reactor', instance: new ReactorInterior(scene, colliders), minExitDist: 1.5 },
      { name: 'Sector 3 Turbine Hall', instance: new TurbineInterior(scene, colliders), minExitDist: 1.5 },
      { name: 'Sector 4 Reactor Building', instance: new Room4Interior(scene, colliders), minExitDist: 1.8 },
      { name: 'Room 2 Auxiliary Pump House', instance: new Room2Interior(scene, colliders), minExitDist: 1.5 },
    ];

    for (const { name, instance, minExitDist } of interiors) {
      const outwardVec = new THREE.Vector3(
        instance.exteriorReturnPos.x - instance.exteriorDoorPos.x,
        0,
        instance.exteriorReturnPos.z - instance.exteriorDoorPos.z
      );
      const exitDist = outwardVec.length();
      assert.ok(
        exitDist >= minExitDist,
        `${name}: exteriorReturnPos must sit outside auto-reentry radius (${exitDist.toFixed(2)}m >= ${minExitDist}m)`
      );
      outwardVec.normalize();

      controller.teleport(instance.exteriorReturnPos, instance.exteriorReturnYaw);
      const camForward = getCameraPlanarForward(camera);
      const outwardDot = camForward.dot(outwardVec);

      assert.ok(
        outwardDot > 0.99,
        `${name}: exiting must face outward away from door (dot=${outwardDot.toFixed(3)}, yaw=${instance.exteriorReturnYaw}, forward=${camForward.toArray().map((n) => n.toFixed(2))}, outward=${outwardVec.toArray().map((n) => n.toFixed(2))})`
      );
      assert.equal(controller.pitch, 0, `${name}: exiting must reset pitch to level horizon`);
    }
  });
});

test('All interior room entrances face inward away from the interior exit door', async () => {
  await withBrowserStubs(() => {
    const scene = new THREE.Scene();
    const colliders = [];
    const { camera, controller } = createTestController();

    const interiors = [
      { name: 'Sector 5 Warehouse', instance: new Sector5Interior(scene, colliders) },
      { name: 'Sector 2 Reactor', instance: new ReactorInterior(scene, colliders) },
      { name: 'Sector 3 Turbine Hall', instance: new TurbineInterior(scene, colliders) },
      { name: 'Sector 4 Reactor Building', instance: new Room4Interior(scene, colliders) },
      { name: 'Room 2 Auxiliary Pump House', instance: new Room2Interior(scene, colliders) },
    ];

    for (const { name, instance } of interiors) {
      const inwardVec = new THREE.Vector3(
        instance.interiorSpawn.x - instance.interiorDoorPos.x,
        0,
        instance.interiorSpawn.z - instance.interiorDoorPos.z
      ).normalize();

      controller.teleport(instance.interiorSpawn, instance.interiorSpawnYaw);
      const camForward = getCameraPlanarForward(camera);
      const inwardDot = camForward.dot(inwardVec);

      assert.ok(
        inwardDot > 0.5,
        `${name}: entering must face inward into the room (dot=${inwardDot.toFixed(3)})`
      );
    }
  });
});
