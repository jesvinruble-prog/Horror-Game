/**
 * NUCLEAR OPACITY - SECTOR 05 LOGISTICS & CARGO RECEIVING WAREHOUSE INTERIOR
 * Isolated interior facility placed in the outer abyss (Coordinates: X: 400, Y: 30, Z: 400).
 * Matches the exterior architecture of Sector 5: loading bay roll-up doors, high ceiling,
 * industrial pallet racks, radiation waste drums, logistics office, and white glowing entrance/exit door.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { styleElectronicFuseModel } from './FuseManager.js';
import { INTERIOR_LIGHT } from './LightingConfig.js';
import { lightFlicker, smoothFlicker } from './LightFlicker.js';

export const SECTOR5_SCRUBBER_MAX_SECONDS = 90.0;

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

    // Dynamic objects that animate
    this.flickerLight = null;
    this.flickerTime = 0;
    this.whiteGlowMats = [];
    this.radBarrelLight = null;
    this.alarmBeacon = null;
    this.fuseboxMesh = null;

    // Interactive industrial wall lever beside the Sector 5 fusebox
    this.wallLeverGroup = null;
    this.wallLeverPivot = null;
    this.wallLeverPulled = false;
    this.wallLeverAnimProgress = 0;
    this.wallLeverEngagedAge = 0;
    this.wallLeverArmedLedMat = null;
    this.wallLeverEngagedLedMat = null;
    this.fuseboxWorldPos = new THREE.Vector3(400.1, 31.75, 389.2);
    this.wallLeverWorldPos = new THREE.Vector3(398.95, 31.65, 389.24);

    // 3-Fuse Master Receptacle state (Act I power restoration)
    this.receptacleGroup = null;
    this.receptacleWorldPos = new THREE.Vector3(401.42, 31.65, 389.24);
    this.fuseSlots = [false, false, false];
    this.fuseSlotVisuals = [];
    this.fuseSlotTemplate = null;
    this.floodlightsPowered = false;

    // Safe-Room Blast Door Scrubber Panel (90s scrubber battery)
    this.scrubberPanelGroup = null;
    this.scrubberPanelWorldPos = new THREE.Vector3(401.95, 31.48, 411.95);
    this.scrubberActive = false;
    this.scrubberBatterySeconds = SECTOR5_SCRUBBER_MAX_SECONDS;
    this.scrubberMaxSeconds = SECTOR5_SCRUBBER_MAX_SECONDS;
    this.scrubberBatterySegmentMats = [];
    this.scrubberStatusLedMat = null;
    this.scrubberBlastDoorMesh = null;
    this.scrubberDoorProgress = 0;

    this._buildMaterials();
    this._buildRoomShell();
    this._buildRollUpShutter();
    this._buildInteriorExitDoor();
    this._buildSafeRoomScrubberPanel();
    this._buildPalletRacks();
    this._buildRadioactiveBarrelStaging();
    this._buildCeilingTrussesAndLighting();
    this._buildNorthBlastDoor();
    this._loadFuseboxModel();
    this._loadReceptacleFuseTemplate();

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

    // 13. Cast Iron, Chrome, and Red Conduit/Grip for Sector 5 Wall Lever
    this.castIronMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.55,
      metalness: 0.65,
    });

    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.22,
      metalness: 0.88,
    });

    this.redPipeMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.40,
      metalness: 0.30,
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

    // --- NORTH WALL (Z = -halfL) ---
    const northWallGeo = new THREE.BoxGeometry(this.width, this.height, 0.8);
    const northWall = new THREE.Mesh(northWallGeo, this.wallConcreteMat);
    northWall.position.set(0, this.height / 2, -halfL - 0.4);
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

  /**
   * Builds the Safe-Room Airlock Scrubber control panel beside the South exit door
   * plus the overhead retractable steel blast shutter that seals the safe room for up to 90s.
   */
  _buildSafeRoomScrubberPanel() {
    const halfL = this.length / 2;

    // 1. Retractable steel inner blast shutter mounted above the South exit doorway
    const shutterMat = new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.45,
      metalness: 0.78,
    });
    const shutterMesh = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.34, 0.14), shutterMat);
    shutterMesh.name = 'Sector5ScrubberBlastShutter';
    shutterMesh.position.set(0, 3.65, halfL - 0.18); // Raised overhead when unsealed; lowers to Y = 1.17 when sealed
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.24, 0.16), this.hazardMat);
    stripe.position.set(0, -0.45, 0);
    shutterMesh.add(stripe);
    this.group.add(shutterMesh);
    this.scrubberBlastDoorMesh = shutterMesh;

    // Overhead shutter housing box
    const shutterBox = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.42, 0.34), this.steelMat);
    shutterBox.position.set(0, 2.66, halfL - 0.18);
    this.group.add(shutterBox);

    // 2. Wall-mounted Scrubber Panel flush on South concrete wall beside exit door (x = +1.95, z = +11.95)
    const panelGroup = new THREE.Group();
    panelGroup.name = 'Sector5SafeRoomScrubberPanel';
    panelGroup.position.set(1.95, 1.48, halfL - 0.05);
    panelGroup.rotation.y = Math.PI; // Front face points North (-Z) into the warehouse

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.96, 0.20), this.castIronMat);
    chassis.position.set(0, 0, 0);
    panelGroup.add(chassis);
    this.colliders.push(chassis);

    const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.03), this.hazardMat);
    trimTop.position.set(0, 0.44, 0.11);
    panelGroup.add(trimTop);

    const trimBot = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.03), this.hazardMat);
    trimBot.position.set(0, -0.44, 0.11);
    panelGroup.add(trimBot);

    const signMat = this._createSignMaterial('AIRLOCK SCRUBBER', '90s SAFE SEAL [E]', '#0f172a', '#38bdf8');
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.18), signMat);
    signMesh.position.set(0, 0.31, 0.115);
    panelGroup.add(signMesh);

    // Status beacon LED (Cyan/Green when active, Amber when standby, Red when depleted)
    this.scrubberStatusLedMat = new THREE.MeshStandardMaterial({
      color: 0x0c4a6e,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    });
    const statusLed = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 12), this.scrubberStatusLedMat);
    statusLed.rotation.x = Math.PI / 2;
    statusLed.position.set(-0.20, 0.14, 0.11);
    panelGroup.add(statusLed);

    // Push-button switch & yellow guard collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14), this.hazardMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0.10, 0.12, 0.11);
    panelGroup.add(collar);

    const pushButton = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 14), this.redPipeMat);
    pushButton.rotation.x = Math.PI / 2;
    pushButton.position.set(0.10, 0.12, 0.13);
    panelGroup.add(pushButton);

    // 5-segment Battery Charge Meter Bar
    this.scrubberBatterySegmentMats = [];
    for (let i = 0; i < 5; i++) {
      const segMat = new THREE.MeshStandardMaterial({
        color: 0x052e16,
        emissive: 0x22c55e,
        emissiveIntensity: 2.0,
        roughness: 0.25,
      });
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.10, 0.04), segMat);
      seg.position.set(-0.20 + i * 0.10, -0.14, 0.11);
      panelGroup.add(seg);
      this.scrubberBatterySegmentMats.push(segMat);
    }

    // Power conduit running vertically to floor
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.02, 8), this.steelMat);
    conduit.position.set(0, -0.98, 0);
    panelGroup.add(conduit);

    this.scrubberPanelGroup = panelGroup;
    this.group.add(panelGroup);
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
    // Positioned at X: +4.4, Z: -8.0 (World X: [402.3, 406.5], Z: [389.8, 394.2])
    // Leaves clear floor approach directly in front of the North-wall 3-Fuse Receptacle (X: 401.42)
    const radGroup = new THREE.Group();
    radGroup.name = 'RadioactiveWasteZone';
    radGroup.position.set(4.4, 0, -8.0);

    // Containment floor bund with hazard stripes
    const bundGeo = new THREE.BoxGeometry(4.2, 0.15, 4.4);
    const bundMesh = new THREE.Mesh(bundGeo, this.hazardMat);
    bundMesh.position.y = 0.075;
    bundMesh.receiveShadow = true;
    radGroup.add(bundMesh);
    this.colliders.push(bundMesh);

    // Black floor containment lining
    const linerMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.95 });
    const liner = new THREE.Mesh(new THREE.PlaneGeometry(3.85, 4.0), linerMat);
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
    this.radBarrelLight = new THREE.PointLight(0x44ff55, 0.55, 5.5, 2.0);
    this.radBarrelLight.position.set(0.5, 1.2, -0.4);
    radGroup.add(this.radBarrelLight);

    this.group.add(radGroup);

    // Cache hotspot center in world coordinates for Geiger counter sensor
    this.radHotspotWorld = new THREE.Vector3(404.4, 30.0, 392.0);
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

      const pLight = new THREE.PointLight(0xddeeff, 0.20 * INTERIOR_LIGHT.lampBoost, 9.5, 2.0);
      pLight.position.set(0, -0.25, 0);
      pLight.castShadow = true;
      fixture.add(pLight);

      if (lp.flicker) {
        this.flickerLight = pLight;
        this.flickerFixtureTube = tube;
      } else {
        lightFlicker.register(pLight);
      }

      this.group.add(fixture);
    });
  }

  _buildNorthBlastDoor() {
    const halfL = this.length / 2;
    // Massive sealed airlock blast door at North end (leads to deeper facility)
    const doorGroup = new THREE.Group();
    doorGroup.position.set(0, 0, -halfL + 0.1);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.4, 0.35), this.wallConcreteMat);
    frame.position.y = 2.2;
    doorGroup.add(frame);

    const blastDoorMat = new THREE.MeshStandardMaterial({ color: 0x2d343e, roughness: 0.5, metalness: 0.75 });
    const leafLeft = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.8, 0.25), blastDoorMat);
    leafLeft.position.set(-0.85, 2.0, 0);
    leafLeft.castShadow = true;
    doorGroup.add(leafLeft);
    this.colliders.push(leafLeft);

    const leafRight = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.8, 0.25), blastDoorMat);
    leafRight.position.set(0.85, 2.0, 0);
    leafRight.castShadow = true;
    doorGroup.add(leafRight);
    this.colliders.push(leafRight);

    // Hazard stripes across door middle
    const hazardStripe = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 0.28), this.hazardMat);
    hazardStripe.position.set(0, 2.0, 0);
    doorGroup.add(hazardStripe);

    // Red warning beacon above door
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1111,
      emissiveIntensity: 2.5,
    });
    this.alarmBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 12), beaconMat);
    this.alarmBeacon.position.set(0, 4.2, 0.15);
    doorGroup.add(this.alarmBeacon);

    const beaconLight = new THREE.PointLight(0xff1111, 0.45, 5.0, 2.0);
    beaconLight.position.set(0, 4.2, 0.35);
    doorGroup.add(beaconLight);

    this.group.add(doorGroup);
  }

  /**
   * Loads fusebox.glb in the middle of the wall of the Sector 5 interior.
   * Positioned at requested world coordinates: X: 400.1, Y: 30.1 (ground level) -> eye level: Y: 31.75, Z: 389.2.
   * In local coordinates (this.group at 400.0, 30.0, 400.0):
   * x = 0.1, y = 1.75 (eye level from ground), z = -10.8 (world 389.2).
   * Rotation is set so all front-facing dials, switches, and meters face towards the door (+Z).
   */
  _loadFuseboxModel() {
    const fuseboxGroup = new THREE.Group();
    fuseboxGroup.name = 'Sector5WallFusebox';
    // Local coords: (0.1, 1.75, -10.8) -> World coords: (400.1, 31.75, 389.2)
    fuseboxGroup.position.set(0.1, 1.75, -10.8);
    // Facing toward the south entrance/exit door (+Z) so all front-facing switches and schematics face the door
    fuseboxGroup.rotation.set(0, Math.PI, 0);

    const loader = new GLTFLoader();
    const candidateUrls = ['/models/fusebox.glb', '/fusebox.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('Sector 5 fusebox model failed to load, creating fallback.');
        this._buildProceduralFusebox(fuseboxGroup);
        return;
      }
      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          model.name = 'FuseboxMeshModel';

          // Center model on local (0, 0, 0)
          const box = new THREE.Box3().setFromObject(model);
          const center = new THREE.Vector3();
          box.getCenter(center);
          model.position.set(-center.x, -center.y, -center.z);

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
          console.log('Sector 5 Fusebox GLB loaded successfully at eye level (400.1, 31.75, 389.2)!');
        },
        undefined,
        (err) => {
          console.warn(`Failed loading fusebox from "${candidateUrls[idx]}":`, err);
          tryLoad(idx + 1);
        }
      );
    };

    if (typeof window === 'undefined') {
      this._buildProceduralFusebox(fuseboxGroup);
    } else {
      tryLoad(0);
    }

    // Wall mounting backing panel behind the wall lever, fusebox, & 3-fuse receptacle
    // Front face remains at z = -10.90, flush with backplates of all three North-wall assemblies
    const backingMat = new THREE.MeshStandardMaterial({
      color: 0x2f3640,
      roughness: 0.72,
      metalness: 0.45,
    });
    const backingGeo = new THREE.BoxGeometry(4.1, 2.5, 1.1);
    const backingMesh = new THREE.Mesh(backingGeo, backingMat);
    backingMesh.position.set(0.22, 1.7, -11.45);
    backingMesh.receiveShadow = true;
    this.group.add(backingMesh);
    this.colliders.push(backingMesh);

    // Collider volume for the fusebox cabinet
    const colGeo = new THREE.BoxGeometry(1.3, 1.5, 0.35);
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    const colMesh = new THREE.Mesh(colGeo, colMat);
    colMesh.position.set(0.1, 1.75, -10.8);
    this.group.add(colMesh);
    this.colliders.push(colMesh);

    // Dim emergency task luminaire softly silhouetting the fusebox, lever, & 3-fuse receptacle face
    const taskLight = new THREE.PointLight(0xffdfba, 0.38, 4.8, 2.0);
    taskLight.position.set(0.15, 2.85, -10.0);
    this.group.add(taskLight);

    this.fuseboxMesh = fuseboxGroup;
    this.group.add(fuseboxGroup);

    // Build interactive industrial wall lever directly to the left (-X) and 3-Fuse Receptacle to the right (+X)
    this._buildWallLever();
    this._buildThreeFuseReceptacle();
  }

  _loadReceptacleFuseTemplate() {
    if (typeof window === 'undefined') return;
    const loader = new GLTFLoader();
    const urls = ['/models/electronic_fuse.glb', '/electronic_fuse.glb'];
    const tryLoad = (idx) => {
      if (idx >= urls.length) return;
      loader.load(
        urls[idx],
        (gltf) => {
          this.fuseSlotTemplate = gltf.scene;
          this._upgradeReceptacleSlotFuses();
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };
    tryLoad(0);
  }

  _createFuseVisualForSlot() {
    if (this.fuseSlotTemplate) {
      const cloned = this.fuseSlotTemplate.clone(true);
      return styleElectronicFuseModel(cloned, { targetLength: 0.42, isViewmodel: false, emissiveIntensity: 3.2 });
    }
    const fallback = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.24, 12),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x39ff14,
        emissiveIntensity: 3.0,
        roughness: 0.2,
      })
    );
    core.rotation.z = Math.PI / 2;
    fallback.add(core);
    for (const cx of [-0.15, 0.15]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.08, 12), this.chromeMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.x = cx;
      fallback.add(cap);
    }
    return fallback;
  }

  _upgradeReceptacleSlotFuses() {
    if (!this.fuseSlotTemplate) return;
    this.fuseSlotVisuals.forEach((slotInfo) => {
      while (slotInfo.fuseMount.children.length > 0) {
        slotInfo.fuseMount.remove(slotInfo.fuseMount.children[0]);
      }
      slotInfo.fuseMount.add(this._createFuseVisualForSlot());
    });
  }

  /**
   * Builds the 3-Fuse Master Receptacle Rack directly beside the Sector 5 fusebox (+X side),
   * holding 3 physical fuse bays that illuminate and mount electronic_fuse.glb models when inserted.
   */
  _buildThreeFuseReceptacle() {
    const rackX = 1.42;
    const rackY = 1.65;
    const rackZ = -10.76;

    const group = new THREE.Group();
    group.name = 'Sector5MasterFuseReceptacle';
    group.position.set(rackX, rackY, rackZ);

    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.24, 0.06), this.steelMat);
    backPlate.position.set(0, 0, -0.09);
    group.add(backPlate);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.10, 0.24), this.castIronMat);
    housing.position.set(0, 0, 0.02);
    group.add(housing);
    this.colliders.push(housing);

    for (const ty of [-0.50, 0.50]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 0.03), this.hazardMat);
      trim.position.set(0, ty, 0.15);
      group.add(trim);
    }

    const plateMat = this._createSignMaterial('MASTER FUSE BUS', 'INSERT 3 FUSES [E]', '#0f172a', '#22c55e');
    const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.18), plateMat);
    plateMesh.position.set(0, 0.37, 0.155);
    group.add(plateMesh);

    const slotYOffsets = [0.16, -0.09, -0.34];
    this.fuseSlotVisuals = [];

    slotYOffsets.forEach((sy, idx) => {
      const bay = new THREE.Group();
      bay.name = `FuseSlot_${idx}`;
      bay.position.set(0, sy, 0.14);

      const recess = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.15, 0.05), this.darkMetalMat);
      recess.position.set(-0.04, 0, 0);
      bay.add(recess);

      // Left & right copper clip contacts
      const clipMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.85 });
      for (const cx of [-0.24, 0.16]) {
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.09), clipMat);
        clip.position.set(cx, 0, 0.03);
        bay.add(clip);
      }

      // Status LED per slot (red -> bright green)
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        emissive: 0xef4444,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      });
      const led = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 10), ledMat);
      led.rotation.x = Math.PI / 2;
      led.position.set(0.30, 0, 0.02);
      bay.add(led);

      // Fuse mount inside bay (hidden until inserted)
      const fuseMount = new THREE.Group();
      fuseMount.position.set(-0.04, 0, 0.05);
      fuseMount.visible = false;
      fuseMount.add(this._createFuseVisualForSlot());
      bay.add(fuseMount);

      group.add(bay);
      this.fuseSlotVisuals.push({ bay, ledMat, fuseMount });
    });

    // Armored red conduit linking fusebox right side to 3-fuse receptacle
    const linkPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.65, 10), this.redPipeMat);
    linkPipe.rotation.z = Math.PI / 2;
    linkPipe.position.set(0.84, rackY - 0.18, -10.82);
    this.group.add(linkPipe);

    const dropH = rackY - 0.55;
    const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, dropH, 10), this.redPipeMat);
    dropPipe.position.set(rackX, dropH / 2, -10.82);
    this.group.add(dropPipe);

    this.receptacleGroup = group;
    this.group.add(group);
  }

  _buildProceduralFusebox(group) {
    const boxBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.19, 1.4, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x323a46, roughness: 0.6, metalness: 0.6 })
    );
    group.add(boxBody);
  }

  _createSignMaterial(title, subtitle = '', bgHex = '#0f172a', accentHex = '#facc15') {
    if (typeof document === 'undefined') {
      return new THREE.MeshStandardMaterial({ color: bgHex, roughness: 0.45, metalness: 0.2 });
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

      ctx.fillStyle = accentHex;
      ctx.font = 'bold 42px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, canvas.width / 2, subtitle ? 88 : 112);

      if (subtitle) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 26px monospace';
        ctx.fillText(subtitle, canvas.width / 2, 142);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.42,
      metalness: 0.15,
    });
  }

  /**
   * Builds an interactive heavy industrial wall breaker lever on the North wall
   * directly beside the Sector 5 fusebox. Pressing [E] pulls it smoothly downward.
   */
  _buildWallLever() {
    const leverX = -1.05; // Directly to the left (-X) of Sector5WallFusebox (X = +0.10)
    const leverY = 1.65;  // Chest/eye height (World Y = 31.65)
    const leverZ = -10.76; // Mounted flush on front face (z = -10.90) of backingMesh, facing +Z

    this.wallLeverGroup = new THREE.Group();
    this.wallLeverGroup.name = 'Sector5WallLeverAssembly';
    this.wallLeverGroup.position.set(leverX, leverY, leverZ);

    // 1. Cast-iron switchgear housing + rear mounting plate
    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.22, 0.06), this.steelMat);
    backPlate.position.set(0, 0, -0.09);
    this.wallLeverGroup.add(backPlate);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.08, 0.24), this.castIronMat);
    housing.position.set(0, 0, 0.02);
    this.wallLeverGroup.add(housing);
    this.colliders.push(housing);

    // Yellow hazard trim top & bottom on front (+Z) face
    for (const ty of [-0.49, 0.49]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.07, 0.03), this.hazardMat);
      strip.position.set(0, ty, 0.15);
      this.wallLeverGroup.add(strip);
    }

    // Faceplate label facing +Z cleanly above indicator lamps & lever throw arc
    const plateMat = this._createSignMaterial('MAIN BREAKER', 'PRESS [E] TO PULL DOWN', '#0f172a', '#facc15');
    const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.17), plateMat);
    plateMesh.position.set(0, 0.37, 0.155);
    this.wallLeverGroup.add(plateMesh);

    // Armed (Red) & Engaged (Green) Indicator Lamps cleanly above the UP T-bar grip arc
    this.wallLeverArmedLedMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 2.2,
      roughness: 0.25,
    });
    this.wallLeverEngagedLedMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 0.15,
      roughness: 0.3,
    });

    const redLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.06, 12), this.wallLeverArmedLedMat);
    redLamp.rotation.x = Math.PI / 2;
    redLamp.position.set(-0.16, 0.22, 0.15);
    this.wallLeverGroup.add(redLamp);

    const greenLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.06, 12), this.wallLeverEngagedLedMat);
    greenLamp.rotation.x = Math.PI / 2;
    greenLamp.position.set(0.16, 0.22, 0.15);
    this.wallLeverGroup.add(greenLamp);

    // Mechanical vertical slot plate on lower housing front face (+Z)
    const slotPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.04), this.steelMat);
    slotPlate.position.set(0, -0.19, 0.145);
    this.wallLeverGroup.add(slotPlate);

    // 2. Pivoting Lever Handle Arm facing +Z: starts UP & OUT (+0.78 rad), sweeps DOWN & OUT (+2.20 rad) on [E]
    this.wallLeverPivot = new THREE.Group();
    this.wallLeverPivot.name = 'Sector5WallLeverPivot';
    this.wallLeverPivot.position.set(0, -0.19, 0.17);
    this.wallLeverPivot.rotation.x = 0.78;

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.070, 0.070, 0.14, 12), this.chromeMat);
    hub.rotation.z = Math.PI / 2;
    this.wallLeverPivot.add(hub);

    const armShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.40, 10), this.chromeMat);
    armShaft.position.set(0, 0.20, 0);
    this.wallLeverPivot.add(armShaft);

    // Bright red T-bar grip handle at tip of lever
    const tGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.32, 12), this.redPipeMat);
    tGrip.rotation.z = Math.PI / 2;
    tGrip.position.set(0, 0.40, 0);
    this.wallLeverPivot.add(tGrip);

    this.wallLeverGroup.add(this.wallLeverPivot);
    this.group.add(this.wallLeverGroup);

    // 3. Horizontal armored red conduit coupling wall lever directly into Sector 5 fusebox casing
    const linkStartX = leverX + 0.33; // Right side of lever housing (-0.72)
    const linkEndX = -0.45;           // Left edge of fusebox cabinet
    const linkLen = linkEndX - linkStartX;
    const horizPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, linkLen + 0.14, 10), this.redPipeMat);
    horizPipe.rotation.z = Math.PI / 2;
    horizPipe.position.set((linkStartX + linkEndX) / 2, leverY - 0.18, -10.82);
    this.group.add(horizPipe);

    // Vertical floor conduit running down from bottom of lever housing to warehouse floor + floor flange
    const dropH = leverY - 0.54;
    const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, dropH, 10), this.redPipeMat);
    dropPipe.position.set(leverX, dropH / 2, -10.82);
    this.group.add(dropPipe);

    const floorFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 12), this.steelMat);
    floorFlange.position.set(leverX, 0.04, -10.82);
    this.group.add(floorFlange);
  }

  get insertedFuseCount() {
    return this.fuseSlots.filter(Boolean).length;
  }

  /**
   * Inserts a fuse into a specific receptacle bay (0..2) and lights up its status LED & 3D fuse mesh.
   * @param {number} slotIndex
   * @returns {boolean}
   */
  insertFuseInSlot(slotIndex) {
    if (slotIndex < 0 || slotIndex >= this.fuseSlots.length) return false;
    if (this.fuseSlots[slotIndex]) return false;

    this.fuseSlots[slotIndex] = true;
    const visual = this.fuseSlotVisuals[slotIndex];
    if (visual) {
      visual.fuseMount.visible = true;
      visual.ledMat.color.setHex(0x052e16);
      visual.ledMat.emissive.setHex(0x22c55e);
      visual.ledMat.emissiveIntensity = 2.8;
    }
    this._syncAct1FloodlightState();
    return true;
  }

  /**
   * Inserts into the next empty fuse slot on the Master Fuse Receptacle.
   * @returns {number} slot index inserted, or -1 if already full
   */
  insertNextFuse() {
    const nextIdx = this.fuseSlots.findIndex((filled) => !filled);
    if (nextIdx === -1) return -1;
    this.insertFuseInSlot(nextIdx);
    return nextIdx;
  }

  /**
   * Sets exact count of populated fuse slots (0..3).
   * @param {number} count
   */
  setFuseSlotsFilled(count) {
    const clamped = Math.max(0, Math.min(3, Math.floor(count)));
    for (let i = 0; i < 3; i++) {
      const active = i < clamped;
      this.fuseSlots[i] = active;
      const visual = this.fuseSlotVisuals[i];
      if (visual) {
        visual.fuseMount.visible = active;
        visual.ledMat.color.setHex(active ? 0x052e16 : 0x7f1d1d);
        visual.ledMat.emissive.setHex(active ? 0x22c55e : 0xef4444);
        visual.ledMat.emissiveIntensity = active ? 2.8 : 1.8;
      }
    }
    this._syncAct1FloodlightState();
  }

  _syncAct1FloodlightState() {
    const prev = this.floodlightsPowered;
    this.floodlightsPowered = this.wallLeverPulled && this.insertedFuseCount >= 3;
    if (this.floodlightsPowered !== prev && typeof this.onFloodlightsPoweredChange === 'function') {
      this.onFloodlightsPoweredChange(this.floodlightsPowered);
    }
  }

  /**
   * Exposes Act I power restoration state linking the 3-Fuse Receptacle + Main Breaker Lever
   * to the exterior Yard Floodlight Towers.
   */
  getAct1PowerState() {
    const fusesInserted = this.insertedFuseCount;
    return {
      fusesInserted,
      requiredFuses: 3,
      allFusesInserted: fusesInserted >= 3,
      leverPulled: this.wallLeverPulled,
      yardFloodlightsActive: this.floodlightsPowered,
    };
  }

  /**
   * Triggers the Sector 5 wall lever to pull smoothly downward.
   * Ties directly into Act I power restoration once all 3 fuses are socketed.
   * @returns {boolean} true if triggered now, false if already pulled
   */
  triggerWallLever() {
    if (this.wallLeverPulled) return false;
    this.wallLeverPulled = true;
    if (this.wallLeverArmedLedMat) {
      this.wallLeverArmedLedMat.emissiveIntensity = 0.15;
    }
    if (this.wallLeverEngagedLedMat) {
      this.wallLeverEngagedLedMat.emissiveIntensity = 2.6;
    }
    this._syncAct1FloodlightState();
    return true;
  }

  /**
   * Checks whether player is close enough to either the wall lever or Sector 5 fusebox to press [E].
   * @param {THREE.Vector3} playerWorldPos
   * @returns {boolean}
   */
  isNearWallLever(playerWorldPos) {
    const distLever = Math.hypot(
      playerWorldPos.x - this.wallLeverWorldPos.x,
      playerWorldPos.z - this.wallLeverWorldPos.z
    );
    const distFusebox = Math.hypot(
      playerWorldPos.x - this.fuseboxWorldPos.x,
      playerWorldPos.z - this.fuseboxWorldPos.z
    );
    return distLever < 2.8 || distFusebox < 2.25;
  }

  /**
   * Checks whether player is within interaction range of the 3-Fuse Master Receptacle.
   * @param {THREE.Vector3} playerWorldPos
   * @returns {boolean}
   */
  isNearFuseReceptacle(playerWorldPos) {
    const distReceptacle = Math.hypot(
      playerWorldPos.x - this.receptacleWorldPos.x,
      playerWorldPos.z - this.receptacleWorldPos.z
    );
    const distFusebox = Math.hypot(
      playerWorldPos.x - this.fuseboxWorldPos.x,
      playerWorldPos.z - this.fuseboxWorldPos.z
    );
    return distReceptacle < 2.5 || distFusebox < 2.25;
  }

  /**
   * Checks whether player is within interaction range of the Safe-Room Airlock Scrubber panel.
   * @param {THREE.Vector3} playerWorldPos
   * @returns {boolean}
   */
  isNearScrubberPanel(playerWorldPos) {
    const dist = Math.hypot(
      playerWorldPos.x - this.scrubberPanelWorldPos.x,
      playerWorldPos.z - this.scrubberPanelWorldPos.z
    );
    return dist < 2.4;
  }

  /**
   * Toggles the Sector 5 Safe-Room Blast Door seal & 90-second scrubber battery.
   * @returns {{ active: boolean, batterySeconds: number, changed: boolean }}
   */
  toggleSafeRoomScrubber() {
    if (!this.scrubberActive && this.scrubberBatterySeconds <= 0) {
      return { active: false, batterySeconds: 0, changed: false };
    }
    this.scrubberActive = !this.scrubberActive;
    this._syncScrubberVisuals();
    return {
      active: this.scrubberActive,
      batterySeconds: this.scrubberBatterySeconds,
      changed: true,
    };
  }

  getSafeRoomScrubberState() {
    return {
      active: this.scrubberActive,
      batterySeconds: this.scrubberBatterySeconds,
      maxSeconds: this.scrubberMaxSeconds,
      batteryRatio: Math.max(0, Math.min(1, this.scrubberBatterySeconds / this.scrubberMaxSeconds)),
    };
  }

  _syncScrubberVisuals() {
    const ratio = Math.max(0, Math.min(1, this.scrubberBatterySeconds / this.scrubberMaxSeconds));
    const litCount = Math.ceil(ratio * this.scrubberBatterySegmentMats.length);
    this.scrubberBatterySegmentMats.forEach((mat, idx) => {
      const lit = idx < litCount && this.scrubberBatterySeconds > 0;
      if (!lit) {
        mat.emissive.setHex(0x7f1d1d);
        mat.emissiveIntensity = 0.12;
      } else if (ratio <= 0.25) {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 2.4;
      } else if (ratio <= 0.55) {
        mat.emissive.setHex(0xf59e0b);
        mat.emissiveIntensity = 2.1;
      } else {
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 2.0;
      }
    });

    if (this.scrubberStatusLedMat) {
      if (this.scrubberBatterySeconds <= 0) {
        this.scrubberStatusLedMat.emissive.setHex(0xef4444);
        this.scrubberStatusLedMat.emissiveIntensity = 1.6;
      } else if (this.scrubberActive) {
        this.scrubberStatusLedMat.emissive.setHex(0x22c55e);
        this.scrubberStatusLedMat.emissiveIntensity = 2.8;
      } else {
        this.scrubberStatusLedMat.emissive.setHex(0x38bdf8);
        this.scrubberStatusLedMat.emissiveIntensity = 0.7;
      }
    }
  }

  /**
   * Animation update loop for Sector 5 interior (fluorescent flicker, radioactive pulse, door aura, scrubber battery).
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
      // Smooth ballast drift around the lamp's perfect base brightness (no strobing, never dark)
      const m = smoothFlicker(time, 3.7, { amplitude: 0.14, speed: 0.8, dipDepth: 0.3 });
      this.flickerLight.intensity = 0.20 * INTERIOR_LIGHT.lampBoost * m;
      if (this.flickerFixtureTube) {
        this.flickerFixtureTube.material.emissiveIntensity = 0.75 * m;
      }
    }

    // 3. Radioactive coolant pulsing aura
    if (this.radBarrelLight) {
      this.radBarrelLight.intensity = 0.55 + 0.18 * Math.sin(time * 4.5);
    }

    // 4. Smooth downward mechanical sweep of the Sector 5 wall lever when triggered
    if (this.wallLeverPivot) {
      if (this.wallLeverPulled && this.wallLeverAnimProgress < 1.0) {
        this.wallLeverAnimProgress = Math.min(1.0, this.wallLeverAnimProgress + delta * 3.2);
      } else if (this.wallLeverPulled && this.wallLeverAnimProgress >= 1.0) {
        this.wallLeverEngagedAge += delta;
      }
      // Ease-out cubic sweep from +0.78 rad (UP & OUT +Z) down to +2.20 rad (DOWN & OUT +Z)
      const t = this.wallLeverAnimProgress;
      const eased = 1 - Math.pow(1 - t, 3);
      this.wallLeverPivot.rotation.x = THREE.MathUtils.lerp(0.78, 2.20, eased);
    }

    // 5. Safe-Room Scrubber 90s battery drain & overhead blast shutter animation
    if (this.scrubberActive && this.scrubberBatterySeconds > 0) {
      this.scrubberBatterySeconds = Math.max(0, this.scrubberBatterySeconds - delta);
      if (this.scrubberBatterySeconds <= 0) {
        this.scrubberActive = false;
      }
      this._syncScrubberVisuals();
    }
    if (this.scrubberBlastDoorMesh) {
      const targetProgress = this.scrubberActive ? 1.0 : 0.0;
      const step = delta * 3.5;
      if (this.scrubberDoorProgress < targetProgress) {
        this.scrubberDoorProgress = Math.min(targetProgress, this.scrubberDoorProgress + step);
      } else if (this.scrubberDoorProgress > targetProgress) {
        this.scrubberDoorProgress = Math.max(targetProgress, this.scrubberDoorProgress - step);
      }
      this.scrubberBlastDoorMesh.position.y = THREE.MathUtils.lerp(3.65, 1.17, this.scrubberDoorProgress);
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
