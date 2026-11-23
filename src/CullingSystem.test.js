import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CullingSystem } from './CullingSystem.js';
import { ExteriorSectionManager, splitTriangleIntoGridCells } from './ExteriorSectionManager.js';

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
    colliders: []
  });

  assert.equal(mapGroup.visible, true, 'MapGroup must be visible when outside');
  assert.equal(sector5Interior.group.visible, false, 'Sector 5 Interior must be hidden when outside');

  // Case 2: Player enters Sector 5 (isInsideSector5 = true)
  culling.update({
    isInsideSector5: true,
    mapGroup,
    sector5Interior,
    colliders: []
  });

  assert.equal(mapGroup.visible, false, 'MapGroup must be hidden when inside Sector 5');
  assert.equal(sector5Interior.group.visible, true, 'Sector 5 Interior must be visible when inside Sector 5');
});

test('splitTriangleIntoGridCells partitions giant ground triangles strictly within 12m spatial cells', () => {
  const mkVert = (px, py, pz) => ({ px, py, pz, nx: 0, ny: 1, nz: 0, u: px / 100, v: pz / 100 });
  // One giant 120m x 120m triangle spanning X: [0..120], Z: [0..120]
  const pieces = splitTriangleIntoGridCells(
    mkVert(0, 6.43, 0),
    mkVert(120, 6.43, 0),
    mkVert(0, 6.43, 120),
    12,
    14
  );

  assert.ok(pieces.length >= 45, `Giant triangle must split into >= 45 12m cell fragments, got ${pieces.length}`);

  for (const p of pieces) {
    const minX = p.gx * 12 - 1e-4;
    const maxX = (p.gx + 1) * 12 + 1e-4;
    const minZ = p.gz * 12 - 1e-4;
    const maxZ = (p.gz + 1) * 12 + 1e-4;
    for (const v of [p.v0, p.v1, p.v2]) {
      assert.ok(v.px >= minX && v.px <= maxX, `Vertex x=${v.px} out of cell [${minX}, ${maxX}]`);
      assert.ok(v.pz >= minZ && v.pz <= maxZ, `Vertex z=${v.pz} out of cell [${minZ}, ${maxZ}]`);
      assert.ok(Math.abs(v.py - 6.43) < 1e-5, 'Interpolated ground elevation must stay exact');
    }
  }
});

