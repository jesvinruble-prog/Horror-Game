import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CullingSystem } from './CullingSystem.js';

test('CullingSystem initializes and updates camera frustum', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const culling = new CullingSystem(camera);
  culling.updateFrustum();

  // Object in front of camera should be in frustum
  const frontSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.0);
  assert.equal(culling.isSphereInFrustum(frontSphere), true, 'Object in front of camera must be in frustum');

  // Object behind camera should NOT be in frustum
  const behindSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 20), 1.0);
  assert.equal(culling.isSphereInFrustum(behindSphere), false, 'Object behind camera must NOT be in frustum');
});

test('CullingSystem correctly occludes an object when blocked by a solid wall', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const culling = new CullingSystem(camera);
  culling.updateFrustum();

  // Target object at (0, 0, 0)
  const targetPos = new THREE.Vector3(0, 0, 0);

  // Without any wall: not occluded
  const notOccluded = culling.checkOcclusion([targetPos], []);
  assert.equal(notOccluded, false, 'Without walls, object should not be occluded');

  // Solid wall placed between camera (0, 0, 10) and target (0, 0, 0) at (0, 0, 5)
  const wallGeo = new THREE.BoxGeometry(10, 10, 0.2);
  const wallMat = new THREE.MeshBasicMaterial();
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, 0, 5);
  wallMesh.updateMatrixWorld(true);

  // With solid wall blocking line of sight: occluded!
  const isOccluded = culling.checkOcclusion([targetPos], [wallMesh]);
  assert.equal(isOccluded, true, 'Object behind a solid wall must be occluded');

  // Move target to side (0, 12, 0) where wall does not block it
  const clearPos = new THREE.Vector3(0, 12, 0);
  const notBlocked = culling.checkOcclusion([clearPos], [wallMesh]);
  assert.equal(notBlocked, false, 'Object not behind wall must not be occluded');
});

test('CullingSystem toggles sector/portal visibility between interior and exterior', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
  const culling = new CullingSystem(camera);

  const mapGroup = new THREE.Group();
  mapGroup.visible = true;

  const sector5Interior = {
    group: new THREE.Group()
  };
  sector5Interior.group.visible = true;

  // Case 1: Player is outside (isInsideSector5 = false)
  culling.update({
    isInsideSector5: false,
    mapGroup,
    sector5Interior,
    monsterController: null,
    colliders: []
  });

  assert.equal(mapGroup.visible, true, 'MapGroup must be visible when outside');
  assert.equal(sector5Interior.group.visible, false, 'Sector 5 Interior must be hidden when outside');

  // Case 2: Player enters Sector 5 (isInsideSector5 = true)
  culling.update({
    isInsideSector5: true,
    mapGroup,
    sector5Interior,
    monsterController: null,
    colliders: []
  });

  assert.equal(mapGroup.visible, false, 'MapGroup must be hidden when inside Sector 5');
  assert.equal(sector5Interior.group.visible, true, 'Sector 5 Interior must be visible when inside Sector 5');
});
