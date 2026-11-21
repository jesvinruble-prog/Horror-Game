import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  selectLocomotionClips,
  isHipsPositionTrack,
  stripHipsRootMotion,
  computeTargetAnimationWeights,
  stepAnimationWeights,
  computeThirdPersonCameraPosition,
  applyCharacterVertexColors,
  poseLimbBonesTowardTarget,
} from './PlayerCharacterModel.js';

const ACTUAL_GLB_CLIP_NAMES = [
  'STAND FROM KNEEL',
  'KNEEL DOWN ONE KNEE',
  'RUN BACKWARDS',
  'RUN FORWARD',
  'JOG BACKWARDS',
  'JOG FORWARD',
  'WALK BACKWARDS',
  'walk normal',
  'IDLE BASIC',
  'IDLE TO FIGHT',
  'FIGHT TO IDLE',
  'LEFT JAB',
  'FIGHT WALK RIGHT',
  'FIGHT WALK LEFT',
  'FIGHT WALK FORWARD',
  'FIGHT WALK BACKWARDS',
  'Armature|Action',
  'Armature|Armature.001|mixamo.com|Layer0',
  'Armature|Armature|mixamo.com|Layer0',
  'Armature|FIGHT TO IDLE',
  'Armature|FIGHT WALK BACKWARDS',
  'Armature|FIGHT WALK FORWARD',
  'Armature|FIGHT WALK LEFT',
  'Armature|FIGHT WALK RIGHT',
  'Armature|IDLE BASIC',
  'Armature|IDLE TO FIGHT',
  'Armature|JOG BACKWARDS',
  'Armature|JOG FORWARD',
  'Armature|KNEEL DOWN ONE KNEE',
  'Armature|LEFT JAB',
  'Armature|RUN BACKWARDS',
  'Armature|RUN FORWARD',
  'Armature|STAND FROM KNEEL',
  'Armature|WALK BACKWARDS',
  'Armature|walk normal',
];

test('selectLocomotionClips chooses exact Armature clips and NEVER IDLE TO FIGHT or FIGHT WALK', () => {
  const selected = selectLocomotionClips(ACTUAL_GLB_CLIP_NAMES);

  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.idle], 'Armature|IDLE BASIC');
  assert.notEqual(ACTUAL_GLB_CLIP_NAMES[selected.idle], 'Armature|IDLE TO FIGHT');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.walk], 'Armature|walk normal');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.walkBack], 'Armature|WALK BACKWARDS');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.walkLeft], 'Armature|FIGHT WALK LEFT');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.walkRight], 'Armature|FIGHT WALK RIGHT');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.jog], 'Armature|JOG FORWARD');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.run], 'Armature|RUN FORWARD');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.runBack], 'Armature|JOG BACKWARDS');
  assert.equal(ACTUAL_GLB_CLIP_NAMES[selected.crouch], 'Armature|KNEEL DOWN ONE KNEE');
});

test('stripHipsRootMotion strips X/Z ONLY on Hips bone and preserves child bone offsets', () => {
  assert.equal(isHipsPositionTrack('mixamorig:Hips_01.position'), true);
  assert.equal(isHipsPositionTrack('mixamorigHips_01.position'), true);
  assert.equal(isHipsPositionTrack('mixamorig:LeftShoulder_08.position'), false);
  assert.equal(isHipsPositionTrack('mixamorig:LeftUpLeg_016.position'), false);
  assert.equal(isHipsPositionTrack('mixamorig:Hips_01.quaternion'), false);

  const hipsValues = new Float32Array([0.05, 1.45, 0.03, 0.02, 1.32, 5.24]);
  assert.equal(stripHipsRootMotion('mixamorig:Hips_01.position', hipsValues), true);
  assert.deepEqual(
    Array.from(hipsValues).map((v) => Number(v.toFixed(2))),
    [0, 1.45, 0, 0, 1.32, 0]
  );

  const shoulderValues = new Float32Array([0.1016, 0.1818, -0.0044]);
  assert.equal(stripHipsRootMotion('mixamorig:LeftShoulder_08.position', shoulderValues), false);
  assert.equal(Number(shoulderValues[0].toFixed(4)), 0.1016);
  assert.equal(Number(shoulderValues[2].toFixed(4)), -0.0044);
});

test('computeTargetAnimationWeights & stepAnimationWeights transition smoothly across forward, strafe left/right, and crouch', () => {
  let weights = computeTargetAnimationWeights({ isMoving: false, isSprinting: false, speedRatio: 0 });
  assert.equal(weights.idle, 1.0);
  assert.equal(weights.run, 0.0);

  // Strafe left & right weights
  const leftWalk = computeTargetAnimationWeights({ isMoving: true, strafeDir: -1, speedRatio: 0.42 });
  assert.ok(leftWalk.walkLeft > 0.99 && leftWalk.walkRight === 0);

  const rightWalk = computeTargetAnimationWeights({ isMoving: true, strafeDir: 1, speedRatio: 0.42 });
  assert.ok(rightWalk.walkRight > 0.99 && rightWalk.walkLeft === 0);

  // Smooth ramp through walk -> jog -> run
  const walkTargets = computeTargetAnimationWeights({ isMoving: true, isSprinting: false, speedRatio: 0.42 });
  assert.ok(walkTargets.walk > 0.99);

  const jogTargets = computeTargetAnimationWeights({ isMoving: true, isSprinting: true, speedRatio: 0.72 });
  assert.ok(jogTargets.jog > 0.99);

  const runTargets = computeTargetAnimationWeights({ isMoving: true, isSprinting: true, speedRatio: 1.0 });
  assert.ok(runTargets.run > 0.99);

  // Step 5 frames from idle to run -> weights remain normalized and change monotonically without sudden single-frame jump
  let cur = { ...weights };
  for (let i = 0; i < 10; i++) {
    cur = stepAnimationWeights(cur, runTargets, 0.033, 8.5);
    const total = Object.values(cur).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 1.0) < 0.001, `Weight sum must remain ~1.0, got ${total}`);
  }
  assert.ok(cur.run > 0.75 && cur.idle < 0.25);

  const crouchIdle = computeTargetAnimationWeights({ isMoving: false, isCrouched: true });
  assert.equal(crouchIdle.crouch, 1.0);
});

