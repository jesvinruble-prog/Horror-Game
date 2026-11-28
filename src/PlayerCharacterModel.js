/**
 * NUCLEAR OPACITY - PLAYER CHARACTER MODEL & 3RD/1ST PERSON VIEW MANAGER
 * Loads the uploaded animated character GLB (/models/animated_player.glb or /animated_player.glb.glb),
 * matches clips strictly by exact animation name (never IDLE TO FIGHT for idle),
 * strips X/Z root-motion translation strictly from the Hips root bone (preserving child bone offsets),
 * provides butter-smooth multi-stage animation blending (idle <-> walk <-> jog <-> run <-> back <-> kneel),
 * applies rich tactical/hazard suit vertex colors, calibrates 1st-person POV to exact model eye level,
 * and supports toggleable [V] 3rd-person damped orbit chase camera with wall-collision pull-in.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { styleElectronicFuseModel, styleDroppedFlashlightModel } from './FuseManager.js';

export const LOCOMOTION_CLIP_CANDIDATES = {
  idle: ['Armature|IDLE BASIC', 'IDLE BASIC'],
  walk: ['Armature|walk normal', 'walk normal'],
  walkBack: ['Armature|WALK BACKWARDS', 'WALK BACKWARDS'],
  walkLeft: ['Armature|FIGHT WALK LEFT', 'FIGHT WALK LEFT'],
  walkRight: ['Armature|FIGHT WALK RIGHT', 'FIGHT WALK RIGHT'],
  jog: ['Armature|JOG FORWARD', 'JOG FORWARD'],
  run: ['Armature|RUN FORWARD', 'RUN FORWARD'],
  // Note: 'Armature|RUN BACKWARDS' rotates Hips 180° around Y, causing a 180° flip during crossfades.
  // 'Armature|JOG BACKWARDS' keeps forward-facing hip orientation for smooth backward sprint blending.
  runBack: ['Armature|JOG BACKWARDS', 'JOG BACKWARDS'],
  crouch: ['Armature|KNEEL DOWN ONE KNEE', 'KNEEL DOWN ONE KNEE'],
};

/**
 * Selects animation clip indices strictly by exact clip name priority.
 * Never falls back to substring matching that could select 'IDLE TO FIGHT' for 'idle'.
 * @param {string[]} clipNames
 * @returns {Record<string, number>}
 */
export function selectLocomotionClips(clipNames) {
  const normalizedMap = new Map();
  clipNames.forEach((name, index) => {
    if (typeof name === 'string') {
      const key = name.trim().toLowerCase();
      if (!normalizedMap.has(key)) {
        normalizedMap.set(key, index);
      }
    }
  });

  const result = {};
  for (const [role, candidates] of Object.entries(LOCOMOTION_CLIP_CANDIDATES)) {
    let found = -1;
    for (const candidate of candidates) {
      const idx = normalizedMap.get(candidate.toLowerCase());
      if (idx !== undefined) {
        found = idx;
        break;
      }
    }
    result[role] = found;
  }
  return result;
}

/**
 * Returns true ONLY for the root Hips bone `.position` track.
 * Child bones (LeftShoulder, LeftUpLeg, Head, etc.) store constant structural bone offsets
 * in their `.position` tracks and MUST NOT be zeroed.
 * @param {string} trackName
 * @returns {boolean}
 */
export function isHipsPositionTrack(trackName) {
  if (typeof trackName !== 'string' || !trackName.endsWith('.position')) return false;
  const bonePart = trackName.slice(0, -'.position'.length);
  return /hips/i.test(bonePart);
}

/**
 * Strips X and Z translation on the root Hips `.position` track while preserving Y (bob/kneel height).
 * Leaves all non-Hips tracks completely untouched.
 * @param {string} trackName
 * @param {Float32Array|number[]} values
 * @returns {boolean} True if modified
 */
export function stripHipsRootMotion(trackName, values) {
  if (!isHipsPositionTrack(trackName) || !values || values.length < 3) {
    return false;
  }
  for (let i = 0; i < values.length; i += 3) {
    values[i] = 0;
    values[i + 2] = 0;
  }
  return true;
}

/**
 * Computes target locomotion weights using a smooth continuous speed ratio (0..1)
 * so transitions go smoothly through idle -> walk -> jog -> run rather than abrupt cuts.
 * @param {object} params
 * @param {boolean} params.isMoving
 * @param {boolean} params.isSprinting
 * @param {boolean} [params.isBackward=false]
 * @param {boolean} [params.isCrouched=false]
 * @param {number} [params.speedRatio=0] - Smoothed 0..1 locomotion intensity (0=idle, 0.45=walk, 1.0=run)
 * @returns {{ idle: number, walk: number, walkBack: number, jog: number, run: number, runBack: number, crouch: number }}
 */
