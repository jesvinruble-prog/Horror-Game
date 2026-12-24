/**
 * NUCLEAR OPACITY - SECTOR 04 REACTOR BUILDING INTERIOR (ROOM 4)
 *
 * Matches the real exterior GLB footprint and stepped roof height of
 * `piscine_et_maintenance_réacteur_B`:
 *   - Exterior footprint: X [-6.76 .. 28.01] (34.77m W) x Z [2.79 .. 20.88] (18.08m D)
 *   - Ceiling heights: 18.0m main bay + 21.3m stepped high-bay penthouse over West-Center
 *   - Exterior oversized blast airlock door at (0.8, 6.7, 2.9) facing -Z
 *   - Wide, flat, sidewalk-style sandy strip running straight from main path to door
 *   - Central ruptured radiation crater with glowing Cherenkov blue core, broken concrete & rebar,
 *     with generous open floor space around it where the monster starts
 *   - Back raised control desk area with a clean empty mounting spot reserved for the final switch
 *     (NO switch model placed)
 *   - Detailed industrial pipes (all flange-anchored), safety railings, control panels,
 *     cracked glass observation booths, debris, sagged wires, cable trays, and warning signs
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { INTERIOR_LIGHT } from './LightingConfig.js';
import { lightFlicker } from './LightFlicker.js';

export const ROOM4_CONFIG = {
  origin: { x: 850.0, y: 30.0, z: 400.0 },
  width: 34.8,
  depth: 18.1,
  mainHeight: 18.0,
  highBayHeight: 21.3,
  // Matches stepped high-bay bounds from nuclearplant.glb: X_ext [-4.37..8.12] relative to center 10.625
  highBayLocalMinX: -15.0,
  highBayLocalMaxX: -2.5,
  highBayLocalMinZ: -7.65,
  highBayLocalMaxZ: 7.65,
  // Exterior door coordinates requested by user: x: 0.8, y: 6.7, z: 2.9
  exteriorDoor: { x: 0.8, y: 6.7, z: 2.9 },
  // Door opening dimensions (sized so the monster fits through cleanly)
  doorOpeningWidth: 3.1,
  doorOpeningHeight: 4.1,
  // Local X offset of door on North wall (0.8 - 10.625 = -9.825)
  doorLocalX: -9.825,
  // Central crater blocking radius & open arena radius
  craterCoreRadius: 2.65,
  craterCollisionRadius: 3.05,
  // Back raised control desk & main switchboard mounting bay (flush against South wall Z = +9.05)
  deskPlatform: {
    centerX: 0.0,
    centerZ: 7.15,
    width: 9.2,
    depth: 3.8,
    height: 0.75,
  },
  finalSwitchSpot: {
    localX: 0.0,
    localY: 1.70,
    localZ: 8.45,
    clearWidth: 1.72,
    clearDepth: 0.96,
  },
};

export function isPointInRoom4Crater(worldX, worldZ) {
  const dx = worldX - ROOM4_CONFIG.origin.x;
  const dz = worldZ - ROOM4_CONFIG.origin.z;
  return Math.hypot(dx, dz) < ROOM4_CONFIG.craterCollisionRadius;
}

export function computeRoom4RadiationIntensity(worldPos) {
  const dx = worldPos.x - ROOM4_CONFIG.origin.x;
  const dz = worldPos.z - ROOM4_CONFIG.origin.z;
  const dist = Math.hypot(dx, dz);
  const maxRange = 14.0;
  return {
    distance: dist,
    intensity: Math.max(0, 1.0 - dist / maxRange),
  };
}

export class Room4Interior {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<THREE.Object3D>} colliders
   */
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;

    this.origin = new THREE.Vector3(
      ROOM4_CONFIG.origin.x,
      ROOM4_CONFIG.origin.y,
      ROOM4_CONFIG.origin.z
    );
    this.group = new THREE.Group();
    this.group.name = 'Sector4ReactorBuildingInterior';
    this.group.position.copy(this.origin);

    this.width = ROOM4_CONFIG.width;
    this.depth = ROOM4_CONFIG.depth;
    this.mainHeight = ROOM4_CONFIG.mainHeight;
    this.highBayHeight = ROOM4_CONFIG.highBayHeight;
    this.doorLocalX = ROOM4_CONFIG.doorLocalX;

    // Door world positions for prompt / transition proximity checks
    this.exteriorDoorPos = new THREE.Vector3(
      ROOM4_CONFIG.exteriorDoor.x,
      ROOM4_CONFIG.exteriorDoor.y,
      ROOM4_CONFIG.exteriorDoor.z
    );
    this.interiorDoorPos = new THREE.Vector3(
      this.origin.x + this.doorLocalX,
      this.origin.y + 1.5,
      this.origin.z - this.depth / 2 - 2.6
    );

    // Spawns & returns
    // Inside Room 4 just clear of entrance vestibule, angled toward central crater & hall
    this.interiorSpawn = new THREE.Vector3(
      this.origin.x + this.doorLocalX,
      this.origin.y,
      this.origin.z - this.depth / 2 + 2.1
    );
    this.interiorSpawnYaw = -2.22; // Diagonal across hall framing crater + back control desk

    // Exterior return on the sidewalk strip just outside door facing North down the path
    this.exteriorReturnPos = new THREE.Vector3(0.8, 6.495, 0.2);
    this.exteriorReturnYaw = 0.0;

    // Animated references
    this.cherenkovLight = null;
    this.cherenkovCoreMeshes = [];
    this.craterGlowRings = [];
    this.crtMats = [];
    this.amberBeacons = [];
    this.whiteGlowMats = [];
    this.finalSwitchBayGroup = null;
    this.switchboardMesh = null;
    this.wallLeverGroup = null;
    this.wallLeverPivot = null;
    this.wallLeverPulled = false;
    this.wallLeverAnimProgress = 0;
    this.wallLeverEngagedAge = 0;
    this.wallLeverArmedLedMat = null;
    this.wallLeverEngagedLedMat = null;
    this.wallLeverWorldPos = new THREE.Vector3(
      this.origin.x + 1.42,
      this.origin.y + 2.31,
      this.origin.z + this.depth / 2 - 0.14
    );
    this.mainSwitchWorldPos = new THREE.Vector3(
      this.origin.x,
      this.origin.y + 1.70,
      this.origin.z + ROOM4_CONFIG.finalSwitchSpot.localZ
    );
    this.exteriorPathMeshes = [];

    this._buildMaterials();
    this._buildExteriorPath();
    this._buildExteriorDoor();
    this._buildHallShell();
    this._buildOverheadCrane();
    this._buildRupturedCrater();
    this._buildBackControlDeskArea();
    this._buildCrackedGlassBooths();
    this._buildMachineryAndPiping();
    this._buildWiresAndDebris();
    this._buildWarningSigns();
    this._buildInteriorExitVestibule();
    this._buildLightingAndAtmosphere();

    this.group.traverse((child) => {
      if (child.isMesh) {
        child.frustumCulled = true;
        if (child.geometry) {
          if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere();
          if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        }
      }
    });

    this.group.updateMatrixWorld(true);
    this.group.visible = false;
    this.scene.add(this.group);
  }

  // =========================================================================
  // PROCEDURAL PBR MATERIALS & CANVAS TEXTURES
  // =========================================================================

  _makeCanvasTexture(width, height, drawFn, repeatX = 1, repeatY = 1) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawFn(ctx, width, height);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildMaterials() {
    // Concrete floor with expansion joints & grime
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(512, 512, (ctx) => {
        ctx.fillStyle = '#313740';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 3600; i++) {
          const x = (i * 73) % 512;
          const y = (i * 137) % 512;
          const v = 42 + ((i * 19) % 24);
          ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
          ctx.fillRect(x, y, 2, 2);
        }
        ctx.strokeStyle = '#1b2026';
        ctx.lineWidth = 4;
        for (let p = 0; p <= 512; p += 128) {
          ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
        }
      }, 6, 4),
      roughness: 0.78,
      metalness: 0.08,
    });

    // Cracked concrete & scorched rubble texture
    this.crackedConcreteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(512, 512, (ctx) => {
        ctx.fillStyle = '#505760';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 2400; i++) {
          const x = (i * 97) % 512;
          const y = (i * 53) % 512;
          const v = 60 + ((i * 29) % 36);
          ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
          ctx.fillRect(x, y, 3, 2);
        }
        // Dark soot & jagged fracture lines
        ctx.strokeStyle = '#14181e';
        ctx.lineWidth = 3;
        const cracks = [
          [[20, 40], [140, 120], [260, 110], [410, 210], [500, 190]],
          [[240, 20], [250, 140], [190, 270], [290, 390], [270, 500]],
          [[40, 360], [155, 310], [320, 340], [470, 460]],
        ];
        cracks.forEach((pts) => {
          ctx.beginPath();
          pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
          ctx.stroke();
        });
      }, 2, 2),
      roughness: 0.92,
      metalness: 0.04,
    });

    // Precast concrete wall panels
    this.concreteWallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(512, 512, (ctx) => {
        ctx.fillStyle = '#5e656f';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 3000; i++) {
          const x = (i * 61) % 512;
          const y = (i * 113) % 512;
          const v = 80 + ((i * 17) % 24);
          ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
          ctx.fillRect(x, y, 2, 2);
        }
        ctx.strokeStyle = '#444a52';
        ctx.lineWidth = 3;
        for (let p = 0; p <= 512; p += 128) {
          ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
        }
      }, 6, 2),
      roughness: 0.86,
      metalness: 0.06,
    });

    // Upper ribbed siding matching reddish-slate reactor building aesthetic
    this.upperWallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(256, 256, (ctx) => {
        ctx.fillStyle = '#5c4140';
        ctx.fillRect(0, 0, 256, 256);
        for (let x = 0; x < 256; x += 16) {
          ctx.fillStyle = '#6c4d4b';
          ctx.fillRect(x, 0, 7, 256);
          ctx.fillStyle = '#432f2e';
          ctx.fillRect(x + 9, 0, 4, 256);
        }
        ctx.fillStyle = '#332424';
        ctx.fillRect(0, 126, 256, 4);
      }, 12, 3),
      roughness: 0.64,
      metalness: 0.24,
    });

    this.ceilingDeckMat = new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.72,
      metalness: 0.35,
    });

    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x222831,
      roughness: 0.40,
      metalness: 0.78,
    });

    this.castIronMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.58,
      metalness: 0.62,
    });

    this.craneYellowMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.38,
      metalness: 0.25,
    });

    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xcfd6de,
      roughness: 0.24,
      metalness: 0.86,
    });

    this.brassMat = new THREE.MeshStandardMaterial({
      color: 0xc28e3a,
      roughness: 0.32,
      metalness: 0.84,
    });

    this.rustRebarMat = new THREE.MeshStandardMaterial({
      color: 0x5c3624,
      roughness: 0.78,
      metalness: 0.45,
    });

    this.pipeSilverMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.32,
      metalness: 0.72,
    });

    this.waterPipeMat = new THREE.MeshStandardMaterial({
      color: 0x0369a1,
      roughness: 0.42,
      metalness: 0.30,
    });

    this.redPipeMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.42,
      metalness: 0.28,
    });

    this.wireMat = new THREE.MeshStandardMaterial({
      color: 0x141619,
      roughness: 0.82,
      metalness: 0.10,
    });

    // Diamond plate stair treads & platform deck
    this.deckMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(256, 256, (ctx) => {
        ctx.fillStyle = '#2b343e';
        ctx.fillRect(0, 0, 256, 256);
        ctx.fillStyle = '#485666';
        for (let y = 8; y < 256; y += 24) {
          for (let x = 8; x < 256; x += 24) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate((x + y) % 48 === 0 ? Math.PI / 4 : -Math.PI / 4);
            ctx.fillRect(-6, -2, 12, 4);
            ctx.restore();
          }
        }
      }, 3, 2),
      roughness: 0.46,
      metalness: 0.65,
    });

    // Hazard stripe texture
    this.hazardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(128, 128, (ctx) => {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = '#171717';
        ctx.beginPath();
        for (let i = -128; i < 256; i += 32) {
          ctx.moveTo(i, 0);
          ctx.lineTo(i + 32, 0);
          ctx.lineTo(i + 160, 128);
          ctx.lineTo(i + 128, 128);
          ctx.closePath();
        }
        ctx.fill();
      }, 4, 1),
      roughness: 0.45,
      metalness: 0.15,
    });

    // Cracked safety glass material (procedural spiderweb fractures)
    this.crackedGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this._makeCanvasTexture(256, 256, (ctx) => {
        ctx.clearRect(0, 0, 256, 256);
        ctx.fillStyle = 'rgba(130, 210, 228, 0.34)';
        ctx.fillRect(0, 0, 256, 256);
        // Dust & frost edge vignette
        ctx.strokeStyle = 'rgba(220, 244, 255, 0.78)';
        ctx.lineWidth = 2;
        const cx = 136;
        const cy = 112;
        for (let a = 0; a < 11; a++) {
          const ang = (a / 11) * Math.PI * 2 + 0.2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(ang) * 70, cy + Math.sin(ang) * 65);
          ctx.lineTo(cx + Math.cos(ang + 0.14) * 165, cy + Math.sin(ang - 0.1) * 160);
          ctx.stroke();
        }
        ctx.lineWidth = 1.5;
        for (const r of [24, 54, 92]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }),
      roughness: 0.16,
      metalness: 0.45,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.15,
      metalness: 0.75,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    // Sandy sidewalk material matching Cube055_sand_0 in nuclearplant.glb
    this.sandySidewalkMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.70, 0.63, 0.44),
      roughness: 0.82,
      metalness: 0.0,
    });

    // Luminous Cherenkov blue glow material
    this.cherenkovCoreMat = new THREE.MeshBasicMaterial({
      color: 0x1ee8ff,
      toneMapped: false,
    });
    this.cherenkovCoreMeshes.push(this.cherenkovCoreMat);

    this.cherenkovGlowRingMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.craterGlowRings.push(this.cherenkovGlowRingMat);

    this.whiteDoorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.whiteGlowMats.push(this.whiteDoorGlowMat);

    this.greenExitMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });

    this.amberBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.0,
      roughness: 0.3,
    });
    this.amberBeacons.push(this.amberBeaconMat);

    const crtTex = this._makeCanvasTexture(256, 192, (ctx) => {
      ctx.fillStyle = '#04121a';
      ctx.fillRect(0, 0, 256, 192);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      for (let x = 0; x < 256; x += 24) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 192); ctx.stroke();
      }
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('CORE CONTAINMENT // SEC-04', 12, 24);
      ctx.fillStyle = '#ef4444';
      ctx.fillText('FLOOR BREACH DETECTED', 12, 54);
      ctx.fillStyle = '#facc15';
      ctx.fillText('RAD: CRITICAL > 950 CPM', 12, 84);
      ctx.fillStyle = '#22c55e';
      ctx.fillText('SHUTDOWN BAY: STANDBY', 12, 114);
    });
    this.crtTelemetryMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: crtTex,
      emissive: 0x38bdf8,
      emissiveMap: crtTex,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    });
    this.crtMats.push(this.crtTelemetryMat);
  }

  _createSignMaterial(title, subtitle, bgColor = '#0f172a', textColor = '#facc15', borderColor = textColor) {
    const tex = this._makeCanvasTexture(1024, 256, (ctx) => {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, 1024, 256);

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, 996, 228);

      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let titleSize = 66;
      ctx.font = `bold ${titleSize}px monospace`;
      while (ctx.measureText(title).width > 900 && titleSize > 24) {
        titleSize -= 2;
        ctx.font = `bold ${titleSize}px monospace`;
      }
      ctx.fillText(title, 512, subtitle ? 92 : 128);

      if (subtitle) {
        ctx.fillStyle = '#e2e8f0';
        let subSize = 34;
        ctx.font = `bold ${subSize}px monospace`;
        while (ctx.measureText(subtitle).width > 900 && subSize > 16) {
          subSize -= 2;
          ctx.font = `bold ${subSize}px monospace`;
        }
        ctx.fillText(subtitle, 512, 178);
      }
    });

    return new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex,
      roughness: 0.35,
      metalness: 0.20,
    });
  }

  // =========================================================================
  // EXTERIOR SIDEWALK-STYLE PATH (MATCHING SCREENSHOT STYLE -> DOOR AT 0.8, 6.7, 2.9)
  // =========================================================================

  _buildExteriorPath() {
    this.exteriorPathGroup = new THREE.Group();
    this.exteriorPathGroup.name = 'Room4ExteriorSidewalkPath';

    // Courtyard sand sits at Y = 6.439, grass at Y = 6.365.
    // Match image_c90d573c.png: crisp flat sandy concrete slab proud by ~5.6cm (top Y = 6.495)
    // forming a clean 90-degree T-junction from the main West sandy road (X = -10.5)
    // along Z = -6.0 and straight South (+Z) along X = 0.8 right into the door threshold at Z = 2.9.
    const slabTopY = 6.495;
    const slabThickness = 0.16;
    const slabCenterY = slabTopY - slabThickness / 2;

    // 1. Straight North-South approach strip centered at X = 0.8 (running Z = -7.90 to Z = +2.90)
    const nsWidth = 3.80;
    const nsLength = 10.80;
    const nsCenterZ = (-7.90 + 2.90) / 2; // -2.50
    const nsPathMesh = new THREE.Mesh(
      new THREE.BoxGeometry(nsWidth, slabThickness, nsLength),
      this.sandySidewalkMat
    );
    nsPathMesh.name = 'Room4SidewalkApproachStrip';
    nsPathMesh.position.set(0.8, slabCenterY, nsCenterZ);
    nsPathMesh.receiveShadow = true;
    nsPathMesh.castShadow = true;
    this.exteriorPathGroup.add(nsPathMesh);
    this.colliders.push(nsPathMesh);
    this.exteriorPathMeshes.push(nsPathMesh);

    // 2. Straight East-West connector from West main sandy path (X = -10.50) to meet X = -1.10 cleanly
    const ewStart = -10.50;
    const ewEnd = -1.10; // flush against west edge of N-S strip (0.8 - 3.8/2 = -1.10)
    const ewLength = ewEnd - ewStart;
    const ewWidth = 3.80;
    const ewPathMesh = new THREE.Mesh(
      new THREE.BoxGeometry(ewLength, slabThickness, ewWidth),
      this.sandySidewalkMat
    );
    ewPathMesh.name = 'Room4SidewalkMainConnector';
    ewPathMesh.position.set((ewStart + ewEnd) / 2, slabCenterY, -6.0);
    ewPathMesh.receiveShadow = true;
    ewPathMesh.castShadow = true;
    this.exteriorPathGroup.add(ewPathMesh);
    this.colliders.push(ewPathMesh);
    this.exteriorPathMeshes.push(ewPathMesh);

    this.scene.add(this.exteriorPathGroup);
  }

  // =========================================================================
  // OVERSIZED EXTERIOR DOOR (EMBEDDED AT X: 0.8, Y: 6.7, Z: 2.9 FACING -Z)
  // =========================================================================

  _buildExteriorDoor() {
    this.exteriorDoorGroup = new THREE.Group();
    this.exteriorDoorGroup.name = 'Room4ExteriorDoorAssembly';
    // Base door sits cleanly on threshold at Y = 6.495; center anchored around user coordinate (0.8, 6.7, 2.9)
    // With 4.10m clear height (much larger than other 2.5m doors so the monster fits through)
    const doorW = ROOM4_CONFIG.doorOpeningWidth; // 3.10m
    const doorH = ROOM4_CONFIG.doorOpeningHeight; // 4.10m
    const sillY = 6.495;
    const centerY = sillY + doorH / 2; // 8.545m
    this.exteriorDoorGroup.position.set(0.8, centerY, 2.90);

    // 1. Deep structural steel jamb casings reaching 0.90m into +Z wall (2.913+)
    const jambGeo = new THREE.BoxGeometry(0.28, doorH + 0.30, 0.95);
    const leftJamb = new THREE.Mesh(jambGeo, this.steelMat);
    leftJamb.position.set(-(doorW / 2 + 0.14), 0, 0.35);
    this.exteriorDoorGroup.add(leftJamb);

    const rightJamb = new THREE.Mesh(jambGeo, this.steelMat);
    rightJamb.position.set(doorW / 2 + 0.14, 0, 0.35);
    this.exteriorDoorGroup.add(rightJamb);

    // 2. Heavy steel lintel header & ground threshold ramp
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.62, 0.36, 0.98), this.steelMat);
    lintel.position.set(0, doorH / 2 + 0.18, 0.35);
    this.exteriorDoorGroup.add(lintel);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.72, 0.14, 1.10), this.castIronMat);
    sill.position.set(0, -doorH / 2 + 0.02, 0.25);
    this.exteriorDoorGroup.add(sill);

    // 3. Concrete architectural surround bonding flush to red facade (stays inside [-2, +3] ribs!)
    const revealTop = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.92, 0.32, 0.50), this.concreteWallMat);
    revealTop.position.set(0, doorH / 2 + 0.44, 0.25);
    this.exteriorDoorGroup.add(revealTop);

    const revealW = new THREE.Mesh(new THREE.BoxGeometry(0.26, doorH + 0.60, 0.50), this.concreteWallMat);
    revealW.position.set(-(doorW / 2 + 0.34), 0.14, 0.25);
    this.exteriorDoorGroup.add(revealW);

    const revealE = new THREE.Mesh(new THREE.BoxGeometry(0.26, doorH + 0.60, 0.50), this.concreteWallMat);
    revealE.position.set(doorW / 2 + 0.34, 0.14, 0.25);
    this.exteriorDoorGroup.add(revealE);

    // 4. Heavy double blast door frame & twin armored leaves
    const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.36, doorH + 0.18, 0.24), this.steelMat);
    frameMesh.name = 'Room4ExteriorDoorFrame';
    frameMesh.position.set(0, 0, -0.04);
    this.exteriorDoorGroup.add(frameMesh);
    this.colliders.push(frameMesh);

    const leafW = doorW / 2 - 0.03;
    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.12, 0.14), this.castIronMat);
      leaf.position.set(side * (doorW / 4 + 0.01), 0, -0.07);
      this.exteriorDoorGroup.add(leaf);

      // Horizontal reinforcement rib bars on door leaves
      for (const ry of [-1.15, 0.0, 1.15]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.12, 0.12, 0.06), this.steelMat);
        rib.position.set(side * (doorW / 4 + 0.01), ry, -0.15);
        this.exteriorDoorGroup.add(rib);
      }
    }

    // Center blast interlock seal & luminous white perimeter trim
    const centerSeal = new THREE.Mesh(new THREE.BoxGeometry(0.08, doorH - 0.14, 0.06), this.steelMat);
    centerSeal.position.set(0, 0, -0.16);
    this.exteriorDoorGroup.add(centerSeal);

    const glowFrame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.08, doorH + 0.04, 0.04), this.whiteDoorGlowMat);
    glowFrame.position.set(0, 0, -0.10);
    this.exteriorDoorGroup.add(glowFrame);

    // 5. Caution hazard stripes top & bottom + keycard reader
    const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.10, 0.18, 0.06), this.hazardMat);
    stripeTop.position.set(0, doorH / 2 - 0.20, -0.15);
    this.exteriorDoorGroup.add(stripeTop);

    const stripeBot = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.10, 0.18, 0.06), this.hazardMat);
    stripeBot.position.set(0, -doorH / 2 + 0.20, -0.15);
    this.exteriorDoorGroup.add(stripeBot);

    const reader = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.30, 0.10), this.steelMat);
    reader.position.set(-(doorW / 2 + 0.28), -0.75, -0.14);
    this.exteriorDoorGroup.add(reader);

    const readerLed = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 0.03), this.greenExitMat);
    readerLed.position.set(-(doorW / 2 + 0.28), -0.66, -0.20);
    this.exteriorDoorGroup.add(readerLed);

    // 6. Sector 04 Reactor Building Sign & Bulkhead Lamp above oversized header
    const signMat = this._createSignMaterial('SECTOR 04 // REACTOR BUILDING', 'CONTAINMENT ACCESS — HEAVY AIRLOCK', '#0f172a', '#facc15');
    const signBox = new THREE.Mesh(new THREE.BoxGeometry(2.80, 0.56, 0.10), this.steelMat);
    signBox.position.set(0, doorH / 2 + 0.86, -0.02);
    this.exteriorDoorGroup.add(signBox);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(2.70, 0.48), signMat);
    signFace.rotation.y = Math.PI; // Face North (-Z)
    signFace.position.set(0, doorH / 2 + 0.86, -0.08);
    this.exteriorDoorGroup.add(signFace);

    const lampHood = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.18, 0.36), this.steelMat);
    lampHood.position.set(0, doorH / 2 + 1.32, -0.18);
    this.exteriorDoorGroup.add(lampHood);

    const lampBulb = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.22), this.whiteDoorGlowMat);
    lampBulb.position.set(0, doorH / 2 + 1.22, -0.18);
    this.exteriorDoorGroup.add(lampBulb);

    const doorLight = new THREE.PointLight(0xfef08a, 1.1, 3.2, 1.8);
    doorLight.position.set(0, doorH / 2 + 1.15, -0.32);
    this.exteriorDoorGroup.add(doorLight);

    this.scene.add(this.exteriorDoorGroup);
  }

  // =========================================================================
  // REAL-SCALE HALL SHELL & STEPPED CEILING (34.8m x 18.1m x 18.0m / 21.3m)
  // =========================================================================

  _buildHallShell() {
    const W = this.width; // 34.8
    const D = this.depth; // 18.1
    const H = this.mainHeight; // 18.0
    const HHigh = this.highBayHeight; // 21.3
    const hx1 = ROOM4_CONFIG.highBayLocalMinX; // -15.0
    const hx2 = ROOM4_CONFIG.highBayLocalMaxX; // -2.5
    const hz1 = ROOM4_CONFIG.highBayLocalMinZ; // -7.65
    const hz2 = ROOM4_CONFIG.highBayLocalMaxZ; // +7.65

    // 1. Concrete Floor split cleanly into 4 thick slabs around central crater cutout [-3.0, +3.0] x [-3.0, +3.0]
    const slabH = 0.45;
    const craterHoleHalf = 2.95;
    const floorPieces = [
      // West main slab (X: [-W/2, -craterHoleHalf], Z: [-D/2, D/2])
      {
        w: W / 2 - craterHoleHalf,
        d: D,
        x: (-W / 2 - craterHoleHalf) / 2,
        z: 0,
      },
      // East main slab (X: [+craterHoleHalf, +W/2], Z: [-D/2, D/2])
      {
        w: W / 2 - craterHoleHalf,
        d: D,
        x: (W / 2 + craterHoleHalf) / 2,
        z: 0,
      },
      // North center strip (X: [-craterHoleHalf, +craterHoleHalf], Z: [-D/2, -craterHoleHalf])
      {
        w: craterHoleHalf * 2,
        d: D / 2 - craterHoleHalf,
        x: 0,
        z: (-D / 2 - craterHoleHalf) / 2,
      },
      // South center strip (X: [-craterHoleHalf, +craterHoleHalf], Z: [+craterHoleHalf, +D/2])
      {
        w: craterHoleHalf * 2,
        d: D / 2 - craterHoleHalf,
        x: 0,
        z: (D / 2 + craterHoleHalf) / 2,
      },
    ];

    floorPieces.forEach((fp) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(fp.w, slabH, fp.d), this.floorMat);
      m.position.set(fp.x, -slabH / 2, fp.z);
      m.receiveShadow = true;
      this.group.add(m);
      this.colliders.push(m);
    });

    // Subtle yellow perimeter safety aisle striping around crater arena
    for (const sz of [-5.8, 5.8]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.015, 0.14), this.craneYellowMat);
      strip.position.set(0, 0.008, sz);
      this.group.add(strip);
    }

    // 2. Lower Concrete Wainscot Walls (0..4.8m)
    const wainscotH = 4.8;
    // South (back) wall at Z = +D/2
    const wallS = new THREE.Mesh(new THREE.BoxGeometry(W, wainscotH, 0.6), this.concreteWallMat);
    wallS.position.set(0, wainscotH / 2, D / 2 + 0.3);
    this.group.add(wallS);
    this.colliders.push(wallS);

    // West & East walls
    const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, D), this.concreteWallMat);
    wallW.position.set(-W / 2 - 0.3, wainscotH / 2, 0);
    this.group.add(wallW);
    this.colliders.push(wallW);

    const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, D), this.concreteWallMat);
    wallE.position.set(W / 2 + 0.3, wainscotH / 2, 0);
    this.group.add(wallE);
    this.colliders.push(wallE);

    // North (front) wall at Z = -D/2 split around oversized monster doorway at doorLocalX
    const doorHalf = ROOM4_CONFIG.doorOpeningWidth / 2; // 1.55
    const doorLeftEdge = this.doorLocalX - doorHalf;
    const doorRightEdge = this.doorLocalX + doorHalf;
    const nLeftW = doorLeftEdge - (-W / 2);
    const nRightW = W / 2 - doorRightEdge;

    const wallNL = new THREE.Mesh(new THREE.BoxGeometry(nLeftW, wainscotH, 0.6), this.concreteWallMat);
    wallNL.position.set(-W / 2 + nLeftW / 2, wainscotH / 2, -D / 2 - 0.3);
    this.group.add(wallNL);
    this.colliders.push(wallNL);

    const wallNR = new THREE.Mesh(new THREE.BoxGeometry(nRightW, wainscotH, 0.6), this.concreteWallMat);
    wallNR.position.set(doorRightEdge + nRightW / 2, wainscotH / 2, -D / 2 - 0.3);
    this.group.add(wallNR);
    this.colliders.push(wallNR);

    // Header wall above oversized door (Y = 4.1 .. 4.8m)
    const wallNHeader = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM4_CONFIG.doorOpeningWidth + 0.4, wainscotH - ROOM4_CONFIG.doorOpeningHeight, 0.6),
      this.concreteWallMat
    );
    wallNHeader.position.set(
      this.doorLocalX,
      ROOM4_CONFIG.doorOpeningHeight + (wainscotH - ROOM4_CONFIG.doorOpeningHeight) / 2,
      -D / 2 - 0.3
    );
    this.group.add(wallNHeader);

    // 3. Upper Acoustic Ribbed Walls (Y = 4.8m .. 18.0m)
    const upperH = H - wainscotH;
    const upperY = wainscotH + upperH / 2;

    const uWallN = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.upperWallMat);
    uWallN.position.set(0, upperY, -D / 2 - 0.3);
    this.group.add(uWallN);

    const uWallS = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.upperWallMat);
    uWallS.position.set(0, upperY, D / 2 + 0.3);
    this.group.add(uWallS);

    const uWallW = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, D), this.upperWallMat);
    uWallW.position.set(-W / 2 - 0.3, upperY, 0);
    this.group.add(uWallW);

    const uWallE = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, D), this.upperWallMat);
    uWallE.position.set(W / 2 + 0.3, upperY, 0);
    this.group.add(uWallE);

    // High clerestory glazed band along East & North upper walls
    const clerestoryEast = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, D - 4.0), this.glassMat);
    clerestoryEast.position.set(W / 2 - 0.05, 13.8, 0);
    this.group.add(clerestoryEast);

    // 4. Stepped Real-Scale Roof Ceiling: Main Bay (Y = 18.0m) + Stepped Penthouse (Y = 21.3m)
    // Lower main roof panels around the stepped penthouse cutout
    const roofPieces = [
      // West strip (X: [-W/2, hx1])
      { w: hx1 - (-W / 2), d: D, x: (-W / 2 + hx1) / 2, z: 0 },
      // East main roof (X: [hx2, W/2])
      { w: W / 2 - hx2, d: D, x: (hx2 + W / 2) / 2, z: 0 },
      // North edge strip beside penthouse
      { w: hx2 - hx1, d: hz1 - (-D / 2), x: (hx1 + hx2) / 2, z: (-D / 2 + hz1) / 2 },
      // South edge strip beside penthouse
      { w: hx2 - hx1, d: D / 2 - hz2, x: (hx1 + hx2) / 2, z: (hz2 + D / 2) / 2 },
    ];
    roofPieces.forEach((rp) => {
      const rMesh = new THREE.Mesh(new THREE.BoxGeometry(rp.w, 0.5, rp.d), this.ceilingDeckMat);
      rMesh.position.set(rp.x, H + 0.25, rp.z);
      this.group.add(rMesh);
    });

    // Stepped Penthouse Walls (Y = 18.0 .. 21.3m) + Penthouse Roof (Y = 21.3m)
    const stepH = HHigh - H;
    const stepMidY = H + stepH / 2;
    const pW = hx2 - hx1;
    const pD = hz2 - hz1;
    const pMidX = (hx1 + hx2) / 2;
    const pMidZ = (hz1 + hz2) / 2;

    const pWallW = new THREE.Mesh(new THREE.BoxGeometry(0.4, stepH, pD), this.upperWallMat);
    pWallW.position.set(hx1, stepMidY, pMidZ);
    this.group.add(pWallW);

    const pWallE = new THREE.Mesh(new THREE.BoxGeometry(0.4, stepH, pD), this.upperWallMat);
    pWallE.position.set(hx2, stepMidY, pMidZ);
    this.group.add(pWallE);

    const pWallN = new THREE.Mesh(new THREE.BoxGeometry(pW, stepH, 0.4), this.upperWallMat);
    pWallN.position.set(pMidX, stepMidY, hz1);
    this.group.add(pWallN);

    const pWallS = new THREE.Mesh(new THREE.BoxGeometry(pW, stepH, 0.4), this.upperWallMat);
    pWallS.position.set(pMidX, stepMidY, hz2);
    this.group.add(pWallS);

    const penthouseRoof = new THREE.Mesh(new THREE.BoxGeometry(pW + 0.5, 0.5, pD + 0.5), this.ceilingDeckMat);
    penthouseRoof.position.set(pMidX, HHigh + 0.25, pMidZ);
    this.group.add(penthouseRoof);

    // 5. Structural Perimeter H-Columns & Steel Roof Cross-Trusses (framed wide of Door & Final Switch Bay)
    const colXs = [-14.0, -5.6, 5.6, 14.0];
    for (const cx of colXs) {
      for (const side of [-1, 1]) {
        const zPos = side * (D / 2 - 0.45);
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, H, 0.55), this.steelMat);
        col.position.set(cx, H / 2, zPos);
        this.group.add(col);
        this.colliders.push(col);

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.85), this.castIronMat);
        base.position.set(cx, 0.08, zPos);
        this.group.add(base);
      }
    }

    // 4 Corner Steel Pilasters so room wall corners read crisply
    for (const cx of [-W / 2 + 0.28, W / 2 - 0.28]) {
      for (const cz of [-D / 2 + 0.28, D / 2 - 0.28]) {
        const cornerCol = new THREE.Mesh(new THREE.BoxGeometry(0.56, H, 0.56), this.steelMat);
        cornerCol.position.set(cx, H / 2, cz);
        this.group.add(cornerCol);
      }
    }

    // Roof Cross-Trusses spanning North-South at Y = 17.0m (center truss supported by longitudinal eaves)
    for (const tx of [-14.0, -5.6, 0.0, 5.6, 14.0]) {
      const truss = new THREE.Group();
      truss.position.set(tx, H - 0.9, 0);
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, D - 1.0), this.steelMat);
      topChord.position.y = 0.65;
      truss.add(topChord);
      const btmChord = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, D - 1.0), this.steelMat);
      btmChord.position.y = -0.65;
      truss.add(btmChord);
      for (let z = -D / 2 + 2.0; z < D / 2 - 1.5; z += 2.2) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.35, 0.10), this.steelMat);
        strut.position.set(0, 0, z);
        strut.rotation.x = z % 4.4 === 0 ? 0.45 : -0.45;
        truss.add(strut);
      }
      this.group.add(truss);
    }

    // Twin roof HVAC / containment vent shafts suspended under ceiling (matching grey boxes on roof)
    for (const vz of [-4.2, 4.2]) {
      const ventPlenum = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 2.2), this.steelMat);
      ventPlenum.position.set(0.4, H - 0.6, vz);
      this.group.add(ventPlenum);
    }
  }

  _buildOverheadCrane() {
    const W = this.width;
    const D = this.depth;

    // Crane runway girders along North & South walls at Y = 13.6m
    for (const side of [-1, 1]) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(W - 0.8, 0.75, 0.55), this.steelMat);
      girder.position.set(0, 13.6, side * (D / 2 - 0.95));
      this.group.add(girder);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(W - 0.8, 0.12, 0.16), this.chromeMat);
      rail.position.set(0, 14.04, side * (D / 2 - 0.95));
      this.group.add(rail);
    }

    // Bridge crane parked over East-Center (-2.2m), spanning North-South
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-1.8, 14.45, 0);

    for (const bx of [-0.9, 0.9]) {
      const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.05, D - 1.9), this.craneYellowMat);
      mainBeam.position.set(bx, 0, 0);
      bridgeGroup.add(mainBeam);
    }
    for (const ez of [-(D / 2 - 1.05), D / 2 - 1.05]) {
      const endTruck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.70, 0.55), this.steelMat);
      endTruck.position.set(0, -0.15, ez);
      bridgeGroup.add(endTruck);
    }

    // Trolley carriage + hoist cables + hook suspended partway down toward crater
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 2.0), this.castIronMat);
    trolley.position.set(0, 0.65, -0.5);
    bridgeGroup.add(trolley);

    for (const cx of [-0.25, 0.25]) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6.2, 8), this.chromeMat);
      cable.position.set(cx, -2.9, -0.5);
      bridgeGroup.add(cable);
    }
    const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.65, 0.48), this.craneYellowMat);
    hookBlock.position.set(0, -6.1, -0.5);
    bridgeGroup.add(hookBlock);

    this.group.add(bridgeGroup);
  }

  // =========================================================================
  // CENTERPIECE: RUPTURED BLUE RADIATION CRATER WITH CRACKED CONCRETE
  // =========================================================================

  _buildRupturedCrater() {
    const craterGroup = new THREE.Group();
    craterGroup.name = 'Room4RadiationCrater';

    // 1. Subterranean containment breach basin lining the cutout (Y = -1.30 .. 0.0)
    const pitWallRing = new THREE.Mesh(
      new THREE.CylinderGeometry(3.05, 2.65, 1.35, 16, 1, true),
      this.crackedConcreteMat
    );
    pitWallRing.material.side = THREE.DoubleSide;
    pitWallRing.position.set(0, -0.68, 0);
    craterGroup.add(pitWallRing);

    const pitBottom = new THREE.Mesh(new THREE.CircleGeometry(2.75, 20), this.castIronMat);
    pitBottom.rotation.x = -Math.PI / 2;
    pitBottom.position.set(0, -1.28, 0);
    craterGroup.add(pitBottom);

    // 2. Glowing Cherenkov Blue Core Fissure inside crater bottom + radiant energy plume
    const mainGlowPool = new THREE.Mesh(new THREE.CircleGeometry(2.25, 24), this.cherenkovCoreMat);
    mainGlowPool.rotation.x = -Math.PI / 2;
    mainGlowPool.position.set(0, -1.16, 0);
    craterGroup.add(mainGlowPool);

    // Jagged glowing core fracture shards & energy vents (partially visible from floor eye level)
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + 0.3;
      const dist = i === 0 ? 0.12 : 0.72 + (i % 3) * 0.44;
      const shardH = i === 0 ? 1.55 : 0.95 + (i % 3) * 0.35;
      const shard = new THREE.Mesh(
        new THREE.ConeGeometry(0.26 + (i % 2) * 0.12, shardH, 5),
        this.cherenkovCoreMat
      );
      shard.position.set(Math.cos(ang) * dist, -0.78 + shardH * 0.25, Math.sin(ang) * dist);
      shard.rotation.set(((i % 3) - 1) * 0.24, ang, ((i % 2) - 0.5) * 0.22);
      craterGroup.add(shard);
    }

    // Translucent radiant Cherenkov glow rings & upward radiation plume cone
    for (const [ry, rad] of [[-0.50, 2.45], [-0.08, 2.75], [0.14, 2.90]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, rad, 24), this.cherenkovGlowRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, ry, 0);
      craterGroup.add(ring);
    }

    const plumeTex = this._makeCanvasTexture(64, 256, (ctx) => {
      const grad = ctx.createLinearGradient(0, 256, 0, 0);
      grad.addColorStop(0.0, 'rgba(56, 189, 248, 0.55)');
      grad.addColorStop(0.45, 'rgba(14, 165, 233, 0.22)');
      grad.addColorStop(1.0, 'rgba(14, 165, 233, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 256);
    });
    this.radiationPlumeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      map: plumeTex,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const plume = new THREE.Mesh(
      new THREE.CylinderGeometry(3.25, 2.05, 2.9, 24, 1, true),
      this.radiationPlumeMat
    );
    plume.position.set(0, 0.35, 0);
    craterGroup.add(plume);

    // Jagged glowing blue radiation hairline fissures radiating irregularly from broken rim
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + (i % 2 === 0 ? 0.18 : 0.42);
      const crackLen = 0.75 + (i % 3) * 0.32;
      const fissure = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.018, crackLen), this.cherenkovCoreMat);
      const r = 3.05 + crackLen * 0.42;
      fissure.position.set(Math.cos(ang) * r, 0.01, Math.sin(ang) * r);
      fissure.rotation.y = -ang + Math.PI / 2 + ((i % 3) - 1) * 0.22;
      craterGroup.add(fissure);
    }

    // 3. Upturned broken concrete slabs framing the crater rim (18 jagged concrete plates)
    const rimSlabs = 18;
    for (let i = 0; i < rimSlabs; i++) {
      const ang = (i / rimSlabs) * Math.PI * 2;
      const w = 1.05 + (i % 3) * 0.25;
      const d = 0.85 + ((i + 1) % 3) * 0.22;
      const h = 0.24 + (i % 2) * 0.08;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.crackedConcreteMat);
      const r = 2.88 + (i % 3) * 0.16;
      slab.position.set(Math.cos(ang) * r, 0.04 + (i % 3) * 0.05, Math.sin(ang) * r);
      slab.rotation.y = -ang + Math.PI / 2;
      // Tilt outward slightly as if blown upward from beneath
      slab.rotation.x = -0.22 - (i % 3) * 0.08;
      craterGroup.add(slab);
    }

    // 4. Exposed bent steel rebar rods jutting inward from fractured concrete edge
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + 0.11;
      const rodLen = 0.75 + (i % 3) * 0.28;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, rodLen, 6), this.rustRebarMat);
      const r = 2.62;
      rod.position.set(Math.cos(ang) * r, -0.04 + (i % 2) * 0.08, Math.sin(ang) * r);
      rod.rotation.z = Math.PI / 2 + (i % 3) * 0.22;
      rod.rotation.y = -ang;
      craterGroup.add(rod);
    }

    // 5. Scattered angular broken concrete debris chunks around rim (radius 3.2m .. 4.1m)
    // Leaves >= 4.5m clear open arena ring beyond rubble
    const rubbleGeo = new THREE.DodecahedronGeometry(0.32, 0);
    for (let i = 0; i < 22; i++) {
      const ang = (i * 1.618 * Math.PI) % (Math.PI * 2);
      const r = 3.25 + (i % 4) * 0.22;
      const chunk = new THREE.Mesh(rubbleGeo, this.crackedConcreteMat);
      const sx = 0.7 + (i % 3) * 0.45;
      const sy = 0.35 + (i % 2) * 0.25;
      const sz = 0.65 + ((i + 1) % 3) * 0.35;
      chunk.scale.set(sx, sy, sz);
      chunk.position.set(Math.cos(ang) * r, sy * 0.16, Math.sin(ang) * r);
      chunk.rotation.set(i * 0.5, ang, i * 0.3);
      craterGroup.add(chunk);
    }

    // 6. Invisible cylindrical pit collider matching craterCollisionRadius so player can't walk into pit
    const pitBlocker = new THREE.Mesh(
      new THREE.CylinderGeometry(ROOM4_CONFIG.craterCollisionRadius, ROOM4_CONFIG.craterCollisionRadius, 2.4, 16),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    pitBlocker.name = 'Room4CraterCollider';
    pitBlocker.position.set(0, 1.2, 0);
    craterGroup.add(pitBlocker);
    this.colliders.push(pitBlocker);

    this.group.add(craterGroup);
  }

  // =========================================================================
  // BACK OF ROOM: RAISED CONTROL DESK AREA WITH EMPTY SPOT FOR FINAL SWITCH
  // =========================================================================

  _buildBackControlDeskArea() {
    const cfg = ROOM4_CONFIG.deskPlatform;
    const areaGroup = new THREE.Group();
    areaGroup.name = 'Room4BackControlDeskArea';
    areaGroup.position.set(cfg.centerX, 0, cfg.centerZ);

    // 1. Raised reinforced concrete/steel platform (+0.75m height)
    const platBase = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width, cfg.height, cfg.depth),
      this.concreteWallMat
    );
    platBase.position.set(0, cfg.height / 2, 0);
    areaGroup.add(platBase);

    // Solid under-platform front/side colliders excluding the two staircase chutes (X: [-4.05..-1.95] & [+1.95..+4.05])
    // so sprinting up the stairs never hits a hidden vertical lip at the top step
    const underSegs = [
      { w: 1.95, x: -5.025 }, // Outer left wing
      { w: 3.90, x: 0.0 },    // Center section between stairs
      { w: 1.95, x: 5.025 },  // Outer right wing
    ];
    for (const seg of underSegs) {
      const underBox = new THREE.Mesh(new THREE.BoxGeometry(seg.w, cfg.height, cfg.depth), this.concreteWallMat);
      underBox.position.set(seg.x, cfg.height / 2, 0);
      underBox.visible = false;
      areaGroup.add(underBox);
      this.colliders.push(underBox);
    }

    const platDeck = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width - 0.1, 0.04, cfg.depth - 0.1),
      this.deckMat
    );
    platDeck.position.set(0, cfg.height + 0.02, 0);
    platDeck.userData.isWalkableStep = true;
    areaGroup.add(platDeck);
    this.colliders.push(platDeck);

    // Hazard trim along front edge
    const frontTrim = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width + 0.04, 0.12, 0.10),
      this.hazardMat
    );
    frontTrim.position.set(0, cfg.height - 0.04, -cfg.depth / 2 - 0.02);
    areaGroup.add(frontTrim);

    // 2. Dual Wide Walkable Steel Staircases on front-left & front-right (X = -3.0 and X = +3.0)
    const stairZFront = -cfg.depth / 2; // -1.80 relative to platform center
    const numSteps = 3;
    const stepRise = cfg.height / numSteps; // 0.25m per step (<= 0.45m walkable!)
    const stepRun = 0.48;
    const stairW = 2.10;
    const stairRunLen = numSteps * stepRun; // 1.44m
    const stairDiagLen = Math.hypot(cfg.height, stairRunLen); // 1.624m
    const stairPitchAngle = Math.atan2(cfg.height, stairRunLen); // ~0.480 rad
    const stairStartZ = stairZFront - stairRunLen; // -3.24

    // Platform guardrail Z aligns to stair top landing
    const platRailZ = -cfg.depth / 2 + 0.08; // -1.72
    const handrailRunLen = platRailZ - stairStartZ; // 1.52m
    const handrailDiagLen = Math.hypot(cfg.height, handrailRunLen);
    const handrailPitch = Math.atan2(cfg.height, handrailRunLen);

    for (const sx of [-3.0, 3.0]) {
      // Smooth invisible walkable ramp so climbing/descending stairs is seamless
      const smoothRamp = new THREE.Mesh(
        new THREE.BoxGeometry(stairW - 0.08, 0.08, stairDiagLen),
        this.steelMat
      );
      smoothRamp.position.set(sx, cfg.height / 2 - 0.04, stairZFront - stairRunLen / 2);
      smoothRamp.rotation.x = -stairPitchAngle;
      smoothRamp.visible = false;
      smoothRamp.userData.isWalkableStep = true;
      areaGroup.add(smoothRamp);
      this.colliders.push(smoothRamp);

      for (let s = 0; s < numSteps; s++) {
        const yTop = (s + 1) * stepRise;
        const zCenter = stairZFront - (numSteps - s - 0.5) * stepRun;
        const stepMesh = new THREE.Mesh(
          new THREE.BoxGeometry(stairW, yTop, stepRun + 0.02),
          this.deckMat
        );
        stepMesh.position.set(sx, yTop / 2, zCenter);
        stepMesh.userData.isWalkableStep = true;
        areaGroup.add(stepMesh);
        this.colliders.push(stepMesh);

        const nose = new THREE.Mesh(
          new THREE.BoxGeometry(stairW, 0.03, 0.06),
          this.craneYellowMat
        );
        nose.position.set(sx, yTop + 0.015, zCenter - stepRun / 2 + 0.03);
        areaGroup.add(nose);
      }

      // Properly sloped side stringers & yellow tubular staircase handrails
      for (const side of [-1, 1]) {
        const railX = sx + side * (stairW / 2 + 0.04);

        // Side steel stringer beam (negative X rotation slopes UP toward +Z platform)
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, stairDiagLen + 0.08), this.steelMat);
        stringer.position.set(railX, cfg.height / 2 - 0.06, stairZFront - stairRunLen / 2);
        stringer.rotation.x = -stairPitchAngle;
        areaGroup.add(stringer);

        // Sloped top & mid yellow handrails connecting bottom post cleanly to platform guardrail
        const railMidZ = (stairStartZ + platRailZ) / 2;
        const topRail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, handrailDiagLen, 8),
          this.craneYellowMat
        );
        topRail.rotation.x = Math.PI / 2 - handrailPitch;
        topRail.position.set(railX, cfg.height / 2 + 1.05, railMidZ);
        areaGroup.add(topRail);

        const midRail = new THREE.Mesh(
          new THREE.CylinderGeometry(0.026, 0.026, handrailDiagLen, 8),
          this.craneYellowMat
        );
        midRail.rotation.x = Math.PI / 2 - handrailPitch;
        midRail.position.set(railX, cfg.height / 2 + 0.55, railMidZ);
        areaGroup.add(midRail);

        // Bottom & middle vertical stanchion posts anchored on stair edge
        const bottomPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.08, 8), this.craneYellowMat);
        bottomPost.position.set(railX, 0.54, stairStartZ + 0.04);
        areaGroup.add(bottomPost);

        const midPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.08, 8), this.craneYellowMat);
        midPost.position.set(railX, cfg.height * 0.5 + 0.54, (stairStartZ + platRailZ) / 2);
        areaGroup.add(midPost);

        // Solid invisible vertical barrier hitbox along staircase railing
        const stairRailBarrierH = cfg.height + 1.35;
        const stairRailBarrier = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, stairRailBarrierH, handrailRunLen + 0.16),
          this.craneYellowMat
        );
        stairRailBarrier.position.set(railX, stairRailBarrierH / 2 - 0.10, railMidZ);
        stairRailBarrier.visible = false;
        stairRailBarrier.userData.isRailingBarrier = true;
        areaGroup.add(stairRailBarrier);
        this.colliders.push(stairRailBarrier);
      }
    }

    // 3. Yellow Safety Railings enclosing platform (openings at X = [-4.09..-1.91] and [+1.91..+4.09] for stairs)
    const railSegments = [
      // Center front guardrail between the two stairways
      { x1: -1.91, z1: platRailZ, x2: 1.91, z2: platRailZ },
      // West side guardrail
      { x1: -cfg.width / 2 + 0.08, z1: platRailZ, x2: -cfg.width / 2 + 0.08, z2: cfg.depth / 2 - 0.08 },
      // East side guardrail
      { x1: cfg.width / 2 - 0.08, z1: platRailZ, x2: cfg.width / 2 - 0.08, z2: cfg.depth / 2 - 0.08 },
      // Outer left front wing
      { x1: -cfg.width / 2 + 0.08, z1: platRailZ, x2: -4.09, z2: platRailZ },
      // Outer right front wing
      { x1: 4.09, z1: platRailZ, x2: cfg.width / 2 - 0.08, z2: platRailZ },
    ];
    railSegments.forEach((seg) => this._addRailingSegment(areaGroup, seg.x1, cfg.height, seg.z1, seg.x2, seg.z2, 1.05));

    // 4. Unified Wall-Connected Control Desk Bench + Main Switchboard Pedestal (flush to South wall)
    const deskY = cfg.height; // 0.75
    const backWallLocalZ = this.depth / 2 - cfg.centerZ; // 9.05 - 7.15 = +1.90
    const deskDepth = 1.20; // Spans cleanly to backWallLocalZ = +1.90
    const deskZ = backWallLocalZ - deskDepth / 2; // +1.30 (Z_hall = 8.45), front edge +0.70

    // Left Wing Console (-2.37, flush to South wall & joined seamlessly to center pedestal)
    const leftWingBody = new THREE.Mesh(new THREE.BoxGeometry(2.80, 0.95, deskDepth), this.steelMat);
    leftWingBody.position.set(-2.37, deskY + 0.475, deskZ);
    areaGroup.add(leftWingBody);
    this.colliders.push(leftWingBody);

    const leftSloped = new THREE.Mesh(new THREE.BoxGeometry(2.40, 0.18, 0.68), this.castIronMat);
    leftSloped.position.set(-2.37, deskY + 1.02, deskZ - 0.08);
    leftSloped.rotation.x = 0.24;
    areaGroup.add(leftSloped);

    const leftMonBox = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.60, 0.44), this.steelMat);
    leftMonBox.position.set(-2.37, deskY + 1.42, deskZ + 0.24);
    areaGroup.add(leftMonBox);

    const leftScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), this.crtTelemetryMat);
    leftScreen.rotation.y = Math.PI;
    leftScreen.position.set(-2.37, deskY + 1.42, deskZ + 0.01);
    areaGroup.add(leftScreen);

    for (let b = -0.7; b <= 0.7; b += 0.35) {
      const btn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8),
        b < 0 ? this.greenExitMat : this.amberBeaconMat
      );
      btn.position.set(-2.37 + b, deskY + 1.12, deskZ - 0.28);
      areaGroup.add(btn);
    }

    // Right Wing Bench & Outer Telemetry Console (flat surface behind/under Wall Lever at X = +1.42; CRT shifted outer right at +2.85)
    const rightWingBody = new THREE.Mesh(new THREE.BoxGeometry(2.80, 0.95, deskDepth), this.steelMat);
    rightWingBody.position.set(2.37, deskY + 0.475, deskZ);
    areaGroup.add(rightWingBody);
    this.colliders.push(rightWingBody);

    // Continuous brushed steel benchtop across right wing flush into South wall
    const rightBenchTop = new THREE.Mesh(new THREE.BoxGeometry(2.78, 0.04, deskDepth - 0.02), this.pipeSilverMat);
    rightBenchTop.position.set(2.37, deskY + 0.95, deskZ);
    areaGroup.add(rightBenchTop);

    const rightSloped = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.18, 0.68), this.castIronMat);
    rightSloped.position.set(2.88, deskY + 1.02, deskZ - 0.08);
    rightSloped.rotation.x = 0.24;
    areaGroup.add(rightSloped);

    const rightMonBox = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.60, 0.44), this.steelMat);
    rightMonBox.position.set(2.88, deskY + 1.42, deskZ + 0.24);
    areaGroup.add(rightMonBox);

    const rightScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), this.crtTelemetryMat);
    rightScreen.rotation.y = Math.PI;
    rightScreen.position.set(2.88, deskY + 1.42, deskZ + 0.01);
    areaGroup.add(rightScreen);

    for (let b = -0.52; b <= 0.52; b += 0.34) {
      const btn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8),
        b < 0 ? this.greenExitMat : this.amberBeaconMat
      );
      btn.position.set(2.88 + b, deskY + 1.12, deskZ - 0.28);
      areaGroup.add(btn);
    }

    // 5. MAIN SWITCHBOARD PEDESTAL BAY WITH UPLOADED 3D MODEL (CONNECTED FLUSH TO SOUTH WALL)
    this.finalSwitchBayGroup = new THREE.Group();
    this.finalSwitchBayGroup.name = 'FinalSwitchMountBay';
    this.finalSwitchBayGroup.position.set(0, deskY, deskZ);

    const centerPedestal = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.95, deskDepth), this.castIronMat);
    centerPedestal.position.set(0, 0.475, 0);
    this.finalSwitchBayGroup.add(centerPedestal);
    this.colliders.push(centerPedestal);

    // Clean flat top mounting deck (top surface Y = 0.97 above platform -> 1.72m local)
    const switchDeckPlate = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM4_CONFIG.finalSwitchSpot.clearWidth, 0.04, ROOM4_CONFIG.finalSwitchSpot.clearDepth),
      this.pipeSilverMat
    );
    switchDeckPlate.name = 'FinalSwitchMountDeck';
    switchDeckPlate.position.set(0, 0.95, 0);
    this.finalSwitchBayGroup.add(switchDeckPlate);

    const padBorderF = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.025, 0.06), this.hazardMat);
    padBorderF.position.set(0, 0.97, -0.50);
    this.finalSwitchBayGroup.add(padBorderF);
    const padBorderB = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.025, 0.06), this.hazardMat);
    padBorderB.position.set(0, 0.97, 0.50);
    this.finalSwitchBayGroup.add(padBorderB);

    // Wall-bolted rear steel cable chase uniting Left Wing, Center Pedestal, and Right Wing flush to South wall
    const rearCableChase = new THREE.Mesh(new THREE.BoxGeometry(7.52, 0.20, 0.16), this.castIronMat);
    rearCableChase.position.set(0, 1.05, deskDepth / 2 - 0.08);
    this.finalSwitchBayGroup.add(rearCableChase);

    // Wall-mounted steel power backplate & busbar housing connecting switchboard cabinet directly to the South wall
    const wallBusBacking = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.02, 0.26), this.steelMat);
    wallBusBacking.position.set(0, 1.46, deskDepth / 2 - 0.13);
    this.finalSwitchBayGroup.add(wallBusBacking);

    const wallBusTrim = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.10, 0.30), this.castIronMat);
    wallBusTrim.position.set(0, 1.98, deskDepth / 2 - 0.15);
    this.finalSwitchBayGroup.add(wallBusTrim);

    // Short vertical steel riser conduits + wall junction box sitting cleanly BELOW the wall sign
    for (const cx of [-0.52, 0.52]) {
      const busPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.44, 10), this.steelMat);
      busPipe.position.set(cx, 2.22, deskDepth / 2 - 0.08);
      this.finalSwitchBayGroup.add(busPipe);

      const wallFlange = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.16), this.castIronMat);
      wallFlange.position.set(cx, 2.46, deskDepth / 2 - 0.08);
      this.finalSwitchBayGroup.add(wallFlange);
    }

    this._loadMainSwitchboard(this.finalSwitchBayGroup);
    areaGroup.add(this.finalSwitchBayGroup);

    // 6. INTERACTIVE WALL BREAKER LEVER MOUNTED RIGHT NEXT TO THE UPLOADED 3D SWITCHBOARD
    this._buildWallLever(areaGroup);

    // Back Wall Sign directly above Main Switchboard & Wall Lever (completely unobstructed)
    const switchSignMat = this._createSignMaterial(
      'FINAL SHUTDOWN CONTROL BAY',
      'MAIN SWITCHBOARD — PULL WALL LEVER [E]',
      '#0f172a',
      '#facc15'
    );
    const switchSign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.78), switchSignMat);
    switchSign.rotation.y = Math.PI; // Faces North (-Z)
    switchSign.position.set(0, 3.65, backWallLocalZ - 0.08);
    areaGroup.add(switchSign);

    this.group.add(areaGroup);
  }

  /**
   * Loads the uploaded Draco-compressed switchboard GLB onto the center pedestal bay.
   * @param {THREE.Group} parentGroup
   */
  _loadMainSwitchboard(parentGroup) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    loader.setDRACOLoader(dracoLoader);

    const candidateUrls = [
      '/models/power_plant_switchboard_1-compressed-compressed.glb',
      '/power_plant_switchboard_1-compressed-compressed.glb',
    ];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('Sector 4 switchboard GLB failed to load.');
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          model.name = 'Room4MainSwitchboardGLB';
          model.updateMatrixWorld(true);

          const rawBox = new THREE.Box3().setFromObject(model);
          const rawSize = new THREE.Vector3();
          const rawCenter = new THREE.Vector3();
          rawBox.getSize(rawSize);
          rawBox.getCenter(rawCenter);

          // Scale cleanly onto the 1.72m x 0.96m center pedestal bay and rotate 180deg so gauges face North (-Z)
          const scaleX = rawSize.x > 0 ? 1.66 / rawSize.x : 1.0;
          const scaleZ = rawSize.z > 0 ? 0.94 / rawSize.z : 1.0;
          const scale = Math.min(scaleX, scaleZ);

          const holder = new THREE.Group();
          holder.name = 'Room4MainSwitchboardHolder';
          holder.rotation.y = Math.PI;
          model.scale.setScalar(scale);
          // Center horizontally on mount pad and tuck raw scan base skirt flush into Y = 0.97 deck
          model.position.set(
            -rawCenter.x * scale,
            0.945 - rawBox.min.y * scale,
            -rawCenter.z * scale
          );

          model.traverse((child) => {
            if (child.isMesh) {
              child.frustumCulled = true;
              child.castShadow = true;
              child.receiveShadow = true;
            }
          });

          holder.add(model);
          this.switchboardMesh = holder;
          parentGroup.add(holder);
          dracoLoader.dispose();
          console.log('Sector 4 Main Switchboard GLB loaded successfully!');
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  /**
   * Builds an interactive heavy industrial wall breaker lever on the South wall
   * directly beside the uploaded 3D main switchboard model. Pressing [E] pulls it down.
   * @param {THREE.Group} areaGroup
   */
  _buildWallLever(areaGroup) {
    const cfg = ROOM4_CONFIG.deskPlatform;
    const backWallLocalZ = this.depth / 2 - cfg.centerZ; // 9.05 - 7.15 = +1.90
    const leverX = 1.42; // Directly next to center main switchboard GLB
    const leverY = cfg.height + 1.56; // 2.31m above hall floor (cleanly above desk top at 1.70m)
    const leverZ = backWallLocalZ - 0.14; // Flush on inner face of South concrete wall

    this.wallLeverGroup = new THREE.Group();
    this.wallLeverGroup.name = 'Room4WallLeverAssembly';
    this.wallLeverGroup.position.set(leverX, leverY, leverZ);

    // 1. Cast-iron heavy switchgear housing + mounting plate
    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.22, 0.06), this.steelMat);
    backPlate.position.set(0, 0, 0.09);
    this.wallLeverGroup.add(backPlate);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.08, 0.24), this.castIronMat);
    housing.position.set(0, 0, -0.02);
    this.wallLeverGroup.add(housing);
    this.colliders.push(housing);

    // Yellow hazard trim top & bottom
    for (const ty of [-0.49, 0.49]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.07, 0.03), this.hazardMat);
      strip.position.set(0, ty, -0.15);
      this.wallLeverGroup.add(strip);
    }

    // Faceplate label mounted cleanly above lever throw arc
    const plateMat = this._createSignMaterial('MAIN BREAKER', 'PRESS [E] TO PULL DOWN', '#0f172a', '#facc15');
    const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.18), plateMat);
    plateMesh.rotation.y = Math.PI; // Face North (-Z)
    plateMesh.position.set(0, 0.36, -0.155);
    this.wallLeverGroup.add(plateMesh);

    // Armed (Red) & Engaged (Green) Indicator Lamps cleanly between nameplate and lever pivot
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
    redLamp.position.set(-0.16, 0.19, -0.15);
    this.wallLeverGroup.add(redLamp);

    const greenLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.06, 12), this.wallLeverEngagedLedMat);
    greenLamp.rotation.x = Math.PI / 2;
    greenLamp.position.set(0.16, 0.19, -0.15);
    this.wallLeverGroup.add(greenLamp);

    // Mechanical vertical slot plate on lower housing front face
    const slotPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.04), this.steelMat);
    slotPlate.position.set(0, -0.18, -0.145);
    this.wallLeverGroup.add(slotPlate);

    // 2. Pivoting Lever Handle Arm (starts UP & OUT at rotation.x = -0.78, sweeps DOWN to -2.20 on [E])
    this.wallLeverPivot = new THREE.Group();
    this.wallLeverPivot.name = 'Room4WallLeverPivot';
    this.wallLeverPivot.position.set(0, -0.18, -0.17);
    this.wallLeverPivot.rotation.x = -0.78; // Initial UP position clear of nameplate and LEDs

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.070, 0.070, 0.14, 12), this.chromeMat);
    hub.rotation.z = Math.PI / 2;
    this.wallLeverPivot.add(hub);

    const armShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.46, 10), this.chromeMat);
    armShaft.position.set(0, 0.23, 0);
    this.wallLeverPivot.add(armShaft);

    // Bright red T-bar grip handle at tip of lever
    const tGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.32, 12), this.redPipeMat);
    tGrip.rotation.z = Math.PI / 2;
    tGrip.position.set(0, 0.46, 0);
    this.wallLeverPivot.add(tGrip);

    this.wallLeverGroup.add(this.wallLeverPivot);
    areaGroup.add(this.wallLeverGroup);

    // 3. Direct Armored Conduit Coupling Wall Lever Right Into Main Switchboard Backplate & Desk
    const linkStartX = 0.86;
    const linkEndX = leverX - 0.33;
    const linkLen = linkEndX - linkStartX;
    const horizPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, linkLen + 0.14, 10), this.redPipeMat);
    horizPipe.rotation.z = Math.PI / 2;
    horizPipe.position.set((linkStartX + linkEndX) / 2, leverY - 0.18, backWallLocalZ - 0.10);
    areaGroup.add(horizPipe);

    // Vertical drop conduit straight down from lever housing into the steel benchtop
    const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.25, 10), this.redPipeMat);
    dropPipe.position.set(leverX, cfg.height + 1.04, backWallLocalZ - 0.10);
    areaGroup.add(dropPipe);
  }

  /**
   * Triggers the Sector 4 wall lever to pull smoothly downward.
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
    return true;
  }

  /**
   * Checks whether player is close enough to either the wall lever or main switchboard desk to press [E].
   * @param {THREE.Vector3} playerWorldPos
   * @returns {boolean}
   */
  isNearWallLever(playerWorldPos) {
    const distLever = Math.hypot(
      playerWorldPos.x - this.wallLeverWorldPos.x,
      playerWorldPos.z - this.wallLeverWorldPos.z
    );
    const distSwitch = Math.hypot(
      playerWorldPos.x - this.mainSwitchWorldPos.x,
      playerWorldPos.z - this.mainSwitchWorldPos.z
    );
    return distLever < 3.0 || (distSwitch < 2.25 && playerWorldPos.y >= this.origin.y + 0.5);
  }

  _addRailingSegment(parent, x1, baseY, z1, x2, z2, height = 1.05) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const angle = Math.atan2(dx, dz);

    const railGroup = new THREE.Group();
    railGroup.position.set((x1 + x2) / 2, baseY, (z1 + z2) / 2);
    railGroup.rotation.y = angle;

    for (const ry of [height, height * 0.52]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, len, 8), this.craneYellowMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.y = ry;
      railGroup.add(bar);
    }

    const numPosts = Math.max(2, Math.round(len / 1.4) + 1);
    for (let i = 0; i < numPosts; i++) {
      const pz = -len / 2 + (i / (numPosts - 1)) * len;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, height, 8), this.craneYellowMat);
      post.position.set(0, height / 2, pz);
      railGroup.add(post);
    }

    // Solid invisible guardrail barrier collider on platform edge
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 0.35, len + 0.12), this.craneYellowMat);
    barrier.position.set(0, (height + 0.25) / 2, 0);
    barrier.visible = false;
    barrier.userData.isRailingBarrier = true;
    railGroup.add(barrier);
    this.colliders.push(barrier);

    parent.add(railGroup);
  }

  // =========================================================================
  // CRACKED GLASS OBSERVATION BOOTHS & HIDING PARTITIONS (CLEAR WALKWAYS)
  // =========================================================================

  _buildCrackedGlassBooths() {
    // Two walk-through safety/observation booths set in the outer flanks (X = +10.2 and X = -10.8)
    // leaving 4.5m+ open arena around the crater and >= 2.6m clear perimeter lanes around walls.
    const booths = [
      { x: 9.8, z: -2.2, rotY: -0.18, label: 'HEALTH PHYSICS BOOTH 01' },
      { x: -10.6, z: 2.6, rotY: 0.25, label: 'RADIATION MONITORING STATION' },
    ];

    booths.forEach((b) => {
      const booth = new THREE.Group();
      booth.position.set(b.x, 0, b.z);
      booth.rotation.y = b.rotY;

      const bw = 3.2;
      const bd = 2.6;
      const bh = 2.95;

      // Corner structural steel posts
      for (const px of [-bw / 2, bw / 2]) {
        for (const pz of [-bd / 2, bd / 2]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, bh, 0.14), this.steelMat);
          post.position.set(px, bh / 2, pz);
          booth.add(post);
        }
      }

      // Roof cap
      const roof = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.16, 0.14, bd + 0.16), this.steelMat);
      roof.position.set(0, bh + 0.05, 0);
      booth.add(roof);

      // Solid waist-high side knee-walls (front & back open doorways for smooth kiting/hiding!)
      for (const side of [-1, 1]) {
        const knee = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, bd - 0.14), this.concreteWallMat);
        knee.position.set(side * (bw / 2), 0.525, 0);
        booth.add(knee);
        this.colliders.push(knee);

        // Cracked Glass Window Panes above knee wall
        const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(bd - 0.24, 1.45), this.crackedGlassMat);
        glassPane.rotation.y = Math.PI / 2;
        glassPane.position.set(side * (bw / 2), 1.80, 0);
        booth.add(glassPane);

        // Jagged broken glass shard triangles sticking from frame
        for (const sz of [-0.55, 0.45]) {
          const shard = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 3), this.glassMat);
          shard.position.set(side * (bw / 2), 1.24, sz);
          shard.rotation.set(0.3, 0, side * 0.18);
          booth.add(shard);
        }
      }

      // Small desk & flickering console inside booth
      const desk = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.85, 1.75), this.castIronMat);
      desk.position.set(bw / 2 - 0.55, 0.425, 0);
      booth.add(desk);
      this.colliders.push(desk);

      const mon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.52), this.steelMat);
      mon.position.set(bw / 2 - 0.52, 1.06, 0.2);
      booth.add(mon);

      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.34), this.crtTelemetryMat);
      scr.rotation.y = -Math.PI / 2;
      scr.position.set(bw / 2 - 0.74, 1.06, 0.2);
      booth.add(scr);

      const signMat = this._createSignMaterial(b.label, 'SHATTERED CONTAINMENT GLAZING', '#0f172a', '#38bdf8');
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.34), signMat);
      sign.rotation.y = Math.PI;
      sign.position.set(0, bh - 0.18, -bd / 2 - 0.04);
      booth.add(sign);

      this.group.add(booth);
    });
  }

  // =========================================================================
  // CONNECTED PIPES, SURGE TANKS, SWITCHGEAR & RAILINGS (ZERO FLOATING PIPES)
  // =========================================================================

  _buildMachineryAndPiping() {
    const W = this.width;
    const D = this.depth;

    // 1. East-Wall & West-Wall Long Pipe Runs anchored cleanly from North Wall to South Wall
    //    with wall penetration collars & column pipe brackets
    const pipeSpecs = [
      // West wall headers
      { x: -W / 2 + 0.95, y: 3.6, r: 0.24, mat: this.waterPipeMat },
      { x: -W / 2 + 0.95, y: 4.5, r: 0.28, mat: this.pipeSilverMat },
      // East wall headers
      { x: W / 2 - 0.95, y: 3.8, r: 0.30, mat: this.pipeSilverMat },
      { x: W / 2 - 0.95, y: 4.9, r: 0.24, mat: this.redPipeMat },
    ];

    pipeSpecs.forEach((p) => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, D, 14), p.mat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(p.x, p.y, 0);
      this.group.add(pipe);

      // Penetration collars flush at North & South walls
      for (const wz of [-D / 2 + 0.18, D / 2 - 0.18]) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.14, p.r + 0.14, 0.36, 14), this.steelMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(p.x, p.y, wz);
        this.group.add(collar);
      }

      // Steel wall brackets every 4.5m anchoring pipe directly into side wall
      const wallSign = p.x < 0 ? -1 : 1;
      for (let bz = -6.5; bz <= 6.5; bz += 4.33) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.18), this.steelMat);
        bracket.position.set(p.x + wallSign * 0.45, p.y - p.r - 0.08, bz);
        this.group.add(bracket);
      }
    });

    // 2. High-Level Overhead Cross-Hall Coolant Header (Y = 10.8m, Z = +5.0m) anchored wall-to-wall
    //    with vertical flanged drop risers connecting directly down into West & East pipe headers
    const crossPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, W, 16), this.pipeSilverMat);
    crossPipe.rotation.z = Math.PI / 2;
    crossPipe.position.set(0, 10.8, 5.0);
    this.group.add(crossPipe);

    for (const wx of [-W / 2 + 0.2, W / 2 - 0.2]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.4, 16), this.steelMat);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(wx, 10.8, 5.0);
      this.group.add(collar);
    }
    for (const [rx, lowerY] of [[-W / 2 + 0.95, 4.5], [W / 2 - 0.95, 3.8]]) {
      const dropH = 10.8 - lowerY;
      const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, dropH, 14), this.pipeSilverMat);
      dropPipe.position.set(rx, lowerY + dropH / 2, 5.0);
      this.group.add(dropPipe);

      const tee = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.42, 14), this.steelMat);
      tee.position.set(rx, 10.8, 5.0);
      this.group.add(tee);
    }
    for (const hx of [-9.0, 0.0, 9.0]) {
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6.8, 8), this.steelMat);
      hanger.position.set(hx, 14.3, 5.0);
      this.group.add(hanger);
    }

    // 3. West-Wall Borated Water Surge Tanks (X = -15.0, Z = -4.2 and Z = +5.0)
    //    Connected directly via flanged tee branches to the West-wall headers!
    for (const tz of [-4.2, 5.0]) {
      const tankGroup = new THREE.Group();
      tankGroup.position.set(-14.6, 0, tz);

      const saddle = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 2.2), this.concreteWallMat);
      saddle.position.y = 0.275;
      tankGroup.add(saddle);
      this.colliders.push(saddle);

      const vessel = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 3.6, 18), this.waterPipeMat);
      vessel.position.y = 2.35;
      tankGroup.add(vessel);
      this.colliders.push(vessel);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 12), this.waterPipeMat);
      cap.position.y = 4.15;
      tankGroup.add(cap);

      // Horizontal branch pipe connecting tank into West header at local X = -1.85, Y = 3.6
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 12), this.waterPipeMat);
      branch.rotation.z = Math.PI / 2;
      branch.position.set(-1.1, 3.6, 0);
      tankGroup.add(branch);

      // Red manual gate valve handwheel facing aisle
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), this.chromeMat);
      stem.rotation.z = Math.PI / 2;
      stem.position.set(1.05, 1.55, 0);
      tankGroup.add(stem);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 16), this.redPipeMat);
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(1.30, 1.55, 0);
      tankGroup.add(wheel);

      this.group.add(tankGroup);
    }

    // 4. East-Bay Electrical Control Panels & Primary Coolant Pump Skids (X = +14.6)
    //    Leaves open walkway between X = +12.5 booths and X = +3.5 crater
    for (let i = 0; i < 4; i++) {
      const pz = -5.4 + i * 2.6;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.35, 2.1), this.steelMat);
      panel.position.set(14.8, 1.175, pz);
      this.group.add(panel);
      this.colliders.push(panel);

      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 2.15), this.crtTelemetryMat);
      face.rotation.y = -Math.PI / 2;
      face.position.set(14.24, 1.25, pz);
      this.group.add(face);

      // Conduit riser connecting top of cabinet straight into East cable tray (Y = 4.4)
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 8), this.chromeMat);
      riser.position.set(15.2, 3.35, pz);
      this.group.add(riser);
    }
  }

  // =========================================================================
  // WIRES, CABLE TRAYS & FALLEN CONCRETE DEBRIS
  // =========================================================================

  _buildWiresAndDebris() {
    const W = this.width;
    const D = this.depth;

    // 1. Perimeter Steel Cable Trays at Y = 4.4m
    for (const side of [-1, 1]) {
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, D - 1.2), this.steelMat);
      tray.position.set(side * (W / 2 - 1.45), 4.4, 0);
      this.group.add(tray);

      const bundle = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, D - 1.2), this.wireMat);
      bundle.position.set(side * (W / 2 - 1.45), 4.47, 0);
      this.group.add(bundle);
    }

    // 2. Sagged Electrical Cable Loops (anchored cleanly at BOTH ends inside West & East cable trays at Y = 4.4)
    const trayOffsetX = W / 2 - 1.45; // 15.95m
    const wireLoops = [
      // West cable tray sagged loops
      [
        new THREE.Vector3(-trayOffsetX, 4.4, -5.5),
        new THREE.Vector3(-trayOffsetX + 0.55, 3.25, -3.5),
        new THREE.Vector3(-trayOffsetX, 4.4, -1.5),
      ],
      [
        new THREE.Vector3(-trayOffsetX, 4.4, 1.5),
        new THREE.Vector3(-trayOffsetX + 0.65, 3.05, 3.6),
        new THREE.Vector3(-trayOffsetX, 4.4, 5.5),
      ],
      // East cable tray sagged loops (no suspended mid-air wire ends)
      [
        new THREE.Vector3(trayOffsetX, 4.4, -5.2),
        new THREE.Vector3(trayOffsetX - 0.55, 3.30, -3.3),
        new THREE.Vector3(trayOffsetX, 4.4, -1.4),
      ],
      [
        new THREE.Vector3(trayOffsetX, 4.4, 1.4),
        new THREE.Vector3(trayOffsetX - 0.50, 3.35, 3.4),
        new THREE.Vector3(trayOffsetX, 4.4, 5.4),
      ],
    ];

    wireLoops.forEach((pts, idx) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const wireMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.045, 7, false), this.wireMat);
      wireMesh.name = `Room4CableLoop_${idx}`;
      wireMesh.userData.endpoints = [pts[0], pts[pts.length - 1]];
      this.group.add(wireMesh);
    });

    // 3. Fallen Wall/Ceiling Debris & Damaged Drum Clusters tucked near corners/columns (walkways stay clear)
    const debrisGeo = new THREE.DodecahedronGeometry(0.36, 0);
    const debrisClusters = [
      { x: -15.6, z: -7.8 },
      { x: 15.6, z: -7.5 },
      { x: -15.4, z: 7.8 },
      { x: 15.4, z: 7.4 },
      { x: -6.8, z: 7.8 },
      { x: 6.8, z: 7.8 },
    ];
    debrisClusters.forEach((dc, ci) => {
      for (let k = 0; k < 4; k++) {
        const piece = new THREE.Mesh(debrisGeo, this.crackedConcreteMat);
        const s = 0.55 + (k % 3) * 0.35;
        piece.scale.set(s * 1.2, s * 0.55, s);
        piece.position.set(
          dc.x + ((k % 2) - 0.5) * 0.9,
          s * 0.2,
          dc.z + (k > 1 ? 0.5 : -0.4)
        );
        piece.rotation.set(ci + k, k * 1.1, ci * 0.4);
        this.group.add(piece);
      }
    });
  }

  // =========================================================================
  // INDUSTRIAL WARNING SIGNS
  // =========================================================================

  _buildWarningSigns() {
    const D = this.depth;
    const signs = [
      // North wall above entrance inside hall
      {
        title: 'SECTOR 04 // REACTOR HALL',
        sub: 'EXIT TO FACILITY GROUNDS',
        x: this.doorLocalX,
        y: 5.05,
        z: -D / 2 + 0.05,
        rotY: 0,
        bg: '#0f172a',
        fg: '#22c55e',
      },
      // West wall radiation warning
      {
        title: 'DANGER: EXTREME RADIATION',
        sub: 'FLOOR BREACH — CHERENKOV EMISSION ZONE',
        x: -this.width / 2 + 0.05,
        y: 3.15,
        z: 0.0,
        rotY: Math.PI / 2,
        bg: '#450a0a',
        fg: '#facc15',
      },
      // East wall electrical hazard
      {
        title: 'CAUTION // SEVERED HIGH VOLTAGE',
        sub: 'KEEP WALKWAYS CLEAR FOR EVACUATION',
        x: this.width / 2 - 0.05,
        y: 3.15,
        z: 0.5,
        rotY: -Math.PI / 2,
        bg: '#0f172a',
        fg: '#facc15',
      },
    ];

    signs.forEach((s) => {
      const mat = this._createSignMaterial(s.title, s.sub, s.bg, s.fg);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.72), mat);
      mesh.position.set(s.x, s.y, s.z);
      mesh.rotation.y = s.rotY;
      this.group.add(mesh);
    });
  }

  // =========================================================================
  // OVERSIZED INTERIOR EXIT AIRLOCK VESTIBULE
  // =========================================================================

  _buildInteriorExitVestibule() {
    const vestW = 4.2;
    const vestD = 3.2;
    const vestH = 4.5;
    const doorW = ROOM4_CONFIG.doorOpeningWidth;
    const doorH = ROOM4_CONFIG.doorOpeningHeight;

    const vest = new THREE.Group();
    vest.name = 'Room4InteriorExitVestibule';
    vest.position.set(this.doorLocalX, 0, -this.depth / 2);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(vestW, 0.4, vestD + 0.4), this.floorMat);
    floor.position.set(0, -0.2, -vestD / 2);
    vest.add(floor);
    this.colliders.push(floor);

    for (const side of [-1, 1]) {
      const sideW = new THREE.Mesh(new THREE.BoxGeometry(0.4, vestH, vestD), this.concreteWallMat);
      sideW.position.set(side * (vestW / 2), vestH / 2, -vestD / 2);
      vest.add(sideW);
      this.colliders.push(sideW);
    }

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(vestW, 0.4, vestD), this.concreteWallMat);
    ceil.position.set(0, vestH, -vestD / 2);
    vest.add(ceil);

    const endWall = new THREE.Mesh(new THREE.BoxGeometry(vestW, vestH, 0.4), this.concreteWallMat);
    endWall.position.set(0, vestH / 2, -vestD);
    vest.add(endWall);
    this.colliders.push(endWall);

    const exitFrame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.25, doorH + 0.15, 0.20), this.steelMat);
    exitFrame.position.set(0, doorH / 2, -vestD + 0.22);
    vest.add(exitFrame);

    const exitLeaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.08), this.castIronMat);
    exitLeaf.position.set(0, doorH / 2, -vestD + 0.26);
    vest.add(exitLeaf);

    const glowLeaf = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.06, doorH + 0.04, 0.03), this.whiteDoorGlowMat);
    glowLeaf.position.set(0, doorH / 2, -vestD + 0.30);
    vest.add(glowLeaf);

    const exitSign = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.38, 0.12), this.greenExitMat);
    exitSign.position.set(0, doorH + 0.24, -vestD + 0.28);
    vest.add(exitSign);

    this.group.add(vest);
  }

  // =========================================================================
  // BALANCED INDUSTRIAL & CHERENKOV LIGHTING (<= 6 POINT LIGHTS)
  // =========================================================================

  _buildLightingAndAtmosphere() {
    // 1. Oppressive horror ambient & faint high-bay rim fill
    const ambient = new THREE.AmbientLight(INTERIOR_LIGHT.roomAmbientColor, INTERIOR_LIGHT.roomAmbient);
    ambient.name = 'Room4AmbientLight';
    this.group.add(ambient);

    const hemi = new THREE.HemisphereLight(INTERIOR_LIGHT.roomHemiSky, INTERIOR_LIGHT.roomHemiGround, INTERIOR_LIGHT.roomHemi);
    this.group.add(hemi);

    const dirLight = new THREE.DirectionalLight(INTERIOR_LIGHT.roomDirColor, INTERIOR_LIGHT.roomDir);
    dirLight.position.set(8, 20, -6);
    this.group.add(dirLight);

    // 2. Central Crater Cherenkov Blue PointLight (PointLight #1)
    this.cherenkovLight = new THREE.PointLight(0x00d8ff, 2.2, 16.0, 2.0);
    this.cherenkovLight.position.set(0, 1.95, 0);
    this.group.add(this.cherenkovLight);

    // 3. Back Raised Control Desk Task PointLight (PointLight #2 - highlights switchboard spot)
    const deskLight = new THREE.PointLight(0xfef3c7, 0.65 * INTERIOR_LIGHT.lampBoost, 9.0, 2.0);
    lightFlicker.register(deskLight);
    deskLight.position.set(0, 4.0, ROOM4_CONFIG.deskPlatform.centerZ - 0.8);
    this.group.add(deskLight);

    // 4. Entrance Oversized Airlock PointLight (PointLight #3)
    const entryLight = new THREE.PointLight(0xffcf8c, 0.42 * INTERIOR_LIGHT.lampBoost, 7.0, 2.0);
    lightFlicker.register(entryLight);
    entryLight.position.set(this.doorLocalX, 3.8, -this.depth / 2 + 1.2);
    this.group.add(entryLight);

    // 5. West & East High-Bay Industrial Fill PointLights (PointLights #4 & #5)
    const westLight = new THREE.PointLight(0xbae6fd, 0.22 * INTERIOR_LIGHT.lampBoost, 14.0, 2.0);
    lightFlicker.register(westLight);
    westLight.position.set(-10.5, 11.0, 0.5);
    this.group.add(westLight);

    const eastLight = new THREE.PointLight(0xfde68a, 0.22 * INTERIOR_LIGHT.lampBoost, 14.0, 2.0);
    lightFlicker.register(eastLight);
    eastLight.position.set(10.5, 11.0, 0.5);
    this.group.add(eastLight);

    // Emissive high-bay fixture strips under main ceiling (zero extra PointLights)
    for (const fx of [-10.5, -3.5, 3.5, 10.5]) {
      for (const fz of [-4.5, 4.5]) {
        const yCeiling =
          fx >= ROOM4_CONFIG.highBayLocalMinX && fx <= ROOM4_CONFIG.highBayLocalMaxX
            ? this.highBayHeight - 0.45
            : this.mainHeight - 0.45;
        const housing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 0.55), this.steelMat);
        housing.position.set(fx, yCeiling, fz);
        this.group.add(housing);

        const lens = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.42), this.whiteDoorGlowMat);
        lens.position.set(fx, yCeiling - 0.10, fz);
        this.group.add(lens);
      }
    }
  }

  /**
   * @param {number} delta
   * @param {number} time
   */
  update(delta, time) {
    if (!this.group.visible) return;

    // Pulse Cherenkov blue crater radiation glow
    const pulse = 1.0 + Math.sin(time * 3.4) * 0.22 + Math.sin(time * 7.1) * 0.08;
    if (this.cherenkovLight) {
      this.cherenkovLight.intensity = 1.8 * pulse;
    }
    for (const ringMat of this.craterGlowRings) {
      ringMat.opacity = 0.26 + Math.sin(time * 3.4) * 0.12;
    }
    if (this.radiationPlumeMat) {
      this.radiationPlumeMat.opacity = 0.55 + Math.sin(time * 3.4) * 0.14;
    }
    for (const crtMat of this.crtMats) {
      crtMat.emissiveIntensity = 1.1 + Math.sin(time * 16.0) * 0.10;
    }

    // Smooth downward mechanical sweep of the Sector 4 wall lever when triggered
    if (this.wallLeverPivot) {
      if (this.wallLeverPulled && this.wallLeverAnimProgress < 1.0) {
        this.wallLeverAnimProgress = Math.min(1.0, this.wallLeverAnimProgress + delta * 3.2);
      } else if (this.wallLeverPulled && this.wallLeverAnimProgress >= 1.0) {
        this.wallLeverEngagedAge += delta;
      }
      // Ease-out cubic sweep from -0.78 rad (UP) down to -2.20 rad (DOWN)
      const t = this.wallLeverAnimProgress;
      const eased = 1 - Math.pow(1 - t, 3);
      this.wallLeverPivot.rotation.x = THREE.MathUtils.lerp(-0.78, -2.20, eased);
    }
  }
}
