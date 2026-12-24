/**
 * NUCLEAR OPACITY - REACTOR CONTAINMENT COMPLEX INTERIOR (SECTOR 02)
 * Isolated twin-dome interior facility placed in the outer abyss (Origin: X: 550, Y: 30, Z: 400).
 * Exactly matches the exterior nuclear plant containment structure:
 * - South Dome (Reactor Unit 01): Soaring curved dome ceiling matching the exterior ground-to-peak height of 21.32m,
 *   housing the primary reactor pressure vessel pit with pulsing Cherenkov blue radiation glow,
 *   monitoring stations, and circumferential structural gantry.
 * - Central Transfer Airlock Hallway: Reinforced industrial corridor connecting the two domes with hydraulic blast doors,
 *   overhead pipe conduits, and high-security airlock interlocks.
 * - North Dome (Reactor Unit 02 & Spent Fuel Bay): Twin soaring curved dome ceiling reaching 21.32m,
 *   housing the illuminated Spent Fuel Cooling Pool, submerged fuel assemblies, overhead yellow polar crane,
 *   and perimeter inspection catwalks.
 * - Entrance Airlock Portal: Matches the exterior door on Dome 1's vestibule with luminous exit signage and prompt.
 */

import * as THREE from 'three';
import { INTERIOR_LIGHT } from './LightingConfig.js';
import { lightFlicker } from './LightFlicker.js';

export const REACTOR_VALVE_HOLD_SECONDS = 5.0;

export const REACTOR_STEAM_EMITTERS = [
  { id: 'steam_dome1_se', x: 555.8, y: 32.4, z: 422.8, radius: 8.5 },
  { id: 'steam_hall_mid', x: 552.3, y: 32.4, z: 400.0, radius: 7.5 },
  { id: 'steam_dome2_ne', x: 556.4, y: 32.4, z: 380.5, radius: 8.5 },
];

/**
 * Computes normalized (0..1) steam-hiss masking intensity for Act II Geiger masking
 * based on world distance to the nearest ruptured Reactor Containment steam vent.
 * @param {{ x: number, y?: number, z: number }} worldPos
 * @returns {number}
 */
export function computeReactorSteamHissIntensity(worldPos) {
  if (!worldPos) return 0;
  let maxIntensity = 0;
  for (const em of REACTOR_STEAM_EMITTERS) {
    const dy = (worldPos.y ?? 30.1) - (em.y - 1.5);
    const d = Math.hypot(worldPos.x - em.x, dy * 0.4, worldPos.z - em.z);
    if (d < em.radius) {
      const t = 1 - d / em.radius;
      const curved = t * t * (3 - 2 * t);
      if (curved > maxIntensity) maxIntensity = curved;
    }
  }
  return maxIntensity;
}

