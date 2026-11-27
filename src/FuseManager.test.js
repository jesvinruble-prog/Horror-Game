import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FuseManager,
  FUSE_ROOM_POOLS,
  findFuseWarpStandPosition,
  selectRandomRoomFuses,
  styleElectronicFuseModel,
  styleDroppedFlashlightModel,
} from './FuseManager.js';
import { ReactorInterior } from './ReactorInterior.js';
import { Room2Interior } from './Room2Interior.js';
import { TurbineInterior } from './TurbineInterior.js';
import { PlayerController } from './PlayerController.js';

function createMockUploadedFuseGlb() {
  const root = new THREE.Group();
  const casingMat = new THREE.MeshStandardMaterial({ name: 'FuseCasing', color: 0xffffff });
  const glassMat = new THREE.MeshStandardMaterial({ name: 'FuseGlass', color: 0xffffff });

  const casingMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 11.0), casingMat);
  casingMesh.name = 'Cylinder_FuseCasing_0';
  const glassMesh = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.65, 8.95), glassMat);
  glassMesh.name = 'Cylinder_FuseGlass_0';

  root.add(casingMesh, glassMesh);
  return root;
}

function createMockUploadedFlashlightGlb() {
  const root = new THREE.Group();
  const headMat = new THREE.MeshStandardMaterial({ name: 'FlashlightMat', color: 0x111111 });
  const handleMat = new THREE.MeshStandardMaterial({ name: '03___Default', color: 0x222222 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 7.3, 23.0), [headMat, handleMat]);
  mesh.name = 'Flashlight_1';
  root.add(mesh);
  return root;
}

test('styleElectronicFuseModel styles center FuseGlass radioactive green and aligns any longest axis along X', () => {
  // 1. Z-long raw mesh
  const rawZ = createMockUploadedFuseGlb();
  const styledZ = styleElectronicFuseModel(rawZ, { targetLength: 0.30, isViewmodel: true });

  assert.equal(styledZ.name, 'UploadedFuseViewmodelMesh');
  let glassFound = false;
  let casingFound = false;
  styledZ.traverse((c) => {
    if (!c.isMesh) return;
    if (c.name === 'Cylinder_FuseGlass_0') {
      glassFound = true;
      assert.equal(c.material.emissive.getHex(), 0x39ff14);
      assert.ok(c.material.emissiveIntensity >= 3.0);
    } else if (c.name === 'Cylinder_FuseCasing_0') {
      casingFound = true;
      assert.equal(c.material.emissive.getHex(), 0x000000);
      assert.ok(c.material.metalness >= 0.8);
    }
  });
  assert.ok(glassFound && casingFound);

  const boxZ = new THREE.Box3().setFromObject(styledZ);
  const sizeZ = new THREE.Vector3();
  boxZ.getSize(sizeZ);
  assert.ok(Math.abs(sizeZ.x - 0.30) < 0.02, `Expected horizontal length along X ~0.30, got ${sizeZ.x}`);
  assert.ok(sizeZ.x > sizeZ.z * 2, `Expected X >> Z for Z-long mesh, got x=${sizeZ.x}, z=${sizeZ.z}`);

  // 2. X-long raw mesh (like actual electronic_fuse.glb with Sketchfab node matrices)
  const rawX = new THREE.Group();
  const xMesh = new THREE.Mesh(
    new THREE.BoxGeometry(11.0, 2.6, 2.6),
    new THREE.MeshStandardMaterial({ name: 'FuseGlass', color: 0xffffff })
  );
  rawX.add(xMesh);
  const styledX = styleElectronicFuseModel(rawX, { targetLength: 0.30, isViewmodel: true });
  const boxX = new THREE.Box3().setFromObject(styledX);
  const sizeX = new THREE.Vector3();
  boxX.getSize(sizeX);
  assert.ok(Math.abs(sizeX.x - 0.30) < 0.02, `Expected X-long mesh to remain along X ~0.30, got ${sizeX.x}`);
  assert.ok(sizeX.x > sizeX.z * 2, `Expected X >> Z for X-long mesh, got x=${sizeX.x}, z=${sizeX.z}`);

  // 3. Y-long raw mesh
  const rawY = new THREE.Group();
  const yMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 11.0, 2.6),
    new THREE.MeshStandardMaterial({ name: 'FuseCasing', color: 0xffffff })
  );
  rawY.add(yMesh);
  const styledY = styleElectronicFuseModel(rawY, { targetLength: 0.30, isViewmodel: true });
  const boxY = new THREE.Box3().setFromObject(styledY);
  const sizeY = new THREE.Vector3();
  boxY.getSize(sizeY);
  assert.ok(Math.abs(sizeY.x - 0.30) < 0.02, `Expected Y-long mesh to rotate onto X ~0.30, got ${sizeY.x}`);
  assert.ok(sizeY.x > sizeY.y * 2, `Expected X >> Y for Y-long mesh, got x=${sizeY.x}, y=${sizeY.y}`);
});