export function computeTargetAnimationWeights({
  isMoving = false,
  isSprinting = false,
  isBackward = false,
  strafeDir = 0,
  isDiagonal = false,
  isCrouched = false,
  speedRatio = null,
}) {
  const weights = {
    idle: 0,
    walk: 0,
    walkBack: 0,
    walkLeft: 0,
    walkRight: 0,
    jog: 0,
    run: 0,
    runBack: 0,
    crouch: 0,
  };

  if (isCrouched) {
    if (!isMoving) {
      weights.crouch = 1.0;
    } else if (isBackward) {
      weights.crouch = 0.58;
      weights.walkBack = 0.42;
    } else if (strafeDir < 0 && !isDiagonal) {
      weights.crouch = 0.58;
      weights.walkLeft = 0.42;
    } else if (strafeDir > 0 && !isDiagonal) {
      weights.crouch = 0.58;
      weights.walkRight = 0.42;
    } else {
      weights.crouch = 0.58;
      weights.walk = 0.42;
    }
    return weights;
  }

  const ratio =
    speedRatio !== null
      ? Math.max(0, Math.min(1, speedRatio))
      : isMoving
        ? isSprinting
          ? 1.0
          : 0.42
        : 0.0;

  if (ratio < 0.02) {
    weights.idle = 1.0;
    return weights;
  }

  if (isBackward) {
    if (ratio <= 0.42) {
      const t = ratio / 0.42;
      weights.idle = 1.0 - t;
      weights.walkBack = t;
    } else {
      const t = (ratio - 0.42) / 0.58;
      weights.walkBack = 1.0 - t;
      weights.runBack = t;
    }
    return weights;
  }

  // Pure sideways strafe left/right (`A` / `D`)
  if (strafeDir !== 0 && !isDiagonal) {
    const strafeKey = strafeDir < 0 ? 'walkLeft' : 'walkRight';
    if (ratio <= 0.42) {
      const t = ratio / 0.42;
      weights.idle = 1.0 - t;
      weights[strafeKey] = t;
    } else {
      const t = (ratio - 0.42) / 0.58;
      weights[strafeKey] = 1.0 - t * 0.65;
      weights.jog = t * 0.65;
    }
    return weights;
  }

  // Forward or diagonal 4-stage curve: idle (0) -> walk (0.42) -> jog (0.72) -> run (1.0)
  if (ratio <= 0.42) {
    const t = ratio / 0.42;
    weights.idle = 1.0 - t;
    if (isDiagonal && strafeDir !== 0) {
      const strafeKey = strafeDir < 0 ? 'walkLeft' : 'walkRight';
      weights.walk = t * 0.72;
      weights[strafeKey] = t * 0.28;
    } else {
      weights.walk = t;
    }
  } else if (ratio <= 0.72) {
    const t = (ratio - 0.42) / 0.30;
    if (isDiagonal && strafeDir !== 0) {
      const strafeKey = strafeDir < 0 ? 'walkLeft' : 'walkRight';
      weights.walk = (1.0 - t) * 0.72;
      weights[strafeKey] = (1.0 - t) * 0.28;
    } else {
      weights.walk = 1.0 - t;
    }
    weights.jog = t;
  } else {
    const t = (ratio - 0.72) / 0.28;
    weights.jog = 1.0 - t;
    weights.run = t;
  }

  return weights;
}

/**
 * Exponentially damps current animation weights toward target weights and normalizes sum to 1.0.
 * @param {Record<string, number>} current
 * @param {Record<string, number>} target
 * @param {number} delta
 * @param {number} [blendSpeed=8.5]
 * @returns {Record<string, number>}
 */
export function stepAnimationWeights(current, target, delta, blendSpeed = 8.5) {
  const dt = Math.max(0, Math.min(delta, 0.1));
  const alpha = 1 - Math.exp(-blendSpeed * dt);
  const next = {};
  let sum = 0;

  for (const key of Object.keys(target)) {
    const cur = current[key] ?? 0;
    const val = cur + (target[key] - cur) * alpha;
    next[key] = val < 0.0005 ? 0 : val;
    sum += next[key];
  }

  if (sum > 0.0001) {
    for (const key of Object.keys(next)) {
      next[key] /= sum;
    }
  } else {
    next.idle = 1.0;
  }

  return next;
}

/**
 * Computes the ideal 3rd-person orbit camera position from player position, yaw, pitch,
 * and optional wall collision distance clamping.
 * @param {object} params
 * @param {THREE.Vector3} params.playerPos
 * @param {number} params.yaw
 * @param {number} params.pitch
 * @param {number} params.pivotHeight
 * @param {number} [params.distance=2.95]
 * @param {number|null} [params.maxClearDistance=null]
 * @returns {{ cameraPos: THREE.Vector3, pivotPos: THREE.Vector3 }}
 */
export function computeThirdPersonCameraPosition({
  playerPos,
  yaw,
  pitch,
  pivotHeight,
  distance = 2.95,
  maxClearDistance = null,
}) {
  const pivotPos = new THREE.Vector3(playerPos.x, playerPos.y + pivotHeight, playerPos.z);
  const tpPitch = Math.max(-1.12, Math.min(0.68, pitch - 0.14));
  const cosPitch = Math.cos(tpPitch);
  // Camera sits opposite the look vector (-forward = (+sin(yaw)*cos(p), -sin(p), +cos(yaw)*cos(p)))
  const backDir = new THREE.Vector3(
    Math.sin(yaw) * cosPitch,
    -Math.sin(tpPitch),
    Math.cos(yaw) * cosPitch
  ).normalize();

  const effectiveDist =
    maxClearDistance !== null && maxClearDistance < distance
      ? Math.max(0.65, maxClearDistance - 0.22)
      : distance;

  const cameraPos = pivotPos.clone().addScaledVector(backDir, effectiveDist);
  return { cameraPos, pivotPos };
}

/**
 * Orients a single Mixamo arm bone so its local +Y axis points along `dirWorld`
 * and its local +Z axis aligns with `inwardHintWorld` (natural palm-inward roll).
 * @param {THREE.Object3D} bone
 * @param {THREE.Vector3} dirWorld
 * @param {THREE.Vector3} inwardHintWorld
 */
export function aimMixamoArmBone(bone, dirWorld, inwardHintWorld) {
  if (!bone || !bone.parent) return;
  const y = dirWorld.clone().normalize();
  const x = new THREE.Vector3().crossVectors(y, inwardHintWorld);
  if (x.lengthSq() < 1e-6) {
    x.set(0, 1, 0).cross(y);
  }
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();

  const basis = new THREE.Matrix4().makeBasis(x, y, z);
  const desiredWorldQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

  bone.parent.updateMatrixWorld(true);
  const parentWorldQuat = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentWorldQuat);

  bone.quaternion.copy(parentWorldQuat).invert().multiply(desiredWorldQuat);
  bone.updateMatrixWorld(true);
}

/**
 * Poses an Arm -> ForeArm -> Hand chain cleanly in a straight line from the shoulder
 * toward `targetWorldPos`.
 * @param {object} params
 * @param {THREE.Object3D|null} params.armBone
 * @param {THREE.Object3D|null} params.foreArmBone
 * @param {THREE.Object3D|null} params.handBone
 * @param {THREE.Vector3} params.targetWorldPos
 * @param {THREE.Vector3} params.inwardHintWorld
 */