export class ReactorInterior {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<THREE.Object3D>} colliders - Shared array of collision meshes
   */
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;

    // Room root positioned in the abyss far from exterior map and Sector 5
    this.origin = new THREE.Vector3(550.0, 30.0, 400.0);
    this.group = new THREE.Group();
    this.group.name = 'ReactorContainmentInterior';
    this.group.position.copy(this.origin);

    // Architectural dimensions
    this.domeRadius = 9.8;       // Radius of each dome chamber (meters)
    this.domeHeight = 21.32;     // Peak interior height from floor (exact match to exterior 27.68 - 6.36 = 21.32m)
    this.cylinderWallH = 11.52;  // Vertical cylinder wall height (ceiling dome hemisphere spans 11.52m -> 21.32m)
    this.domeSeparation = 33.84; // Center-to-center distance along Z between Dome 1 (+16.92) and Dome 2 (-16.92)

    // Player spawn inside Dome 1 (just inside the entrance airlock on West wall, facing East into the chamber)
    this.interiorSpawn = new THREE.Vector3(550.0 - 8.2, 30.1, 400.0 + 16.92);
    this.interiorSpawnYaw = -Math.PI / 2; // Facing East (+X into Dome 1)

    // Exterior return position outside Dome 1 entrance vestibule
    this.exteriorReturnPos = new THREE.Vector3(43.5, 6.46, 8.11);
    this.exteriorReturnYaw = Math.PI / 2; // Facing West (-X), away from door towards path

    // Exterior door world coordinates (at Dome 1 entrance vestibule face)
    this.exteriorDoorPos = new THREE.Vector3(46.12, 7.6, 8.11);
    // Interior exit door world coordinates (at Dome 1 west airlock wall)
    this.interiorDoorPos = new THREE.Vector3(550.0 - 11.5, 31.2, 400.0 + 16.92);

    // Dynamic objects that animate
    this.cherenkovLight = null;
    this.spentFuelLight = null;
    this.alarmBeacon = null;
    this.animTime = 0;
    this.waterMesh = null;
    this.whiteGlowMats = [];

    // Double-Lock Pressure Relief Valves A & B + Steam Leak Emitters (Act II)
    this.valves = {
      A: {
        id: 'A',
        label: 'VALVE A (UNIT 01)',
        worldPos: new THREE.Vector3(555.6, 31.35, 411.12),
        progress: 0,
        held: false,
        locked: false,
        wheelMesh: null,
        ledMat: null,
      },
      B: {
        id: 'B',
        label: 'VALVE B (UNIT 02)',
        worldPos: new THREE.Vector3(541.85, 31.35, 383.08),
        progress: 0,
        held: false,
        locked: false,
        wheelMesh: null,
        ledMat: null,
      },
    };
    this.steamPlumes = [];

    this._buildMaterials();
    this._buildExteriorDoor();
    this._buildDome1Chamber();
    this._buildConnectingHallway();
    this._buildDome2Chamber();
    this._buildEntranceAirlockVestibule();
    this._buildDoubleLockValves();
    this._buildSteamEmitters();

    // Dim survival-horror lighting inside the twin containment domes so flashlight beam dominates
    const reactorAmbient = new THREE.AmbientLight(INTERIOR_LIGHT.roomAmbientColor, INTERIOR_LIGHT.roomAmbient * INTERIOR_LIGHT.rooms.reactor.ambient);
    reactorAmbient.name = 'ReactorComplexAmbientLight';
    this.group.add(reactorAmbient);

    const reactorDir = new THREE.DirectionalLight(INTERIOR_LIGHT.roomDirColor, INTERIOR_LIGHT.roomDir * INTERIOR_LIGHT.rooms.reactor.ambient);
    reactorDir.position.set(4.0, this.domeHeight - 2, 0);
    reactorDir.target.position.set(0, 2.0, 0);
    this.group.add(reactorDir);
    this.group.add(reactorDir.target);

    // Ensure all meshes have hardware frustum culling and bounding volumes computed
    this.group.traverse((child) => {
      if (child.isMesh) {
        child.frustumCulled = true;
        if (child.geometry) {
          if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere();
          if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        }
      }
    });

    // Force matrix update
    this.group.updateMatrixWorld(true);

    // Hidden by default until player enters
    this.group.visible = false;
    this.scene.add(this.group);
  }

  _buildMaterials() {
    // 1. Reinforced containment concrete wall
    this.concreteWallMat = new THREE.MeshStandardMaterial({
      color: 0xe6e4dc,
      roughness: 0.85,
      metalness: 0.08,
      side: THREE.DoubleSide
    });

    // 2. Concrete floor
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xdedbd2,
      roughness: 0.75,
      metalness: 0.10,
    });

    // 3. Curved dome ceiling material (smooth containment shell with double side)
    this.domeCeilingMat = new THREE.MeshStandardMaterial({
      color: 0xd8d5cc,
      roughness: 0.88,
      metalness: 0.12,
      side: THREE.BackSide
    });

    // 4. Structural dark steel (trusses, columns, airlock doors)
    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x22262d,
      roughness: 0.45,
      metalness: 0.75,
    });

    // 5. Industrial warning hazard yellow
    this.hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd99a18,
      roughness: 0.60,
      metalness: 0.25,
    });

    // 6. Cherenkov radiation core emissive cyan
    this.cherenkovMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      toneMapped: false
    });

    // 7. Spent fuel glowing pool water
    this.poolWaterMat = new THREE.MeshStandardMaterial({
      color: 0x00838f,
      emissive: 0x004d40,
      emissiveIntensity: 0.8,
      roughness: 0.1,
      metalness: 0.8,
      transparent: true,
      opacity: 0.85
    });

    // 8. Overhead polar crane yellow
    this.craneYellowMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.55,
      metalness: 0.35
    });

    // 9. White glowing door exit marker
    this.whiteDoorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    this.whiteGlowMats.push(this.whiteDoorGlowMat);

    // 10. Green illuminated emergency exit sign
    this.greenExitMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.3
    });

    // 11. CRT monitor amber / green
    this.crtMat = new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      emissive: 0x10b981,
      emissiveIntensity: 1.2,
      roughness: 0.35
    });
  }

  /**
   * Builds the exterior door mesh positioned directly on Dome 1's entrance vestibule face,
   * fully embedded and connected into the concrete vestibule wall with zero air gap.
   */
  _buildExteriorDoor() {
    this.exteriorDoorGroup = new THREE.Group();
    this.exteriorDoorGroup.name = 'ReactorExteriorDoorAssembly';
    this.exteriorDoorGroup.position.set(46.20, 7.71, 8.11);

    // 1. Deep embedding structural door jamb casing (reaches 0.85m deep along +X into concrete wall)
    const jambGeo = new THREE.BoxGeometry(0.85, 2.7, 0.24);
    const leftJamb = new THREE.Mesh(jambGeo, this.steelMat);
    leftJamb.position.set(0.35, 0, 0.92);
    this.exteriorDoorGroup.add(leftJamb);

    const rightJamb = new THREE.Mesh(jambGeo, this.steelMat);
    rightJamb.position.set(0.35, 0, -0.92);
    this.exteriorDoorGroup.add(rightJamb);

    // 2. Heavy steel lintel header across top embedding into wall
    const lintelGeo = new THREE.BoxGeometry(0.85, 0.28, 2.08);
    const lintel = new THREE.Mesh(lintelGeo, this.steelMat);
    lintel.position.set(0.35, 1.42, 0);
    this.exteriorDoorGroup.add(lintel);

    // 3. Concrete ground threshold sill (flush with ground at Y = 6.36)
    const sillGeo = new THREE.BoxGeometry(0.85, 0.16, 2.08);
    const sill = new THREE.Mesh(sillGeo, this.steelMat);
    sill.position.set(0.35, -1.35, 0);
    this.exteriorDoorGroup.add(sill);

    // 4. Concrete architectural reveal trim bonding to the vestibule wall face
    const revealMat = this.concreteWallMat;
    const revealTop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.24, 2.3), revealMat);
    revealTop.position.set(0.40, 1.62, 0);
    this.exteriorDoorGroup.add(revealTop);

    const revealL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.9, 0.24), revealMat);
    revealL.position.set(0.40, 0.1, 1.10);
    this.exteriorDoorGroup.add(revealL);

    const revealR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.9, 0.24), revealMat);
    revealR.position.set(0.40, 0.1, -1.10);
    this.exteriorDoorGroup.add(revealR);

    // 5. Outer door frame
    const frameGeo = new THREE.BoxGeometry(0.20, 2.7, 1.8);
    const frameMesh = new THREE.Mesh(frameGeo, this.steelMat);
    frameMesh.position.set(0, 0, 0);
    this.exteriorDoorGroup.add(frameMesh);

    // 6. Door slab
    const slabGeo = new THREE.BoxGeometry(0.12, 2.5, 1.55);
    const slabMesh = new THREE.Mesh(slabGeo, this.steelMat);
    slabMesh.position.set(0.02, 0, 0);
    this.exteriorDoorGroup.add(slabMesh);

    // 7. Luminous perimeter seal (bright white glow so player spots the door immediately at night)
    const glowGeo = new THREE.BoxGeometry(0.04, 2.55, 1.6);
    const glowMesh = new THREE.Mesh(glowGeo, this.whiteDoorGlowMat);
    glowMesh.position.set(-0.06, 0, 0);
    this.exteriorDoorGroup.add(glowMesh);

    // 8. Yellow hazard warning stripe borders
    const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 1.5), this.hazardMat);
    stripeTop.position.set(-0.07, 1.15, 0);
    this.exteriorDoorGroup.add(stripeTop);

    const stripeBottom = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 1.5), this.hazardMat);
    stripeBottom.position.set(-0.07, -1.15, 0);
    this.exteriorDoorGroup.add(stripeBottom);

    // 9. Circular airtight wheel lock
    const wheelGeo = new THREE.TorusGeometry(0.24, 0.035, 12, 24);
    wheelGeo.rotateY(Math.PI / 2);
    const wheelMesh = new THREE.Mesh(wheelGeo, this.steelMat);
    wheelMesh.position.set(-0.10, 0.1, 0.3);
    this.exteriorDoorGroup.add(wheelMesh);

    // 10. Keycard status LED panel
    const ledGeo = new THREE.BoxGeometry(0.06, 0.22, 0.14);
    const ledMesh = new THREE.Mesh(ledGeo, this.greenExitMat);
    ledMesh.position.set(-0.10, 0.15, -0.55);
    this.exteriorDoorGroup.add(ledMesh);

    // 11. Subtle beacon lamp above exterior door
    const beaconGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.14, 16);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0x451a03,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5
    });
    const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    beaconMesh.position.set(-0.15, 1.5, 0);
    this.exteriorDoorGroup.add(beaconMesh);

    const doorLight = new THREE.PointLight(0xf59e0b, 0.95, 3.2, 1.8);
    doorLight.position.set(-0.30, 1.4, 0);
    this.exteriorDoorGroup.add(doorLight);

    this.scene.add(this.exteriorDoorGroup);
    this.colliders.push(frameMesh);
  }

  /**
   * Builds South Dome (Reactor Unit 01):
   * Massive cylindrical containment chamber with curved dome ceiling reaching height 21.32m.
   * Contains the primary reactor pressure vessel core pit, Cherenkov blue radiation glow,
   * perimeter columns, arched structural ribs, and control monitoring terminals.
   */
  _buildDome1Chamber() {
    const dome1Group = new THREE.Group();
    dome1Group.name = 'Dome1_ReactorUnit01';
    dome1Group.position.set(0, 0, 16.92);

    const R = this.domeRadius;
    const H_cyl = this.cylinderWallH;

    // 1. Reinforced floor
    const floorGeo = new THREE.CylinderGeometry(R + 0.5, R + 0.5, 1.0, 36);
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.position.set(0, -0.5, 0);
    floorMesh.receiveShadow = true;
    dome1Group.add(floorMesh);
    this.colliders.push(floorMesh);

    // Yellow hazard perimeter ring on floor
    const hazardRingGeo = new THREE.RingGeometry(R - 0.7, R - 0.2, 36);
    hazardRingGeo.rotateX(-Math.PI / 2);
    const hazardRing = new THREE.Mesh(hazardRingGeo, this.hazardMat);
    hazardRing.position.set(0, 0.01, 0);
    dome1Group.add(hazardRing);

    // 2. Vertical cylinder containment wall with architectural doorways:
    // - West Doorway: opens to entrance/exit vestibule (height 3.6m)
    // - North Doorway: opens to central connecting transfer hallway to Dome 2 (height 6.2m)

    // Segment A (wall between North opening and West opening: from PI + 0.32 to 1.5*PI - 0.22)
    const spanA_start = Math.PI + 0.32;
    const spanA_len = (1.5 * Math.PI - 0.22) - spanA_start;
    const cylWallA = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, H_cyl, 20, 1, true, spanA_start, spanA_len),
      this.concreteWallMat
    );
    cylWallA.position.set(0, H_cyl / 2, 0);
    dome1Group.add(cylWallA);

    // Segment B (wall between West opening and North opening: from 1.5*PI + 0.22 around to 3*PI - 0.32)
    const spanB_start = 1.5 * Math.PI + 0.22;
    const spanB_len = (3 * Math.PI - 0.32) - spanB_start;
    const cylWallB = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, H_cyl, 32, 1, true, spanB_start, spanB_len),
      this.concreteWallMat
    );
    cylWallB.position.set(0, H_cyl / 2, 0);
    dome1Group.add(cylWallB);

    // Upper lintel wall above West doorway (from y = 3.6 to y = 11.52, height 7.92)
    const westLintelH = H_cyl - 3.6;
    const westLintel = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, westLintelH, 12, 1, true, 1.5 * Math.PI - 0.22, 0.44),
      this.concreteWallMat
    );
    westLintel.position.set(0, 3.6 + westLintelH / 2, 0);
    dome1Group.add(westLintel);

    // Upper lintel wall above North hallway doorway (from y = 6.2 to y = 11.52, height 5.32)
    const northLintelH = H_cyl - 6.2;
    const northLintel = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, northLintelH, 14, 1, true, Math.PI - 0.32, 0.64),
      this.concreteWallMat
    );
    northLintel.position.set(0, 6.2 + northLintelH / 2, 0);
    dome1Group.add(northLintel);

    // Architectural doorway casing trims around West exit entrance and North hallway
    const westArchFrame = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 3.4), this.steelMat);
    westArchFrame.position.set(-R + 0.05, 3.6, 0);
    dome1Group.add(westArchFrame);

    const westHazardStripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 3.2), this.hazardMat);
    westHazardStripe.position.set(-R + 0.05, 3.48, 0);
    dome1Group.add(westHazardStripe);

    const northArchFrame = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.3, 0.35), this.steelMat);
    northArchFrame.position.set(0, 6.2, -R + 0.05);
    dome1Group.add(northArchFrame);

    const northHazardStripe = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 0.36), this.hazardMat);
    northHazardStripe.position.set(0, 6.08, -R + 0.05);
    dome1Group.add(northHazardStripe);

    // 3. CURVED DOME CEILING (exact match to exterior ground-to-peak height of 21.32m):
    // Hemisphere starts at y = H_cyl (11.52m) and curves upward to peak at 21.32m (11.52 + 9.80 = 21.32m!)
    const domeGeo = new THREE.SphereGeometry(R, 36, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeMesh = new THREE.Mesh(domeGeo, this.domeCeilingMat);
    domeMesh.position.set(0, H_cyl, 0);
    dome1Group.add(domeMesh);

    // 4. Arched structural steel meridian ribs meeting at the dome apex cupola
    const numRibs = 8;
    for (let i = 0; i < numRibs; i++) {
      const angle = (i * Math.PI) / numRibs;
      // Arched rib spanning the inner curved dome ceiling
      const archCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(Math.cos(angle) * (R - 0.05), H_cyl, Math.sin(angle) * (R - 0.05)),
        new THREE.Vector3(0, this.domeHeight + 0.8, 0),
        new THREE.Vector3(-Math.cos(angle) * (R - 0.05), H_cyl, -Math.sin(angle) * (R - 0.05))
      );
      const archPoints = archCurve.getPoints(24);
      const archGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPoints), 24, 0.14, 8, false);
      const archMesh = new THREE.Mesh(archGeo, this.steelMat);
      dome1Group.add(archMesh);
    }

    // Apex tension ring at the peak of the curved dome ceiling (at y = 21.0m)
    const apexRingGeo = new THREE.TorusGeometry(1.2, 0.12, 12, 24);
    apexRingGeo.rotateX(Math.PI / 2);
    const apexRing = new THREE.Mesh(apexRingGeo, this.steelMat);
    apexRing.position.set(0, this.domeHeight - 0.35, 0);
    dome1Group.add(apexRing);

    // Circumferential gantry ring rail at the base of the dome curve (y = 11.5m)
    const baseCurveRing = new THREE.TorusGeometry(R - 0.25, 0.12, 8, 36);
    baseCurveRing.rotateX(Math.PI / 2);
    const baseRingMesh = new THREE.Mesh(baseCurveRing, this.steelMat);
    baseRingMesh.position.set(0, H_cyl, 0);
    dome1Group.add(baseRingMesh);

    // 5. Vertical heavy steel containment columns around the perimeter (12 columns)
    for (let i = 0; i < 12; i++) {
      const colAngle = (i * Math.PI * 2) / 12;
      // Skip column at doorway openings (West: angle near 1.5*PI, North: angle near PI)
      if (Math.abs(colAngle - Math.PI) < 0.45 || Math.abs(colAngle - (1.5 * Math.PI)) < 0.45) continue;

      const colGeo = new THREE.BoxGeometry(0.35, H_cyl, 0.45);
      const colMesh = new THREE.Mesh(colGeo, this.steelMat);
      colMesh.position.set(
        Math.cos(colAngle) * (R - 0.25),
        H_cyl / 2,
        Math.sin(colAngle) * (R - 0.25)
      );
      colMesh.rotation.y = -colAngle;
      dome1Group.add(colMesh);
    }

    // 6. High-bay industrial sodium vapor floodlights suspended from the dome ceiling
    const lamp1 = this._createHighBayLamp();
    lamp1.position.set(3.5, 14.5, 3.5);
    dome1Group.add(lamp1);

    const lamp2 = this._createHighBayLamp();
    lamp2.position.set(-3.5, 14.5, -3.5);
    dome1Group.add(lamp2);

    // 7. CENTERPIECE: PRIMARY REACTOR PRESSURE VESSEL PIT (Biological Shield)
    const pitGroup = new THREE.Group();
    pitGroup.name = 'ReactorCorePressureVesselPit';

    // Outer concrete biological shield ring (diameter 5.6m, height 1.25m)
    const shieldGeo = new THREE.CylinderGeometry(2.8, 2.9, 1.25, 28);
    const shieldMesh = new THREE.Mesh(shieldGeo, this.concreteWallMat);
    shieldMesh.position.set(0, 0.625, 0);
    pitGroup.add(shieldMesh);
    this.colliders.push(shieldMesh);

    // Steel top coping flange with hazard warning striping
    const copingGeo = new THREE.TorusGeometry(2.85, 0.08, 12, 28);
    copingGeo.rotateX(Math.PI / 2);
    const copingMesh = new THREE.Mesh(copingGeo, this.hazardMat);
    copingMesh.position.set(0, 1.25, 0);
    pitGroup.add(copingMesh);

    // Inner core well (depth 1.8m below floor, diameter 4.4m)
    const wellFloorGeo = new THREE.CylinderGeometry(2.2, 2.2, 0.2, 24);
    const wellFloor = new THREE.Mesh(wellFloorGeo, this.steelMat);
    wellFloor.position.set(0, 0.15, 0);
    pitGroup.add(wellFloor);

    // Cherenkov Blue glowing reactor core fuel matrix!
    const coreMatGeo = new THREE.CylinderGeometry(1.6, 1.6, 0.35, 20);
    const coreMesh = new THREE.Mesh(coreMatGeo, this.cherenkovMat);
    coreMesh.position.set(0, 0.45, 0);
    pitGroup.add(coreMesh);

    // Control rod cluster drive head assembly (hexagonal lattice grid)
    for (let rx = -2; rx <= 2; rx++) {
      for (let rz = -2; rz <= 2; rz++) {
        if (Math.hypot(rx, rz) <= 2.2) {
          const rodGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 8);
          const rodMesh = new THREE.Mesh(rodGeo, this.steelMat);
          rodMesh.position.set(rx * 0.55, 1.35, rz * 0.55);
          pitGroup.add(rodMesh);

          // Glowing tip indicator
          const tipGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8);
          const tipMesh = new THREE.Mesh(tipGeo, this.cherenkovMat);
          tipMesh.position.set(rx * 0.55, 2.25, rz * 0.55);
          pitGroup.add(tipMesh);
        }
      }
    }

    // Cherenkov Radiation Point Light (pulsating deep vibrant cyan)
    this.cherenkovLight = new THREE.PointLight(0x00e5ff, 3.2, 18.0);
    this.cherenkovLight.position.set(0, 1.5, 0);
    pitGroup.add(this.cherenkovLight);

    // Circular protective handrail around the biological shield
    this._buildCircularHandrail(pitGroup, 3.4, 1.1);

    dome1Group.add(pitGroup);

    // 8. Industrial monitoring consoles and terminal banks along the East wall
    const consoleGroup = this._buildReactorControlConsole();
    consoleGroup.position.set(R - 1.8, 0, 0);
    consoleGroup.rotation.y = -Math.PI / 2;
    dome1Group.add(consoleGroup);

    // 9. High-pressure steam coolant pipes and valves along the perimeter
    this._buildCoolantPipes(dome1Group, R);

    this.group.add(dome1Group);
  }

  /**
   * Builds the central connecting transfer hallway bridging Dome 1 and Dome 2.
   * Matches the exterior connecting structure between Z: 8.11 and Z: -25.73.
   */
  _buildConnectingHallway() {
    const hallGroup = new THREE.Group();
    hallGroup.name = 'ConnectingTransferHallway';
    hallGroup.position.set(0, 0, 0);

    const hallLength = 14.5; // Spans from Dome 1 wall (+7.25) to Dome 2 wall (-7.25)
    const hallWidth = 5.4;
    const hallHeight = 6.2;

    // Floor
    const floorGeo = new THREE.BoxGeometry(hallWidth, 0.8, hallLength);
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.position.set(0, -0.4, 0);
    floorMesh.receiveShadow = true;
    hallGroup.add(floorMesh);
    this.colliders.push(floorMesh);

    // Hazard stripes along walkway center
    const stripeL = new THREE.Mesh(new THREE.PlaneGeometry(0.25, hallLength), this.hazardMat);
    stripeL.rotation.x = -Math.PI / 2;
    stripeL.position.set(-1.8, 0.01, 0);
    hallGroup.add(stripeL);

    const stripeR = new THREE.Mesh(new THREE.PlaneGeometry(0.25, hallLength), this.hazardMat);
    stripeR.rotation.x = -Math.PI / 2;
    stripeR.position.set(1.8, 0.01, 0);
    hallGroup.add(stripeR);

    // Flat roof with heavy steel ceiling beams
    const roofGeo = new THREE.BoxGeometry(hallWidth, 0.6, hallLength);
    const roofMesh = new THREE.Mesh(roofGeo, this.steelMat);
    roofMesh.position.set(0, hallHeight + 0.3, 0);
    hallGroup.add(roofMesh);

    // East and West concrete sidewalls
    const wallGeo = new THREE.BoxGeometry(0.6, hallHeight, hallLength);

    const eastWall = new THREE.Mesh(wallGeo, this.concreteWallMat);
    eastWall.position.set(hallWidth / 2 + 0.3, hallHeight / 2, 0);
    hallGroup.add(eastWall);
    this.colliders.push(eastWall);

    const westWall = new THREE.Mesh(wallGeo, this.concreteWallMat);
    westWall.position.set(-(hallWidth / 2 + 0.3), hallHeight / 2, 0);
    hallGroup.add(westWall);
    this.colliders.push(westWall);

    // Heavy reinforced blast door archways at each end of the hall
    this._buildBlastDoorArchway(hallGroup, hallLength / 2 - 0.3, 'UNIT 01 // CONTAINMENT AIRLOCK');
    this._buildBlastDoorArchway(hallGroup, -(hallLength / 2 - 0.3), 'UNIT 02 // FUEL POOL AIRLOCK');

    // Fluorescent lighting fixtures along hallway ceiling
    for (let z = -4.5; z <= 4.5; z += 4.5) {
      const fixtureGeo = new THREE.BoxGeometry(0.4, 0.15, 2.2);
      const fixtureMesh = new THREE.Mesh(fixtureGeo, this.steelMat);
      fixtureMesh.position.set(0, hallHeight - 0.1, z);
      hallGroup.add(fixtureMesh);

      const tubeGeo = new THREE.BoxGeometry(0.18, 0.06, 1.9);
      const tubeMesh = new THREE.Mesh(tubeGeo, this.whiteDoorGlowMat);
      tubeMesh.position.set(0, hallHeight - 0.2, z);
      hallGroup.add(tubeMesh);

      const hallLight = new THREE.PointLight(0xfef08a, 0.9, 7.5);
      hallLight.position.set(0, hallHeight - 0.6, z);
      lightFlicker.register(hallLight);
      hallGroup.add(hallLight);
    }

    // Wall-mounted yellow overhead hoist crane rail along ceiling
    const craneRailGeo = new THREE.BoxGeometry(0.2, 0.35, hallLength);
    const craneRail = new THREE.Mesh(craneRailGeo, this.hazardMat);
    craneRail.position.set(0, hallHeight - 0.45, 0);
    hallGroup.add(craneRail);

    // Pipe conduit run along East wall
    for (let py = 1.6; py <= 3.8; py += 0.8) {
      const pipeGeo = new THREE.CylinderGeometry(0.12, 0.12, hallLength, 12);
      pipeGeo.rotateX(Math.PI / 2);
      const pipeMesh = new THREE.Mesh(pipeGeo, this.steelMat);
      pipeMesh.position.set(hallWidth / 2 - 0.15, py, 0);
      hallGroup.add(pipeMesh);
    }

    this.group.add(hallGroup);
  }

  /**
   * Builds North Dome (Reactor Unit 02 & Spent Fuel Bay):
   * Twin soaring curved dome ceiling reaching height 21.32m.
   * Houses the deep illuminated Spent Fuel Cooling Pool with submerged fuel assemblies,
   * perimeter inspection catwalks, and overhead yellow polar crane.
   */
  _buildDome2Chamber() {
    const dome2Group = new THREE.Group();
    dome2Group.name = 'Dome2_ReactorUnit02';
    dome2Group.position.set(0, 0, -16.92);

    const R = this.domeRadius;
    const H_cyl = this.cylinderWallH;

    // 1. Reinforced floor
    const floorGeo = new THREE.CylinderGeometry(R + 0.5, R + 0.5, 1.0, 36);
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.position.set(0, -0.5, 0);
    floorMesh.receiveShadow = true;
    dome2Group.add(floorMesh);
    this.colliders.push(floorMesh);

    // Yellow hazard perimeter ring on floor
    const hazardRingGeo = new THREE.RingGeometry(R - 0.7, R - 0.2, 36);
    hazardRingGeo.rotateX(-Math.PI / 2);
    const hazardRing = new THREE.Mesh(hazardRingGeo, this.hazardMat);
    hazardRing.position.set(0, 0.01, 0);
    dome2Group.add(hazardRing);

    // 2. Vertical cylinder containment wall with architectural opening for central hallway:
    // South Doorway: leads to central connecting transfer hallway (width 5.4m -> theta span [-0.32, +0.32], height 6.2m)

    // Main cylinder wall segment (spans from theta = 0.32 around to 2*PI - 0.32)
    const dome2WallLen = 2 * Math.PI - 0.64;
    const cylWall2 = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, H_cyl, 36, 1, true, 0.32, dome2WallLen),
      this.concreteWallMat
    );
    cylWall2.position.set(0, H_cyl / 2, 0);
    dome2Group.add(cylWall2);

    // Upper lintel wall above South hallway doorway (from y = 6.2 to y = 11.52, height 5.32)
    const southLintelH = H_cyl - 6.2;
    const southLintel = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, southLintelH, 14, 1, true, 2 * Math.PI - 0.32, 0.64),
      this.concreteWallMat
    );
    southLintel.position.set(0, 6.2 + southLintelH / 2, 0);
    dome2Group.add(southLintel);

    // Architectural doorway casing trim around South hallway entrance
    const southArchFrame = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.3, 0.35), this.steelMat);
    southArchFrame.position.set(0, 6.2, R - 0.05);
    dome2Group.add(southArchFrame);

    const southHazardStripe = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 0.36), this.hazardMat);
    southHazardStripe.position.set(0, 6.08, R - 0.05);
    dome2Group.add(southHazardStripe);

    // 3. CURVED DOME CEILING (exact match to exterior ground-to-peak height of 21.32m):
    const domeGeo = new THREE.SphereGeometry(R, 36, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeMesh = new THREE.Mesh(domeGeo, this.domeCeilingMat);
    domeMesh.position.set(0, H_cyl, 0);
    dome2Group.add(domeMesh);

    // 4. Arched structural steel ribs meeting at the apex
    const numRibs = 8;
    for (let i = 0; i < numRibs; i++) {
      const angle = (i * Math.PI) / numRibs;
      const archCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(Math.cos(angle) * (R - 0.05), H_cyl, Math.sin(angle) * (R - 0.05)),
        new THREE.Vector3(0, this.domeHeight + 0.8, 0),
        new THREE.Vector3(-Math.cos(angle) * (R - 0.05), H_cyl, -Math.sin(angle) * (R - 0.05))
      );
      const archPoints = archCurve.getPoints(24);
      const archGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPoints), 24, 0.14, 8, false);
      const archMesh = new THREE.Mesh(archGeo, this.steelMat);
      dome2Group.add(archMesh);
    }

    // Apex tension ring
    const apexRingGeo = new THREE.TorusGeometry(1.2, 0.12, 12, 24);
    apexRingGeo.rotateX(Math.PI / 2);
    const apexRing = new THREE.Mesh(apexRingGeo, this.steelMat);
    apexRing.position.set(0, this.domeHeight - 0.35, 0);
    dome2Group.add(apexRing);

    // 5. OVERHEAD POLAR CRANE: Heavy industrial yellow crane spanning across the dome
    const craneGroup = new THREE.Group();
    craneGroup.name = 'OverheadPolarGantryCrane';
    craneGroup.position.set(0, H_cyl + 1.2, 0);

    // Main bridge girders (twin I-beams spanning across the dome diameter)
    const beamGeo = new THREE.BoxGeometry(0.35, 0.7, (R - 0.5) * 2);
    const beam1 = new THREE.Mesh(beamGeo, this.craneYellowMat);
    beam1.position.set(0.6, 0, 0);
    craneGroup.add(beam1);

    const beam2 = new THREE.Mesh(beamGeo, this.craneYellowMat);
    beam2.position.set(-0.6, 0, 0);
    craneGroup.add(beam2);

    // Central trolley hoist
    const trolleyGeo = new THREE.BoxGeometry(1.6, 0.6, 1.4);
    const trolley = new THREE.Mesh(trolleyGeo, this.steelMat);
    trolley.position.set(0, 0.45, 0);
    craneGroup.add(trolley);

    dome2Group.add(craneGroup);

    // 6. CENTERPIECE: SPENT FUEL STORAGE POOL
    const poolGroup = new THREE.Group();
    poolGroup.name = 'SpentFuelCoolingPool';

    const poolW = 5.2; // Along X
    const poolL = 8.2; // Along Z
    const poolWallH = 0.95;

    // Concrete perimeter coaming wall around the pool
    const curbNorth = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.8, poolWallH, 0.4), this.concreteWallMat);
    curbNorth.position.set(0, poolWallH / 2, -(poolL / 2 + 0.2));
    poolGroup.add(curbNorth);
    this.colliders.push(curbNorth);

    const curbSouth = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.8, poolWallH, 0.4), this.concreteWallMat);
    curbSouth.position.set(0, poolWallH / 2, poolL / 2 + 0.2);
    poolGroup.add(curbSouth);
    this.colliders.push(curbSouth);

    const curbWest = new THREE.Mesh(new THREE.BoxGeometry(0.4, poolWallH, poolL), this.concreteWallMat);
    curbWest.position.set(-(poolW / 2 + 0.2), poolWallH / 2, 0);
    poolGroup.add(curbWest);
    this.colliders.push(curbWest);

    const curbEast = new THREE.Mesh(new THREE.BoxGeometry(0.4, poolWallH, poolL), this.concreteWallMat);
    curbEast.position.set(poolW / 2 + 0.2, poolWallH / 2, 0);
    poolGroup.add(curbEast);
    this.colliders.push(curbEast);

    // Shimmering illuminated water surface
    const waterGeo = new THREE.PlaneGeometry(poolW, poolL);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMesh = new THREE.Mesh(waterGeo, this.poolWaterMat);
    this.waterMesh.position.set(0, poolWallH - 0.15, 0);
    poolGroup.add(this.waterMesh);

    // Submerged fuel assembly storage racks
    for (let fx = -1.8; fx <= 1.8; fx += 0.9) {
      for (let fz = -3.0; fz <= 3.0; fz += 1.0) {
        const rackGeo = new THREE.BoxGeometry(0.65, 0.45, 0.65);
        const rackMesh = new THREE.Mesh(rackGeo, this.steelMat);
        rackMesh.position.set(fx, 0.1, fz);
        poolGroup.add(rackMesh);

        // Glowing Cherenkov fuel assembly top
        const fuelTipGeo = new THREE.BoxGeometry(0.35, 0.1, 0.35);
        const fuelTip = new THREE.Mesh(fuelTipGeo, this.cherenkovMat);
        fuelTip.position.set(fx, 0.35, fz);
        poolGroup.add(fuelTip);
      }
    }

    // Underwater Cherenkov light
    this.spentFuelLight = new THREE.PointLight(0x06b6d4, 2.8, 16.0);
    this.spentFuelLight.position.set(0, 0.6, 0);
    poolGroup.add(this.spentFuelLight);

    // Safety yellow perimeter handrail around pool
    this._buildRectHandrail(poolGroup, poolW + 1.2, poolL + 1.2, 1.05);

    // Inspection walkway bridge spanning across the center of the pool
    const bridgeGeo = new THREE.BoxGeometry(poolW + 1.2, 0.15, 1.1);
    const bridgeMesh = new THREE.Mesh(bridgeGeo, this.steelMat);
    bridgeMesh.position.set(0, poolWallH + 0.05, 0);
    poolGroup.add(bridgeMesh);
    this.colliders.push(bridgeMesh);

    dome2Group.add(poolGroup);

    // High-bay lamps in Dome 2
    const lamp1 = this._createHighBayLamp();
    lamp1.position.set(3.5, 14.5, 3.5);
    dome2Group.add(lamp1);

    const lamp2 = this._createHighBayLamp();
    lamp2.position.set(-3.5, 14.5, -3.5);
    dome2Group.add(lamp2);

    this.group.add(dome2Group);
  }

  /**
   * Builds the entrance/exit airlock vestibule on Dome 1's West perimeter,
   * housing the glowing interior exit door that teleports the player back outside.
   */
  _buildEntranceAirlockVestibule() {
    const vestGroup = new THREE.Group();
    vestGroup.name = 'EntranceAirlockVestibule';
    vestGroup.position.set(-this.domeRadius, 0, 16.92);

    const vestW = 3.2;   // Spans along Z: [-1.6, 1.6]
    const vestD = 2.4;   // Spans along X: [0, -2.4]
    const vestH = 3.6;

    // Floor
    const floorGeo = new THREE.BoxGeometry(vestD, 0.8, vestW);
    const floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    floorMesh.position.set(-vestD / 2, -0.4, 0);
    vestGroup.add(floorMesh);
    this.colliders.push(floorMesh);

    // Ceiling
    const ceilGeo = new THREE.BoxGeometry(vestD, 0.5, vestW);
    const ceilMesh = new THREE.Mesh(ceilGeo, this.steelMat);
    ceilMesh.position.set(-vestD / 2, vestH + 0.25, 0);
    vestGroup.add(ceilMesh);

    // North & South walls
    const sideWallGeo = new THREE.BoxGeometry(vestD, vestH, 0.4);

    const northWall = new THREE.Mesh(sideWallGeo, this.concreteWallMat);
    northWall.position.set(-vestD / 2, vestH / 2, vestW / 2 - 0.2);
    vestGroup.add(northWall);
    this.colliders.push(northWall);

    const southWall = new THREE.Mesh(sideWallGeo, this.concreteWallMat);
    southWall.position.set(-vestD / 2, vestH / 2, -(vestW / 2 - 0.2));
    vestGroup.add(southWall);
    this.colliders.push(southWall);

    // West Wall with Exit Door (doorway back outside)
    const doorFrameGeo = new THREE.BoxGeometry(0.3, 2.7, 1.8);
    const doorFrame = new THREE.Mesh(doorFrameGeo, this.steelMat);
    doorFrame.position.set(-vestD + 0.15, 1.35, 0);
    vestGroup.add(doorFrame);
    this.colliders.push(doorFrame);

    // White glowing door slab (visible in the dark)
    const doorSlabGeo = new THREE.BoxGeometry(0.1, 2.45, 1.5);
    const doorSlab = new THREE.Mesh(doorSlabGeo, this.whiteDoorGlowMat);
    doorSlab.position.set(-vestD + 0.2, 1.35, 0);
    doorSlab.name = 'ReactorInteriorExitDoorMesh';
    vestGroup.add(doorSlab);

    // Illuminated GREEN EMERGENCY EXIT SIGN above the door
    const exitSignGeo = new THREE.BoxGeometry(0.12, 0.35, 0.95);
    const exitSign = new THREE.Mesh(exitSignGeo, this.greenExitMat);
    exitSign.position.set(-vestD + 0.25, 2.9, 0);
    vestGroup.add(exitSign);

    const exitLight = new THREE.PointLight(0x22c55e, 0.55, 4.0, 2.0);
    exitLight.position.set(-vestD + 0.6, 2.8, 0);
    vestGroup.add(exitLight);

    // Yellow hazard warning frame
    const hazTop = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.15, 1.6), this.hazardMat);
    hazTop.position.set(-vestD + 0.22, 2.65, 0);
    vestGroup.add(hazTop);

    this.group.add(vestGroup);
  }

  _createHighBayLamp() {
    const lampGroup = new THREE.Group();
    const bellGeo = new THREE.ConeGeometry(0.55, 0.45, 16, 1, true);
    bellGeo.rotateX(Math.PI);
    const bell = new THREE.Mesh(bellGeo, this.steelMat);
    lampGroup.add(bell);

    const bulbGeo = new THREE.SphereGeometry(0.18, 12, 12);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4bd, toneMapped: false });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(0, -0.1, 0);
    lampGroup.add(bulb);

    const light = new THREE.PointLight(0xffcf99, 0.32 * INTERIOR_LIGHT.lampBoost, 13.0, 2.0);
    light.position.set(0, -0.4, 0);
    lampGroup.add(light);
    lightFlicker.register(light);

    return lampGroup;
  }

  _buildCircularHandrail(parentGroup, radius, height) {
    const railGroup = new THREE.Group();
    const topBarGeo = new THREE.TorusGeometry(radius, 0.035, 8, 32);
    topBarGeo.rotateX(Math.PI / 2);
    const topBar = new THREE.Mesh(topBarGeo, this.hazardMat);
    topBar.position.set(0, height, 0);
    railGroup.add(topBar);

    const midBar = new THREE.Mesh(topBarGeo, this.hazardMat);
    midBar.position.set(0, height * 0.55, 0);
    railGroup.add(midBar);

    const segCount = 12;
    const chordLen = 2 * radius * Math.sin(Math.PI / segCount) + 0.08;
    for (let i = 0; i < segCount; i++) {
      const a = (i * Math.PI * 2) / segCount;
      const postGeo = new THREE.CylinderGeometry(0.035, 0.035, height, 8);
      const post = new THREE.Mesh(postGeo, this.hazardMat);
      post.position.set(Math.cos(a) * radius, height / 2, Math.sin(a) * radius);
      railGroup.add(post);

      const midA = a + Math.PI / segCount;
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.16, height + 0.25, chordLen), this.hazardMat);
      barrier.position.set(Math.cos(midA) * radius, (height + 0.15) / 2, Math.sin(midA) * radius);
      barrier.rotation.y = -midA;
      barrier.visible = false;
      barrier.userData.isRailingBarrier = true;
      railGroup.add(barrier);
      this.colliders.push(barrier);
    }
    parentGroup.add(railGroup);
  }

  _buildRectHandrail(parentGroup, width, length, height) {
    const railGroup = new THREE.Group();
    const halfW = width / 2;
    const halfL = length / 2;

    const barGeoZ = new THREE.BoxGeometry(0.05, 0.05, length);
    const barGeoX = new THREE.BoxGeometry(width, 0.05, 0.05);

    // Top rails
    const topN = new THREE.Mesh(barGeoX, this.hazardMat);
    topN.position.set(0, height, -halfL);
    railGroup.add(topN);

    const topS = new THREE.Mesh(barGeoX, this.hazardMat);
    topS.position.set(0, height, halfL);
    railGroup.add(topS);

    const topW = new THREE.Mesh(barGeoZ, this.hazardMat);
    topW.position.set(-halfW, height, 0);
    railGroup.add(topW);

    const topE = new THREE.Mesh(barGeoZ, this.hazardMat);
    topE.position.set(halfW, height, 0);
    railGroup.add(topE);

    // Solid invisible barrier hitboxes (West/East sides split around center Z=[-0.65..+0.65] inspection bridge)
    for (const sz of [-halfL, halfL]) {
      const barrierNS = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, height + 0.25, 0.18), this.hazardMat);
      barrierNS.position.set(0, (height + 0.15) / 2, sz);
      barrierNS.visible = false;
      barrierNS.userData.isRailingBarrier = true;
      railGroup.add(barrierNS);
      this.colliders.push(barrierNS);
    }
    const wingLen = Math.max(0.2, halfL - 0.65);
    const wingCenterOffset = 0.65 + wingLen / 2;
    for (const sx of [-halfW, halfW]) {
      for (const zDir of [-1, 1]) {
        const barrierWE = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 0.25, wingLen), this.hazardMat);
        barrierWE.position.set(sx, (height + 0.15) / 2, zDir * wingCenterOffset);
        barrierWE.visible = false;
        barrierWE.userData.isRailingBarrier = true;
        railGroup.add(barrierWE);
        this.colliders.push(barrierWE);
      }
    }

    // Posts at corners and midpoints
    const postGeo = new THREE.CylinderGeometry(0.04, 0.04, height, 8);
    const postCoords = [
      [-halfW, -halfL], [halfW, -halfL], [-halfW, halfL], [halfW, halfL],
      [0, -halfL], [0, halfL], [-halfW, 0], [halfW, 0]
    ];
    postCoords.forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, this.hazardMat);
      post.position.set(px, height / 2, pz);
      railGroup.add(post);
    });

    parentGroup.add(railGroup);
  }

  _buildBlastDoorArchway(parentGroup, zPos, label) {
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0, zPos);

    // Heavy concrete arch header
    const headerGeo = new THREE.BoxGeometry(5.4, 1.2, 0.6);
    const header = new THREE.Mesh(headerGeo, this.steelMat);
    header.position.set(0, 5.6, 0);
    archGroup.add(header);

    // Hazard stripes across header
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.25, 0.65), this.hazardMat);
    stripe.position.set(0, 5.2, 0);
    archGroup.add(stripe);

    // Hydraulic airlock door slabs (partially open to allow passage)
    const doorL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.8, 1.2), this.steelMat);
    doorL.position.set(-2.2, 2.4, 0);
    archGroup.add(doorL);

    const doorR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.8, 1.2), this.steelMat);
    doorR.position.set(2.2, 2.4, 0);
    archGroup.add(doorR);

    // Status warning light
    const statusLight = new THREE.PointLight(0xf59e0b, 0.8, 5.0);
    statusLight.position.set(0, 5.0, 0);
    archGroup.add(statusLight);

    parentGroup.add(archGroup);
  }

  _buildReactorControlConsole() {
    const conGroup = new THREE.Group();
    // Desk
    const deskGeo = new THREE.BoxGeometry(3.6, 1.0, 1.2);
    const desk = new THREE.Mesh(deskGeo, this.steelMat);
    desk.position.set(0, 0.5, 0);
    conGroup.add(desk);
    this.colliders.push(desk);

    // Angled monitor rack
    const rackGeo = new THREE.BoxGeometry(3.4, 1.2, 0.4);
    const rack = new THREE.Mesh(rackGeo, this.steelMat);
    rack.position.set(0, 1.5, -0.3);
    rack.rotation.x = 0.15;
    conGroup.add(rack);

    // 4 Glowing CRT screens
    for (let i = 0; i < 4; i++) {
      const scrGeo = new THREE.BoxGeometry(0.65, 0.45, 0.05);
      const scr = new THREE.Mesh(scrGeo, this.crtMat);
      scr.position.set(-1.2 + i * 0.8, 1.5, -0.08);
      conGroup.add(scr);
    }
    return conGroup;
  }

  _buildCoolantPipes(parentGroup, radius) {
    const pipeGroup = new THREE.Group();
    // Twin heavy steam recirculation loops running around East perimeter
    const loopGeo1 = new THREE.TorusGeometry(radius - 0.4, 0.18, 12, 32, Math.PI * 0.6);
    loopGeo1.rotateX(Math.PI / 2);
    loopGeo1.rotateZ(-Math.PI * 0.3);
    const loop1 = new THREE.Mesh(loopGeo1, this.steelMat);
    loop1.position.set(0, 3.2, 0);
    pipeGroup.add(loop1);

    const loop2 = new THREE.Mesh(loopGeo1, this.steelMat);
    loop2.position.set(0, 4.2, 0);
    pipeGroup.add(loop2);

    parentGroup.add(pipeGroup);
  }

  _createValveSignMaterial(title, subtitle) {
    if (typeof document === 'undefined') {
      return new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 });
    }
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, 248, 88);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, 128, 42);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(subtitle, 128, 72);
    }
    const tex = new THREE.CanvasTexture(canvas);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42 });
  }

  /**
   * Builds Double-Lock Pressure Relief Valve Skids A & B anchored seamlessly into
   * Dome 1 (NE containment wall) and Dome 2 (West containment wall) for Act II venting.
   */
  _buildDoubleLockValves() {
    const valveRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.36,
      metalness: 0.38,
    });
    const pipeInsulMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.44,
      metalness: 0.66,
    });
    const vesselMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.72,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.30,
      metalness: 0.82,
    });
    const cabinetMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.50,
      metalness: 0.55,
    });

    // Positioned near the perimeter of each dome facing radially inward (+Z local) toward chamber center,
    // with manifold pipes (-Z local) penetrating straight back into the containment concrete wall (R = 9.8m).
    const configs = [
      { id: 'A', localX: 5.6, localZ: 11.12, yaw: -0.768, wallDist: 1.82, title: 'LOCK VALVE A', sub: 'HOLD [E] 5.0s' },
      { id: 'B', localX: -8.15, localZ: -16.92, yaw: Math.PI / 2, wallDist: 1.72, title: 'LOCK VALVE B', sub: 'HOLD [E] 5.0s' },
    ];

    configs.forEach((cfg) => {
      const valveGroup = new THREE.Group();
      valveGroup.name = `ReactorDoubleLockValve_${cfg.id}`;
      valveGroup.position.set(cfg.localX, 0, cfg.localZ);
      valveGroup.rotation.y = cfg.yaw;

      // 1. Heavy steel machinery skid plinth + yellow hazard perimeter trim + anchor bolts
      const skidPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.14, 1.18), this.steelMat);
      skidPlinth.position.set(0, 0.07, 0);
      skidPlinth.receiveShadow = true;
      valveGroup.add(skidPlinth);

      const skidTrim = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.05, 1.24), this.hazardMat);
      skidTrim.position.set(0, 0.025, 0);
      valveGroup.add(skidTrim);

      for (const [bx, bz] of [[-0.92, -0.48], [0.92, -0.48], [-0.92, 0.48], [0.92, 0.48]]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 6), brassMat);
        bolt.position.set(bx, 0.16, bz);
        valveGroup.add(bolt);
      }

      // Tight invisible collider around machinery skid so player walks cleanly up to front wheel
      const skidCollider = new THREE.Mesh(
        new THREE.BoxGeometry(1.95, 2.2, 1.05),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      skidCollider.position.set(0, 1.1, -0.05);
      valveGroup.add(skidCollider);
      this.colliders.push(skidCollider);

      // 2. Vertical Pressurized Surge / Accumulator Vessel (left side of skid)
      const tankX = -0.52;
      const tankZ = -0.10;
      const tankBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.95, 18), vesselMat);
      tankBody.position.set(tankX, 1.28, tankZ);
      valveGroup.add(tankBody);

      const tankTopCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        vesselMat
      );
      tankTopCap.position.set(tankX, 2.255, tankZ);
      valveGroup.add(tankTopCap);

      const tankBotCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
        vesselMat
      );
      tankBotCap.position.set(tankX, 0.305, tankZ);
      valveGroup.add(tankBotCap);

      for (const [lx, lz] of [[-0.22, -0.18], [0.22, -0.18], [-0.22, 0.18], [0.22, 0.18]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, 0.07), this.steelMat);
        leg.position.set(tankX + lx, 0.32, tankZ + lz);
        valveGroup.add(leg);
      }

      // Weld reinforcement bands & brass sight-level glass column on vessel front
      for (const by of [0.75, 1.80]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.328, 0.024, 8, 22), this.steelMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(tankX, by, tankZ);
        valveGroup.add(band);
      }
      const sightTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.85, 8),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.75, roughness: 0.15 })
      );
      sightTube.position.set(tankX, 1.28, tankZ + 0.34);
      valveGroup.add(sightTube);
      for (const sy of [0.85, 1.71]) {
        const fitting = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.10), brassMat);
        fitting.position.set(tankX, sy, tankZ + 0.31);
        valveGroup.add(fitting);
      }

      // Top safety relief stack rising from accumulator dome
      const reliefPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.95, 12), pipeInsulMat);
      reliefPipe.position.set(tankX, 2.92, tankZ);
      valveGroup.add(reliefPipe);

      const reliefCone = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.075, 0.16, 12), brassMat);
      reliefCone.position.set(tankX, 3.45, tankZ);
      valveGroup.add(reliefCone);

      // 3. Central Heavy Coolant Stanchion Riser, Wall Penetration Flanges & Crossover Manifold
      const mainX = 0.08;
      const wallZ = -cfg.wallDist;

      const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 3.75, 16), pipeInsulMat);
      stanchion.position.set(mainX, 2.0, -0.10);
      valveGroup.add(stanchion);

      const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.12, 16), this.steelMat);
      baseFlange.position.set(mainX, 0.20, -0.10);
      valveGroup.add(baseFlange);

      // Horizontal manifold bridge connecting accumulator -> main gate valve -> wall return
      const tankBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.62, 12), pipeInsulMat);
      tankBridge.rotation.z = Math.PI / 2;
      tankBridge.position.set((tankX + mainX) / 2, 1.85, -0.10);
      valveGroup.add(tankBridge);

      // Twin wall penetration headers (-Z directly into containment concrete wall) with bolted wall plates
      for (const py of [1.35, 3.35]) {
        const pipeLen = Math.abs(wallZ - (-0.10)) + 0.18;
        const wallPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, pipeLen, 14), pipeInsulMat);
        wallPipe.rotation.x = Math.PI / 2;
        wallPipe.position.set(mainX, py, -0.10 - pipeLen / 2 + 0.09);
        valveGroup.add(wallPipe);

        const wallCollar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.14), this.steelMat);
        wallCollar.position.set(mainX, py, wallZ + 0.18);
        valveGroup.add(wallCollar);

        const elbowFlange = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.028, 8, 16), this.steelMat);
        elbowFlange.position.set(mainX, py, -0.26);
        valveGroup.add(elbowFlange);
      }

      // Upper accumulator tie-in pipe to upper wall header
      const upperCross = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 10), pipeInsulMat);
      upperCross.rotation.z = Math.PI / 2;
      upperCross.position.set((tankX + mainX) / 2, 3.35, -0.10);
      valveGroup.add(upperCross);

      // 4. Cast-Iron Gate Valve Body, Bolted Gland Bonnet & 6-Spoke Crimson Handwheel (+Z front)
      const valveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.46, 16), this.steelMat);
      valveBody.position.set(mainX, 1.35, -0.02);
      valveGroup.add(valveBody);

      const bonnetFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.08, 16), brassMat);
      bonnetFlange.rotation.x = Math.PI / 2;
      bonnetFlange.position.set(mainX, 1.35, 0.18);
      valveGroup.add(bonnetFlange);

      const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.30, 12), pipeInsulMat);
      spindle.rotation.x = Math.PI / 2;
      spindle.position.set(mainX, 1.35, 0.32);
      valveGroup.add(spindle);

      const wheelGroup = new THREE.Group();
      wheelGroup.name = `ValveWheel_${cfg.id}`;
      wheelGroup.position.set(mainX, 1.35, 0.47);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.038, 12, 28), valveRedMat);
      wheelGroup.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.10, 14), brassMat);
      hub.rotation.x = Math.PI / 2;
      wheelGroup.add(hub);
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.60, 8), valveRedMat);
        spoke.rotation.z = (s * Math.PI) / 3;
        wheelGroup.add(spoke);
      }
      valveGroup.add(wheelGroup);

      // 5. Right-Side Control & Telemetry Cabinet with Dual Gauges, Armored Conduit & Indicator Stack
      const cabX = 0.66;
      const cabZ = -0.12;
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.15, 0.38), cabinetMat);
      cabinet.position.set(cabX, 1.05, cabZ);
      valveGroup.add(cabinet);

      for (const lx of [-0.20, 0.20]) {
        const cLeg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.30), this.steelMat);
        cLeg.position.set(cabX + lx, 0.32, cabZ);
        valveGroup.add(cLeg);
      }

      // Armored electrical conduit looping from cabinet top into valve bonnet & wall
      const conduitV = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8), pipeInsulMat);
      conduitV.position.set(cabX - 0.12, 1.95, cabZ);
      valveGroup.add(conduitV);
      const conduitH = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.48, 8), pipeInsulMat);
      conduitH.rotation.z = Math.PI / 2;
      conduitH.position.set(cabX - 0.34, 2.26, cabZ);
      valveGroup.add(conduitH);

      // Dual Analog Pressure Gauges on cabinet front face
      const gaugeFaceMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32 });
      for (let g = 0; g < 2; g++) {
        const gx = cabX - 0.12 + g * 0.24;
        const gy = 1.42;
        const gz = cabZ + 0.195;

        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 16), brassMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(gx, gy, gz);
        valveGroup.add(bezel);

        const face = new THREE.Mesh(new THREE.CircleGeometry(0.072, 16), gaugeFaceMat);
        face.position.set(gx, gy, gz + 0.024);
        valveGroup.add(face);

        const needle = new THREE.Mesh(
          new THREE.BoxGeometry(0.010, 0.056, 0.008),
          new THREE.MeshBasicMaterial({ color: 0xdc2626 })
        );
        needle.position.set(gx, gy, gz + 0.028);
        needle.rotation.z = g === 0 ? -0.65 : 0.48;
        valveGroup.add(needle);
      }

      // Status LED beacon atop telemetry cabinet
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x78350f,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.9,
        roughness: 0.25,
      });
      const ledCap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.13, 12), ledMat);
      ledCap.position.set(cabX + 0.14, 1.70, cabZ);
      valveGroup.add(ledCap);

      // High-contrast signage plate mounted squarely above gate valve
      const signMat = this._createValveSignMaterial(cfg.title, cfg.sub);
      const signBack = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.26, 0.04), this.steelMat);
      signBack.position.set(mainX, 2.22, 0.06);
      valveGroup.add(signBack);

      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.22), signMat);
      sign.position.set(mainX, 2.22, 0.085);
      valveGroup.add(sign);

      this.valves[cfg.id].wheelMesh = wheelGroup;
      this.valves[cfg.id].ledMat = ledMat;

      this.group.add(valveGroup);
    });
  }

  /**
   * Builds 3 ruptured high-pressure steam leak emitters on Reactor coolant conduits.
   * Each projects animated steam jet cones for Geiger-masking audio/atmosphere in Act II.
   */
  _buildSteamEmitters() {
    const steamMatBase = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const nozzleConfigs = [
      { ...REACTOR_STEAM_EMITTERS[0], dir: new THREE.Vector3(-0.7, -0.35, -0.6).normalize() },
      { ...REACTOR_STEAM_EMITTERS[1], dir: new THREE.Vector3(-0.9, -0.4, 0).normalize() },
      { ...REACTOR_STEAM_EMITTERS[2], dir: new THREE.Vector3(-0.75, -0.35, 0.55).normalize() },
    ];

    nozzleConfigs.forEach((nc, idx) => {
      const emGroup = new THREE.Group();
      emGroup.name = `ReactorSteamEmitter_${nc.id}`;
      emGroup.position.set(
        nc.x - this.origin.x,
        nc.y - this.origin.y,
        nc.z - this.origin.z
      );

      // Ruptured pipe flange collar
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12), this.steelMat);
      flange.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nc.dir);
      emGroup.add(flange);

      // 3 layered steam jet cones billowing outward along nc.dir
      for (let k = 0; k < 3; k++) {
        const coneMat = steamMatBase.clone();
        const coneGeo = new THREE.ConeGeometry(0.28 + k * 0.22, 1.4 + k * 0.7, 12, 1, true);
        // Point cone tip at flange and expand along +Y
        coneGeo.translate(0, (1.4 + k * 0.7) * 0.5, 0);
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nc.dir);
        emGroup.add(cone);
        this.steamPlumes.push({
          mesh: cone,
          mat: coneMat,
          phase: idx * 2.1 + k * 1.4,
          baseOpacity: 0.24 - k * 0.05,
        });
      }

      this.group.add(emGroup);
    });
  }

  /**
   * Returns 'A' or 'B' if player is within [E] hold range of one of the Double-Lock Valves.
   * @param {THREE.Vector3} playerWorldPos
   * @returns {'A' | 'B' | null}
   */
  getNearbyValve(playerWorldPos) {
    if (!playerWorldPos) return null;
    for (const id of ['A', 'B']) {
      const v = this.valves[id];
      const dist = Math.hypot(playerWorldPos.x - v.worldPos.x, playerWorldPos.z - v.worldPos.z);
      if (dist < 2.65) return id;
    }
    return null;
  }

  /**
   * Advances or releases hold progress on Double-Lock Valve A or B (5.0s hold to lock open).
   * @param {'A'|'B'} valveId
   * @param {boolean} held
   * @param {number} [delta=0]
   * @returns {{ id: string, progress: number, locked: boolean }}
   */
  setValveHoldState(valveId, held, delta = 0) {
    const v = this.valves[valveId];
    if (!v) return null;
    v.held = Boolean(held);
    if (!v.locked) {
      if (v.held && delta > 0) {
        v.progress = Math.min(1.0, v.progress + delta / REACTOR_VALVE_HOLD_SECONDS);
        if (v.progress >= 1.0) {
          v.locked = true;
        }
      } else if (!v.held && delta > 0 && v.progress > 0) {
        v.progress = Math.max(0, v.progress - delta * 0.35);
      }
    }
    if (v.wheelMesh) {
      v.wheelMesh.rotation.z = v.progress * Math.PI * 6;
    }
    if (v.ledMat) {
      if (v.locked) {
        v.ledMat.color.setHex(0x052e16);
        v.ledMat.emissive.setHex(0x22c55e);
        v.ledMat.emissiveIntensity = 2.8;
      } else if (v.held) {
        v.ledMat.color.setHex(0x0c4a6e);
        v.ledMat.emissive.setHex(0x38bdf8);
        v.ledMat.emissiveIntensity = 2.4;
      } else {
        v.ledMat.color.setHex(0x78350f);
        v.ledMat.emissive.setHex(0xf59e0b);
        v.ledMat.emissiveIntensity = 1.9;
      }
    }
    return { id: v.id, progress: v.progress, locked: v.locked };
  }

  areBothValvesVented() {
    return Boolean(this.valves.A.locked && this.valves.B.locked);
  }

  getSteamHissIntensity(worldPos) {
    return computeReactorSteamHissIntensity(worldPos);
  }

  /**
   * Per-frame animation for Cherenkov radiation light pulsation,
   * spent fuel shimmer, steam plumes, and double-lock valves.
   * @param {number} delta
   */
  update(delta) {
    this.animTime += delta;

    // 1. Cherenkov core pulsation (subtle ominous radioactive throb)
    if (this.cherenkovLight) {
      const pulse = Math.sin(this.animTime * 2.8) * 0.45 + Math.cos(this.animTime * 5.2) * 0.2;
      this.cherenkovLight.intensity = 3.2 + pulse;
    }

    // 2. Spent fuel pool turquoise shimmer
    if (this.spentFuelLight) {
      const shimmer = Math.sin(this.animTime * 3.5) * 0.35;
      this.spentFuelLight.intensity = 2.8 + shimmer;
    }

    // 3. Water surface opacity pulsation
    if (this.waterMesh && this.waterMesh.material) {
      this.waterMesh.material.opacity = 0.82 + Math.sin(this.animTime * 2.0) * 0.06;
    }

    // 4. Steam leak jet plume billowing animation
    for (const p of this.steamPlumes) {
      const wave = 0.5 + 0.5 * Math.sin(this.animTime * 9.0 + p.phase);
      const scaleS = 0.88 + wave * 0.28;
      p.mesh.scale.set(scaleS, 0.92 + wave * 0.20, scaleS);
      p.mat.opacity = Math.max(0.06, p.baseOpacity * (0.7 + wave * 0.6));
    }

    // 5. Valve wheel rotation / release decay
    for (const id of ['A', 'B']) {
      const v = this.valves[id];
      if (!v.held && v.progress > 0 && !v.locked) {
        this.setValveHoldState(id, false, delta);
      }
    }
  }
}