test('styleDroppedFlashlightModel scales uploaded flashlight.glb, lifts pure black material, and grounds bottom flush on floor', () => {
  const raw = createMockUploadedFlashlightGlb();
  const styled = styleDroppedFlashlightModel(raw, { targetLength: 0.34 });

  assert.equal(styled.name, 'UploadedDroppedFlashlightMesh');
  styled.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(styled);
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(Math.abs(size.z - 0.34) < 0.02, `Expected flashlight length ~0.34, got ${size.z}`);
  assert.ok(Math.abs(box.min.y) < 0.005, `Expected bottom resting on Y=0, got ${box.min.y}`);
});

test('FuseManager spawns 3 randomized fuses ONLY in Reactor Containment, Auxiliary Pump House, and Turbine Hall (never Sector 5 or Room 4)', () => {
  assert.deepEqual(Object.keys(FUSE_ROOM_POOLS), [
    'reactorContainment',
    'auxiliaryPumpHouse',
    'turbineHall',
  ]);

  // Every pool must offer >= 7 distinct hard-to-find spots
  for (const [key, pool] of Object.entries(FUSE_ROOM_POOLS)) {
    assert.ok(pool.candidates.length >= 7, `${key} should have at least 7 hiding spots`);
  }

  // Deterministic RNG sweep picks distinct spots
  const pickA = selectRandomRoomFuses(() => 0.0);
  const pickB = selectRandomRoomFuses(() => 0.85);
  assert.equal(pickA.length, 3);
  assert.equal(pickB.length, 3);
  assert.deepEqual(
    pickA.map((s) => s.room),
    ['Reactor Containment', 'Auxiliary Pump House', 'Turbine Hall']
  );
  assert.notEqual(
    pickA[0].pos.distanceTo(pickB[0].pos),
    0,
    'Randomized selection should vary positions across runs'
  );
  assert.notEqual(pickA[1].pos.distanceTo(pickB[1].pos), 0);
  assert.notEqual(pickA[2].pos.distanceTo(pickB[2].pos), 0);

  // Verify every single candidate across all 3 pools belongs strictly inside its target room bounds
  // and NEVER inside Sector 5 (400, 30, 400) or Room 4 (850, 30, 400) or Room 2 Fuse #3 empty slot (1000, 30.42, 400)
  for (const c of FUSE_ROOM_POOLS.reactorContainment.candidates) {
    assert.ok(Math.abs(c.x - 550) < 12 && Math.abs(c.z - 400) < 30, `Reactor candidate out of bounds: ${c.spot}`);
  }
  for (const c of FUSE_ROOM_POOLS.auxiliaryPumpHouse.candidates) {
    assert.ok(Math.abs(c.x - 1000) < 18 && Math.abs(c.z - 400) < 10, `Pump House candidate out of bounds: ${c.spot}`);
    const distEmptySlot = Math.hypot(c.x - 1000, c.z - 400);
    assert.ok(distEmptySlot > 2.0, `Pump House candidate too close to Room2Fuse3EmptySpot: ${c.spot}`);
  }
  for (const c of FUSE_ROOM_POOLS.turbineHall.candidates) {
    assert.ok(Math.abs(c.x - 700) < 15 && Math.abs(c.z - 400) < 25, `Turbine candidate out of bounds: ${c.spot}`);
  }

  // Also verify live FuseManager never places anything near Sector 5 (X~400) or Room 4 (X~850)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const fm = new FuseManager(scene, camera, { playFlashlightClick: () => {} });
  assert.equal(fm.uncollectedFuses.length, 3);
  fm.uncollectedFuses.forEach((f) => {
    assert.ok(Math.abs(f.position.x - 400) > 50, 'No fuse allowed in Sector 5');
    assert.ok(Math.abs(f.position.x - 850) > 50, 'No fuse allowed in Room 4');
  });
});