export function poseLimbBonesTowardTarget({
  armBone,
  foreArmBone,
  handBone,
  targetWorldPos,
  inwardHintWorld,
}) {
  if (!armBone || !targetWorldPos) return null;
  armBone.updateMatrixWorld(true);
  const shoulderWorld = new THREE.Vector3();
  armBone.getWorldPosition(shoulderWorld);

  const dirWorld = new THREE.Vector3().subVectors(targetWorldPos, shoulderWorld);
  if (dirWorld.lengthSq() < 1e-6) return null;
  dirWorld.normalize();

  aimMixamoArmBone(armBone, dirWorld, inwardHintWorld);
  if (foreArmBone) aimMixamoArmBone(foreArmBone, dirWorld, inwardHintWorld);
  if (handBone) aimMixamoArmBone(handBone, dirWorld, inwardHintWorld);
  return dirWorld;
}

/**
 * Paints rich, readable tactical reactor-technician colors onto a single-material SkinnedMesh
 * using bone skin weights (`skinIndex` / `skinWeight`) and bind-pose vertex coordinates.
 * @param {THREE.SkinnedMesh} skinnedMesh
 */
export function applyCharacterVertexColors(skinnedMesh) {
  const geom = skinnedMesh?.geometry;
  if (!geom || !geom.attributes?.position) return false;

  const posAttr = geom.attributes.position;
  const skinIdxAttr = geom.attributes.skinIndex;
  const skinWgtAttr = geom.attributes.skinWeight;
  const bones = skinnedMesh.skeleton?.bones || [];
  const vCount = posAttr.count;
  const colors = new Float32Array(vCount * 3);

  // Palette (sRGB converted to linear THREE.Color for vertexColors buffer)
  const PALETTE = {
    bootSole: new THREE.Color(0x0c0e12),
    bootBody: new THREE.Color(0x191d24),
    bootCap: new THREE.Color(0x2b313c),
    cargoPants: new THREE.Color(0x28323a),
    kneePad: new THREE.Color(0x14181e),
    pouch: new THREE.Color(0x1c232b),
    belt: new THREE.Color(0x14171c),
    buckle: new THREE.Color(0xe08214),
    jacket: new THREE.Color(0x2b3e52),
    vestPlate: new THREE.Color(0x1e2936),
    hazardAmber: new THREE.Color(0xd97706),
    collar: new THREE.Color(0x182028),
    dosimeter: new THREE.Color(0x191e26),
    dosimeterLed: new THREE.Color(0x39ff14),
    forearm: new THREE.Color(0x212c38),
    glove: new THREE.Color(0x16191f),
    skin: new THREE.Color(0xd4a282),
    skinShadow: new THREE.Color(0xbe8b6c),
    hair: new THREE.Color(0x1e1b18),
  };

  const cTmp = new THREE.Color();

  for (let i = 0; i < vCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const absX = Math.abs(x);

    let boneName = '';
    if (skinIdxAttr && skinWgtAttr && bones.length > 0) {
      let bestW = -1;
      let bestJ = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWgtAttr.getComponent(i, k);
        if (w > bestW) {
          bestW = w;
          bestJ = skinIdxAttr.getComponent(i, k);
        }
      }
      boneName = bones[bestJ]?.name || '';
    }

    if (/foot|toe/i.test(boneName)) {
      if (y < 0.085) cTmp.copy(PALETTE.bootSole);
      else if (z > 0.165) cTmp.copy(PALETTE.bootCap);
      else cTmp.copy(PALETTE.bootBody);
    } else if (/leg/i.test(boneName) && !/upleg/i.test(boneName)) {
      if (y < 0.30) cTmp.copy(PALETTE.bootBody);
      else if (y >= 0.60 && y <= 0.77 && z > 0.01) cTmp.copy(PALETTE.kneePad);
      else cTmp.copy(PALETTE.cargoPants);
    } else if (/upleg/i.test(boneName)) {
      if (absX > 0.24 && y >= 0.96 && y <= 1.25) cTmp.copy(PALETTE.pouch);
      else cTmp.copy(PALETTE.cargoPants);
    } else if (/hips/i.test(boneName)) {
      if (y >= 1.44 && y <= 1.565) {
        cTmp.copy(absX < 0.095 && z > 0.06 ? PALETTE.buckle : PALETTE.belt);
      } else if (y > 1.565) {
        cTmp.copy(PALETTE.jacket);
      } else {
        cTmp.copy(PALETTE.cargoPants);
      }
    } else if (/spine/i.test(boneName)) {
      if (y > 2.15) {
        cTmp.copy(PALETTE.collar);
      } else if (z < -0.145 && y >= 1.75 && y <= 2.12 && absX < 0.15) {
        cTmp.copy(y >= 1.98 && y <= 2.04 && absX < 0.035 ? PALETTE.dosimeterLed : PALETTE.dosimeter);
      } else if (
        (y >= 1.98 && y <= 2.045 && absX < 0.27) ||
        (absX >= 0.115 && absX <= 0.175 && y >= 1.78 && y <= 2.15 && z > -0.14)
      ) {
        cTmp.copy(PALETTE.hazardAmber);
      } else if (z > 0.065 && y >= 1.73 && y <= 2.08 && absX < 0.21) {
        cTmp.copy(PALETTE.vestPlate);
      } else {
        cTmp.copy(PALETTE.jacket);
      }
    } else if (/shoulder|arm/i.test(boneName) && !/forearm/i.test(boneName)) {
      if (absX >= 0.44 && absX <= 0.55) cTmp.copy(PALETTE.hazardAmber);
      else cTmp.copy(PALETTE.jacket);
    } else if (/forearm/i.test(boneName)) {
      cTmp.copy(PALETTE.forearm);
    } else if (/hand/i.test(boneName)) {
      cTmp.copy(PALETTE.glove);
    } else if (/neck|head/i.test(boneName)) {
      if (y < 2.285) {
        cTmp.copy(PALETTE.collar);
      } else if (y > 2.615 + z * 0.18 || z < -0.015) {
        cTmp.copy(PALETTE.hair);
      } else if (y < 2.345 && z < 0.08) {
        cTmp.copy(PALETTE.skinShadow);
      } else {
        cTmp.copy(PALETTE.skin);
      }
    } else {
      cTmp.copy(PALETTE.jacket);
    }

    // Subtle height & crease shading factor so folds retain definition
    const shade = 0.94 + Math.min(0.12, Math.max(-0.06, (y - 1.3) * 0.04));
    colors[i * 3] = Math.min(1, cTmp.r * shade);
    colors[i * 3 + 1] = Math.min(1, cTmp.g * shade);
    colors[i * 3 + 2] = Math.min(1, cTmp.b * shade);
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const materials = Array.isArray(skinnedMesh.material)
    ? skinnedMesh.material
    : [skinnedMesh.material];
  materials.forEach((mat) => {
    if (!mat) return;
    mat.vertexColors = true;
    mat.color.setHex(0xffffff);
    mat.roughness = 0.64;
    mat.metalness = 0.1;
    mat.needsUpdate = true;
  });
  return true;
}