test('ExteriorSectionManager + CullingSystem render ONLY sections directly under camera when looking straight down, while keeping physics colliders intact', () => {
  const staticRoot = new THREE.Group();
  const colliders = [];

  // Giant 160m x 240m ground mesh (single 2-triangle quad in GLB style!)
  const groundGeo = new THREE.PlaneGeometry(160, 240);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x336633, name: 'grass' });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(0, 6.43, 0);
  staticRoot.add(groundMesh);
  colliders.push(groundMesh);

  // Add distant buildings & tall cooling tower away from (35, 65)
  const buildingMat = new THREE.MeshStandardMaterial({ color: 0x888888, name: 'concrete' });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(16, 20, 48, 12), buildingMat);
  tower.position.set(0, 24, -40);
  staticRoot.add(tower);
  colliders.push(tower);

  const depot = new THREE.Mesh(new THREE.BoxGeometry(16, 12, 16), buildingMat);
  depot.position.set(-45, 12.4, -20);
  staticRoot.add(depot);
  colliders.push(depot);

  // Overhead pipe directly above (35, 65) at Y = 22m (above camera eye at Y = 8.08)
  const overheadPipe = new THREE.Mesh(new THREE.BoxGeometry(6, 2, 6), buildingMat);
  overheadPipe.position.set(35, 22, 65);
  staticRoot.add(overheadPipe);

  const mgr = new ExteriorSectionManager({ cellSize: 12, cellHeight: 14 });
  const sectionCount = mgr.buildFromStaticRoot(staticRoot);
  assert.ok(sectionCount >= 120, `Expected >= 120 small spatial sections, got ${sectionCount}`);
  assert.equal(staticRoot.visible, false, 'Original unsplit root must be hidden after partitioning');

  // Add perimeter fence instances around [-77..76, -128..125]
  const fenceGeo = new THREE.BoxGeometry(3.5, 2.5, 0.3);
  fenceGeo.translate(0, 1.25, 0);
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x555555 });
  const fenceMatrices = [];
  for (let x = -75; x <= 75; x += 5) {
    fenceMatrices.push(new THREE.Matrix4().makeTranslation(x, 6.43, -125));
    fenceMatrices.push(new THREE.Matrix4().makeTranslation(x, 6.43, 125));
  }
  mgr.addInstancedItems([{ geometry: fenceGeo, material: fenceMat, castShadow: true }], fenceMatrices);

  const mapGroup = new THREE.Group();
  mapGroup.add(staticRoot);
  mapGroup.add(mgr.rootGroup);
  mapGroup.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.08, 300);
  // Player standing at (35, 6.43, 65) with eyeHeight = 1.62 -> camera at (35, 8.05, 65)
  camera.position.set(35, 8.05, 65);
  // Look straight down at ground beneath player's feet
  camera.rotation.order = 'YXZ';
  camera.rotation.set(-Math.PI / 2, 0, 0);

  const culling = new CullingSystem(camera);
  culling.update({
    isInsideSector5: false,
    mapGroup,
    colliders,
    exteriorSectionManager: mgr
  });

  const downStats = culling.lastExteriorStats;
  assert.ok(downStats.visibleSections >= 1 && downStats.visibleSections <= 4,
    `Looking straight down must only show 1-4 ground sections directly beneath player, got ${downStats.visibleSections}/${downStats.totalSections}`);
  assert.ok(downStats.culledSections > downStats.totalSections - 5,
    'Over 95% of exterior map sections must be culled when looking straight down');

  // Overhead pipe at Y=22 directly above camera must NOT be visible when looking straight down
  const overheadSection = mgr.sectionList.find((s) => s.gx === 2 && s.gy === 1 && s.gz === 5);
  assert.ok(overheadSection, 'Overhead section above (35, 22, 65) should exist in gy=1');
  assert.equal(overheadSection.group.visible, false, 'Overhead structure above camera must be culled when looking straight down');

  // Distant cooling tower & fence must be culled
  const towerSection = mgr.sectionList.find((s) => s.gx === 0 && s.gz === -4);
  assert.ok(towerSection);
  assert.equal(towerSection.group.visible, false, 'Distant cooling tower must be hidden when looking straight down');

  // Rotate camera horizontally North (-Z) toward cooling tower
  camera.rotation.set(0, 0, 0);
  culling.update({
    isInsideSector5: false,
    mapGroup,
    colliders,
    exteriorSectionManager: mgr
  });
  const northStats = culling.lastExteriorStats;
  assert.ok(northStats.visibleSections > downStats.visibleSections,
    'Horizontal view North must reveal forward courtyard sections');
  assert.ok(northStats.culledSections > 40,
    'Sections behind camera (South fence at Z=125) must still be culled when looking North');
  const southFenceSection = mgr.sectionList.find((s) => s.gz === 10);
  assert.ok(southFenceSection);
  assert.equal(southFenceSection.group.visible, false, 'South fence behind player must be culled when looking North');

  // Entering an interior must hide ALL exterior sections
  culling.update({
    isInsideSector5: true,
    mapGroup,
    colliders,
    exteriorSectionManager: mgr
  });
  assert.equal(culling.lastExteriorStats.visibleSections, 0, 'All exterior sections must be hidden when inside interior');

  // Verify physics raycaster STILL hits original culled ground collider everywhere (even at (-50, -50))
  const rc = new THREE.Raycaster(new THREE.Vector3(-50, 12, -50), new THREE.Vector3(0, -1, 0), 0, 20);
  const hits = rc.intersectObjects(colliders, true);
  assert.ok(hits.length > 0 && Math.abs(hits[0].point.y - 6.43) < 0.01,
    'Physics floor raycast must continue hitting hidden collider meshes cleanly everywhere');
});