test('Every randomized fuse candidate spot is physically reachable without being buried inside room colliders', () => {
  const prevDocument = globalThis.document;
  if (typeof prevDocument === 'undefined') {
    const canvasObj = { width: 256, height: 256 };
    const mockCtx = new Proxy(
      {
        canvas: canvasObj,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        createLinearGradient: () => ({ addColorStop: () => {} }),
        createRadialGradient: () => ({ addColorStop: () => {} }),
        measureText: () => ({ width: 200 }),
      },
      {
        get(target, prop) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    );
    canvasObj.getContext = () => mockCtx;
    globalThis.document = {
      createElement: () => ({ ...canvasObj, getContext: () => mockCtx }),
    };
  }
  try {
    const scene = new THREE.Scene();
    const colliders = [];
    new ReactorInterior(scene, colliders);
    new Room2Interior(scene, colliders);
    new TurbineInterior(scene, colliders);
    scene.updateMatrixWorld(true);

  const mockMapLoader = {
    playerSpawn: new THREE.Vector3(0, 0, 0),
    colliders,
    isCatwalkSurface: () => false,
  };
  const camera = new THREE.PerspectiveCamera();
  const controller = new PlayerController(camera, null, mockMapLoader, { playFootstep: () => {} });

  const assertReachable = (candidate, roomFlag, roomName) => {
    controller.isInsideSector5 = false;
    controller.isInsideReactor = roomFlag === 'reactor';
    controller.isInsideRoom2 = roomFlag === 'room2';
    controller.isInsideSector3 = roomFlag === 'turbine';
    controller.isInsideRoom4 = false;

    const standY = Math.max(29.68, candidate.y - 0.06);
    // Probe a small local ring around the hidden spot (player stands beside equipment/corner to reach [E] <= 2.6m)
    const offsets = [
      [0, 0],
      [-0.7, 0], [0.7, 0], [0, -0.7], [0, 0.7],
      [-1.3, 0], [1.3, 0], [0, -1.3], [0, 1.3],
      [-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9],
      [-1.7, 0], [1.7, 0], [0, -1.7], [0, 1.7],
    ];

    let foundClearStandSpot = false;
    for (const [ox, oz] of offsets) {
      const px = candidate.x + ox;
      const pz = candidate.z + oz;
      controller.position.set(px, standY, pz);
      // Small 0.1m nudge test matching PlayerController._checkCollision(targetX, targetZ)
      const blocked =
        controller._checkCollision(px + 0.05, pz) &&
        controller._checkCollision(px - 0.05, pz) &&
        controller._checkCollision(px, pz + 0.05) &&
        controller._checkCollision(px, pz - 0.05);
      const exactCenterBlocked = controller._checkCollision(px + 0.01, pz + 0.01);
      if (!blocked && !exactCenterBlocked) {
        const pickupDist = controller.position.distanceTo(new THREE.Vector3(candidate.x, candidate.y, candidate.z));
        if (pickupDist < 2.3) {
          foundClearStandSpot = true;
          break;
        }
      }
    }
    assert.ok(
      foundClearStandSpot,
      `${roomName} candidate "${candidate.spot}" at (${candidate.x}, ${candidate.y}, ${candidate.z}) must be reachable within 2.3m without clipping colliders`
    );
  };

    FUSE_ROOM_POOLS.reactorContainment.candidates.forEach((c) => assertReachable(c, 'reactor', 'Reactor Containment'));
    FUSE_ROOM_POOLS.auxiliaryPumpHouse.candidates.forEach((c) => assertReachable(c, 'room2', 'Auxiliary Pump House'));
    FUSE_ROOM_POOLS.turbineHall.candidates.forEach((c) => assertReachable(c, 'turbine', 'Turbine Hall'));
  } finally {
    if (prevDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = prevDocument;
    }
  }
});

test('Hidden world fuses stay grounded, motionless, subtly lit, and trigger Geiger proximity within 5.5m', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const fm = new FuseManager(scene, camera, { playFlashlightClick: () => {} });

  const f = fm.uncollectedFuses[0];
  const initialY = f.position.y;
  const initialRotY = f.rotation.y;

  fm.update(0.5, 12.3);
  assert.equal(f.position.y, initialY, 'Hidden world fuse must not bob/float in the air');
  assert.equal(f.rotation.y, initialRotY, 'Hidden world fuse must not spin like an arcade pickup');

  const pointLight = f.children.find((c) => c.isPointLight);
  assert.ok(pointLight, 'Hidden fuse keeps ultra-short-range close glint');
  assert.ok(pointLight.distance <= 1.0 && pointLight.intensity <= 0.25, 'Hidden fuse must not cast a bright room-wide halo');

  assert.equal(fm.getProximityRadiationBoost(f.position.clone().add(new THREE.Vector3(6.5, 0, 0))).radiationBoost, 0);
  assert.ok(fm.getProximityRadiationBoost(f.position.clone().add(new THREE.Vector3(2.0, 0, 0))).radiationBoost > 0);
});

