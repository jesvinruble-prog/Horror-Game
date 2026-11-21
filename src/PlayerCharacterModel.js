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
    if (this.characterModel) {
      this.characterModel.visible = !isFirst;
    }
    if (this.flashlight?.modelMesh) {
      this.flashlight.modelMesh.visible = isFirst;
    }
    if (this.fuseManager?.fuseViewmodelGroup) {
      this.fuseManager.fuseViewmodelGroup.visible =
        isFirst && this.fuseManager.heldItem === 'fuse';
    }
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
    this._syncViewmodelVisibility();
    this.modelLoaded = true;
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
    this.group.rotation.y = playerYaw + Math.PI + this.currentBodyOffsetYaw;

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
}
