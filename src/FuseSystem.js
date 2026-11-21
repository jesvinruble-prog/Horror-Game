/**
 * NUCLEAR OPACITY - ELECTRONIC FUSE SYSTEM
 * Handles loading /models/electronic_fuse.glb with radioactive green emissive glow,
 * random placement across Rooms 1, 2, and 3 (floor or table),
 * two-handed carrying mechanics, flashlight drop, and fusebox insertion.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class FuseSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.camera = game.camera;

    this.fuseMesh = null;
    this.droppedFlashlightMesh = null;
    this.currentRoomName = null;
    this.isCarrying = false;
    this.isInserted = false;
    this.fuseWorldPos = new THREE.Vector3();

    // Available room candidates for random fuse placement
    this.roomOptions = [
      { name: 'Sector 5 Warehouse (Room 1)', interiorKey: 'sector5Interior', origin: new THREE.Vector3(400, 30, 400), spots: [new THREE.Vector3(0, 0.1, -2.0), new THREE.Vector3(2.5, 0.88, -1.5), new THREE.Vector3(-3.0, 0.1, 4.0)] },
      { name: 'Auxiliary Pump House (Room 2)', interiorKey: 'room2Interior', origin: new THREE.Vector3(1000, 30, 400), spots: [new THREE.Vector3(-1.5, 0.1, 2.0), new THREE.Vector3(0, 0.88, 1.2), new THREE.Vector3(2.0, 0.1, -2.0)] },
      { name: 'Turbine Generator Hall (Room 3)', interiorKey: 'turbineInterior', origin: new THREE.Vector3(700, 30, 400), spots: [new THREE.Vector3(3.0, 0.1, -3.0), new THREE.Vector3(0, 0.88, -2.0), new THREE.Vector3(-3.0, 0.1, 3.0)] }
    ];

    // Two-handed fuse held viewmodel group
    this.heldFuseGroup = new THREE.Group();
    this.heldFuseGroup.name = 'HeldTwoHandedFuse';
    this.heldFuseGroup.position.set(0, -0.28, -0.45);
    this.heldFuseGroup.visible = false;
    this.camera.add(this.heldFuseGroup);

    this._buildHeldFuseModel();
  }

  /**
   * Spawns the radioactive electronic fuse randomly in Room 1, 2, or 3.
   */
  spawnRandomFuse(mapLoader) {
    const roomChoice = this.roomOptions[Math.floor(Math.random() * this.roomOptions.length)];
    const interior = mapLoader[roomChoice.interiorKey];
    if (!interior || !interior.group) {
      console.warn('Selected interior not ready, defaulting to Sector 5');
      return;
    }

    this.currentRoomName = roomChoice.name;
    const spot = roomChoice.spots[Math.floor(Math.random() * roomChoice.spots.length)];

    const loader = new GLTFLoader();
    const candidateUrls = ['/models/electronic_fuse.glb', '/electronic_fuse.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('electronic_fuse.glb failed to load, creating procedural radioactive fuse.');
        const fuseGroup = this._createProceduralFuse();
        this._finalizeFusePlacement(fuseGroup, interior.group, spot, roomChoice.origin);
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          model.name = 'ElectronicFuseMesh';

          // Center and scale to ~0.35 units
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z);
          const scale = maxDim > 0 ? 0.35 / maxDim : 1.0;
          model.scale.setScalar(scale);

          const center = new THREE.Vector3();
          box.getCenter(center);
          model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);

          // Apply Radioactive Green Emissive Glow to center/core materials
          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              if (child.material) {
                const applyGreenGlow = (mat) => {
                  mat.color.set(0x22c55e);
                  mat.emissive = new THREE.Color(0x39ff14);
                  mat.emissiveIntensity = 3.5;
                  mat.roughness = 0.2;
                  mat.metalness = 0.6;
                };
                if (Array.isArray(child.material)) {
                  child.material.forEach(applyGreenGlow);
                } else {
                  applyGreenGlow(child.material);
                }
              }
            }
          });

          const group = new THREE.Group();
          group.name = 'ElectronicFuseSpawnItem';
          group.add(model);

          // Add radioactive point light glow
          const glow = new THREE.PointLight(0x39ff14, 1.5, 3.5);
          glow.position.set(0, 0.2, 0);
          group.add(glow);

          this._finalizeFusePlacement(group, interior.group, spot, roomChoice.origin);
          console.log(`Spawned electronic fuse in ${this.currentRoomName} at local spot (${spot.x}, ${spot.y}, ${spot.z})`);
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  _createProceduralFuse() {
    const group = new THREE.Group();
    group.name = 'ElectronicFuseSpawnItem';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      roughness: 0.3,
      metalness: 0.8,
    });

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x39ff14,
      emissiveIntensity: 4.0,
      roughness: 0.15,
      metalness: 0.3,
    });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 16), bodyMat);
    body.position.y = 0.16;
    body.castShadow = true;
    group.add(body);

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 16), coreMat);
    core.position.y = 0.16;
    group.add(core);

    const capGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.04, 16);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.9, roughness: 0.2 });
    const topCap = new THREE.Mesh(capGeo, capMat);
    topCap.position.y = 0.30;
    group.add(topCap);

    const botCap = new THREE.Mesh(capGeo, capMat);
    botCap.position.y = 0.02;
    group.add(botCap);

    const glow = new THREE.PointLight(0x39ff14, 1.8, 4.0);
    glow.position.set(0, 0.16, 0);
    group.add(glow);

    return group;
  }

  _buildHeldFuseModel() {
    const fuseModel = this._createProceduralFuse();
    fuseModel.scale.setScalar(0.8);
    fuseModel.rotation.z = Math.PI / 4;
    this.heldFuseGroup.add(fuseModel);
  }

  _finalizeFusePlacement(fuseGroup, interiorGroup, localSpot, roomOrigin) {
    fuseGroup.position.copy(localSpot);
    interiorGroup.add(fuseGroup);
    this.fuseMesh = fuseGroup;

    // Compute absolute world position for proximity checks
    this.fuseWorldPos.copy(localSpot).add(roomOrigin);
  }

  /**
   * Updates proximity check with player position.
   */
  update(playerPos) {
    if (!this.fuseMesh || this.isCarrying || this.isInserted) return false;

    // Calculate distance to player
    const dist = playerPos.distanceTo(this.fuseWorldPos);
    if (dist < 2.2) {
      if (this.game.doorPrompt) {
        this.game.doorPrompt.style.display = 'block';
        if (this.game.doorPromptKey) this.game.doorPromptKey.textContent = 'E';
        if (this.game.doorPromptText) this.game.doorPromptText.textContent = `Pick Up Radioactive Fuse (${this.currentRoomName})`;
      }
      return true;
    }
    return false;
  }

  /**
   * Handles player pressing E near the fuse.
   */
  tryPickupFuse(playerPos) {
    if (!this.fuseMesh || this.isCarrying || this.isInserted) return false;
    const dist = playerPos.distanceTo(this.fuseWorldPos);
    if (dist < 2.5) {
      this.pickupFuse();
      return true;
    }
    return false;
  }

  pickupFuse() {
    if (this.isCarrying || this.isInserted) return;

    this.isCarrying = true;
    if (this.fuseMesh) {
      this.fuseMesh.parent?.remove(this.fuseMesh);
      this.fuseMesh = null;
    }

    // Show two-handed held fuse viewmodel
    this.heldFuseGroup.visible = true;

    // Turn off flashlight and drop it to the ground
    if (this.game.flashlight) {
      this.game.flashlight.turnOff();
      this.dropFlashlightToGround();
    }

    this.game.audioManager?.playBeep?.();
    console.log('Picked up radioactive fuse with 2 hands. Flashlight dropped.');

    // Show HUD notification
    const banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;top:18%;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:2px solid #22c55e;color:#22c55e;padding:12px 24px;font-family:monospace;font-size:15px;font-weight:bold;z-index:9999;border-radius:6px;box-shadow:0 0 20px rgba(34,197,94,0.4);text-align:center;pointer-events:none;';
    banner.innerHTML = 'CARRYING FUSE [2 HANDS]<br><span style="color:#facc15;font-size:12px;">FLASHLIGHT DROPPED ON GROUND — BRING FUSE TO FUSEBOX</span>';
    document.body.appendChild(banner);
    setTimeout(() => banner.remove(), 4500);
  }

  dropFlashlightToGround() {
    // Drop flashlight at player's current feet position
    const dropPos = this.game.playerController.position.clone();
    dropPos.y = Math.max(dropPos.y - 0.8, 0.1);

    const dropGroup = new THREE.Group();
    dropGroup.name = 'DroppedFlashlightItem';
    dropGroup.position.copy(dropPos);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0x1f2328, metalness: 0.8, roughness: 0.3 })
    );
    body.rotation.z = Math.PI / 2;
    body.castShadow = true;
    dropGroup.add(body);

    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff5e3 })
    );
    lens.position.set(0.15, 0, 0);
    dropGroup.add(lens);

    this.scene.add(dropGroup);
    this.droppedFlashlightMesh = dropGroup;
  }

  /**
   * Handles player inserting the fuse into a fusebox.
   */
  insertFuseAtFusebox() {
    if (!this.isCarrying || this.isInserted) return false;

    this.isCarrying = false;
    this.isInserted = true;
    this.heldFuseGroup.visible = false;

    this.game.audioManager?.playBeep?.();
    console.log('Radioactive fuse successfully inserted into fusebox!');

    // Show HUD success banner
    const banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;top:18%;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:2px solid #3b82f6;color:#3b82f6;padding:12px 24px;font-family:monospace;font-size:15px;font-weight:bold;z-index:9999;border-radius:6px;box-shadow:0 0 20px rgba(59,130,246,0.4);text-align:center;pointer-events:none;';
    banner.innerHTML = 'FUSE INSERTED SUCCESSFULLY!<br><span style="color:#22c55e;font-size:12px;">FACILITY POWER RESTORED — RETRIEVE YOUR FLASHLIGHT</span>';
    document.body.appendChild(banner);
    setTimeout(() => banner.remove(), 5000);

    return true;
  }
}