test('FuseManager swaps uploaded fuse & uploaded flashlight models cleanly between hands and floor', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const fm = new FuseManager(scene, camera, { playFlashlightClick: () => {} });

  // Inject mocked loaded GLTF templates and upgrade
  fm.fuseTemplate = createMockUploadedFuseGlb();
  fm.flashlightTemplate = createMockUploadedFlashlightGlb();
  fm._upgradeAllFuseMeshes();

  const flashlightSystem = {
    viewmodelGroup: new THREE.Group(),
    spotLight: { intensity: 6.2 },
    ambientSpill: { intensity: 0.04 },
    modelMesh: createMockUploadedFlashlightGlb(),
    _updateLightIntensity() {
      this.spotLight.intensity = 6.2;
    },
  };

  // Move near fuse #1
  const targetFuse = fm.uncollectedFuses[0];
  const playerPos = targetFuse.position.clone();

  const pickupMsg = fm.interact(playerPos, flashlightSystem);
  assert.equal(pickupMsg, 'PICKED UP FUSE // FLASHLIGHT DROPPED');
  assert.equal(fm.heldItem, 'fuse');
  assert.equal(fm.fuseViewmodelGroup.visible, true);
  assert.equal(flashlightSystem.viewmodelGroup.visible, false);
  assert.equal(flashlightSystem.spotLight.intensity, 0);

  // Held viewmodel contains ONLY uploaded electronic_fuse.glb mesh, no procedural hands/arms or placeholders
  const uploadedHeld = fm.heldFuseMeshSlot.getObjectByName('UploadedFuseViewmodelMesh');
  assert.ok(uploadedHeld, 'Held fuse viewmodel must render uploaded electronic_fuse.glb');
  let viewmodelMeshCount = 0;
  let uploadedMeshCount = 0;
  fm.fuseViewmodelGroup.traverse((c) => {
    if (c.isMesh) viewmodelMeshCount += 1;
  });
  uploadedHeld.traverse((c) => {
    if (c.isMesh) uploadedMeshCount += 1;
  });
  assert.equal(
    viewmodelMeshCount,
    uploadedMeshCount,
    'First-person fuse viewmodel must contain ONLY the uploaded 3D fuse meshes and no extra procedural hand/arm meshes'
  );

  // Ground drop contains uploaded flashlight.glb mesh, not cylinder placeholder
  assert.equal(fm.droppedFlashlights.length, 1);
  assert.ok(
    fm.droppedFlashlights[0].mesh.getObjectByName('UploadedDroppedFlashlightMesh'),
    'Ground dropped flashlight must render uploaded flashlight.glb'
  );

  // Pick flashlight back up -> swaps fuse onto ground using uploaded fuse model
  const swapMsg = fm.interact(playerPos, flashlightSystem);
  assert.equal(swapMsg, 'PICKED UP FLASHLIGHT // FUSE PLACED ON GROUND');
  assert.equal(fm.heldItem, 'flashlight');
  assert.equal(fm.fuseViewmodelGroup.visible, false);
  assert.equal(flashlightSystem.viewmodelGroup.visible, true);
  assert.equal(fm.droppedFlashlights.length, 0);
  assert.equal(fm.droppedFuses.length, 1);
  assert.ok(
    fm.droppedFuses[0].mesh.getObjectByName('UploadedFuseWorldMesh'),
    'Ground dropped fuse must render uploaded electronic_fuse.glb'
  );
});

