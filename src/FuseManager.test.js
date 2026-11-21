import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FuseManager,
  styleElectronicFuseModel,
  styleDroppedFlashlightModel,
} from './FuseManager.js';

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