export class PlayerCharacterModel {
  constructor(scene, camera, playerController, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.playerController = playerController;
    this.flashlight = options.flashlight || null;
    this.fuseManager = options.fuseManager || null;

    this.group = new THREE.Group();
    this.group.name = 'PlayerCharacterRoot';
    this.scene.add(this.group);

    this.modelLoaded = false;
    this.characterModel = null;
    this.mixer = null;
    this.actions = {
      idle: null,
      walk: null,
      walkBack: null,
      walkLeft: null,
      walkRight: null,
      jog: null,
      run: null,
      runBack: null,
      crouch: null,
    };
    this.weights = {
      idle: 1.0,
      walk: 0.0,
      walkBack: 0.0,
      walkLeft: 0.0,
      walkRight: 0.0,
      jog: 0.0,
      run: 0.0,
      runBack: 0.0,
      crouch: 0.0,
    };

    this.speedRatio = 0.0;
    this.currentBodyOffsetYaw = 0.0;
    this.wasCrouched = false;

    // View mode: 'first' or 'third'
    this.viewMode = 'first';
    this.eyeHeight = 1.62;

    // Character bone references & held-item attachments on the actual 3D character arms
    this.bones = {
      neck: null,
      head: null,
      leftArm: null,
      leftForeArm: null,
      leftHand: null,
      leftHandEnd: null,
      rightArm: null,
      rightForeArm: null,
      rightHand: null,
      rightHandEnd: null,
    };
    this.characterHeldFlashlight = null;
    this.characterHeldFuse = null;
    this.flashlightNozzleAnchor = null;
    this.flashlightLensGlowMesh = null;
    this.flashlightLensGlowMat = null;
    this._attachedFlashlightGlb = false;
    this._attachedFuseGlb = false;

    // 3rd-person orbit camera state
    this.thirdPersonDist = 2.95;
    this._tpCamPos = new THREE.Vector3();
    this._tpCamInitialized = false;
    this._camRaycaster = new THREE.Raycaster();

    this._syncBodyDebugAttributes();
    this._loadModel();
    this._bindToggleKey();
  }

  setSystems({ flashlight = null, fuseManager = null } = {}) {
    if (flashlight) this.flashlight = flashlight;
    if (fuseManager) this.fuseManager = fuseManager;
    this._syncViewmodelVisibility();
  }

  _bindToggleKey() {
    if (typeof window === 'undefined') return;
    this._onKeyDown = (e) => {
      if (e.code === 'KeyV' && !e.repeat) {
        this.toggleViewMode();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  toggleViewMode(forceMode = null) {
    const nextMode = forceMode || (this.viewMode === 'first' ? 'third' : 'first');
    if (nextMode === this.viewMode) return;
    this.viewMode = nextMode;
    this._tpCamInitialized = false;

    if (this.viewMode === 'first' && this.playerController) {
      this.camera.position.set(
        this.playerController.position.x,
        this.playerController.position.y + this.playerController.currentEyeHeight,
        this.playerController.position.z
      );
      if (typeof this.playerController._updateCameraRotation === 'function') {
        this.playerController._updateCameraRotation();
      }
    }

    this._syncViewmodelVisibility();
    this._syncBodyDebugAttributes();

    const badge = typeof document !== 'undefined' ? document.querySelector('.sector-name') : null;
    if (badge) {
      if (!badge.dataset.prevSectorText) {
        badge.dataset.prevSectorText = badge.textContent;
      }
      badge.textContent = `CAMERA: ${this.viewMode.toUpperCase()} PERSON [V]`;
      clearTimeout(this._badgeTimer);
      this._badgeTimer = setTimeout(() => {
        if (badge && badge.dataset.prevSectorText) {
          badge.textContent = badge.dataset.prevSectorText;
          delete badge.dataset.prevSectorText;
        }
      }, 2200);
    }
  }

  snapCamera() {
    this._tpCamInitialized = false;
  }

  _syncViewmodelVisibility() {
    const isFirst = this.viewMode === 'first';
    const hasRiggedChar = Boolean(this.modelLoaded && this.characterModel && this.bones?.rightHand);
    const holdingFuse = this.fuseManager?.heldItem === 'fuse';

    if (this.characterModel) {
      // Keep the real 3D character arms/body visible in BOTH 1st and 3rd person when rigged model is loaded
      this.characterModel.visible = hasRiggedChar ? true : !isFirst;
      this.characterModel.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = !isFirst;
        }
      });
    }

    // Hide floating camera-space duplicate meshes when the rigged character holds the 3D items directly
    if (this.flashlight?.modelMesh) {
      this.flashlight.modelMesh.visible = !hasRiggedChar && isFirst;
    }
    if (this.fuseManager?.fuseViewmodelGroup) {
      this.fuseManager.fuseViewmodelGroup.visible = !hasRiggedChar && isFirst && holdingFuse;
    }

    if (this.characterHeldFlashlight) {
      this.characterHeldFlashlight.visible = hasRiggedChar && !holdingFuse;
    }
    if (this.flashlightLensGlowMesh && this.flashlightLensGlowMat) {
      const beamOn = Boolean(
        hasRiggedChar &&
        !holdingFuse &&
        this.flashlight?.isOn &&
        (this.flashlight?.battery ?? 0) > 0 &&
        !this.flashlight?.isFlickering
      );
      this.flashlightLensGlowMesh.visible = beamOn;
      this.flashlightLensGlowMat.opacity = beamOn ? 0.72 : 0.0;
    }
    if (this.characterHeldFuse) {
      this.characterHeldFuse.visible = hasRiggedChar && holdingFuse;
    }
  }