test('getFuseWarpTargets exposes the 3 room fuses and findFuseWarpStandPosition resolves clear stand positions for every hiding spot', () => {
  const prevDocument = globalThis.document;
  if (typeof prevDocument === 'undefined') {
    const canvasObj = { width: 256, height: 256 };
    const mockCtx = new Proxy(
      {
        canvas: canvasObj,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        createLinearGradient: () => ({ addColorStop: () => {} }),
        createRadialGradient: () => ({ addColorStop: () => {} }),
        measureText: () => ({ width: 200 }),
      },
      {
        get(target, prop) {
          if (prop in target) return target[prop];
          return () => {};
        },
      }
    );
    canvasObj.getContext = () => mockCtx;
    globalThis.document = {
      createElement: () => ({ ...canvasObj, getContext: () => mockCtx }),
    };
  }

  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const fm = new FuseManager(scene, camera, { playFlashlightClick: () => {} });

    const targets = fm.getFuseWarpTargets();
    assert.equal(targets.length, 3);
    assert.deepEqual(
      targets.map((t) => t.roomKey),
      ['reactorContainment', 'auxiliaryPumpHouse', 'turbineHall']
    );
    targets.forEach((t, idx) => {
      assert.ok(t.pos.distanceTo(fm.uncollectedFuses[idx].position) < 0.001);
      assert.equal(t.collected, false);
    });

    // Build all 3 interiors and verify findFuseWarpStandPosition for every single candidate spot
    const worldScene = new THREE.Scene();
    const colliders = [];
    new ReactorInterior(worldScene, colliders);
    new Room2Interior(worldScene, colliders);
    new TurbineInterior(worldScene, colliders);
    worldScene.updateMatrixWorld(true);

    const mockMapLoader = {
      playerSpawn: new THREE.Vector3(0, 0, 0),
      colliders,
      isCatwalkSurface: () => false,
    };
    const controller = new PlayerController(camera, null, mockMapLoader, { playFootstep: () => {} });
    const ray = new THREE.Raycaster();
    const downDir = new THREE.Vector3(0, -1, 0);

    const verifyPool = (roomKey, roomFlag) => {
      controller.isInsideSector5 = false;
      controller.isInsideReactor = roomFlag === 'reactor';
      controller.isInsideRoom2 = roomFlag === 'room2';
      controller.isInsideSector3 = roomFlag === 'turbine';
      controller.isInsideRoom4 = false;

      for (const candidate of FUSE_ROOM_POOLS[roomKey].candidates) {
        const fuseVec = new THREE.Vector3(candidate.x, candidate.y, candidate.z);

        const standPos = findFuseWarpStandPosition(
          fuseVec,
          roomKey,
          (px, pz, py) => {
            controller.position.set(px, py, pz);
            return (
              controller._checkCollision(px, pz) ||
              controller._checkCollision(px + 0.04, pz) ||
              controller._checkCollision(px - 0.04, pz) ||
              controller._checkCollision(px, pz + 0.04) ||
              controller._checkCollision(px, pz - 0.04)
            );
          },
          (px, pz, py) => {
            ray.set(new THREE.Vector3(px, py + 1.2, pz), downDir);
            ray.near = 0;
            ray.far = 3.0;
            const hits = ray.intersectObjects(colliders, true)
              .filter((h) => !(h.object && h.object.userData && h.object.userData.isRailingBarrier));
            return hits.length > 0 ? hits[0].point.y : null;
          },
          (px, pz, py, targetPos) => {
            const origin = new THREE.Vector3(px, py + 1.05, pz);
            const dir = new THREE.Vector3(targetPos.x - px, (targetPos.y + 0.12) - origin.y, targetPos.z - pz);
            const d = dir.length();
            if (d < 0.15) return true;
            dir.multiplyScalar(1 / d);
            ray.set(origin, dir);
            ray.near = 0.05;
            ray.far = Math.max(0.1, d - 0.12);
            const hits = ray.intersectObjects(colliders, true)
              .filter((h) => !(h.object && h.object.userData && h.object.userData.isWalkableStep));
            return hits.length === 0;
          }
        );

        const dist = standPos.distanceTo(fuseVec);
        assert.ok(
          dist < 2.3,
          `Warp stand position for ${roomKey} (${candidate.spot}) must be within 2.3m pickup range, got ${dist.toFixed(2)}m`
        );
        const expectedFloor = roomKey === 'reactorContainment' ? 30.1 : Math.max(29.68, candidate.y - 0.06);
        assert.ok(
          Math.abs(standPos.y - expectedFloor) < 0.35,
          `Warp stand Y for ${roomKey} (${candidate.spot}) must match level ${expectedFloor}, got ${standPos.y}`
        );
      }
    };

    verifyPool('reactorContainment', 'reactor');
    verifyPool('auxiliaryPumpHouse', 'room2');
    verifyPool('turbineHall', 'turbine');
  } finally {
    if (prevDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = prevDocument;
    }
  }
});
