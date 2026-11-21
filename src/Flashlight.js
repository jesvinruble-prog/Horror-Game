/**
 * NUCLEAR OPACITY - FLASHLIGHT VIEWMODEL & LIGHTING SYSTEM
 * Tactical halogen flashlight with dynamic shadows, inertia viewmodel lag,
 * walking bobbing, battery drain, low-power flickering, and fallback mesh.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class Flashlight {
  constructor(camera, audioManager) {
    this.camera = camera;
    this.audioManager = audioManager;

    // Viewmodel root group parented to camera
    this.viewmodelGroup = new THREE.Group();
    this.viewmodelGroup.position.set(0.25, -0.22, -0.4);
    this.camera.add(this.viewmodelGroup);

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

    // 1. Primary Tactical SpotLight (Crisp Halogen with pitch-dark shadows)
    this.spotLight = new THREE.SpotLight(0xfff5e3, 6.2, 52, Math.PI / 6.2, 0.35, 1.15);
    this.spotLight.position.set(0, 0, -0.15);
    this.spotLight.castShadow = true;
    this.spotLight.shadow.mapSize.width = 1024;
    this.spotLight.shadow.mapSize.height = 1024;
    this.spotLight.shadow.camera.near = 0.1;
    this.spotLight.shadow.camera.far = 48;
    this.spotLight.shadow.bias = -0.0001;
    this.spotLight.shadow.normalBias = 0.02;

    // Target for spotlight ahead of camera
    this.spotLightTarget = new THREE.Object3D();
    this.spotLightTarget.position.set(0, 0, -14);
    this.viewmodelGroup.add(this.spotLightTarget);
    this.spotLight.target = this.spotLightTarget;
    this.viewmodelGroup.add(this.spotLight);

    // 2. Minimal localized soft spill light (drastically dimmed so shadows remain deep and dark)
    this.ambientSpill = new THREE.PointLight(0xffecd0, 0.04, 3.5, 2.0);
    this.ambientSpill.position.set(0, 0, 0.05);
    this.viewmodelGroup.add(this.ambientSpill);

    // Flashlight 3D Model
    this.modelMesh = null;
    this._loadModel();

    // Key event listener for [F]
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyF') {
        this.toggle();
      }
    });

    // Bobbing variables
    this.bobTime = 0;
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
          // Normalize length to ~0.26 units
          const scale = maxDim > 0 ? 0.26 / maxDim : 1.0;
          model.scale.setScalar(scale);

          // Center model on local origin
          const center = new THREE.Vector3();
          box.getCenter(center);
          model.position.x = -center.x * scale;
          model.position.y = -center.y * scale;
          model.position.z = -center.z * scale;

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = false;
              if (child.material) {
                if (Array.isArray(child.material)) {
                  child.material.forEach((m) => {
                    m.roughness = 0.45;
                    m.metalness = 0.75;
                  });
                } else {
                  child.material.roughness = 0.45;
                  child.material.metalness = 0.75;
                }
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
      emissiveIntensity: 0.7,
    });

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
    if (window.game?.fuseManager?.heldItem === 'fuse' || window.game?.fuseSystem?.isCarrying) {
      return;
    }
    if (this.battery <= 0 && !this.isOn) {
      this.audioManager.playFlashlightClick(false);
      return;
    }

    this.isOn = !this.isOn;
    this.audioManager.playFlashlightClick(this.isOn);
    this._updateLightIntensity();
  }

  _updateLightIntensity() {
    if (!this.isOn || this.battery <= 0 || window.game?.fuseManager?.heldItem === 'fuse') {
      this.spotLight.intensity = 0;
      this.ambientSpill.intensity = 0;
    } else {
      const batteryFactor = Math.max(0.3, this.battery / 100);
      this.spotLight.intensity = 6.2 * batteryFactor;
      this.ambientSpill.intensity = 0.04 * batteryFactor;
    }
  }

  update(delta, isMoving = false, isSprinting = false) {
    const isDropped = window.game?.fuseManager?.heldItem === 'fuse';
    if (!isDropped && this.isOn && this.battery > 0) {
      this.battery -= this.BATTERY_DRAIN_RATE * delta;
      if (this.battery <= 0) {
        this.battery = 0;
        this.isOn = false;
        this.audioManager.playFlashlightClick(false);
      }

      if (this.battery < 15 && this.battery > 0) {
        this.flickerTimer -= delta;
        if (this.flickerTimer <= 0) {
          this.isFlickering = Math.random() < 0.35;
          this.flickerTimer = Math.random() * 0.18 + 0.04;
          this.spotLight.intensity = this.isFlickering ? 0.2 : 3.5 * (this.battery / 100);
          this.ambientSpill.intensity = this.isFlickering ? 0.02 : 0.15;
        }
      } else {
        this._updateLightIntensity();
      }
    } else {
      this._updateLightIntensity();
    }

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