test('computeThirdPersonCameraPosition tracks yaw/pitch and pulls in near wall colliders', () => {
  const playerPos = new THREE.Vector3(10, 0, 20);
  const open = computeThirdPersonCameraPosition({
    playerPos,
    yaw: 0,
    pitch: 0,
    pivotHeight: 1.4,
    distance: 3.0,
    maxClearDistance: null,
  });
  assert.ok(open.cameraPos.z > playerPos.z + 2.5, 'Camera should be behind player (+Z when yaw=0)');
  assert.ok(Math.abs(open.pivotPos.y - 1.4) < 0.001);

  const tight = computeThirdPersonCameraPosition({
    playerPos,
    yaw: 0,
    pitch: 0,
    pivotHeight: 1.4,
    distance: 3.0,
    maxClearDistance: 1.2,
  });
  const distToPivot = tight.cameraPos.distanceTo(tight.pivotPos);
  assert.ok(distToPivot < 1.1 && distToPivot >= 0.65, `Camera must pull in near walls (got ${distToPivot})`);
});

test('applyCharacterVertexColors paints multi-tone outfit & enables vertexColors on material', () => {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array([
    0.0, 0.05, 0.1,   // boot sole
    0.0, 1.50, 0.12,  // belt buckle
    0.0, 2.00, 0.12,  // hazard stripe
    0.0, 2.45, 0.15,  // face skin
  ]);
  const skinIndices = new Uint16Array([
    0, 0, 0, 0,
    1, 0, 0, 0,
    2, 0, 0, 0,
    3, 0, 0, 0,
  ]);
  const skinWeights = new Float32Array([
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
  ]);
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
  geom.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const mesh = new THREE.SkinnedMesh(geom, mat);
  mesh.skeleton = {
    bones: [
      { name: 'mixamorig:LeftFoot_018' },
      { name: 'mixamorig:Hips_01' },
      { name: 'mixamorig:Spine2_04' },
      { name: 'mixamorig:Head_06' },
    ],
  };

  assert.equal(applyCharacterVertexColors(mesh), true);
  assert.equal(mat.vertexColors, true);
  const colorAttr = geom.getAttribute('color');
  assert.ok(colorAttr && colorAttr.count === 4);

  // Boot sole darker than face skin
  const bootLum = colorAttr.getX(0) + colorAttr.getY(0) + colorAttr.getZ(0);
  const faceLum = colorAttr.getX(3) + colorAttr.getY(3) + colorAttr.getZ(3);
  assert.ok(faceLum > bootLum * 3, 'Face skin must be distinctly brighter than dark boot sole');
});

test('poseLimbBonesTowardTarget aligns Arm -> ForeArm -> Hand straight toward targetWorldPos', () => {
  const root = new THREE.Group();
  const shoulder = new THREE.Object3D();
  shoulder.position.set(-0.2, 1.4, 0);
  root.add(shoulder);

  const arm = new THREE.Object3D();
  arm.position.set(0, 0, 0);
  shoulder.add(arm);

  const foreArm = new THREE.Object3D();
  foreArm.position.set(0, 0.25, 0);
  arm.add(foreArm);

  const hand = new THREE.Object3D();
  hand.position.set(0, 0.22, 0);
  foreArm.add(hand);

  const handEnd = new THREE.Object3D();
  handEnd.position.set(0, 0.15, 0);
  hand.add(handEnd);

  const target = new THREE.Vector3(-0.1, 1.45, 0.65);
  poseLimbBonesTowardTarget({
    armBone: arm,
    foreArmBone: foreArm,
    handBone: hand,
    targetWorldPos: target,
    inwardHintWorld: new THREE.Vector3(1, 0, 0),
  });

  root.updateMatrixWorld(true);
  const pArm = new THREE.Vector3();
  const pFore = new THREE.Vector3();
  const pHand = new THREE.Vector3();
  const pEnd = new THREE.Vector3();
  arm.getWorldPosition(pArm);
  foreArm.getWorldPosition(pFore);
  hand.getWorldPosition(pHand);
  handEnd.getWorldPosition(pEnd);

  const expectedDir = target.clone().sub(pArm).normalize();
  const seg1 = pFore.clone().sub(pArm).normalize();
  const seg2 = pHand.clone().sub(pFore).normalize();
  const seg3 = pEnd.clone().sub(pHand).normalize();

  assert.ok(seg1.dot(expectedDir) > 0.999, 'Upper arm must point straight at target');
  assert.ok(seg2.dot(expectedDir) > 0.999, 'Forearm must stay straight collinear with upper arm');
  assert.ok(seg3.dot(expectedDir) > 0.999, 'Hand must stay straight collinear with forearm');
});