  /**
   * Returns the world-tracked Object3D positioned directly at the 3D flashlight lens tip
   * when held by the rigged character, or null if falling back to viewmodel.
   * @returns {THREE.Object3D|null}
   */
  getFlashlightNozzleAnchor() {
    if (
      this.modelLoaded &&
      this.characterHeldFlashlight &&
      this.characterHeldFlashlight.visible &&
      this.flashlightNozzleAnchor
    ) {
      return this.flashlightNozzleAnchor;
    }
    return null;
  }

  /**
   * Returns chest/shoulder origin and forward aim vector for 3rd-person beam targeting.
   * @returns {{ aimOrigin: THREE.Vector3, aimForward: THREE.Vector3 } | null}
   */
  getAimState() {
    if (this.viewMode !== 'third' || !this.playerController) return null;
    const pc = this.playerController;
    const yaw = pc.yaw ?? 0;
    const pitch = THREE.MathUtils.clamp((pc.pitch ?? 0) * 0.72, -0.55, 0.55);
    const cosP = Math.cos(pitch);
    const aimForward = new THREE.Vector3(
      -Math.sin(yaw) * cosP,
      Math.sin(pitch),
      -Math.cos(yaw) * cosP
    ).normalize();
    const aimOrigin = new THREE.Vector3(
      pc.position.x,
      pc.position.y + (pc.currentEyeHeight ?? this.eyeHeight) * 0.88,
      pc.position.z
    );
    return { aimOrigin, aimForward };
  }

  _syncBodyDebugAttributes() {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.dataset.viewMode = this.viewMode;
    let dominant = 'idle';
    let maxW = -1;
    for (const [k, w] of Object.entries(this.weights)) {
      if (w > maxW) {
        maxW = w;
        dominant = k;
      }
    }
    document.body.dataset.animState = dominant;
  }

