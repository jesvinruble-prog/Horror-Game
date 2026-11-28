/**
 * NUCLEAR OPACITY - FLASHLIGHT VIEWMODEL & PHYSICAL WORLD-SPACE LIGHTING SYSTEM
 * Anchors the real 3D SpotLight + nozzle spill directly to the held flashlight lens
 * in world space (both 1st and 3rd person, outdoors and across all 5 interiors)
 * with physical inverse-square attenuation (decay = 2.0), soft radial penumbra,
 * finite radius distance fade, battery drain, flickering, and wall-clip protection.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const FLASHLIGHT_MAX_INTENSITY = 28.0;
export const FLASHLIGHT_MAX_DISTANCE = 25.0;
export const FLASHLIGHT_MIN_DISTANCE = 13.0;
export const FLASHLIGHT_CONE_ANGLE = Math.PI / 5.0;
export const FLASHLIGHT_PENUMBRA = 0.90;
export const FLASHLIGHT_DECAY = 2.0;

/**
 * Computes physical beam intensity, finite cutoff distance, close nozzle spill,
 * and lens emissive strength from current flashlight & inventory state.
 * @param {object} params
 * @param {boolean} params.isOn
 * @param {number} params.battery
 * @param {boolean} [params.isCarryingFuse=false]
 * @param {boolean} [params.isFlickering=false]
 * @returns {{ active: boolean, intensity: number, distance: number, spillIntensity: number, lensEmissive: number }}
 */
export function computeFlashlightBeamState({
  isOn = false,
  battery = 0,
  isCarryingFuse = false,
  isFlickering = false,
}) {
  if (!isOn || battery <= 0 || isCarryingFuse) {
    return {
      active: false,
      intensity: 0,
      distance: FLASHLIGHT_MAX_DISTANCE,
      spillIntensity: 0,
      lensEmissive: 0,
    };
  }

  const batteryNorm = Math.max(0, Math.min(1, battery / 100));
  const batteryFactor = 0.28 + 0.72 * batteryNorm;
  const distance =
    FLASHLIGHT_MIN_DISTANCE +
    (FLASHLIGHT_MAX_DISTANCE - FLASHLIGHT_MIN_DISTANCE) * batteryNorm;

  if (isFlickering) {
    return {
      active: true,
      intensity: 2.2,
      distance: distance * 0.72,
      spillIntensity: 0.08,
      lensEmissive: 0.25,
    };
  }

  return {
    active: true,
    intensity: FLASHLIGHT_MAX_INTENSITY * batteryFactor,
    distance,
    spillIntensity: 0.85 * batteryFactor,
    lensEmissive: 1.6 * batteryFactor,
  };
}

/**
 * Clamps the flashlight SpotLight world origin between eye/shoulder and the 3D nozzle
 * whenever an obstacle sits closer than the nozzle, preventing light bleed behind thin walls.
 * @param {THREE.Vector3} eyeOrigin
 * @param {THREE.Vector3} nozzlePos
 * @param {number|null} hitDistance
 * @param {THREE.Vector3} [out]
 * @returns {THREE.Vector3}
 */
export function computeWallSafeBeamOrigin(
  eyeOrigin,
  nozzlePos,
  hitDistance = null,
  out = new THREE.Vector3()
) {
  const dx = nozzlePos.x - eyeOrigin.x;
  const dy = nozzlePos.y - eyeOrigin.y;
  const dz = nozzlePos.z - eyeOrigin.z;
  const span = Math.hypot(dx, dy, dz);

  if (
    hitDistance === null ||
    !Number.isFinite(hitDistance) ||
    span < 1e-4 ||
    hitDistance >= span
  ) {
    return out.copy(nozzlePos);
  }

  const safeRatio = Math.max(0.05, Math.min(1.0, (hitDistance - 0.12) / span));
  return out.set(
    eyeOrigin.x + dx * safeRatio,
    eyeOrigin.y + dy * safeRatio,
    eyeOrigin.z + dz * safeRatio
  );
}