test('ExteriorSectionManager keeps immediate 360-degree 24m ring active during horizontal look, keeps PointLight groups alive outdoors, and warms all sections cleanly', () => {
  const staticRoot = new THREE.Group();
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x336633 });
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2),
    groundMat
  );
  groundMesh.position.set(0, 6.43, 0);
  staticRoot.add(groundMesh);

  const mgr = new ExteriorSectionManager({ cellSize: 16, cellHeight: 20 });
  mgr.buildFromStaticRoot(staticRoot);

  // Register a dynamic prop with a child mesh and a PointLight (e.g., Dog or Door portal)
  const dynGroup = new THREE.Group();
  const dynMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), groundMat);
  const dynLight = new THREE.PointLight(0xffffff, 1.0, 8);
  dynGroup.add(dynMesh);
  dynGroup.add(dynLight);
  dynGroup.position.set(0, 6.43, 45); // 45m behind camera at Z=0 looking -Z
  mgr.registerDynamicObject('testDoor', dynGroup);

  const mapGroup = new THREE.Group();
  mapGroup.add(mgr.rootGroup);
  mapGroup.add(dynGroup);
  mapGroup.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.08, 300);
  camera.position.set(0, 8.05, 0);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0, 0, 0); // Looking North (-Z)

  const culling = new CullingSystem(camera);
  culling.update({
    isInsideSector5: false,
    mapGroup,
    colliders: [],
    exteriorSectionManager: mgr
  });

  // Immediate behind-shoulder ground cell at (gx=-1, gy=0, gz=0) covers [-16..0, 0..16] right behind (0,0) -> MUST stay visible in 24m ring!
  const behindShoulderSec = mgr.sectionList.find((s) => s.gx === 0 && s.gy === 0 && s.gz === 0);
  assert.ok(behindShoulderSec);
  assert.equal(behindShoulderSec.group.visible, true, 'Immediate 24m 360-degree turn buffer must stay visible horizontally');

  // Far behind-camera cell at gz=4 ([64..80m] behind camera) MUST still be culled!
  const farBehindSec = mgr.sectionList.find((s) => s.gx === 0 && s.gy === 0 && s.gz === 4);
  assert.ok(farBehindSec);
  assert.equal(farBehindSec.group.visible, false, 'Sections far behind camera (>24m) must remain culled');

  // Dynamic object with PointLight behind camera: visual mesh culled, parent light group kept active outdoors
  assert.equal(dynGroup.visible, true, 'Light-bearing exterior group stays active outdoors to prevent shader recompiles');
  assert.equal(dynMesh.visible, false, 'Visual mesh inside light-bearing exterior group must still cull behind camera');

  // Looking straight down MUST bypass 24m horizontal ring and show only <= 4 cells beneath feet
  camera.rotation.set(-Math.PI / 2, 0, 0);
  culling.update({
    isInsideSector5: false,
    mapGroup,
    colliders: [],
    exteriorSectionManager: mgr
  });
  assert.ok(culling.lastExteriorStats.visibleSections <= 4,
    `Looking straight down must bypass 24m ring (got ${culling.lastExteriorStats.visibleSections} sections)`);

  // Verify warmUp temporarily reveals all sections, calls compile + render, and restores state cleanly
  let compiled = false;
  let renderedAllVisible = false;
  let restoredScissorTest = null;
  const dummyRenderer = {
    autoClear: true,
    getRenderTarget: () => null,
    getViewport: (v) => v.set(0, 0, 1440, 900),
    getScissor: (v) => v.set(0, 0, 1440, 900),
    getScissorTest: () => false,
    setRenderTarget: () => {},
    setViewport: () => {},
    setScissor: () => {},
    setScissorTest: (val) => { restoredScissorTest = val; },
    compile: () => { compiled = true; },
    render: () => {
      renderedAllVisible = mgr.sectionList.every((s) => s.group.visible === true) && dynMesh.visible === true;
    }
  };
  const dummyScene = new THREE.Scene();
  mgr.warmUp(dummyRenderer, dummyScene, camera, { isSoftwareGl: false });
  assert.equal(compiled, true, 'warmUp must call renderer.compile on GPU');
  assert.equal(renderedAllVisible, true, 'warmUp must reveal all exterior sections & dynamic meshes during pre-upload pass');
  assert.equal(restoredScissorTest, false, 'warmUp must restore scissorTest state cleanly');
  assert.equal(farBehindSec.group.visible, false, 'warmUp must restore prior section visibility after pass');
});