  _loadModel() {
    const loader = new GLTFLoader();
    const candidateUrls = [
      '/models/animated_player.glb',
      '/animated_player.glb',
      '/animated_player.glb.glb',
    ];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('Animated player model failed to load from all paths, creating fallback character.');
        this._buildProceduralCharacter();
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => this._onModelLoaded(gltf),
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  _onModelLoaded(gltf) {
    const model = gltf.scene;
    model.name = 'AnimatedPlayerMeshModel';

    // 1. Scale character to realistic 1.75m human height
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.y, 0.01);
    const targetHeight = 1.75;
    const scale = targetHeight / maxDim;
    model.scale.setScalar(scale);

    // Ground feet cleanly at local Y = 0
    box.setFromObject(model);
    model.position.y = -box.min.y;

    // 2. Apply rich vertex coloring to single-material SkinnedMesh
    model.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false; // Prevent skinned bounds culling glitches
        if (child.isSkinnedMesh) {
          applyCharacterVertexColors(child);
        }
      }
    });

    this.group.add(model);
    this.characterModel = model;
    this._cacheRigBones(model);
    this._ensureHeldItemAttachments();

    // 3. Exact AnimationClip setup & Hips-only root-motion stripping
    const clips = gltf.animations || [];
    if (clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);

      // Strip X/Z root motion ONLY on the Hips bone so shoulders/legs/head retain offsets
      clips.forEach((clip) => {
        clip.tracks.forEach((track) => {
          stripHipsRootMotion(track.name, track.values);
        });
      });

      const selectedIndices = selectLocomotionClips(clips.map((c) => c.name));
      for (const [role, clipIdx] of Object.entries(selectedIndices)) {
        if (clipIdx >= 0 && clips[clipIdx]) {
          const action = this.mixer.clipAction(clips[clipIdx]);
          if (role === 'crouch') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
            action.timeScale = 2.6;
          } else {
            action.setLoop(THREE.LoopRepeat, Infinity);
            action.timeScale = 1.0;
          }
          action.enabled = true;
          action.play();
          action.setEffectiveWeight(role === 'idle' ? 1.0 : 0.0);
          this.actions[role] = action;
        }
      }

      // Guarantee fallbacks only among safe locomotion actions
      if (!this.actions.jog) this.actions.jog = this.actions.walk;
      if (!this.actions.run) this.actions.run = this.actions.jog || this.actions.walk;
      if (!this.actions.walkBack) this.actions.walkBack = this.actions.walk;
      if (!this.actions.walkLeft) this.actions.walkLeft = this.actions.walk;
      if (!this.actions.walkRight) this.actions.walkRight = this.actions.walk;
      if (!this.actions.runBack) this.actions.runBack = this.actions.walkBack;

      // Evaluate IDLE BASIC pose once so eye-level bone measurement reflects standing posture
      this.mixer.update(0);
    }

    // 4. Calibrate PlayerController standing/crouching eye height from scaled Head bones
    this._calibrateEyeLevel(model);
    this.modelLoaded = true;
    this._syncViewmodelVisibility();
  }

  _cacheRigBones(model) {
    model.traverse((node) => {
      const n = node.name || '';
      if (!this.bones.neck && /Neck_05/i.test(n)) this.bones.neck = node;
      if (!this.bones.head && /Head_06/i.test(n)) this.bones.head = node;
      if (!this.bones.leftArm && /LeftArm/i.test(n)) this.bones.leftArm = node;
      if (!this.bones.leftForeArm && /LeftForeArm/i.test(n)) this.bones.leftForeArm = node;
      if (!this.bones.leftHand && /LeftHand_0/i.test(n)) this.bones.leftHand = node;
      if (!this.bones.leftHandEnd && /LeftHand_end/i.test(n)) this.bones.leftHandEnd = node;
      if (!this.bones.rightArm && /RightArm/i.test(n)) this.bones.rightArm = node;
      if (!this.bones.rightForeArm && /RightForeArm/i.test(n)) this.bones.rightForeArm = node;
      if (!this.bones.rightHand && /RightHand_0/i.test(n)) this.bones.rightHand = node;
      if (!this.bones.rightHandEnd && /RightHand_end/i.test(n)) this.bones.rightHandEnd = node;
    });
  }

  _ensureHeldItemAttachments() {
    if (!this.characterModel) return;

    // 1. Attach uploaded 3D flashlight.glb to character's RightHand bone
    if (!this._attachedFlashlightGlb && this.bones.rightHand) {
      const flashSource = this.fuseManager?.flashlightTemplate || this.flashlight?.modelMesh;
      if (flashSource) {
        if (!this.characterHeldFlashlight) {
          this.characterHeldFlashlight = new THREE.Group();
          this.characterHeldFlashlight.name = 'CharacterHandHeldFlashlight';
          this.bones.rightHand.add(this.characterHeldFlashlight);
        }
        this.characterHeldFlashlight.clear();

        const invCharScale = 1 / Math.max(0.01, this.characterModel.scale.x || 0.645);
        const styledFlash = styleDroppedFlashlightModel(flashSource.clone(true), {
          targetLength: 0.29 * invCharScale,
        });
        // Rotate so lens (-Z) points straight along RightHand +Y (forward out of the straight arm)
        styledFlash.rotation.set(Math.PI / 2, 0, 0);
        styledFlash.position.set(0.012, 0.095, 0.018);
        styledFlash.traverse((c) => {
          if (c.isMesh) {
            c.castShadow = false;
            c.receiveShadow = false;
          }
        });
        this.characterHeldFlashlight.add(styledFlash);
        this.characterHeldFlashlight.updateMatrixWorld(true);

        // Locate front lens tip of the styled flashlight inside CharacterHandHeldFlashlight space
        styledFlash.updateMatrixWorld(true);
        const invFlashGroup = this.characterHeldFlashlight.matrixWorld.clone().invert();
        const styledBox = new THREE.Box3().setFromObject(styledFlash).applyMatrix4(invFlashGroup);

        let lensBox = null;
        styledFlash.traverse((c) => {
          if (!c.isMesh) return;
          const m = Array.isArray(c.material) ? c.material[0] : c.material;
          const mName = m?.name || '';
          if (/02___default|lens|glass|bulb/i.test(mName) || (m && m.emissiveIntensity > 0.2)) {
            const b = new THREE.Box3().setFromObject(c).applyMatrix4(invFlashGroup);
            lensBox = lensBox ? lensBox.union(b) : b;
          }
        });

        const tipX = lensBox ? (lensBox.min.x + lensBox.max.x) * 0.5 : 0.012;
        const tipZ = lensBox ? (lensBox.min.z + lensBox.max.z) * 0.5 : 0.018;
        const tipY = (lensBox ? lensBox.max.y : styledBox.max.y) + 0.025;

        const nozzleAnchor = new THREE.Object3D();
        nozzleAnchor.name = 'CharacterFlashlightNozzleAnchor';
        nozzleAnchor.position.set(tipX, tipY, tipZ);
        this.characterHeldFlashlight.add(nozzleAnchor);
        this.flashlightNozzleAnchor = nozzleAnchor;

        const lensDiscMat = new THREE.MeshBasicMaterial({
          color: 0xffefcf,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          toneMapped: false,
        });
        const lensDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.022 * invCharScale, 14),
          lensDiscMat
        );
        lensDisc.rotation.x = -Math.PI / 2;
        lensDisc.position.set(tipX, tipY - 0.028, tipZ);
        lensDisc.name = 'CharacterFlashlightLensEmitter';
        this.characterHeldFlashlight.add(lensDisc);
        this.flashlightLensGlowMesh = lensDisc;
        this.flashlightLensGlowMat = lensDiscMat;

        this._attachedFlashlightGlb = true;
      }
    }

    // 2. Attach uploaded 3D electronic_fuse.glb to character group (positioned between both hands)
    if (!this._attachedFuseGlb && this.fuseManager?.fuseTemplate) {
      if (!this.characterHeldFuse) {
        this.characterHeldFuse = new THREE.Group();
        this.characterHeldFuse.name = 'CharacterTwoHandHeldFuse';
        this.group.add(this.characterHeldFuse);
      }
      this.characterHeldFuse.clear();

      const styledFuse = styleElectronicFuseModel(this.fuseManager.fuseTemplate.clone(true), {
        targetLength: 0.27,
        isViewmodel: true,
      });
      styledFuse.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = false;
          c.receiveShadow = false;
        }
      });
      this.characterHeldFuse.add(styledFuse);

      const coreGlow = new THREE.PointLight(0x39ff14, 0.65, 1.1, 2.0);
      coreGlow.position.set(0, 0.03, 0);
      this.characterHeldFuse.add(coreGlow);

      this._attachedFuseGlb = true;
    }
  }

  _calibrateEyeLevel(model) {
    this.group.updateMatrixWorld(true);
    let headBone = null;
    let headTopBone = null;
    model.traverse((node) => {
      if (!headBone && /Head_06/i.test(node.name)) headBone = node;
      if (!headTopBone && /HeadTop_End_07/i.test(node.name)) headTopBone = node;
    });

    let measuredEyeY = 1.60;
    if (headBone) {
      const headW = new THREE.Vector3();
      const rootW = new THREE.Vector3();
      headBone.getWorldPosition(headW);
      this.group.getWorldPosition(rootW);

      const headRelY = headW.y - rootW.y;
      if (headTopBone) {
        const topW = new THREE.Vector3();
        headTopBone.getWorldPosition(topW);
        const skullSpan = Math.min(0.24, Math.max(0.14, topW.y - headW.y));
        measuredEyeY = headRelY + skullSpan * 0.42;
      } else {
        measuredEyeY = headRelY + 0.095;
      }
      measuredEyeY = THREE.MathUtils.clamp(measuredEyeY, 1.50, 1.65);
    }

    this.eyeHeight = Number(measuredEyeY.toFixed(3));
    if (this.playerController) {
      const prevStanding = this.playerController.STANDING_HEIGHT;
      this.playerController.STANDING_HEIGHT = this.eyeHeight;
      this.playerController.CROUCHING_HEIGHT = Number((this.eyeHeight * 0.56).toFixed(3));
      if (!this.playerController.isCrouched) {
        this.playerController.targetEyeHeight = this.eyeHeight;
        if (Math.abs(this.playerController.currentEyeHeight - prevStanding) < 0.12) {
          this.playerController.currentEyeHeight = this.eyeHeight;
        }
      } else {
        this.playerController.targetEyeHeight = this.playerController.CROUCHING_HEIGHT;
      }
    }
  }

  _buildProceduralCharacter() {
    const group = new THREE.Group();
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x2b3e52, roughness: 0.65 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x263038, roughness: 0.75 });
    const hazardMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4a282, roughness: 0.6 });

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.85, 12), pantsMat);
    legs.position.y = 0.425;
    legs.castShadow = true;
    group.add(legs);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.68, 12), suitMat);
    torso.position.y = 1.15;
    torso.castShadow = true;
    group.add(torso);

    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.224, 0.224, 0.1, 12), hazardMat);
    stripe.position.y = 1.24;
    group.add(stripe);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 16), skinMat);
    head.position.y = 1.62;
    head.castShadow = true;
    group.add(head);

    this.group.add(group);
    this.characterModel = group;
    this.modelLoaded = true;
    this._syncViewmodelVisibility();
  }

  update(delta, playerPos, playerYaw, isMoving, isSprinting) {
    const dt = Math.max(0.0001, Math.min(delta, 0.1));
    const pc = this.playerController;
    const isCrouched = Boolean(pc?.isCrouched);
    const pitch = pc?.pitch ?? 0;
    const moveDir = pc?._moveDirection;
    const moveZ = moveDir ? moveDir.z : isMoving ? -1 : 0;
    const moveX = moveDir ? moveDir.x : 0;
    const isBackward = isMoving && moveZ > 0.35;
    const strafeDir = isMoving ? (moveX < -0.35 ? -1 : moveX > 0.35 ? 1 : 0) : 0;
    const isDiagonal = isMoving && Math.abs(moveZ) > 0.35 && Math.abs(moveX) > 0.35;
    const isPureStrafe = isMoving && strafeDir !== 0 && !isDiagonal;

    const isFirst = this.viewMode === 'first';

    // 1. Update world position & smooth directional strafe lean
    this.group.position.copy(playerPos);
    const targetBodyOffsetYaw =
      isMoving && (!isPureStrafe || isSprinting)
        ? THREE.MathUtils.clamp(-moveX * (isBackward ? -0.35 : 0.35), -0.45, 0.45)
        : 0.0;
    this.currentBodyOffsetYaw = THREE.MathUtils.damp(
      this.currentBodyOffsetYaw,
      targetBodyOffsetYaw,
      10,
      dt
    );
    // Keep body aligned directly with look yaw in 1st person so straight arms stay centered
    const effectiveOffsetYaw = isFirst ? 0.0 : this.currentBodyOffsetYaw;
    this.group.rotation.y = playerYaw + Math.PI + effectiveOffsetYaw;

    // Offset body slightly behind eye plane in 1st person so collar/chest never clip near plane
    if (this.characterModel && this.modelLoaded) {
      this.characterModel.position.z = isFirst ? -0.13 : 0.0;
    }

    // 2. Smooth speed ramping so idle -> walk/strafe -> jog -> run accelerates & decelerates seamlessly
    const desiredSpeedRatio = !isMoving ? 0.0 : isSprinting && !isCrouched ? 1.0 : 0.42;
    const rampRate = isMoving ? 6.5 : 8.5;
    this.speedRatio = THREE.MathUtils.damp(this.speedRatio, desiredSpeedRatio, rampRate, dt);
    if (!isMoving && this.speedRatio < 0.01) {
      this.speedRatio = 0.0;
    }

    // Trigger crouch animation smoothly from standing when crouch state turns on
    if (this.actions.crouch && isCrouched && !this.wasCrouched) {
      this.actions.crouch.reset();
      this.actions.crouch.time = 1.32;
      this.actions.crouch.play();
    }
    this.wasCrouched = isCrouched;

    if (this.mixer) {
      const targetWeights = computeTargetAnimationWeights({
        isMoving,
        isSprinting,
        isBackward,
        strafeDir,
        isDiagonal,
        isCrouched,
        speedRatio: this.speedRatio,
      });

      this.weights = stepAnimationWeights(this.weights, targetWeights, dt, 8.5);

      for (const [role, action] of Object.entries(this.actions)) {
        if (!action) continue;
        action.setEffectiveWeight(this.weights[role] ?? 0);
      }

      this.mixer.update(dt);
    }

    // Attach uploaded 3D flashlight / fuse models to character bones as soon as GLBs finish loading
    this._ensureHeldItemAttachments();

    // Hide head & neck in 1st person AFTER mixer.update so animation scale tracks cannot restore it
    if (this.bones.neck) {
      this.bones.neck.scale.setScalar(isFirst ? 0.0001 : 1.0);
    }
    if (this.bones.head) {
      this.bones.head.scale.setScalar(isFirst ? 0.0001 : 1.0);
    }

    // Pose straight character arm(s) AFTER mixer.update: 1 arm for flashlight, 2 arms for fuse
    this._applyHeldItemArmPose(pitch, isFirst);

    this._syncBodyDebugAttributes();
    this._syncViewmodelVisibility();

    // 3. Update 3rd-person damped orbit camera with collider wall pull-in
    if (this.viewMode === 'third' && !pc?.isFreeCam) {
      const pivotHeight = (pc?.currentEyeHeight ?? this.eyeHeight) * 0.86;
      const colliders = pc?.mapLoader?.colliders || [];
      const { pivotPos, cameraPos: rawCamPos } = computeThirdPersonCameraPosition({
        playerPos,
        yaw: playerYaw,
        pitch,
        pivotHeight,
        distance: this.thirdPersonDist,
      });

      let maxClearDist = null;
      if (colliders.length > 0) {
        const rayDir = new THREE.Vector3().subVectors(rawCamPos, pivotPos);
        const rawDist = rayDir.length();
        if (rawDist > 0.05) {
          rayDir.divideScalar(rawDist);
          this._camRaycaster.set(pivotPos, rayDir);
          this._camRaycaster.near = 0.25;
          this._camRaycaster.far = rawDist;
          const hits = this._camRaycaster
            .intersectObjects(colliders, true)
            .filter((h) => !(h.object?.userData?.isWalkableStep));
          if (hits.length > 0) {
            maxClearDist = hits[0].distance;
          }
        }
      }

      const { cameraPos: idealCamPos } = computeThirdPersonCameraPosition({
        playerPos,
        yaw: playerYaw,
        pitch,
        pivotHeight,
        distance: this.thirdPersonDist,
        maxClearDistance: maxClearDist,
      });

      if (!this._tpCamInitialized || this._tpCamPos.distanceTo(idealCamPos) > 8.0) {
        this._tpCamPos.copy(idealCamPos);
        this._tpCamInitialized = true;
      } else {
        this._tpCamPos.lerp(idealCamPos, 1 - Math.exp(-16 * dt));
      }

      this.camera.position.copy(this._tpCamPos);
      this.camera.lookAt(pivotPos);
    }
  }

  _applyHeldItemArmPose(pitch, isFirst) {
    if (!this.modelLoaded || !this.bones.rightArm || !this.bones.leftArm) return;

    this.group.updateMatrixWorld(true);
    const holdingFuse = this.fuseManager?.heldItem === 'fuse';

    const charForward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.group.quaternion).normalize();
    const charLeft = new THREE.Vector3(1, 0, 0).applyQuaternion(this.group.quaternion).normalize();
    const charRight = charLeft.clone().negate();
    const charUp = new THREE.Vector3(0, 1, 0);

    // Inward palm-normal hints (Left arm Z points toward -X_char = charRight; Right arm Z points toward +X_char = charLeft)
    const leftInwardHint = charRight;
    const rightInwardHint = charLeft;

    let camForward;
    let camRight;
    let camUp;
    let camPos;

    if (isFirst && this.camera) {
      this.camera.updateMatrixWorld(true);
      camPos = this.camera.position.clone();
      camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
      camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    } else {
      const clampedPitch = THREE.MathUtils.clamp(pitch * 0.55, -0.45, 0.45);
      camForward = charForward
        .clone()
        .multiplyScalar(Math.cos(clampedPitch))
        .addScaledVector(charUp, Math.sin(clampedPitch))
        .normalize();
      camRight = charRight;
      camUp = new THREE.Vector3().crossVectors(camRight, camForward).normalize();
    }

    if (holdingFuse) {
      // 2-ARM STRAIGHT FUSE HOLD
      let fuseCenter;
      if (isFirst && camPos) {
        fuseCenter = camPos
          .clone()
          .addScaledVector(camForward, 0.54)
          .addScaledVector(camUp, -0.17);
      } else {
        const lShoulder = new THREE.Vector3();
        const rShoulder = new THREE.Vector3();
        this.bones.leftArm.getWorldPosition(lShoulder);
        this.bones.rightArm.getWorldPosition(rShoulder);
        const shoulderMid = lShoulder.add(rShoulder).multiplyScalar(0.5);
        fuseCenter = shoulderMid.addScaledVector(camForward, 0.50);
      }

      const leftTarget = fuseCenter.clone().addScaledVector(camRight, -0.132);
      const rightTarget = fuseCenter.clone().addScaledVector(camRight, 0.132);

      poseLimbBonesTowardTarget({
        armBone: this.bones.leftArm,
        foreArmBone: this.bones.leftForeArm,
        handBone: this.bones.leftHand,
        targetWorldPos: leftTarget,
        inwardHintWorld: leftInwardHint,
      });

      poseLimbBonesTowardTarget({
        armBone: this.bones.rightArm,
        foreArmBone: this.bones.rightForeArm,
        handBone: this.bones.rightHand,
        targetWorldPos: rightTarget,
        inwardHintWorld: rightInwardHint,
      });

      // Position & orient uploaded 3D electronic_fuse.glb dead-center between LeftHand and RightHand palms
      if (this.characterHeldFuse && this.bones.leftHand && this.bones.rightHand) {
        this.group.updateMatrixWorld(true);
        const lPalm = new THREE.Vector3();
        const rPalm = new THREE.Vector3();
        this.bones.leftHand.getWorldPosition(lPalm);
        this.bones.rightHand.getWorldPosition(rPalm);

        if (this.bones.leftHandEnd) {
          const lTip = new THREE.Vector3();
          this.bones.leftHandEnd.getWorldPosition(lTip);
          lPalm.lerp(lTip, 0.36);
        }
        if (this.bones.rightHandEnd) {
          const rTip = new THREE.Vector3();
          this.bones.rightHandEnd.getWorldPosition(rTip);
          rPalm.lerp(rTip, 0.36);
        }

        const midWorld = lPalm.clone().add(rPalm).multiplyScalar(0.5);
        const localMid = this.group.worldToLocal(midWorld.clone());
        this.characterHeldFuse.position.copy(localMid);

        // Align local X axis from RightHand to LeftHand so the horizontal fuse spans cleanly between both palms
        const spanWorld = lPalm.clone().sub(rPalm);
        if (spanWorld.lengthSq() > 1e-6) {
          const xAxis = spanWorld.normalize();
          const zAxis = new THREE.Vector3().crossVectors(xAxis, camUp).normalize();
          const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
          const fuseWorldQuat = new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
          );
          const groupWorldQuat = new THREE.Quaternion();
          this.group.getWorldQuaternion(groupWorldQuat);
          this.characterHeldFuse.quaternion.copy(groupWorldQuat).invert().multiply(fuseWorldQuat);
        }
      }
    } else {
      // 1-ARM STRAIGHT FLASHLIGHT HOLD (Right arm straight forward; Left arm stays animated naturally)
      let rightTarget;
      if (isFirst && camPos) {
        rightTarget = camPos
          .clone()
          .addScaledVector(camForward, 0.56)
          .addScaledVector(camRight, 0.175)
          .addScaledVector(camUp, -0.17);
      } else {
        const rShoulder = new THREE.Vector3();
        this.bones.rightArm.getWorldPosition(rShoulder);
        rightTarget = rShoulder
          .clone()
          .addScaledVector(camForward, 0.54)
          .addScaledVector(camRight, -0.02);
      }

      poseLimbBonesTowardTarget({
        armBone: this.bones.rightArm,
        foreArmBone: this.bones.rightForeArm,
        handBone: this.bones.rightHand,
        targetWorldPos: rightTarget,
        inwardHintWorld: rightInwardHint,
      });
    }
  }
}