export class Flashlight {
  constructor(camera, audioManager, options = {}) {
    this.camera = camera;
    this.audioManager = audioManager;
    this.scene = options.scene || camera?.parent || null;
    const isSoftwareGl = Boolean(options.isSoftwareGl);

    // Fallback first-person viewmodel root group parented to camera (hidden once rigged character arms load)
    this.viewmodelGroup = new THREE.Group();
    this.viewmodelGroup.position.set(0.25, -0.22, -0.4);
    this.camera?.add(this.viewmodelGroup);

    this.viewmodelNozzleAnchor = new THREE.Object3D();
    this.viewmodelNozzleAnchor.name = 'ViewmodelFlashlightNozzle';
    this.viewmodelNozzleAnchor.position.set(0, 0, -0.17);
    this.viewmodelGroup.add(this.viewmodelNozzleAnchor);

    // Initial base position & rotation for inertia calculations
    this.basePos = new THREE.Vector3(0.25, -0.22, -0.4);
    this.targetPos = new THREE.Vector3().copy(this.basePos);
    this.currentRot = new THREE.Euler(0, 0, 0);
    this.targetRot = new THREE.Euler(0, 0, 0);

    // Flashlight state
    this.isOn = true;
    this.battery = 100.0; // 0 to 100%
    this.BATTERY_DRAIN_RATE = 0.45; // ~220 seconds total life
    this.isFlickering = false;
    this.flickerTimer = 0;

    // World-space lighting rig (never parented to culled exterior sections so it works everywhere)
    this.worldLightGroup = new THREE.Group();
    this.worldLightGroup.name = 'FlashlightWorldLightRig';
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.worldLightGroup);
    } else {
      this.viewmodelGroup.add(this.worldLightGroup);
    }

    // 1. Primary Physical SpotLight anchored at the held 3D flashlight lens
    this.spotLight = new THREE.SpotLight(
      0xfff2dc,
      FLASHLIGHT_MAX_INTENSITY,
      FLASHLIGHT_MAX_DISTANCE,
      FLASHLIGHT_CONE_ANGLE,
      FLASHLIGHT_PENUMBRA,
      FLASHLIGHT_DECAY
    );
    this.spotLight.position.set(0, 0, -0.15);
    this.spotLight.castShadow = !isSoftwareGl;
    this.spotLight.shadow.mapSize.width = 1024;
    this.spotLight.shadow.mapSize.height = 1024;
    this.spotLight.shadow.camera.near = 0.25;
    this.spotLight.shadow.camera.far = FLASHLIGHT_MAX_DISTANCE + 2.0;
    this.spotLight.shadow.bias = -0.00025;
    this.spotLight.shadow.normalBias = 0.025;

    this.spotLightTarget = new THREE.Object3D();
    this.spotLightTarget.position.set(0, 0, -14);
    this.worldLightGroup.add(this.spotLightTarget);
    this.spotLight.target = this.spotLightTarget;
    this.worldLightGroup.add(this.spotLight);

    // 2. Tight close-range nozzle spill PointLight (illuminates hands/doorway right at the lens, fades out in 3.2m)
    this.ambientSpill = new THREE.PointLight(0xffe8c2, 0.85, 3.2, 2.0);
    this.ambientSpill.castShadow = false;
    this.ambientSpill.position.set(0, 0, -0.15);
    this.worldLightGroup.add(this.ambientSpill);

    // Pre-allocated scratch helpers (zero GC in render loop)
    this._scratchNozzlePos = new THREE.Vector3();
    this._scratchEyePos = new THREE.Vector3();
    this._scratchAimDir = new THREE.Vector3();
    this._scratchRayDir = new THREE.Vector3();
    this._scratchSafeOrigin = new THREE.Vector3();
    this._scratchTargetPos = new THREE.Vector3();
    this._wallRaycaster = new THREE.Raycaster();

    // Flashlight 3D Model (fallback viewmodel)
    this.modelMesh = null;
    this._fallbackLensMat = null;
    if (typeof window !== 'undefined') {
      this._loadModel();
      window.addEventListener('keydown', (e) => {
        if (e.code === 'KeyF') {
          this.toggle();
        }
      });
    }

    // Bobbing variables
    this.bobTime = 0;
  }

  _isCarryingFuse() {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.game?.fuseManager?.heldItem === 'fuse' ||
      window.game?.fuseSystem?.isCarrying
    );
  }

  /**
   * Loads /models/flashlight.glb or /flashlight.glb with automatic Box3 scaling.
   */
  _loadModel() {
    const loader = new GLTFLoader();
    const candidateUrls = ['/models/flashlight.glb', '/flashlight.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        this.modelMesh = this._createProceduralFlashlight();
        this.viewmodelGroup.add(this.modelMesh);
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          const scale = maxDim > 0 ? 0.26 / maxDim : 1.0;
          model.scale.setScalar(scale);

          const center = new THREE.Vector3();
          box.getCenter(center);
          model.position.x = -center.x * scale;
          model.position.y = -center.y * scale;
          model.position.z = -center.z * scale;

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = false;
              if (child.material) {
                const tuneMat = (m) => {
                  m.roughness = 0.45;
                  m.metalness = 0.75;
                };
                if (Array.isArray(child.material)) child.material.forEach(tuneMat);
                else tuneMat(child.material);
              }
            }
          });

          this.modelMesh = model;
          this.viewmodelGroup.add(this.modelMesh);
          console.log('Flashlight model loaded successfully.');
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  _createProceduralFlashlight() {
    const group = new THREE.Group();

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x1f2328,
      roughness: 0.35,
      metalness: 0.85,
    });

    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x111316,
      roughness: 0.85,
      metalness: 0.2,
    });

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.1,
      metalness: 0.1,
      emissive: 0xffeedd,
      emissiveIntensity: 1.4,
    });
    this._fallbackLensMat = lensMat;

    const bodyGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.22, 16);
    const body = new THREE.Mesh(bodyGeo, metalMat);
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const gripGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.12, 16);
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = 0.02;
    group.add(grip);

    const headGeo = new THREE.CylinderGeometry(0.038, 0.026, 0.06, 16);
    const head = new THREE.Mesh(headGeo, metalMat);
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.13;
    group.add(head);

    const lensGeo = new THREE.CircleGeometry(0.036, 16);
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.z = -0.161;
    group.add(lens);

    return group;
  }

  turnOff() {
    if (this.isOn) {
      this.isOn = false;
      this.audioManager?.playFlashlightClick?.(false);
      this._updateLightIntensity();
    }
  }

  turnOn() {
    if (!this.isOn && this.battery > 0) {
      this.isOn = true;
      this.audioManager?.playFlashlightClick?.(true);
      this._updateLightIntensity();
    }
  }

  toggle() {
    if (this._isCarryingFuse()) {
      return;
    }
    if (this.battery <= 0 && !this.isOn) {
      this.audioManager?.playFlashlightClick?.(false);
      return;
    }

    this.isOn = !this.isOn;
    this.audioManager?.playFlashlightClick?.(this.isOn);
    this._updateLightIntensity();
  }

  _updateLightIntensity() {
    const beam = computeFlashlightBeamState({
      isOn: this.isOn,
      battery: this.battery,
      isCarryingFuse: this._isCarryingFuse(),
      isFlickering: this.isFlickering,
    });

    this.spotLight.intensity = beam.intensity;
    this.spotLight.distance = beam.distance;
    this.ambientSpill.intensity = beam.spillIntensity;
    if (this._fallbackLensMat) {
      this._fallbackLensMat.emissiveIntensity = beam.lensEmissive;
    }
  }

  /**
   * Synchronizes the world-space SpotLight & nozzle PointLight directly to the actual 3D flashlight
   * in the player's hand (or fallback viewmodel) so the light emits from the physical flashlight
   * everywhere on the map (1st and 3rd person, exterior and all 5 interiors) with no wall bleed.
   */
  syncWorldBeam({
    nozzleAnchor = null,
    camera = this.camera,
    viewMode = 'first',
    colliders = null,
    aimOrigin = null,
    aimForward = null,
  } = {}) {
    if (!camera) return;

    camera.updateMatrixWorld(true);

    const activeAnchor = nozzleAnchor || this.viewmodelNozzleAnchor;
    if (activeAnchor) {
      activeAnchor.updateMatrixWorld(true);
      activeAnchor.getWorldPosition(this._scratchNozzlePos);
    } else {
      camera.getWorldPosition(this._scratchNozzlePos);
    }

    if (aimOrigin) {
      this._scratchEyePos.copy(aimOrigin);
    } else {
      camera.getWorldPosition(this._scratchEyePos);
    }

    if (aimForward) {
      this._scratchAimDir.copy(aimForward).normalize();
    } else {
      this._scratchAimDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    }

    // Wall-clip guard: raycast from eye/chest anchor to the protruding flashlight tip
    let wallHitDist = null;
    if (colliders && colliders.length > 0 && viewMode === 'first') {
      this._scratchRayDir.subVectors(this._scratchNozzlePos, this._scratchEyePos);
      const span = this._scratchRayDir.length();
      if (span > 0.02) {
        this._scratchRayDir.multiplyScalar(1 / span);
        this._wallRaycaster.set(this._scratchEyePos, this._scratchRayDir);
        this._wallRaycaster.near = 0.02;
        this._wallRaycaster.far = span + 0.08;
        const hits = this._wallRaycaster.intersectObjects(colliders, true);
        for (let i = 0; i < hits.length; i++) {
          const obj = hits[i].object;
          if (!obj || !obj.visible) continue;
          if (obj.userData?.isWalkableStep || obj.userData?.isRailingBarrier) continue;
          const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          if (mat && mat.visible === false) continue;
          wallHitDist = hits[i].distance;
          break;
        }
      }
    }

    computeWallSafeBeamOrigin(
      this._scratchEyePos,
      this._scratchNozzlePos,
      wallHitDist,
      this._scratchSafeOrigin
    );

    this.spotLight.position.copy(this._scratchSafeOrigin);
    this.ambientSpill.position.copy(this._scratchSafeOrigin);

    // Aim target forward along aim direction so the real 3D flashlight illuminates the player's view
    const aimBase = viewMode === 'third' ? this._scratchSafeOrigin : this._scratchEyePos;
    this._scratchTargetPos.copy(aimBase).addScaledVector(this._scratchAimDir, 18.0);
    this.spotLightTarget.position.copy(this._scratchTargetPos);

    this.spotLight.updateMatrixWorld(true);
    this.spotLightTarget.updateMatrixWorld(true);
    this.ambientSpill.updateMatrixWorld(true);
  }

  update(delta, isMoving = false, isSprinting = false) {
    const isDropped = this._isCarryingFuse();
    if (!isDropped && this.isOn && this.battery > 0) {
      this.battery -= this.BATTERY_DRAIN_RATE * delta;
      if (this.battery <= 0) {
        this.battery = 0;
        this.isOn = false;
        this.isFlickering = false;
        this.audioManager?.playFlashlightClick?.(false);
      }

      if (this.battery < 15 && this.battery > 0) {
        this.flickerTimer -= delta;
        if (this.flickerTimer <= 0) {
          this.isFlickering = Math.random() < 0.35;
          this.flickerTimer = Math.random() * 0.18 + 0.04;
        }
      } else {
        this.isFlickering = false;
      }
    } else {
      this.isFlickering = false;
    }

    this._updateLightIntensity();

    if (isMoving) {
      const bobFreq = isSprinting ? 12 : 7.5;
      const bobAmpY = isSprinting ? 0.016 : 0.009;
      const bobAmpX = isSprinting ? 0.012 : 0.006;
      this.bobTime += delta * bobFreq;

      this.targetPos.y = this.basePos.y + Math.sin(this.bobTime) * bobAmpY;
      this.targetPos.x = this.basePos.x + Math.cos(this.bobTime * 0.5) * bobAmpX;
    } else {
      this.bobTime += delta * 1.8;
      this.targetPos.y = this.basePos.y + Math.sin(this.bobTime) * 0.0025;
      this.targetPos.x = this.basePos.x;
    }

    this.viewmodelGroup.position.lerp(this.targetPos, 0.18);
  }
}
