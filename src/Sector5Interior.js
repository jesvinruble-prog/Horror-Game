/**
 * NUCLEAR OPACITY - SECTOR 05 LOGISTICS & CARGO RECEIVING WAREHOUSE INTERIOR
 * Isolated interior facility placed in the outer abyss (Coordinates: X: 400, Y: 30, Z: 400).
 * Matches the exterior architecture of Sector 5: loading bay roll-up doors, high ceiling,
 * industrial pallet racks, radiation waste drums, logistics office, and white glowing entrance/exit door.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class Sector5Interior {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<THREE.Object3D>} colliders - Shared array of collision meshes
   */
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;

    // Room root positioned far in the abyss
    this.origin = new THREE.Vector3(400.0, 30.0, 400.0);
    this.group = new THREE.Group();
    this.group.name = 'Sector5InteriorWarehouse';
    this.group.position.copy(this.origin);

    // Room interior dimensions
    this.width = 18.0;   // X: -9 to +9 (World: 391 to 409)
    this.length = 24.0;  // Z: -12 to +12 (World: 388 to 412)
    this.height = 7.5;   // Y: 0 to 7.5 (World: 30 to 37.5)

    // Player spawn inside the room (just inside the south door, facing North into the warehouse)
    this.interiorSpawn = new THREE.Vector3(400.0, 30.1, 409.5);
    this.interiorSpawnYaw = 0.0; // Facing North (-Z)

    // Player return position outside in the courtyard (right outside the black door)
    this.exteriorReturnPos = new THREE.Vector3(40.38, 6.46, 31.2);
    this.exteriorReturnYaw = Math.PI; // Facing South (+Z) looking towards the trucks

    // Exterior door world coordinates
    this.exteriorDoorPos = new THREE.Vector3(40.38, 7.25, 29.16);
    this.interiorDoorPos = new THREE.Vector3(400.0, 31.2, 411.6);

    // Fusebox mounted at requested coordinates (X: 400.1, Y: 30.1 ground / 31.8 eye level, Z: 389.2)
    this.fuseboxWorldPos = new THREE.Vector3(400.1, 31.8, 389.2);
    this.fuseboxGroup = null;

    // Dynamic objects that animate
    this.flickerLight = null;
    this.flickerTime = 0;
    this.whiteGlowMats = [];
    this.radBarrelLight = null;
    this.alarmBeacon = null;

    this._buildMaterials();
    this._buildRoomShell();
    this._buildRollUpShutter();
    this._buildInteriorExitDoor();
    this._buildPalletRacks();
    this._buildRadioactiveBarrelStaging();
    this._buildCeilingTrussesAndLighting();
    this._loadFuseboxModel();

    // Ensure all meshes have hardware frustum culling and bounding spheres computed
    this.group.traverse((child) => {
      if (child.isMesh) {
        child.frustumCulled = true;
        if (child.geometry) {
          if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere();
          if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        }
      }
    });

    // Cache World AABB bounding box for the Pallet Racking structure
    // Group at (400, 30, 400), rackGroup at (8.2, 0, 0)
    // X extends [407.2, 409.2], Z extends [391.8, 408.2], Y extends [30.0, 36.5]
    this.palletRackBounds = new THREE.Box3(
      new THREE.Vector3(407.2, 30.0, 391.8),
      new THREE.Vector3(409.2, 36.5, 408.2)
    );

    // Force world matrix calculation so nested colliders have correct world-space transforms
    this.group.updateMatrixWorld(true);

    // Default to hidden (Occlusion Culling: player starts outside in the exterior courtyard)
    this.group.visible = false;
    this.scene.add(this.group);
  }

  _buildMaterials() {
    // 1. Reinforced concrete floor (off-white)
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xf5f3ed,
      roughness: 0.80,
      metalness: 0.05,
    });

    // 2. Concrete lower wainscot wall (off-white)
    this.wallConcreteMat = new THREE.MeshStandardMaterial({
      color: 0xf5f3ed,
      roughness: 0.85,
      metalness: 0.05,
    });

    // 3. Corrugated steel upper wall cladding (off-white)
    this.wallSteelMat = new THREE.MeshStandardMaterial({
      color: 0xe8e6df,
      roughness: 0.65,
      metalness: 0.20,
    });

    // 4. Heavy steel trusses and columns
    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x1f242c,
      roughness: 0.50,
      metalness: 0.75,
    });

    // 5. Pallet rack industrial orange
    this.rackOrangeMat = new THREE.MeshStandardMaterial({
      color: 0xc85514,
      roughness: 0.65,
      metalness: 0.40,
    });

    // 6. Pallet rack industrial blue
    this.rackBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1d4d85,
      roughness: 0.65,
      metalness: 0.40,
    });

    // 7. Untreated pine pallet wood
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x7a5a3a,
      roughness: 0.88,
      metalness: 0.05,
    });

    // 8. Radioactive yellow waste drums
    this.radYellowMat = new THREE.MeshStandardMaterial({
      color: 0xd6a312,
      roughness: 0.45,
      metalness: 0.35,
    });

    // 9. Black metal drum rings / stencil
    this.darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x111418,
      roughness: 0.55,
      metalness: 0.80,
    });

    // 10. Hazard yellow/black caution striping
    this.hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd99a18,
      roughness: 0.65,
      metalness: 0.20,
    });

    // 11. White glowing door material (toneMapped: false for pure bright white glow)
    this.doorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    this.whiteGlowMats.push(this.doorGlowMat);

    // 12. CRT Monitor green phosphor glow
    this.crtMat = new THREE.MeshStandardMaterial({
      color: 0x112211,
      emissive: 0x22ee44,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    });
  }

  _buildRoomShell() {
    const halfW = this.width / 2;
    const halfL = this.length / 2;

    // Floor (18 x 24)
    const floorGeo = new THREE.BoxGeometry(this.width, 1.0, this.length);
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.position.set(0, -0.5, 0);
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);
    this.colliders.push(floorMesh);

    // Ceiling (18 x 24)
    const ceilingGeo = new THREE.BoxGeometry(this.width, 0.8, this.length);
    const ceilingMesh = new THREE.Mesh(ceilingGeo, this.steelMat);
    ceilingMesh.position.set(0, this.height + 0.4, 0);
    this.group.add(ceilingMesh);

    // Hazard walkway stripes on floor (yellow borders outlining forklift main aisle)
    const stripeGeo = new THREE.PlaneGeometry(0.35, this.length - 2.0);
    stripeGeo.rotateX(-Math.PI / 2);
    
    const leftStripe = new THREE.Mesh(stripeGeo, this.hazardMat);
    leftStripe.position.set(-2.8, 0.01, 0);
    this.group.add(leftStripe);

    const rightStripe = new THREE.Mesh(stripeGeo, this.hazardMat);
    rightStripe.position.set(2.8, 0.01, 0);
    this.group.add(rightStripe);

    // --- NORTH WALL (Front face flush at local Z = -10.8, World Z = 389.2) ---
    const northWallGeo = new THREE.BoxGeometry(this.width, this.height, 0.8);
    const northWall = new THREE.Mesh(northWallGeo, this.wallConcreteMat);
    northWall.position.set(0, this.height / 2, -10.8 - 0.4);
    northWall.receiveShadow = true;
    this.group.add(northWall);
    this.colliders.push(northWall);

    // --- EAST WALL (X = +halfW) ---
    const eastWallGeo = new THREE.BoxGeometry(0.8, this.height, this.length);
    const eastWall = new THREE.Mesh(eastWallGeo, this.wallConcreteMat);
    eastWall.position.set(halfW + 0.4, this.height / 2, 0);
    eastWall.receiveShadow = true;
    this.group.add(eastWall);
    this.colliders.push(eastWall);

    // --- WEST WALL (X = -halfW) ---
    const westWallGeo = new THREE.BoxGeometry(0.8, this.height, this.length);
    const westWall = new THREE.Mesh(westWallGeo, this.wallConcreteMat);
    westWall.position.set(-halfW - 0.4, this.height / 2, 0);
    westWall.receiveShadow = true;
    this.group.add(westWall);
    this.colliders.push(westWall);

    // --- SOUTH WALL (Z = +halfL) with openings for door and roll-up shutter ---
    // Right wall segment beside door
    const southRight = new THREE.Mesh(new THREE.BoxGeometry(7.5, this.height, 0.8), this.wallConcreteMat);
    southRight.position.set(5.25, this.height / 2, halfL + 0.4);
    southRight.receiveShadow = true;
    this.group.add(southRight);
    this.colliders.push(southRight);

    // Wall section above the personal entrance/exit door
    const southDoorTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, this.height - 2.5, 0.8), this.wallConcreteMat);
    southDoorTop.position.set(0, 2.5 + (this.height - 2.5) / 2, halfL + 0.4);
    this.group.add(southDoorTop);
    this.colliders.push(southDoorTop);

    // Wall section between door and roll-up shutter
    const southMid = new THREE.Mesh(new THREE.BoxGeometry(2.0, this.height, 0.8), this.wallConcreteMat);
    southMid.position.set(-1.8, this.height / 2, halfL + 0.4);
    this.group.add(southMid);
    this.colliders.push(southMid);

    // Wall section above roll-up shutter
    const southShutterTop = new THREE.Mesh(new THREE.BoxGeometry(6.5, this.height - 4.8, 0.8), this.wallConcreteMat);
    southShutterTop.position.set(-5.65, 4.8 + (this.height - 4.8) / 2, halfL + 0.4);
    this.group.add(southShutterTop);
    this.colliders.push(southShutterTop);

    // Far left corner of south wall
    const southFarLeft = new THREE.Mesh(new THREE.BoxGeometry(0.6, this.height, 0.8), this.wallConcreteMat);
    southFarLeft.position.set(-8.7, this.height / 2, halfL + 0.4);
    this.group.add(southFarLeft);
    this.colliders.push(southFarLeft);
  }

  _buildRollUpShutter() {
    const halfL = this.length / 2;
    // Interior side of the huge loading bay shutter (matches Cube.010_metallic_0 on exterior)
    const shutterGroup = new THREE.Group();
    shutterGroup.position.set(-5.65, 0, halfL - 0.1);

    // Corrugated metal shutter panels
    const shutterGeo = new THREE.BoxGeometry(6.2, 4.8, 0.15);
    const shutterMesh = new THREE.Mesh(shutterGeo, this.wallSteelMat);
    shutterMesh.position.y = 2.4;
    shutterMesh.castShadow = true;
    shutterMesh.receiveShadow = true;
    shutterGroup.add(shutterMesh);
    this.colliders.push(shutterMesh);

    // Horizontal corrugated slats ribs
    for (let y = 0.4; y < 4.7; y += 0.35) {
      const ribGeo = new THREE.BoxGeometry(6.25, 0.08, 0.22);
      const rib = new THREE.Mesh(ribGeo, this.steelMat);
      rib.position.set(0, y, 0);
      shutterGroup.add(rib);
    }

    // Heavy vertical steel guide channels
    const guideGeo = new THREE.BoxGeometry(0.25, 5.0, 0.35);
    const leftGuide = new THREE.Mesh(guideGeo, this.steelMat);
    leftGuide.position.set(-3.15, 2.5, 0);
    shutterGroup.add(leftGuide);

    const rightGuide = new THREE.Mesh(guideGeo, this.steelMat);
    rightGuide.position.set(3.15, 2.5, 0);
    shutterGroup.add(rightGuide);

    // Overhead heavy rolling cylindrical drum
    const drumGeo = new THREE.CylinderGeometry(0.42, 0.42, 6.4, 16);
    drumGeo.rotateZ(Math.PI / 2);
    const drum = new THREE.Mesh(drumGeo, this.steelMat);
    drum.position.set(0, 5.0, -0.2);
    shutterGroup.add(drum);

    // Chain hoist operator box
    const hoistBox = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.65, 0.25), this.hazardMat);
    hoistBox.position.set(3.4, 1.8, 0);
    shutterGroup.add(hoistBox);

    // Hazard curb in front of loading bay
    const bayCurb = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.12, 0.45), this.hazardMat);
    bayCurb.position.set(0, 0.06, -0.35);
    shutterGroup.add(bayCurb);

    this.group.add(shutterGroup);
  }

  _buildInteriorExitDoor() {
    const halfL = this.length / 2;
    const doorGroup = new THREE.Group();
    doorGroup.name = 'Sector5InteriorExitDoor';
    doorGroup.position.set(0, 0, halfL - 0.05);

    // Steel door frame
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.6, metalness: 0.7 });
    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 0.3), frameMat);
    topFrame.position.set(0, 2.35, 0);
    doorGroup.add(topFrame);

    const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.3), frameMat);
    leftFrame.position.set(-0.65, 1.2, 0);
    doorGroup.add(leftFrame);

    const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.3), frameMat);
    rightFrame.position.set(0.65, 1.2, 0);
    doorGroup.add(rightFrame);

    // The Glowing White Door Leaf (User request: black door glowing in white)
    const doorGeo = new THREE.BoxGeometry(1.18, 2.25, 0.12);
    const doorMesh = new THREE.Mesh(doorGeo, this.doorGlowMat);
    doorMesh.position.set(0, 1.15, 0);
    doorMesh.castShadow = true;
    doorGroup.add(doorMesh);
    this.exitDoorMesh = doorMesh;

    // Dark steel crash bar handle
    const pushBar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.12), this.darkMetalMat);
    pushBar.position.set(0, 1.05, -0.1);
    doorGroup.add(pushBar);

    // Luminous aura frame
    const auraGeo = new THREE.RingGeometry(0.55, 0.65, 16);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65
    });
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(0, 1.25, -0.12);
    doorGroup.add(aura);

    // Local white door illumination
    const doorLight = new THREE.PointLight(0xffffff, 1.5, 4.5);
    doorLight.position.set(0, 1.5, -0.6);
    doorGroup.add(doorLight);

    // Signage above door
    const signMat = new THREE.MeshStandardMaterial({
      color: 0x111111,
      emissive: 0x228833,
      emissiveIntensity: 0.8,
      roughness: 0.5
    });
    const exitSign = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 0.08), signMat);
    exitSign.position.set(0, 2.55, -0.05);
    doorGroup.add(exitSign);

    this.group.add(doorGroup);
  }

  _buildPalletRacks() {
    // Heavy industrial 3-tier pallet racking placed flush against East wall (X: +8.2, touching wall at +9.0)
    // Zero gap behind the structure - anchored directly to the reinforced concrete wall
    const rackDepth = 1.6;
    const rackLength = 16.0;
    const rackHeight = 6.2;
    const bays = 4;
    const bayWidth = rackLength / bays;

    const halfW = this.width / 2; // 9.0m
    const rackX = halfW - rackDepth / 2; // 8.2m -> back posts touch wall at 9.0m

    const rackGroup = new THREE.Group();
    rackGroup.name = 'Sector5PalletRacking';
    rackGroup.position.set(rackX, 0, 0);

    // Uprights (Vertical steel ladders)
    for (let i = 0; i <= bays; i++) {
      const zPos = -rackLength / 2 + i * bayWidth;
      const colGeo = new THREE.BoxGeometry(0.12, rackHeight, 0.12);
      
      const frontCol = new THREE.Mesh(colGeo, this.rackBlueMat);
      frontCol.position.set(-rackDepth / 2, rackHeight / 2, zPos);
      frontCol.castShadow = true;
      rackGroup.add(frontCol);
      this.colliders.push(frontCol);

      const backCol = new THREE.Mesh(colGeo, this.rackBlueMat);
      backCol.position.set(rackDepth / 2, rackHeight / 2, zPos);
      backCol.castShadow = true;
      rackGroup.add(backCol);
      this.colliders.push(backCol);
    }

    // Solid steel end-enclosure safety barriers (completely seals off North and South ends against concrete wall)
    const endCapGeo = new THREE.BoxGeometry(rackDepth, rackHeight, 0.08);
    const northEndCap = new THREE.Mesh(endCapGeo, this.steelMat);
    northEndCap.position.set(0, rackHeight / 2, -rackLength / 2);
    rackGroup.add(northEndCap);
    this.colliders.push(northEndCap);

    const southEndCap = new THREE.Mesh(endCapGeo, this.steelMat);
    southEndCap.position.set(0, rackHeight / 2, rackLength / 2);
    rackGroup.add(southEndCap);
    this.colliders.push(southEndCap);

    // Horizontal orange load beams (3 shelf tiers: y = 1.8m, 3.6m, 5.4m)
    const tiers = [1.8, 3.6, 5.4];
    tiers.forEach((tierY) => {
      // Front beam
      const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, rackLength), this.rackOrangeMat);
      frontBeam.position.set(-rackDepth / 2, tierY, 0);
      frontBeam.castShadow = true;
      rackGroup.add(frontBeam);

      // Back beam
      const backBeam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, rackLength), this.rackOrangeMat);
      backBeam.position.set(rackDepth / 2, tierY, 0);
      backBeam.castShadow = true;
      rackGroup.add(backBeam);

      // Populate shelf tiers with wooden pallets and storage cargo
      for (let b = 0; b < bays; b++) {
        const bayZ = -rackLength / 2 + (b + 0.5) * bayWidth;

        // Wooden pallet base
        const pallet = new THREE.Mesh(new THREE.BoxGeometry(rackDepth - 0.1, 0.14, bayWidth - 0.3), this.woodMat);
        pallet.position.set(0, tierY + 0.1, bayZ);
        pallet.castShadow = true;
        rackGroup.add(pallet);

        // Crates and cargo boxes
        const crateType = (b + tierY) % 3;
        if (crateType === 0) {
          // Large wooden equipment shipping crate
          const crateGeo = new THREE.BoxGeometry(1.2, 1.1, 2.2);
          const crate = new THREE.Mesh(crateGeo, this.woodMat);
          crate.position.set(0, tierY + 0.72, bayZ);
          crate.castShadow = true;
          rackGroup.add(crate);
          this.colliders.push(crate);
        } else if (crateType === 1) {
          // Stack of cardboard / heavy sealed supply boxes
          const boxMat = new THREE.MeshStandardMaterial({ color: 0x8a7252, roughness: 0.85, metalness: 0.05 });
          const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 1.2), boxMat);
          b1.position.set(-0.1, tierY + 0.55, bayZ - 0.4);
          b1.castShadow = true;
          rackGroup.add(b1);

          const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 1.0), boxMat);
          b2.position.set(0.1, tierY + 0.50, bayZ + 0.5);
          b2.castShadow = true;
          rackGroup.add(b2);
        } else {
          // Metal drum pairs on pallet
          const drum1 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.95, 12), this.darkMetalMat);
          drum1.position.set(-0.25, tierY + 0.65, bayZ - 0.5);
          drum1.castShadow = true;
          rackGroup.add(drum1);

          const drum2 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.95, 12), this.darkMetalMat);
          drum2.position.set(0.25, tierY + 0.65, bayZ + 0.4);
          drum2.castShadow = true;
          rackGroup.add(drum2);
        }
      }
    });

    // Full-volume physical collision hitbox for the entire pallet racking structure
    const rackHitboxGeo = new THREE.BoxGeometry(rackDepth + 0.15, rackHeight, rackLength + 0.15);
    const rackHitboxMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    const rackHitbox = new THREE.Mesh(rackHitboxGeo, rackHitboxMat);
    rackHitbox.position.set(0, rackHeight / 2, 0);
    rackGroup.add(rackHitbox);
    this.colliders.push(rackHitbox);

    // Visible industrial floor impact guard / base rail along front edge of rack
    const guardRailGeo = new THREE.BoxGeometry(0.18, 0.35, rackLength);
    const guardRail = new THREE.Mesh(guardRailGeo, this.rackOrangeMat);
    guardRail.position.set(-rackDepth / 2 - 0.05, 0.175, 0);
    guardRail.castShadow = true;
    rackGroup.add(guardRail);
    this.colliders.push(guardRail);

    this.group.add(rackGroup);
  }

  _buildRadioactiveBarrelStaging() {
    // Hazardous Waste & Bio-Radiation Receiving Staging Area
    // Located at X: 2.5 to 5.5, Z: -6.0 to -10.0 (near the rear holding area)
    const radGroup = new THREE.Group();
    radGroup.name = 'RadioactiveWasteZone';
    radGroup.position.set(3.5, 0, -8.0);

    // Containment floor bund with hazard stripes
    const bundGeo = new THREE.BoxGeometry(5.2, 0.15, 4.4);
    const bundMesh = new THREE.Mesh(bundGeo, this.hazardMat);
    bundMesh.position.y = 0.075;
    bundMesh.receiveShadow = true;
    radGroup.add(bundMesh);
    this.colliders.push(bundMesh);

    // Black floor containment lining
    const linerMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.95 });
    const liner = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.0), linerMat);
    liner.rotateX(-Math.PI / 2);
    liner.position.y = 0.16;
    radGroup.add(liner);

    // Cluster of yellow hazmat drums (exact match for exterior Sector 5 barrels!)
    const drumPositions = [
      { x: -1.6, z: -1.2, r: 0.0, leak: false },
      { x: -0.8, z: -1.25, r: 0.4, leak: true },
      { x: 0.0, z: -1.2, r: -0.2, leak: false },
      { x: 0.8, z: -1.3, r: 0.6, leak: false },
      { x: -1.2, z: -0.4, r: 0.1, leak: false },
      { x: -0.4, z: -0.35, r: -0.5, leak: true },
      { x: 0.4, z: -0.45, r: 0.8, leak: false },
      { x: 1.3, z: -0.4, r: -0.1, leak: false },
      { x: -0.8, z: 0.5, r: 0.3, leak: false },
      { x: 0.0, z: 0.55, r: -0.4, leak: false },
      { x: 0.8, z: 0.45, r: 0.2, leak: false },
      // One tipped over drum leaking radioactive coolant
      { x: 1.4, z: 1.1, r: 1.2, tipped: true, leak: true }
    ];

    const drumGeo = new THREE.CylinderGeometry(0.38, 0.38, 1.05, 14);
    const ringGeo = new THREE.TorusGeometry(0.39, 0.02, 6, 14);
    ringGeo.rotateX(Math.PI / 2);

    drumPositions.forEach((dp) => {
      const dMesh = new THREE.Mesh(drumGeo, this.radYellowMat);
      dMesh.castShadow = true;
      dMesh.receiveShadow = true;

      // Add reinforcing black metal locking rings around barrel
      const ring1 = new THREE.Mesh(ringGeo, this.darkMetalMat);
      ring1.position.y = 0.25;
      dMesh.add(ring1);

      const ring2 = new THREE.Mesh(ringGeo, this.darkMetalMat);
      ring2.position.y = -0.25;
      dMesh.add(ring2);

      if (dp.tipped) {
        // Tipped barrel on its side
        dMesh.rotation.z = Math.PI / 2;
        dMesh.rotation.y = dp.r;
        dMesh.position.set(dp.x, 0.15 + 0.38, dp.z);
      } else {
        dMesh.rotation.y = dp.r;
        dMesh.position.set(dp.x, 0.15 + 1.05 / 2, dp.z);
      }

      radGroup.add(dMesh);
      this.colliders.push(dMesh);
    });

    // Glowing green radioactive spill pool on the floor
    const spillGeo = new THREE.CircleGeometry(1.2, 16);
    spillGeo.rotateX(-Math.PI / 2);
    const spillMat = new THREE.MeshStandardMaterial({
      color: 0x22ee44,
      emissive: 0x33ff55,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      transparent: true,
      opacity: 0.85
    });
    const spillMesh = new THREE.Mesh(spillGeo, spillMat);
    spillMesh.position.set(1.4, 0.17, 1.1);
    radGroup.add(spillMesh);

    // Eerie glowing radioactive point light
    this.radBarrelLight = new THREE.PointLight(0x44ff55, 1.2, 7.0);
    this.radBarrelLight.position.set(0.5, 1.2, -0.4);
    radGroup.add(this.radBarrelLight);

    this.group.add(radGroup);

    // Cache hotspot center in world coordinates for Geiger counter sensor
    this.radHotspotWorld = new THREE.Vector3(403.5, 30.0, 392.0);
  }

  _buildLogisticsOffice() {
    // Dispatcher & Inventory Office Booth (X: -6.5, Z: -5.0)
    const officeGroup = new THREE.Group();
    officeGroup.position.set(-6.2, 0, -4.5);

    const officeW = 4.2;
    const officeL = 5.0;
    const officeH = 3.2;

    // Raised concrete office floor
    const oFloor = new THREE.Mesh(new THREE.BoxGeometry(officeW, 0.2, officeL), this.floorMat);
    oFloor.position.y = 0.1;
    oFloor.receiveShadow = true;
    officeGroup.add(oFloor);
    this.colliders.push(oFloor);

    // Glass & steel windowed partition walls
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x88bbdd,
      roughness: 0.1,
      metalness: 0.8,
      transparent: true,
      opacity: 0.35,
    });

    // Front wall with doorway
    const frontSolid = new THREE.Mesh(new THREE.BoxGeometry(1.8, officeH, 0.12), this.wallConcreteMat);
    frontSolid.position.set(-1.1, officeH / 2, officeL / 2);
    officeGroup.add(frontSolid);
    this.colliders.push(frontSolid);

    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 0.08), glassMat);
    frontGlass.position.set(-1.1, 1.8, officeL / 2);
    officeGroup.add(frontGlass);

    // Desk & Computer Station inside office
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x30353d, roughness: 0.7, metalness: 0.4 });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 1.0), deskMat);
    desk.position.set(0.2, 0.425, 0);
    desk.castShadow = true;
    officeGroup.add(desk);
    this.colliders.push(desk);

    // CRT Monitor Terminal with green glow
    const monitorBody = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.45), this.steelMat);
    monitorBody.position.set(0.1, 1.15, 0.05);
    monitorBody.rotation.y = 0.2;
    officeGroup.add(monitorBody);

    const crtScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.34), this.crtMat);
    crtScreen.position.set(0.1, 1.15, 0.28);
    crtScreen.rotation.y = 0.2;
    officeGroup.add(crtScreen);

    // Green screen terminal light
    const crtLight = new THREE.PointLight(0x33ff66, 0.65, 3.5);
    crtLight.position.set(0.1, 1.15, 0.55);
    officeGroup.add(crtLight);

    // Swivel chair
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.8 });
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.55), chairMat);
    chair.position.set(0.2, 0.38, 0.85);
    chair.castShadow = true;
    officeGroup.add(chair);

    // Office ceiling fixture
    const offLight = new THREE.PointLight(0xffeecc, 0.5, 5.0);
    offLight.position.set(0, 2.9, 0);
    officeGroup.add(offLight);

    this.group.add(officeGroup);
  }

  _buildCeilingTrussesAndLighting() {
    const halfL = this.length / 2;
    const halfW = this.width / 2;

    // 5 Steel Open-Web Roof Trusses running across X axis
    for (let i = -2; i <= 2; i++) {
      const z = i * 4.8;
      const trussGroup = new THREE.Group();
      trussGroup.position.set(0, this.height - 0.4, z);

      // Top chord
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.15, 0.15), this.steelMat);
      topChord.position.y = 0.35;
      trussGroup.add(topChord);

      // Bottom chord
      const btmChord = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.15, 0.15), this.steelMat);
      btmChord.position.y = -0.35;
      trussGroup.add(btmChord);

      // Web zig-zag struts
      for (let x = -halfW + 1.2; x < halfW - 1.0; x += 1.8) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), this.steelMat);
        strut.rotation.z = (Math.PI / 4) * (x % 2 === 0 ? 1 : -1);
        strut.position.set(x, 0, 0);
        trussGroup.add(strut);
      }

      this.group.add(trussGroup);
    }

    // Overhead high-bay fluorescent industrial lighting fixtures (4 fixtures)
    const lightPositions = [
      { x: -3.5, z: -6.0, flicker: false },
      { x: 3.5, z: -6.0, flicker: false },
      { x: -3.5, z: 6.0, flicker: true },  // One flickering light with realistic hum
      { x: 3.5, z: 6.0, flicker: false },
    ];

    const fixtureGeo = new THREE.BoxGeometry(0.45, 0.12, 2.4);
    const tubeGeo = new THREE.CylinderGeometry(0.03, 0.03, 2.2, 8);
    tubeGeo.rotateX(Math.PI / 2);

    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xeeffff,
      emissiveIntensity: 2.0,
      roughness: 0.1,
    });

    lightPositions.forEach((lp) => {
      const fixture = new THREE.Mesh(fixtureGeo, this.steelMat);
      fixture.position.set(lp.x, this.height - 1.2, lp.z);

      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.position.y = -0.06;
      fixture.add(tube);

      const pLight = new THREE.PointLight(0xddeeff, 1.2, 16.0);
      pLight.position.set(0, -0.25, 0);
      pLight.castShadow = true;
      fixture.add(pLight);

      if (lp.flicker) {
        this.flickerLight = pLight;
        this.flickerFixtureTube = tube;
      }

      this.group.add(fixture);
    });
  }

  /**
   * Loads /models/fusebox.glb and mounts it in the middle of the North wall
   * at coordinates: X: 400.1, Y: 30.1 (ground level) / 31.8 (eye level from ground), Z: 389.2.
   */
  _loadFuseboxModel() {
    // Root group placed at requested ground coordinates (X: 400.1, Y: 30.1, Z: 389.2)
    // Local coordinates in Sector 5 (origin at 400.0, 30.0, 400.0) -> (0.1, 0.1, -10.8)
    const fuseboxGroup = new THREE.Group();
    fuseboxGroup.name = 'BreakerFuseboxSector5';
    fuseboxGroup.position.set(0.1, 0.1, -10.8);

    const loader = new GLTFLoader();
    const candidateUrls = ['/models/fusebox.glb', '/fusebox.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('Fusebox GLB model failed to load. Creating procedural fallback.');
        this._buildProceduralFusebox(fuseboxGroup);
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          // Mount model at eye level: 1.7m above the 30.1m ground (world Y = 31.8m)
          // Local geometry center offset: -0.141 on X, -0.265 on Y, +0.088 on Z
          model.position.set(-0.141, 1.7 - 0.265, 0.088);
          model.scale.set(1.0, 1.0, 1.0);

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              child.frustumCulled = false;
              if (child.material) {
                child.material.side = THREE.DoubleSide;
                child.material.needsUpdate = true;
              }
            }
          });

          fuseboxGroup.add(model);
          console.log('Sector 5 fusebox.glb loaded and mounted at (400.1, 30.1 ground / 31.8 eye level, 389.2)!');
        },
        undefined,
        (err) => {
          console.warn(`Failed loading fusebox from "${candidateUrls[idx]}":`, err);
          tryLoad(idx + 1);
        }
      );
    };

    tryLoad(0);

    // Dark industrial backing panel mounted flush to wall
    const backerGeo = new THREE.BoxGeometry(1.4, 1.6, 0.04);
    const backerMat = new THREE.MeshStandardMaterial({
      color: 0x1f242c,
      roughness: 0.7,
      metalness: 0.6
    });
    const backer = new THREE.Mesh(backerGeo, backerMat);
    backer.position.set(0, 1.7, 0.02);
    backer.receiveShadow = true;
    fuseboxGroup.add(backer);

    // Industrial overhead task downlight for crisp breaker panel illumination
    const taskLight = new THREE.PointLight(0xffeedd, 1.5, 6.0, 1.2);
    taskLight.position.set(0, 2.7, 0.6);
    fuseboxGroup.add(taskLight);

    const lampGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.15, 8);
    const lampMesh = new THREE.Mesh(lampGeo, this.steelMat);
    lampMesh.position.set(0, 2.7, 0.3);
    lampMesh.rotation.x = Math.PI / 4;
    fuseboxGroup.add(lampMesh);

    // High-voltage warning badge above fusebox
    const warningGeo = new THREE.BoxGeometry(0.8, 0.2, 0.02);
    const warningMat = new THREE.MeshStandardMaterial({
      color: 0xd99a18,
      roughness: 0.5,
      metalness: 0.3
    });
    const warningPlate = new THREE.Mesh(warningGeo, warningMat);
    warningPlate.position.set(0, 2.55, 0.03);
    fuseboxGroup.add(warningPlate);

    // Collision box to prevent player from clipping through cabinet
    const colGeo = new THREE.BoxGeometry(1.25, 1.5, 0.35);
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    const colMesh = new THREE.Mesh(colGeo, colMat);
    colMesh.name = 'FuseboxCollider';
    colMesh.position.set(0, 1.7, 0.15);
    fuseboxGroup.add(colMesh);
    this.colliders.push(colMesh);

    this.fuseboxGroup = fuseboxGroup;
    this.group.add(fuseboxGroup);
  }

  _buildProceduralFusebox(group) {
    const cabinetMat = new THREE.MeshStandardMaterial({
      color: 0x2e353f,
      roughness: 0.6,
      metalness: 0.6
    });
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.4, 0.3), cabinetMat);
    cab.position.set(0, 1.7, 0.15);
    cab.castShadow = true;
    group.add(cab);
  }

  /**
   * Distance from player to the wall-mounted fusebox.
   * @param {THREE.Vector3} playerPos
   * @returns {number}
   */
  getDistanceToFusebox(playerPos) {
    if (!playerPos || !this.fuseboxWorldPos) return 999;
    return this.fuseboxWorldPos.distanceTo(playerPos);
  }

  /**
   * Toggle / interact with the fusebox breakers.
   */
  interactFusebox() {
    if (this.flickerLight) {
      this.flickerLight.intensity = this.flickerLight.intensity > 0.5 ? 0.1 : 1.4;
    }
  }

  /**
   * Animation update loop for Sector 5 interior (fluorescent flicker, radioactive pulse, door aura).
   * @param {number} delta
   * @param {number} time
   */
  update(delta, time) {
    // 1. Organic breathing pulse on all white glowing doors
    const pulse = 1.3 + 0.45 * Math.sin(time * 3.2);
    this.whiteGlowMats.forEach((mat) => {
      mat.emissiveIntensity = pulse;
    });

    // 2. Realistic fluorescent tube ballast flicker on fixture 3
    if (this.flickerLight) {
      this.flickerTime += delta;
      // Stochastically flicker every few seconds
      const isFlickering = (Math.sin(time * 28.0) > 0.82) || (Math.sin(time * 7.5) < -0.92);
      this.flickerLight.intensity = isFlickering ? 0.15 : 1.25;
      if (this.flickerFixtureTube) {
        this.flickerFixtureTube.material.emissiveIntensity = isFlickering ? 0.3 : 2.0;
      }
    }

    // 3. Radioactive coolant pulsing aura
    if (this.radBarrelLight) {
      this.radBarrelLight.intensity = 1.0 + 0.35 * Math.sin(time * 4.5);
    }
  }

  /**
   * Distance from player to the radioactive waste hotspot inside Sector 5.
   * @param {THREE.Vector3} playerPos
   * @returns {number}
   */
  getDistanceToRadiationHotspot(playerPos) {
    if (!this.radHotspotWorld) return 999;
    return playerPos.distanceTo(this.radHotspotWorld);
  }
}
