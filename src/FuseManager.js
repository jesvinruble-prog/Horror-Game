/**
 * NUCLEAR OPACITY - ELECTRONIC FUSE & INVENTORY MANAGER
 * Handles randomized fuse spawning in Room 1 (Sector 5), Room 2 (Pump House), and Room 3 (Turbine Hall),
 * radioactive green glowing core, proximity radiation scaling, 2-handed fuse carry viewmodel,
 * and dropping/picking up the POV flashlight when swapping items with [E].
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class FuseManager {
  constructor(scene, camera, audioManager) {
    this.scene = scene;
    this.camera = camera;
    this.audioManager = audioManager;

    this.uncollectedFuses = []; // Array of world fuse objects
    this.droppedFuses = [];     // Array of player-dropped fuses
    this.droppedFlashlights = []; // Array of dropped flashlights

    // Inventory state: 'flashlight' | 'fuse'
    this.heldItem = 'flashlight';

    // Two-handed fuse carry viewmodel parented to camera
    this.fuseViewmodelGroup = new THREE.Group();
    this.fuseViewmodelGroup.name = 'TwoHandedFuseViewmodel';
    this.fuseViewmodelGroup.position.set(0.0, -0.28, -0.45);
    this.fuseViewmodelGroup.visible = false;
    this.camera.add(this.fuseViewmodelGroup);

    this._buildFuseViewmodel();
    this._spawnRandomFuses();
  }

  /**
   * Creates a procedural or GLTF electronic fuse with a glowing radioactive green center.
   * @param {boolean} isViewmodel - True if for hands, false for world object
   * @returns {THREE.Group}
   */
  createFuseMesh(isViewmodel = false) {
    const group = new THREE.Group();
    group.name = isViewmodel ? 'FuseViewmodel' : 'WorldFuseObject';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1f242c,
      roughness: 0.35,
      metalness: 0.85,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb8862d,
      roughness: 0.28,
      metalness: 0.85,
    });

    // Radioactive green core material with high emissive glow (0x39ff14)
    const radioactiveGreenMat = new THREE.MeshStandardMaterial({
      color: 0x113311,
      emissive: 0x39ff14,
      emissiveIntensity: 3.5,
      roughness: 0.2,
      metalness: 0.1,
    });

    const scaleFactor = isViewmodel ? 1.0 : 0.85;

    // Outer cylindrical housing
    const bodyGeo = new THREE.CylinderGeometry(0.035 * scaleFactor, 0.035 * scaleFactor, 0.16 * scaleFactor, 16);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = !isViewmodel;
    group.add(body);

    // Glowing radioactive green center band
    const coreGeo = new THREE.CylinderGeometry(0.037 * scaleFactor, 0.037 * scaleFactor, 0.05 * scaleFactor, 16);
    const core = new THREE.Mesh(coreGeo, radioactiveGreenMat);
    core.name = 'RadioactiveCore';
    group.add(core);

    // Brass terminal caps on both ends
    const capGeo = new THREE.CylinderGeometry(0.032 * scaleFactor, 0.032 * scaleFactor, 0.03 * scaleFactor, 16);
    const topCap = new THREE.Mesh(capGeo, brassMat);
    topCap.position.y = 0.08 * scaleFactor;
    group.add(topCap);

    const btmCap = new THREE.Mesh(capGeo, brassMat);
    btmCap.position.y = -0.08 * scaleFactor;
    group.add(btmCap);

    // Point light for radioactive glow aura on world fuses
    if (!isViewmodel) {
      const glowLight = new THREE.PointLight(0x39ff14, 0.8, 3.0);
      glowLight.position.set(0, 0, 0);
      group.add(glowLight);
    }

    return group;
  }

  _buildFuseViewmodel() {
    // Two-handed carry pose: horizontal fuse held in both hands in front of chest/pov
    const fuseMesh = this.createFuseMesh(true);
    fuseMesh.rotation.z = Math.PI / 2; // Horizontal two-handed carry
    this.fuseViewmodelGroup.add(fuseMesh);

    // Add subtle hands / gloves holding the sides
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.09), gloveMat);
    leftHand.position.set(-0.09, 0, 0);
    this.fuseViewmodelGroup.add(leftHand);

    const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.09), gloveMat);
    rightHand.position.set(0.09, 0, 0);
    this.fuseViewmodelGroup.add(rightHand);
  }

  _spawnRandomFuses() {
    // Define randomized candidate positions for Room 1 (Sector 5), Room 2 (Pump House), Room 3 (Turbine Hall)
    const room1Candidates = [
      new THREE.Vector3(404.5, 30.2, 396.0), // Table / shelf
      new THREE.Vector3(402.0, 30.1, 393.5), // Ground near barrels
      new THREE.Vector3(398.5, 30.1, 405.0), // Aisle
    ];

    const room2Candidates = [
      new THREE.Vector3(1000.0, 30.2, 400.5), // Trench center / Fuse 3 spot
      new THREE.Vector3(992.8, 31.8, 395.8),  // Catwalk / pump skid
      new THREE.Vector3(1005.2, 30.1, 394.0), // Corner floor
    ];

    const room3Candidates = [
      new THREE.Vector3(700.0, 31.8, 392.0), // Operating pedestal
      new THREE.Vector3(700.5, 30.1, 418.0), // North generator hall
      new THREE.Vector3(708.2, 31.8, 405.0), // Control desk
    ];

    const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

    const selectedSpots = [
      { room: 'Sector 5 Depot (Room 1)', pos: pickRandom(room1Candidates) },
      { room: 'Auxiliary Pump House (Room 2)', pos: pickRandom(room2Candidates) },
      { room: 'Turbine Generator Hall (Room 3)', pos: pickRandom(room3Candidates) },
    ];

    selectedSpots.forEach((spot, idx) => {
      const fuseObj = this.createFuseMesh(false);
      fuseObj.position.copy(spot.pos);
      fuseObj.userData = {
        id: `fuse_${idx + 1}`,
        room: spot.room,
        collected: false,
      };
      this.scene.add(fuseObj);
      this.uncollectedFuses.push(fuseObj);
      console.log(`Spawned randomized electronic fuse in ${spot.room} at (${spot.pos.x.toFixed(1)}, ${spot.pos.y.toFixed(1)}, ${spot.pos.z.toFixed(1)})`);
    });
  }

  /**
   * Checks distance from player to uncollected fuses and returns max radiation increase.
   * @param {THREE.Vector3} playerPos
   * @returns {{ nearestDist: number, radiationBoost: number }}
   */
  getProximityRadiationBoost(playerPos) {
    let nearestDist = 999;
    this.uncollectedFuses.forEach((f) => {
      if (!f.userData.collected) {
        const d = playerPos.distanceTo(f.position);
        if (d < nearestDist) {
          nearestDist = d;
        }
      }
    });

    if (nearestDist < 8.0) {
      // Closer you get, higher the CPM boost (up to +750 CPM at < 1.0m)
      const intensity = Math.max(0, 1.0 - (nearestDist / 8.0));
      return {
        nearestDist,
        radiationBoost: Math.round(intensity * 750),
      };
    }
    return { nearestDist, radiationBoost: 0 };
  }

  /**
   * Checks if player is near any interactable uncollected fuse or dropped flashlight.
   * @param {THREE.Vector3} playerPos
   * @returns {{ type: string, target: any, dist: number } | null}
   */
  getNearbyInteractable(playerPos) {
    let closest = null;
    let minDist = 2.6;

    // 1. Check uncollected world fuses
    this.uncollectedFuses.forEach((f) => {
      if (!f.userData.collected) {
        const d = playerPos.distanceTo(f.position);
        if (d < minDist) {
          minDist = d;
          closest = { type: 'fuse', target: f, dist: d };
        }
      }
    });

    // 2. Check dropped flashlights on the ground
    this.droppedFlashlights.forEach((df) => {
      const d = playerPos.distanceTo(df.position);
      if (d < minDist) {
        minDist = d;
        closest = { type: 'flashlight', target: df, dist: d };
      }
    });

    // 3. Check dropped fuses on the ground
    this.droppedFuses.forEach((dfuse) => {
      const d = playerPos.distanceTo(dfuse.position);
      if (d < minDist) {
        minDist = d;
        closest = { type: 'dropped_fuse', target: dfuse, dist: d };
      }
    });

    return closest;
  }

  /**
   * Performs the interaction action (pickup/drop swapping between flashlight and fuse).
   * @param {THREE.Vector3} playerPos
   * @param {Flashlight} flashlightSystem
   * @returns {string} Action description message
   */
  interact(playerPos, flashlightSystem) {
    const nearby = this.getNearbyInteractable(playerPos);
    if (!nearby) return null;

    if (nearby.type === 'fuse') {
      // Pick up uncollected fuse
      const fuse = nearby.target;
      fuse.userData.collected = true;
      fuse.visible = false;
      this.scene.remove(fuse);

      // If holding flashlight, drop flashlight to the ground
      if (this.heldItem === 'flashlight') {
        this.heldItem = 'fuse';
        flashlightSystem.viewmodelGroup.visible = false;
        flashlightSystem.spotLight.intensity = 0;
        flashlightSystem.ambientSpill.intensity = 0;
        this.fuseViewmodelGroup.visible = true;

        // Spawn dropped flashlight mesh at player's feet
        const flashlightGroundMesh = this._createDroppedFlashlightMesh();
        flashlightGroundMesh.position.copy(playerPos).add(new THREE.Vector3(0, 0.08, 0));
        this.scene.add(flashlightGroundMesh);
        this.droppedFlashlights.push({
          mesh: flashlightGroundMesh,
          position: flashlightGroundMesh.position.clone(),
        });

        this.audioManager?.playFlashlightClick(false);
        console.log('Picked up electronic fuse! POV Flashlight dropped on ground.');
        return 'PICKED UP FUSE // FLASHLIGHT DROPPED';
      }
    } else if (nearby.type === 'flashlight') {
      // Pick up dropped flashlight, drop current fuse
      const df = nearby.target;
      this.scene.remove(df.mesh);
      this.droppedFlashlights = this.droppedFlashlights.filter((item) => item !== df);

      this.heldItem = 'flashlight';
      this.fuseViewmodelGroup.visible = false;
      flashlightSystem.viewmodelGroup.visible = true;
      flashlightSystem._updateLightIntensity();

      // Drop currently held fuse onto ground at player's feet
      const droppedFuseMesh = this.createFuseMesh(false);
      droppedFuseMesh.position.copy(playerPos).add(new THREE.Vector3(0, 0.08, 0));
      this.scene.add(droppedFuseMesh);
      this.droppedFuses.push({
        mesh: droppedFuseMesh,
        position: droppedFuseMesh.position.clone(),
      });

      this.audioManager?.playFlashlightClick(true);
      console.log('Picked up flashlight! Fuse placed on ground.');
      return 'PICKED UP FLASHLIGHT // FUSE PLACED ON GROUND';
    } else if (nearby.type === 'dropped_fuse') {
      // Pick up dropped fuse from ground
      const dfuse = nearby.target;
      this.scene.remove(dfuse.mesh);
      this.droppedFuses = this.droppedFuses.filter((item) => item !== dfuse);

      if (this.heldItem === 'flashlight') {
        this.heldItem = 'fuse';
        flashlightSystem.viewmodelGroup.visible = false;
        flashlightSystem.spotLight.intensity = 0;
        flashlightSystem.ambientSpill.intensity = 0;
        this.fuseViewmodelGroup.visible = true;

        const flashlightGroundMesh = this._createDroppedFlashlightMesh();
        flashlightGroundMesh.position.copy(playerPos).add(new THREE.Vector3(0, 0.08, 0));
        this.scene.add(flashlightGroundMesh);
        this.droppedFlashlights.push({
          mesh: flashlightGroundMesh,
          position: flashlightGroundMesh.position.clone(),
        });

        console.log('Picked up dropped fuse!');
        return 'PICKED UP FUSE';
      }
    }

    return null;
  }

  _createDroppedFlashlightMesh() {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.4, metalness: 0.8 });
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 12), bodyMat);
    cylinder.rotation.z = Math.PI / 2; // Lying flat on ground
    group.add(cylinder);
    return group;
  }

  update(delta, time) {
    // Gentle floating or pulsing animation on uncollected world fuses
    this.uncollectedFuses.forEach((f, idx) => {
      if (!f.userData.collected) {
        f.rotation.y += delta * 1.2;
        f.position.y += Math.sin(time * 3.0 + idx) * 0.0012;
      }
    });
  }
}
