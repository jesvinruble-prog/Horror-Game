/**
 * NUCLEAR OPACITY - ROOM 2: DARK AUXILIARY PUMP HOUSE INTERIOR
 *
 * Matches the real exterior GLB footprint and stepped roof height of
 * `piscine_et_maintenance_réacteur_B001` (dark-roofed building next to cooling towers):
 *   - Exterior footprint: X [-6.76 .. 28.01] (34.77m W) x Z [-33.69 .. -15.60] (18.08m D)
 *   - Ceiling heights: 18.0m main bay + 21.3m stepped high-bay penthouse over West-Center
 *   - Exterior door at (0.7, 6.6, -15.8) on the South wall facing +Z
 *   - Mood: Dark, damp, creepy atmosphere with a flickering main overhead work lamp,
 *     one dim sodium bulkhead lamp, deep shadowed corners, wet stained concrete,
 *     rust, peeling paint, mist, and animated dripping water
 *   - Details: Heavy industrial water pumps, connected overhead & wall pipes (all flanged),
 *     valve wheels, pressure gauges, surge water tanks, electrical boxes,
 *     high metal catwalk + stairs, and hanging cables anchored at both ends
 *   - Center floor: Open rusty drainage trench with metal grate bridges, shallow standing water,
 *     and a clearly marked empty mounting bay reserved for Fuse #3 (no fuse model placed)
 *   - Wet floor & puddles: Tracks shallow water zones so walking/sprinting triggers
 *     splashing footsteps and broadcasts player noise radius for monster hearing
 */

import * as THREE from 'three';
import { INTERIOR_LIGHT } from './LightingConfig.js';

export const ROOM2_CONFIG = {
  origin: { x: 1000.0, y: 30.0, z: 400.0 },
  width: 34.8,
  depth: 18.1,
  mainHeight: 18.0,
  highBayHeight: 21.3,
  // Matches stepped high-bay bounds from nuclearplant.glb (B001)
  highBayLocalMinX: -15.0,
  highBayLocalMaxX: -2.5,
  highBayLocalMinZ: -7.65,
  highBayLocalMaxZ: 7.65,
  // Exterior door requested by user: x: 0.7, y: 6.6, z: -15.8
  exteriorDoor: { x: 0.7, y: 6.6, z: -15.8 },
  doorOpeningWidth: 2.1,
  doorOpeningHeight: 2.8,
  // Local X offset on South wall relative to building center (0.7 - 10.625 = -9.925)
  doorLocalX: -9.925,
  // Center open rusty drainage trench bounds
  drainageTrench: {
    minX: -10.5,
    maxX: 10.5,
    minZ: -1.15,
    maxZ: 1.15,
    floorY: -0.32,
    waterY: -0.10,
  },
  // Empty mounting spot reserved for Fuse #3 inside the center of the drainage trench
  fuse3Spot: {
    localX: 0.0,
    localY: 0.42,
    localZ: 0.0,
    clearWidth: 0.58,
    clearDepth: 0.42,
  },
  // Shallow wet floor puddles (local X/Z rectangles) + central trench
  waterZones: [
    { name: 'CenterDrainageTrench', minX: -10.5, maxX: 10.5, minZ: -1.15, maxZ: 1.15, depth: 0.22 },
    { name: 'EntranceSeepagePuddle', minX: -12.1, maxX: -7.6, minZ: 3.1, maxZ: 7.5, depth: 0.06 },
    { name: 'WestPumpLeakPool', minX: -13.2, maxX: -5.4, minZ: -5.8, maxZ: -2.0, depth: 0.08 },
    { name: 'SouthCenterSplashPool', minX: -2.6, maxX: 4.4, minZ: 2.1, maxZ: 6.8, depth: 0.07 },
    { name: 'EastTankOverflowPool', minX: 8.6, maxX: 15.2, minZ: -3.6, maxZ: 3.6, depth: 0.08 },
  ],
};

/**
 * Pure helper testing whether world coordinates fall inside any wet floor / trench zone of Room 2.
 * Returns { inWater: false, depth: 0 } when player is elevated on upper metal catwalk (Y > 30.8).
 * @param {number} worldX
 * @param {number} worldZ
 * @param {number} [worldY=30.0]
 * @returns {{ inWater: boolean, depth: number, zoneName: string | null }}
 */
export function isPointInRoom2Water(worldX, worldZ, worldY = 30.0) {
  if (worldY > ROOM2_CONFIG.origin.y + 0.8) {
    return { inWater: false, depth: 0, zoneName: null };
  }
  const lx = worldX - ROOM2_CONFIG.origin.x;
  const lz = worldZ - ROOM2_CONFIG.origin.z;

  for (let i = 0; i < ROOM2_CONFIG.waterZones.length; i++) {
    const z = ROOM2_CONFIG.waterZones[i];
    if (lx >= z.minX && lx <= z.maxX && lz >= z.minZ && lz <= z.maxZ) {
      return { inWater: true, depth: z.depth, zoneName: z.name };
    }
  }
  return { inWater: false, depth: 0, zoneName: null };
}

/**
 * Computes acoustic hearing radius (meters) emitted by player movement for monster detection.
 * Splashing through Room 2's flooded trench and puddles carries much farther than dry concrete.
 * @param {boolean} isSprinting
 * @param {boolean} isCrouched
 * @param {boolean} inWater
 * @returns {number}
 */
export function getRoom2NoiseRadius(isSprinting, isCrouched, inWater) {
  if (inWater) {
    if (isSprinting) return 28.0;
    if (isCrouched) return 6.0;
    return 15.0;
  }
  if (isSprinting) return 14.0;
  if (isCrouched) return 2.5;
  return 7.0;
}

/**
 * Deterministic eerie ballast flicker curve for Room 2's main hanging lamp.
 * @param {number} time
 * @returns {number}
 */
export function computeRoom2FlickerIntensity(time) {
  const wave = Math.sin(time * 3.1) * Math.cos(time * 7.7);
  const sputter = Math.sin(time * 23.0);
  // Occasional brief near-blackout sag every ~5.5 seconds
  const cycle = time % 5.5;
  if (cycle > 4.6 && cycle < 4.92) {
    return sputter > 0.2 ? 0.55 : 0.12;
  }
  return Math.max(0.25, 1.85 + wave * 0.45 + (sputter > 0.82 ? -0.9 : 0.0));
}

export class Room2Interior {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<THREE.Object3D>} colliders
   */
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;

    this.origin = new THREE.Vector3(
      ROOM2_CONFIG.origin.x,
      ROOM2_CONFIG.origin.y,
      ROOM2_CONFIG.origin.z
    );
    this.group = new THREE.Group();
    this.group.name = 'Sector2AuxiliaryPumpHouseInterior';
    this.group.position.copy(this.origin);

    this.width = ROOM2_CONFIG.width;
    this.depth = ROOM2_CONFIG.depth;
    this.mainHeight = ROOM2_CONFIG.mainHeight;
    this.highBayHeight = ROOM2_CONFIG.highBayHeight;
    this.doorLocalX = ROOM2_CONFIG.doorLocalX;

    // Door world coordinates for prompt / transition proximity checks
    this.exteriorDoorPos = new THREE.Vector3(
      ROOM2_CONFIG.exteriorDoor.x,
      ROOM2_CONFIG.exteriorDoor.y,
      ROOM2_CONFIG.exteriorDoor.z
    );
    this.interiorDoorPos = new THREE.Vector3(
      this.origin.x + this.doorLocalX,
      this.origin.y + 1.4,
      this.origin.z + this.depth / 2 + 2.2
    );

    // Inside Room 2 just north of South entrance vestibule, angled NE across trench, Fuse #3 & pumps
    this.interiorSpawn = new THREE.Vector3(
      this.origin.x + this.doorLocalX,
      this.origin.y,
      this.origin.z + this.depth / 2 - 2.1
    );
    this.interiorSpawnYaw = -Math.PI / 4; // North-East (+X, -Z)

    // Exterior return on sandy courtyard South of the door, facing South (+Z) away from building
    this.exteriorReturnPos = new THREE.Vector3(0.7, 6.439, -13.3);
    this.exteriorReturnYaw = Math.PI;

    // Empty Fuse #3 mounting coordinates in world space
    this.fuse3WorldPos = new THREE.Vector3(
      this.origin.x + ROOM2_CONFIG.fuse3Spot.localX,
      this.origin.y + ROOM2_CONFIG.fuse3Spot.localY,
      this.origin.z + ROOM2_CONFIG.fuse3Spot.localZ
    );

    // Dynamic animation & surface tracking references
    this.catwalkMeshes = new Set();
    this.flickerLamp = null;
    this.flickerBulbMat = null;
    this.dripParticles = [];
    this.ripples = [];
    this.mistPlanes = [];
    this.whiteGlowMats = [];
    this.animTime = 0;

    this._buildMaterials();
    this._buildExteriorDoor();
    this._buildHallShell();
    this._buildDrainageTrenchAndFuse3Spot();
    this._buildWaterPuddles();
    this._buildIndustrialPumpsAndPiping();
    this._buildSurgeTanksAndElectrical();
    this._buildCatwalkAndStairs();
    this._buildHangingCablesAndSigns();
    this._buildInteriorExitVestibule();
    this._buildMoodyLightingAndDrips();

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
  // PROCEDURAL DAMP, RUSTED & STAINED MATERIALS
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

  _createSignMaterial(title, subtitle, bg = '#1e1b18', fg = '#eab308') {
    const tex = this._makeCanvasTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Grime / water drip streaks across sign
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (let i = 0; i < 18; i++) {
        ctx.fillRect((i * 31) % w, 0, 4 + (i % 5), 24 + (i % 7) * 14);
      }
      ctx.strokeStyle = fg;
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = fg;
      ctx.font = 'bold 25px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, w / 2, 54);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(subtitle, w / 2, 92);
    });
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.18,
    });
  }

  _createGaugeFaceMaterial(label = 'BAR') {
    const tex = this._makeCanvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#d6d3c9';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(64, 64, 56, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
        ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
        ctx.strokeStyle = i >= 8 ? '#b91c1c' : '#111827';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      // Needle
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(94, 38);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, 64, 98);
    });
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.1,
    });
  }

  _buildMaterials() {
    // Pseudo-random deterministic noise helper for non-grid organic weathering
    const hash = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return s - Math.floor(s);
    };

    // 1. Dark wet stained concrete floor with organic damp patches & seam lines
    const floorTex = this._makeCanvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#171b1f';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 85; i++) {
        const rx = hash(i * 3.1) * w;
        const ry = hash(i * 5.7) * h;
        const rad = 24 + hash(i * 8.3) * 68;
        const grad = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
        grad.addColorStop(0, i % 2 === 0 ? 'rgba(6, 9, 11, 0.42)' : 'rgba(42, 49, 54, 0.22)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
      }
      ctx.strokeStyle = 'rgba(10, 12, 14, 0.72)';
      ctx.lineWidth = 3;
      for (let g = 0; g <= w; g += 128) {
        ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(w, g); ctx.stroke();
      }
    }, 4, 2);

    this.floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xffffff,
      roughness: 0.28, // Dark wet concrete sheen
      metalness: 0.08,
      envMapIntensity: 0.10,
    });

    // 2. Wet, water-stained lower concrete wall with rising damp dark tide mark
    const wallTex = this._makeCanvasTexture(512, 512, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#272c2f');
      grad.addColorStop(0.55, '#1d2224');
      grad.addColorStop(1, '#0d1113');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Organic vertical mineral & rust seepage streaks
      for (let i = 0; i < 64; i++) {
        const sx = hash(i * 11.3) * w;
        const len = 80 + hash(i * 17.9) * 360;
        const sw = 2 + hash(i * 23.1) * 9;
        ctx.fillStyle = i % 4 === 0 ? 'rgba(72, 36, 18, 0.22)' : 'rgba(5, 8, 10, 0.34)';
        ctx.fillRect(sx, 0, sw, len);
      }
    }, 3, 1);

    this.wetWallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: 0xffffff,
      roughness: 0.48,
      metalness: 0.06,
      envMapIntensity: 0.08,
    });

    // 3. Upper peeling faded industrial paint over stained concrete (non-periodic organic flakes)
    const peelingTex = this._makeCanvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#182122';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 75; i++) {
        const px = hash(i * 7.3) * w;
        const py = hash(i * 13.1) * h;
        const rad = 18 + hash(i * 19.7) * 58;
        const grad = ctx.createRadialGradient(px, py, 2, px, py, rad);
        const tint = i % 3 === 0 ? 'rgba(44, 30, 22, 0.36)' : 'rgba(15, 18, 20, 0.45)';
        grad.addColorStop(0, tint);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      }
      // Subtle vertical damp staining down upper walls
      for (let i = 0; i < 40; i++) {
        const sx = hash(i * 29.3) * w;
        const sw = 2 + hash(i * 31.7) * 6;
        ctx.fillStyle = 'rgba(6, 9, 10, 0.30)';
        ctx.fillRect(sx, 0, sw, 140 + hash(i * 37.1) * 320);
      }
    }, 2, 1);

    this.peelingWallMat = new THREE.MeshStandardMaterial({
      map: peelingTex,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.06,
    });

    // 4. Rusted oxidized iron (smooth organic patina & drip streaks, zero grid blocks)
    const rustTex = this._makeCanvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#2d1c14';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 120; i++) {
        const rx = hash(i * 4.9) * w;
        const ry = hash(i * 9.3) * h;
        const rad = 14 + hash(i * 14.7) * 46;
        const grad = ctx.createRadialGradient(rx, ry, 1, rx, ry, rad);
        grad.addColorStop(0, i % 2 === 0 ? 'rgba(98, 44, 18, 0.38)' : 'rgba(18, 16, 16, 0.42)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
      }
      for (let i = 0; i < 36; i++) {
        ctx.fillStyle = 'rgba(115, 48, 18, 0.18)';
        ctx.fillRect(hash(i * 41.1) * w, 0, 2 + hash(i * 43.3) * 5, 160 + hash(i * 47.9) * 300);
      }
    }, 1, 1);

    this.rustMat = new THREE.MeshStandardMaterial({
      map: rustTex,
      color: 0xffffff,
      roughness: 0.80,
      metalness: 0.38,
      envMapIntensity: 0.12,
    });

    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x333940,
      roughness: 0.56,
      metalness: 0.65,
    });

    this.castIronMat = new THREE.MeshStandardMaterial({
      color: 0x1c2024,
      roughness: 0.74,
      metalness: 0.48,
    });

    this.pumpTealMat = new THREE.MeshStandardMaterial({
      color: 0x1f3a38,
      roughness: 0.52,
      metalness: 0.32,
    });

    this.pipeDarkMat = new THREE.MeshStandardMaterial({
      color: 0x26323a,
      roughness: 0.48,
      metalness: 0.52,
    });

    this.valveRedMat = new THREE.MeshStandardMaterial({
      color: 0x8b231d,
      roughness: 0.54,
      metalness: 0.35,
    });

    this.brassMat = new THREE.MeshStandardMaterial({
      color: 0xb8862d,
      roughness: 0.35,
      metalness: 0.80,
    });

    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.32,
      metalness: 0.82,
    });

    this.wireMat = new THREE.MeshStandardMaterial({
      color: 0x121518,
      roughness: 0.85,
      metalness: 0.08,
    });

    this.ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x14181c,
      roughness: 0.88,
      metalness: 0.25,
    });

    this.grateMat = new THREE.MeshStandardMaterial({
      color: 0x3a2e26,
      roughness: 0.68,
      metalness: 0.62,
    });

    // Murky shallow floodwater material
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x142624,
      roughness: 0.06,
      metalness: 0.28,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
    });

    // Caution hazard trim
    const hazTex = this._makeCanvasTexture(256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#ca8a04';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#18181b';
      for (let x = -h; x < w + h; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 16, 0);
        ctx.lineTo(x + 16 - h, h);
        ctx.lineTo(x - h, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, w, h);
    }, 3, 1);

    this.hazardMat = new THREE.MeshStandardMaterial({
      map: hazTex,
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.12,
    });

    this.whiteDoorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.whiteGlowMats.push(this.whiteDoorGlowMat);

    this.greenExitMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x15803d,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });

    this.amberLedMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });

    this.gaugeFaceMat = this._createGaugeFaceMaterial('BAR');
  }

  // =========================================================================
  // EXTERIOR DOOR ON SOUTH FACADE AT (0.7, 6.6, -15.8) FACING +Z
  // =========================================================================

  _buildExteriorDoor() {
    this.exteriorDoorGroup = new THREE.Group();
    this.exteriorDoorGroup.name = 'Room2ExteriorDoorAssembly';
    const doorW = ROOM2_CONFIG.doorOpeningWidth; // 2.10m
    const doorH = ROOM2_CONFIG.doorOpeningHeight; // 2.80m
    const sillY = 6.44;
    const centerY = sillY + doorH / 2; // 7.84m
    // Positioned at (0.7, 6.6, -15.8) bonded flush to South facade (Z = -15.724)
    this.exteriorDoorGroup.position.set(0.7, centerY, -15.72);

    const jambGeo = new THREE.BoxGeometry(0.24, doorH + 0.24, 0.45);
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(jambGeo, this.steelMat);
      jamb.position.set(side * (doorW / 2 + 0.12), 0, -0.04);
      this.exteriorDoorGroup.add(jamb);
    }

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.56, 0.30, 0.48), this.steelMat);
    lintel.position.set(0, doorH / 2 + 0.15, -0.04);
    this.exteriorDoorGroup.add(lintel);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.64, 0.12, 0.72), this.castIronMat);
    sill.position.set(0, -doorH / 2 + 0.02, 0.08);
    this.exteriorDoorGroup.add(sill);

    const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.28, doorH + 0.12, 0.18), this.rustMat);
    frameMesh.name = 'Room2ExteriorDoorFrame';
    frameMesh.position.set(0, 0, 0.04);
    this.exteriorDoorGroup.add(frameMesh);
    this.colliders.push(frameMesh);

    // Twin rusted steel blast leaves
    const leafW = doorW / 2 - 0.02;
    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.10, 0.10), this.castIronMat);
      leaf.position.set(side * (doorW / 4 + 0.01), 0, 0.07);
      this.exteriorDoorGroup.add(leaf);

      for (const ry of [-0.75, 0.0, 0.75]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.10, 0.09, 0.05), this.rustMat);
        rib.position.set(side * (doorW / 4 + 0.01), ry, 0.13);
        this.exteriorDoorGroup.add(rib);
      }
    }

    // Subtle white seam & hazard trim
    const glowFrame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.06, doorH + 0.03, 0.03), this.whiteDoorGlowMat);
    glowFrame.position.set(0, 0, 0.09);
    this.exteriorDoorGroup.add(glowFrame);

    const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.08, 0.14, 0.05), this.hazardMat);
    stripeTop.position.set(0, doorH / 2 - 0.16, 0.13);
    this.exteriorDoorGroup.add(stripeTop);

    // Keycard reader
    const reader = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.08), this.steelMat);
    reader.position.set(doorW / 2 + 0.28, -0.35, 0.12);
    this.exteriorDoorGroup.add(reader);

    const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.03), this.amberLedMat);
    led.position.set(doorW / 2 + 0.28, -0.27, 0.17);
    this.exteriorDoorGroup.add(led);

    // Room 02 Exterior Sign & Dim Bulkhead Lamp facing South (+Z)
    const signMat = this._createSignMaterial('ROOM 02 // AUXILIARY PUMP HOUSE', 'DANGER: FLOODED SUMP & HIGH VOLTAGE', '#18181b', '#facc15');
    const signBox = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.48, 0.08), this.steelMat);
    signBox.position.set(0, doorH / 2 + 0.64, 0.04);
    this.exteriorDoorGroup.add(signBox);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.40), signMat);
    signFace.position.set(0, doorH / 2 + 0.64, 0.09);
    this.exteriorDoorGroup.add(signFace);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.30), this.steelMat);
    hood.position.set(0, doorH / 2 + 1.06, 0.14);
    this.exteriorDoorGroup.add(hood);

    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.18), this.amberLedMat);
    bulb.position.set(0, doorH / 2 + 0.98, 0.14);
    this.exteriorDoorGroup.add(bulb);

    const doorLight = new THREE.PointLight(0xf59e0b, 1.0, 3.2, 1.8);
    doorLight.position.set(0, doorH / 2 + 0.90, 0.28);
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
    const hx1 = ROOM2_CONFIG.highBayLocalMinX; // -15.0
    const hx2 = ROOM2_CONFIG.highBayLocalMaxX; // -2.5
    const hz1 = ROOM2_CONFIG.highBayLocalMinZ; // -7.65
    const hz2 = ROOM2_CONFIG.highBayLocalMaxZ; // +7.65
    const tr = ROOM2_CONFIG.drainageTrench;

    // 1. Wet Concrete Floor split cleanly into 4 slabs around central drainage trench cutout
    const slabH = 0.55;
    const floorPieces = [
      // West slab (X: [-W/2, tr.minX], Z: [-D/2, D/2])
      { w: tr.minX - (-W / 2), d: D, x: (-W / 2 + tr.minX) / 2, z: 0 },
      // East slab (X: [tr.maxX, +W/2], Z: [-D/2, D/2])
      { w: W / 2 - tr.maxX, d: D, x: (tr.maxX + W / 2) / 2, z: 0 },
      // North middle slab (X: [tr.minX, tr.maxX], Z: [-D/2, tr.minZ])
      { w: tr.maxX - tr.minX, d: tr.minZ - (-D / 2), x: (tr.minX + tr.maxX) / 2, z: (-D / 2 + tr.minZ) / 2 },
      // South middle slab (X: [tr.minX, tr.maxX], Z: [tr.maxZ, +D/2])
      { w: tr.maxX - tr.minX, d: D / 2 - tr.maxZ, x: (tr.minX + tr.maxX) / 2, z: (tr.maxZ + D / 2) / 2 },
    ];

    floorPieces.forEach((fp) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(fp.w, slabH, fp.d), this.floorMat);
      m.position.set(fp.x, -slabH / 2, fp.z);
      m.receiveShadow = true;
      this.group.add(m);
      this.colliders.push(m);
    });

    // 2. Lower Wet Stained Concrete Walls (0 .. 5.2m)
    const wainscotH = 5.2;
    // North back wall at Z = -D/2
    const wallN = new THREE.Mesh(new THREE.BoxGeometry(W, wainscotH, 0.6), this.wetWallMat);
    wallN.position.set(0, wainscotH / 2, -D / 2 - 0.3);
    this.group.add(wallN);
    this.colliders.push(wallN);

    // West & East walls
    const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, D), this.wetWallMat);
    wallW.position.set(-W / 2 - 0.3, wainscotH / 2, 0);
    this.group.add(wallW);
    this.colliders.push(wallW);

    const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, D), this.wetWallMat);
    wallE.position.set(W / 2 + 0.3, wainscotH / 2, 0);
    this.group.add(wallE);
    this.colliders.push(wallE);

    // South entrance wall at Z = +D/2 split cleanly around doorway at doorLocalX
    const doorHalf = ROOM2_CONFIG.doorOpeningWidth / 2;
    const doorLeftEdge = this.doorLocalX - doorHalf;
    const doorRightEdge = this.doorLocalX + doorHalf;
    const sLeftW = doorLeftEdge - (-W / 2);
    const sRightW = W / 2 - doorRightEdge;

    const wallSL = new THREE.Mesh(new THREE.BoxGeometry(sLeftW, wainscotH, 0.6), this.wetWallMat);
    wallSL.position.set(-W / 2 + sLeftW / 2, wainscotH / 2, D / 2 + 0.3);
    this.group.add(wallSL);
    this.colliders.push(wallSL);

    const wallSR = new THREE.Mesh(new THREE.BoxGeometry(sRightW, wainscotH, 0.6), this.wetWallMat);
    wallSR.position.set(doorRightEdge + sRightW / 2, wainscotH / 2, D / 2 + 0.3);
    this.group.add(wallSR);
    this.colliders.push(wallSR);

    const wallSHeader = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM2_CONFIG.doorOpeningWidth + 0.4, wainscotH - ROOM2_CONFIG.doorOpeningHeight, 0.6),
      this.wetWallMat
    );
    wallSHeader.position.set(
      this.doorLocalX,
      ROOM2_CONFIG.doorOpeningHeight + (wainscotH - ROOM2_CONFIG.doorOpeningHeight) / 2,
      D / 2 + 0.3
    );
    this.group.add(wallSHeader);

    // 3. Upper Peeling-Paint Concrete Walls (5.2m .. 18.0m)
    const upperH = H - wainscotH;
    const upperY = wainscotH + upperH / 2;

    const uWallN = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.peelingWallMat);
    uWallN.position.set(0, upperY, -D / 2 - 0.3);
    this.group.add(uWallN);

    const uWallS = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.peelingWallMat);
    uWallS.position.set(0, upperY, D / 2 + 0.3);
    this.group.add(uWallS);

    const uWallW = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, D), this.peelingWallMat);
    uWallW.position.set(-W / 2 - 0.3, upperY, 0);
    this.group.add(uWallW);

    const uWallE = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, D), this.peelingWallMat);
    uWallE.position.set(W / 2 + 0.3, upperY, 0);
    this.group.add(uWallE);

    // 4. Real-Scale Stepped Roof Ceiling (18.0m Main Bay + 21.3m West-Center Penthouse)
    const roofPieces = [
      { w: hx1 - (-W / 2), d: D, x: (-W / 2 + hx1) / 2, z: 0 },
      { w: W / 2 - hx2, d: D, x: (hx2 + W / 2) / 2, z: 0 },
      { w: hx2 - hx1, d: hz1 - (-D / 2), x: (hx1 + hx2) / 2, z: (-D / 2 + hz1) / 2 },
      { w: hx2 - hx1, d: D / 2 - hz2, x: (hx1 + hx2) / 2, z: (hz2 + D / 2) / 2 },
    ];
    roofPieces.forEach((rp) => {
      const rMesh = new THREE.Mesh(new THREE.BoxGeometry(rp.w, 0.5, rp.d), this.ceilingMat);
      rMesh.position.set(rp.x, H + 0.25, rp.z);
      this.group.add(rMesh);
    });

    const stepH = HHigh - H;
    const stepMidY = H + stepH / 2;
    const pW = hx2 - hx1;
    const pD = hz2 - hz1;
    const pMidX = (hx1 + hx2) / 2;
    const pMidZ = (hz1 + hz2) / 2;

    for (const [bw, bd, bx, bz] of [
      [0.4, pD, hx1, pMidZ],
      [0.4, pD, hx2, pMidZ],
      [pW, 0.4, pMidX, hz1],
      [pW, 0.4, pMidX, hz2],
    ]) {
      const pw = new THREE.Mesh(new THREE.BoxGeometry(bw, stepH, bd), this.peelingWallMat);
      pw.position.set(bx, stepMidY, bz);
      this.group.add(pw);
    }

    const penthouseRoof = new THREE.Mesh(new THREE.BoxGeometry(pW + 0.5, 0.5, pD + 0.5), this.ceilingMat);
    penthouseRoof.position.set(pMidX, HHigh + 0.25, pMidZ);
    this.group.add(penthouseRoof);

    // 5. Rusted Structural Steel Perimeter Columns & Overhead Roof Trusses / I-Beams
    for (const cx of [-14.2, -5.6, 5.6, 14.2]) {
      for (const side of [-1, 1]) {
        const zPos = side * (D / 2 - 0.45);
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, H, 0.55), this.rustMat);
        col.position.set(cx, H / 2, zPos);
        this.group.add(col);
        this.colliders.push(col);

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.85), this.castIronMat);
        base.position.set(cx, 0.08, zPos);
        this.group.add(base);
      }
    }

    for (const cx of [-W / 2 + 0.28, W / 2 - 0.28]) {
      for (const cz of [-D / 2 + 0.28, D / 2 - 0.28]) {
        const cornerCol = new THREE.Mesh(new THREE.BoxGeometry(0.56, H, 0.56), this.rustMat);
        cornerCol.position.set(cx, H / 2, cz);
        this.group.add(cornerCol);
      }
    }

    // Exposed heavy steel roof cross-trusses at Y = 17.0m
    for (const tx of [-14.2, -5.6, 0.0, 5.6, 14.2]) {
      const truss = new THREE.Group();
      truss.position.set(tx, H - 0.9, 0);
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, D - 0.8), this.steelMat);
      topChord.position.y = 0.65;
      truss.add(topChord);
      const btmChord = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, D - 0.8), this.steelMat);
      btmChord.position.y = -0.65;
      truss.add(btmChord);
      for (let z = -D / 2 + 2.0; z < D / 2 - 1.5; z += 2.2) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.35, 0.10), this.rustMat);
        strut.position.set(0, 0, z);
        strut.rotation.x = z % 4.4 === 0 ? 0.45 : -0.45;
        truss.add(strut);
      }
      this.group.add(truss);
    }

    // Longitudinal overhead I-beam girders connecting the trusses at Y = 15.8m
    for (const gz of [-6.0, 0.0, 6.0]) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(W - 0.8, 0.42, 0.26), this.steelMat);
      girder.position.set(0, H - 2.1, gz);
      this.group.add(girder);
    }
  }

  // =========================================================================
  // CENTER OPEN RUSTY DRAINAGE TRENCH & EMPTY FUSE #3 SPOT
  // =========================================================================

  _buildDrainageTrenchAndFuse3Spot() {
    const tr = ROOM2_CONFIG.drainageTrench;
    const lenX = tr.maxX - tr.minX; // 21.0m
    const widZ = tr.maxZ - tr.minZ; // 2.30m
    const trenchGroup = new THREE.Group();
    trenchGroup.name = 'Room2DrainageTrench';

    // 1. Subterranean trench floor & side concrete walls (walkable shallow flooded floor!)
    const trenchFloor = new THREE.Mesh(
      new THREE.BoxGeometry(lenX + 0.2, 0.20, widZ + 0.2),
      this.floorMat
    );
    trenchFloor.position.set(0, tr.floorY - 0.10, 0);
    trenchFloor.receiveShadow = true;
    trenchFloor.userData.isWalkableStep = true;
    trenchGroup.add(trenchFloor);
    this.colliders.push(trenchFloor);

    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(
        new THREE.BoxGeometry(lenX, Math.abs(tr.floorY) + 0.04, 0.12),
        this.rustMat
      );
      sideWall.position.set(0, tr.floorY / 2, side * (widZ / 2 - 0.06));
      trenchGroup.add(sideWall);

      // Rusted angle-iron coping curb along trench rim
      const coping = new THREE.Mesh(new THREE.BoxGeometry(lenX + 0.18, 0.04, 0.18), this.rustMat);
      coping.position.set(0, 0.02, side * (widZ / 2 + 0.05));
      trenchGroup.add(coping);
    }

    for (const endX of [tr.minX, tr.maxX]) {
      const endWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, Math.abs(tr.floorY) + 0.04, widZ),
        this.rustMat
      );
      endWall.position.set(endX, tr.floorY / 2, 0);
      trenchGroup.add(endWall);
    }

    // 2. Submerged corroded drainage pipe running inside the trench
    const sumpPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, lenX - 0.4, 10), this.rustMat);
    sumpPipe.rotation.z = Math.PI / 2;
    sumpPipe.position.set(0, tr.floorY + 0.12, -0.68);
    trenchGroup.add(sumpPipe);

    // 3. Shallow standing murky trench water surface
    const trenchWater = new THREE.Mesh(new THREE.PlaneGeometry(lenX - 0.16, widZ - 0.16), this.waterMat);
    trenchWater.rotation.x = -Math.PI / 2;
    trenchWater.position.set(0, tr.waterY, 0);
    trenchGroup.add(trenchWater);

    // 4. Open Rusty Metal Grate Crossing Bridges (at X = -5.6 and X = +5.6, leaving center & ends open!)
    for (const gx of [-5.6, 5.6]) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(gx, 0, 0);
      const barW = 2.4;

      // Solid invisible collider slab flush at Y = 0.01 so crossing grates is smooth
      const walkDeck = new THREE.Mesh(
        new THREE.BoxGeometry(barW, 0.06, widZ + 0.1),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      walkDeck.position.set(0, -0.02, 0);
      walkDeck.userData.isWalkableStep = true;
      bridgeGroup.add(walkDeck);
      this.colliders.push(walkDeck);
      this.catwalkMeshes.add(walkDeck);

      // Visible rusted steel frame & open grate cross-bars (so you see the shallow water underneath!)
      for (const sx of [-barW / 2 + 0.06, barW / 2 - 0.06]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, widZ + 0.12), this.grateMat);
        rail.position.set(sx, -0.01, 0);
        bridgeGroup.add(rail);
      }
      for (let bx = -barW / 2 + 0.22; bx <= barW / 2 - 0.20; bx += 0.22) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, widZ), this.grateMat);
        bar.position.set(bx, 0.0, 0);
        bridgeGroup.add(bar);
      }
      for (let bz = -widZ / 2 + 0.25; bz <= widZ / 2 - 0.25; bz += 0.35) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(barW, 0.04, 0.04), this.rustMat);
        cross.position.set(0, -0.01, bz);
        bridgeGroup.add(cross);
      }
      trenchGroup.add(bridgeGroup);
    }

    // 5. Broken & partially fallen rusted grate panels resting slanted on East/West trench edges
    for (const [bx, rz] of [[-8.6, -0.18], [8.5, 0.20]]) {
      const brokenGrate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 1.3), this.grateMat);
      brokenGrate.position.set(bx, -0.12, 0.25);
      brokenGrate.rotation.set(0.12, 0.25, rz);
      trenchGroup.add(brokenGrate);
    }

    // 6. EMPTY FUSE #3 SPOT IN THE CENTER OF THE TRENCH (X = 0, Z = 0)
    //    User explicitly stated: "Leave a clear spot in the trench for Fuse #3.
    //    I'll add the fuse model myself, so don't make one."
    const fSpot = ROOM2_CONFIG.fuse3Spot;
    const fuseBay = new THREE.Group();
    fuseBay.name = 'Room2Fuse3EmptySpot';
    fuseBay.position.set(fSpot.localX, tr.floorY, fSpot.localZ);

    // Concrete & rusted steel waterproof pedestal rising slightly above trench water
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.56, 0.95), this.wetWallMat);
    plinth.position.set(0, 0.28, 0);
    fuseBay.add(plinth);
    this.colliders.push(plinth);

    const steelPlate = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.85), this.rustMat);
    steelPlate.position.set(0, 0.59, 0);
    fuseBay.add(steelPlate);

    // Open industrial fuse junction housing (backplate + side walls + hinged open cover, empty front/center!)
    const housingBack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.52, 0.06), this.steelMat);
    housingBack.position.set(0, 0.88, -0.26);
    fuseBay.add(housingBack);

    for (const sx of [-0.36, 0.36]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.42), this.steelMat);
      side.position.set(sx, 0.88, -0.08);
      fuseBay.add(side);
    }

    const housingTop = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.06, 0.44), this.rustMat);
    housingTop.position.set(0, 1.15, -0.08);
    fuseBay.add(housingTop);

    // Hinged steel door anchored cleanly at the front-left corner (-0.38, 0.88, +0.13) of the housing
    const doorHinge = new THREE.Group();
    doorHinge.name = 'Room2Fuse3DoorHinge';
    doorHinge.position.set(-0.38, 0.88, 0.13);

    for (const hy of [-0.16, 0.16]) {
      const hingePin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 8), this.steelMat);
      hingePin.position.set(0, hy, 0);
      doorHinge.add(hingePin);
    }

    const openDoor = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.50, 0.04), this.rustMat);
    openDoor.name = 'Room2Fuse3DoorLeaf';
    openDoor.position.set(0.38, 0, 0.02);
    doorHinge.add(openDoor);

    const doorLatch = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.04), this.chromeMat);
    doorLatch.position.set(0.70, 0, 0.05);
    doorHinge.add(doorLatch);

    // Swung cleanly open outward-left (-135 deg) so interior fuse clips stay fully accessible
    doorHinge.rotation.y = -2.35;
    fuseBay.add(doorHinge);

    // Empty brass fuse clip terminals waiting for user's Fuse #3 model (nothing placed between clips!)
    for (const cx of [-0.22, 0.22]) {
      const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10), this.castIronMat);
      insulator.position.set(cx, 0.66, -0.02);
      fuseBay.add(insulator);

      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.14), this.brassMat);
      clip.position.set(cx, 0.74, -0.02);
      fuseBay.add(clip);
    }

    // Conduit pipe dropping from South edge of Fuse #3 pedestal down into submerged trench sump
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.58, 8), this.rustMat);
    conduit.position.set(0.32, 0.29, -0.45);
    fuseBay.add(conduit);

    // Hazard trim + Fuse #3 plaque + mounted amber indicator LED on housing top rim
    const fHazard = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.07, 0.05), this.hazardMat);
    fHazard.position.set(0, 0.58, 0.43);
    fuseBay.add(fHazard);

    const fuseSignMat = this._createSignMaterial('FUSE #3 // AUXILIARY BUS', 'EMPTY BAY — INSERT FUSE CARTRIDGE', '#18181b', '#facc15');
    if (fuseSignMat.map) {
      fuseSignMat.emissive = new THREE.Color(0xffffff);
      fuseSignMat.emissiveMap = fuseSignMat.map;
      fuseSignMat.emissiveIntensity = 0.28;
    }
    const fuseSign = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.17), fuseSignMat);
    fuseSign.position.set(0, 1.01, -0.224);
    fuseBay.add(fuseSign);

    const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.04), this.amberLedMat);
    led.position.set(0.28, 1.15, 0.15);
    fuseBay.add(led);

    // Subtle localized light (PointLight #1 of 3) so player spots the empty Fuse #3 trench socket in the dark
    const fuseGlow = new THREE.PointLight(0xf59e0b, 0.75, 4.8);
    fuseGlow.position.set(0, 1.35, 0.35);
    fuseBay.add(fuseGlow);

    trenchGroup.add(fuseBay);
    this.group.add(trenchGroup);
  }

  // =========================================================================
  // SHALLOW WATER PUDDLES ON CONCRETE FLOOR (MATCHING ROOM2_CONFIG.waterZones)
  // =========================================================================

  _buildWaterPuddles() {
    const puddleGroup = new THREE.Group();
    puddleGroup.name = 'Room2FloorPuddles';

    // Skip index 0 (already drawn inside recessed drainage trench)
    for (let i = 1; i < ROOM2_CONFIG.waterZones.length; i++) {
      const z = ROOM2_CONFIG.waterZones[i];
      const w = z.maxX - z.minX;
      const d = z.maxZ - z.minZ;
      const cx = (z.minX + z.maxX) / 2;
      const cz = (z.minZ + z.maxZ) / 2;

      // Primary shallow water puddle sheet slightly offset (+0.022) to avoid any Z-fighting
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(1.0, 22), this.waterMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.scale.set(w * 0.52, d * 0.52, 1);
      puddle.position.set(cx, 0.022, cz);
      puddleGroup.add(puddle);

      // Secondary overlapping lobe for irregular organic puddle silhouette
      const lobe = new THREE.Mesh(new THREE.CircleGeometry(1.0, 18), this.waterMat);
      lobe.rotation.x = -Math.PI / 2;
      lobe.scale.set(w * 0.34, d * 0.38, 1);
      lobe.position.set(cx + w * 0.16, 0.024, cz - d * 0.12);
      puddleGroup.add(lobe);
    }

    this.group.add(puddleGroup);
  }

  // =========================================================================
  // BIG INDUSTRIAL WATER PUMPS, CONNECTED PIPING, VALVES & GAUGES
  // =========================================================================

  _buildIndustrialPumpsAndPiping() {
    const pipeGroup = new THREE.Group();
    pipeGroup.name = 'Room2PumpsAndPiping';

    // 1. Overhead Main Water Header Collector Manifolds (spanning full hall at Y = 6.2m, wall-to-wall!)
    for (const hz of [-5.2, 5.2]) {
      const header = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, this.width, 16), this.pipeDarkMat);
      header.rotation.z = Math.PI / 2;
      header.position.set(0, 6.2, hz);
      pipeGroup.add(header);

      // Wall penetration flanges at West & East ends
      for (const wx of [-this.width / 2 + 0.18, this.width / 2 - 0.18]) {
        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.36, 16), this.rustMat);
        flange.rotation.z = Math.PI / 2;
        flange.position.set(wx, 6.2, hz);
        pipeGroup.add(flange);
      }

      // Vertical steel hanger rods anchored straight up to ceiling girders (Y = 15.8m)
      for (const rx of [-11.5, -3.5, 4.5, 11.5]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 9.6, 8), this.rustMat);
        rod.position.set(rx, 11.0, hz);
        pipeGroup.add(rod);

        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.16, 12), this.steelMat);
        clamp.rotation.z = Math.PI / 2;
        clamp.position.set(rx, 6.2, hz);
        pipeGroup.add(clamp);
      }
    }

    // Cross-hall overhead tie-in manifold at X = 0.0 connecting North (-5.2) & South (+5.2) headers
    const tieSpan = 10.4;
    const crossHeader = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, tieSpan, 14), this.rustMat);
    crossHeader.rotation.x = Math.PI / 2;
    crossHeader.position.set(0, 6.2, 0);
    pipeGroup.add(crossHeader);

    // 2. Four Heavy Industrial Centrifugal Water Pump Skids (clear walkways >= 2.5m around each)
    const pumps = [
      { x: -7.2, z: -4.2, dirZ: 1, label: 'PUMP P-01' },
      { x: 4.8, z: -4.2, dirZ: 1, label: 'PUMP P-02' },
      { x: 3.6, z: 5.2, dirZ: -1, label: 'PUMP P-03' },
      { x: 11.2, z: 5.2, dirZ: -1, label: 'PUMP P-04' },
    ];

    pumps.forEach((p, idx) => {
      const headerZ = p.z < 0 ? -5.2 : 5.2;
      const skid = new THREE.Group();
      skid.name = `Room2WaterPump_${idx + 1}`;
      skid.position.set(p.x, 0, p.z);

      // Concrete anchor plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.42, 1.9), this.wetWallMat);
      plinth.position.set(0, 0.21, 0);
      skid.add(plinth);
      this.colliders.push(plinth);

      // Heavy electric drive motor (west half of skid)
      const motorBody = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.55, 16), this.pumpTealMat);
      motorBody.rotation.z = Math.PI / 2;
      motorBody.position.set(-0.68, 1.12, 0);
      skid.add(motorBody);
      this.colliders.push(motorBody);

      // Cooling fins & junction box on motor
      for (let fx = -1.25; fx <= -0.15; fx += 0.18) {
        const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.67, 0.67, 0.04, 16), this.castIronMat);
        fin.rotation.z = Math.PI / 2;
        fin.position.set(fx, 1.12, 0);
        skid.add(fin);
      }

      // Coupling shaft guard
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.46, 0.46), this.hazardMat);
      shaft.position.set(0.22, 1.12, 0);
      skid.add(shaft);

      // Giant centrifugal volute pump casing (east half of skid)
      const volute = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.74, 0.68, 18), this.rustMat);
      volute.rotation.z = Math.PI / 2;
      volute.position.set(0.75, 1.16, 0);
      skid.add(volute);
      this.colliders.push(volute);

      // Vertical discharge riser climbing cleanly from volute straight up into Y = 6.2m overhead header!
      const riserH = 6.2 - 1.5;
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, riserH, 12), this.pipeDarkMat);
      riser.position.set(0.75, 1.5 + riserH / 2, headerZ - p.z);
      skid.add(riser);

      // Horizontal elbow connecting volute top to riser Z
      if (Math.abs(headerZ - p.z) > 0.05) {
        const elbowSpan = Math.abs(headerZ - p.z);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, elbowSpan, 12), this.pipeDarkMat);
        stub.rotation.x = Math.PI / 2;
        stub.position.set(0.75, 1.75, (headerZ - p.z) / 2);
        skid.add(stub);
      }

      // Flanged tee junction at overhead header
      const tee = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 12), this.steelMat);
      tee.position.set(0.75, 6.2, headerZ - p.z);
      skid.add(tee);

      // Red manual gate valve wheel & analog pressure gauge at eye level facing central walkway
      const valveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8), this.chromeMat);
      valveStem.rotation.x = Math.PI / 2;
      valveStem.position.set(0.75, 1.65, p.dirZ * 0.62);
      skid.add(valveStem);

      const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 16), this.valveRedMat);
      valveWheel.position.set(0.75, 1.65, p.dirZ * 0.85);
      skid.add(valveWheel);

      const gaugeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 14), this.brassMat);
      gaugeBody.rotation.x = Math.PI / 2;
      gaugeBody.position.set(0.18, 1.95, p.dirZ * 0.42);
      skid.add(gaugeBody);

      const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.12, 14), this.gaugeFaceMat);
      gaugeFace.position.set(0.18, 1.95, p.dirZ * 0.465);
      if (p.dirZ < 0) gaugeFace.rotation.y = Math.PI;
      skid.add(gaugeFace);

      const gaugeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 8), this.brassMat);
      gaugeStem.position.set(0.18, 1.71, p.dirZ * 0.42);
      skid.add(gaugeStem);

      pipeGroup.add(skid);
    });

    // 3. Thick Side-Wall Pipe Runs along West & North walls with wall brackets & valve wheels
    const wallPipes = [
      { x: -this.width / 2 + 0.72, y: 2.2, r: 0.22, axis: 'Z', len: this.depth, mat: this.pipeDarkMat },
      { x: -this.width / 2 + 0.72, y: 3.1, r: 0.18, axis: 'Z', len: this.depth, mat: this.rustMat },
    ];
    wallPipes.forEach((wp) => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(wp.r, wp.r, wp.len, 12), wp.mat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(wp.x, wp.y, 0);
      pipeGroup.add(pipe);

      for (let bz = -6.0; bz <= 6.0; bz += 4.0) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.14, 0.16), this.steelMat);
        bracket.position.set(wp.x - 0.35, wp.y - wp.r - 0.07, bz);
        pipeGroup.add(bracket);
      }
      // Wall-line gate valve + gauge near West aisle
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 14), this.valveRedMat);
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(wp.x + 0.36, wp.y, 1.8);
      pipeGroup.add(wheel);
    });

    this.group.add(pipeGroup);
  }

  // =========================================================================
  // EAST SURGE WATER TANKS & WALL ELECTRICAL SWITCHGEAR BOXES
  // =========================================================================

  _buildSurgeTanksAndElectrical() {
    const equipGroup = new THREE.Group();
    equipGroup.name = 'Room2TanksAndElectrical';

    // 1. Two Tall Vertical Water Surge Tanks along East Bay (X = +14.6, Z = -4.2 and +4.2)
    for (const tz of [-4.2, 4.2]) {
      const tank = new THREE.Group();
      tank.position.set(14.5, 0, tz);

      const saddle = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.50, 2.6), this.wetWallMat);
      saddle.position.y = 0.25;
      tank.add(saddle);
      this.colliders.push(saddle);

      const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 4.4, 18), this.pumpTealMat);
      drum.position.y = 2.70;
      tank.add(drum);
      this.colliders.push(drum);

      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), this.rustMat);
      dome.position.y = 4.90;
      tank.add(dome);

      // Sight-glass water level gauge tube facing aisle (-X)
      const sightTube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8), this.chromeMat);
      sightTube.position.set(-1.26, 2.4, 0.35);
      tank.add(sightTube);

      // Pipe branch connecting tank straight into Y = 6.2m header overhead
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.3, 12), this.pipeDarkMat);
      branch.position.set(0, 5.55, tz < 0 ? -1.0 : 1.0);
      tank.add(branch);

      equipGroup.add(tank);
    }

    // Interconnecting tank equalizer pipe spanning between the two East tanks
    const eqPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 8.4, 12), this.rustMat);
    eqPipe.rotation.x = Math.PI / 2;
    eqPipe.position.set(14.5, 3.6, 0);
    equipGroup.add(eqPipe);

    // 2. Wall-Mounted Rusted Electrical Breaker Boxes along South & West walls
    const boxes = [
      { x: -15.6, y: 1.55, z: 8.62, rotY: 0 },
      { x: -4.2, y: 1.55, z: 8.62, rotY: 0 },
      { x: -16.95, y: 1.55, z: -2.6, rotY: Math.PI / 2 },
    ];
    boxes.forEach((b) => {
      const box = new THREE.Group();
      box.position.set(b.x, b.y, b.z);
      box.rotation.y = b.rotY;

      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.65, 0.42), this.steelMat);
      box.add(cab);
      this.colliders.push(cab);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.50, 0.04), this.rustMat);
      door.position.z = -0.22;
      box.add(door);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.06), this.chromeMat);
      handle.position.set(-0.36, 0, -0.26);
      box.add(handle);

      // Steel conduit riser straight up into perimeter cable tray at Y = 4.6m
      const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.1 - 0.8, 8), this.steelMat);
      conduit.position.set(0, 1.95, 0.04);
      box.add(conduit);

      equipGroup.add(box);
    });

    this.group.add(equipGroup);
  }

  // =========================================================================
  // NORTH METAL CATWALK & PROPERLY SLOPED WEST STAIRCASE (Y = 3.2m)
  // =========================================================================

  _buildCatwalkAndStairs() {
    const catGroup = new THREE.Group();
    catGroup.name = 'Room2CatwalkAndStairs';

    const deckY = 3.2;
    const deckZ = -7.2;
    const deckW = 21.0; // X: [-9.5 .. +11.5]
    const deckD = 2.1;
    const deckCenterX = 1.0;

    // 1. Elevated Grated Metal Catwalk Deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.14, deckD), this.grateMat);
    deck.position.set(deckCenterX, deckY - 0.07, deckZ);
    deck.userData.isWalkableStep = true;
    catGroup.add(deck);
    this.colliders.push(deck);
    this.catwalkMeshes.add(deck);

    // Support steel stanchions down to concrete floor
    for (const sx of [-9.2, -3.2, 3.2, 9.2, 11.2]) {
      for (const sz of [deckZ - 0.92, deckZ + 0.92]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, deckY, 8), this.rustMat);
        leg.position.set(sx, deckY / 2, sz);
        catGroup.add(leg);
        this.colliders.push(leg);
      }
    }

    // Catwalk guardrails (South front face, East end, North wall side)
    this._addRailingSegment(catGroup, -9.5, deckY, deckZ + 0.98, 11.4, deckZ + 0.98, 1.05);
    this._addRailingSegment(catGroup, 11.4, deckY, deckZ - 0.98, 11.4, deckZ + 0.98, 1.05);
    this._addRailingSegment(catGroup, -9.5, deckY, deckZ - 0.98, 11.4, deckZ - 0.98, 1.05);

    // 2. Walkable Sloped Metal Staircase descending West from (-9.5, 3.2) down to (-14.3, 0.0)
    const stairXTop = -9.5;
    const stairRunLen = 4.8;
    const stairXBot = stairXTop - stairRunLen; // -14.3
    const stairW = 1.9;
    const numSteps = 10;
    const stepRise = deckY / numSteps; // 0.32m
    const stepRun = stairRunLen / numSteps; // 0.48m
    const stairDiagLen = Math.hypot(deckY, stairRunLen); // 5.772m
    const stairPitch = Math.atan2(deckY, stairRunLen); // +0.588 rad

    // Smooth invisible ramp so player climbs/descends with zero micro-bounce
    const smoothRamp = new THREE.Mesh(
      new THREE.BoxGeometry(stairDiagLen, 0.08, stairW - 0.06),
      this.steelMat
    );
    smoothRamp.position.set((stairXBot + stairXTop) / 2, deckY / 2 - 0.04, deckZ);
    smoothRamp.rotation.z = stairPitch;
    smoothRamp.visible = false;
    smoothRamp.userData.isWalkableStep = true;
    catGroup.add(smoothRamp);
    this.colliders.push(smoothRamp);
    this.catwalkMeshes.add(smoothRamp);

    for (let s = 0; s < numSteps; s++) {
      const yTop = (s + 1) * stepRise;
      const xCenter = stairXBot + (s + 0.5) * stepRun;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stepRun + 0.03, 0.06, stairW), this.grateMat);
      tread.position.set(xCenter, yTop - 0.03, deckZ);
      tread.userData.isWalkableStep = true;
      catGroup.add(tread);
      this.colliders.push(tread);
      this.catwalkMeshes.add(tread);
    }

    // Properly sloped side stringer beams & handrails along X (slopes UP from -X to +X!)
    for (const side of [-1, 1]) {
      const railZ = deckZ + side * (stairW / 2 + 0.04);
      const midX = (stairXBot + stairXTop) / 2;

      const stringer = new THREE.Mesh(new THREE.BoxGeometry(stairDiagLen + 0.10, 0.22, 0.08), this.rustMat);
      stringer.position.set(midX, deckY / 2 - 0.06, railZ);
      stringer.rotation.z = stairPitch; // +rz slopes +X up to +Y
      catGroup.add(stringer);

      // Cylinder default +Y rotated by -(PI/2 - pitch) around Z points cleanly toward (+X, +Y)!
      const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, stairDiagLen, 8), this.steelMat);
      topRail.position.set(midX, deckY / 2 + 1.02, railZ);
      topRail.rotation.z = -(Math.PI / 2 - stairPitch);
      catGroup.add(topRail);

      const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, stairDiagLen, 8), this.steelMat);
      midRail.position.set(midX, deckY / 2 + 0.54, railZ);
      midRail.rotation.z = -(Math.PI / 2 - stairPitch);
      catGroup.add(midRail);

      // Bottom & middle vertical stanchions
      const botPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.06, 8), this.rustMat);
      botPost.position.set(stairXBot + 0.05, 0.53, railZ);
      catGroup.add(botPost);

      const midPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.06, 8), this.rustMat);
      midPost.position.set(midX, deckY / 2 + 0.53, railZ);
      catGroup.add(midPost);

      // Solid invisible vertical barrier panels along staircase railings so player cannot walk through or fall off
      const barrierPanels = 5;
      const segLenX = stairRunLen / barrierPanels;
      for (let b = 0; b < barrierPanels; b++) {
        const bx = stairXBot + (b + 0.5) * segLenX;
        const stepFloorY = (b / barrierPanels) * deckY;
        const panelH = 1.55 + (deckY / barrierPanels);
        const barrier = new THREE.Mesh(
          new THREE.BoxGeometry(segLenX + 0.14, panelH, 0.18),
          this.steelMat
        );
        barrier.position.set(bx, stepFloorY + panelH / 2 - 0.15, railZ);
        barrier.visible = false;
        barrier.userData.isRailingBarrier = true;
        catGroup.add(barrier);
        this.colliders.push(barrier);
      }
    }

    this.group.add(catGroup);
  }

  _addRailingSegment(parent, x1, baseY, z1, x2, z2, height = 1.05) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const rotY = Math.atan2(dx, dz);

    for (const ry of [height, height * 0.5]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, len, 8), this.steelMat);
      bar.rotation.x = Math.PI / 2;
      bar.rotation.z = -rotY;
      bar.position.set(cx, baseY + ry, cz);
      parent.add(bar);
    }

    const numPosts = Math.max(2, Math.ceil(len / 2.6) + 1);
    for (let i = 0; i < numPosts; i++) {
      const t = i / (numPosts - 1);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, height, 8), this.rustMat);
      post.position.set(x1 + dx * t, baseY + height / 2, z1 + dz * t);
      parent.add(post);
    }

    // Solid invisible guardrail barrier collider so player cannot walk through catwalk rails and fall off
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 0.35, len + 0.12), this.steelMat);
    barrier.position.set(cx, baseY + (height + 0.25) / 2, cz);
    barrier.rotation.y = rotY;
    barrier.visible = false;
    barrier.userData.isRailingBarrier = true;
    parent.add(barrier);
    this.colliders.push(barrier);
  }

  // =========================================================================
  // HANGING CABLES (ANCHORED BOTH ENDS) & WEATHERED WARNING SIGNS
  // =========================================================================

  _buildHangingCablesAndSigns() {
    const W = this.width;
    const D = this.depth;

    // Perimeter cable trays at Y = 4.6m along West & South walls
    const westTray = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, D - 1.2), this.rustMat);
    westTray.position.set(-W / 2 + 1.15, 4.6, 0);
    this.group.add(westTray);

    const southTray = new THREE.Mesh(new THREE.BoxGeometry(W - 1.6, 0.08, 0.45), this.rustMat);
    southTray.position.set(0, 4.6, D / 2 - 0.72);
    this.group.add(southTray);

    // Sagged hanging cables anchored cleanly at BOTH ends (never left dangling in mid-air!)
    const cableLoops = [
      [new THREE.Vector3(-W / 2 + 1.15, 4.6, -5.5), new THREE.Vector3(-W / 2 + 1.65, 3.2, -3.2), new THREE.Vector3(-W / 2 + 1.15, 4.6, -1.0)],
      [new THREE.Vector3(-W / 2 + 1.15, 4.6, 1.2), new THREE.Vector3(-W / 2 + 1.72, 3.0, 3.4), new THREE.Vector3(-W / 2 + 1.15, 4.6, 5.6)],
      [new THREE.Vector3(-4.2, 4.6, D / 2 - 0.72), new THREE.Vector3(-1.4, 3.3, D / 2 - 1.25), new THREE.Vector3(1.5, 4.6, D / 2 - 0.72)],
      [new THREE.Vector3(4.5, 4.6, D / 2 - 0.72), new THREE.Vector3(7.4, 3.1, D / 2 - 1.20), new THREE.Vector3(10.2, 4.6, D / 2 - 0.72)],
    ];
    cableLoops.forEach((pts, idx) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.04, 7, false), this.wireMat);
      wire.name = `Room2CableLoop_${idx}`;
      wire.userData.endpoints = [pts[0], pts[pts.length - 1]];
      this.group.add(wire);
    });

    // Weathered warning signs around walls
    const signs = [
      {
        title: 'DANGER // FLOODED DRAINAGE TRENCH',
        sub: 'SLIPPERY CONCRETE — WATCH YOUR STEP',
        x: -17.34, y: 2.8, z: 0.0, rotY: Math.PI / 2, bg: '#2c1512', fg: '#facc15',
      },
      {
        title: 'AUXILIARY PUMP HOUSE // UNIT 02',
        sub: 'EXIT TO FACILITY GROUNDS SOUTH',
        x: this.doorLocalX, y: 3.65, z: D / 2 - 0.06, rotY: Math.PI, bg: '#0f172a', fg: '#22c55e',
      },
      {
        title: 'CAUTION // HIGH PRESSURE COOLANT',
        sub: 'BLEED VALVES BEFORE MAINTENANCE',
        x: 17.34, y: 2.9, z: 0.0, rotY: -Math.PI / 2, bg: '#1e1b18', fg: '#f59e0b',
      },
    ];
    signs.forEach((s) => {
      const mat = this._createSignMaterial(s.title, s.sub, s.bg, s.fg);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.68), mat);
      mesh.position.set(s.x, s.y, s.z);
      mesh.rotation.y = s.rotY;
      this.group.add(mesh);
    });
  }

  // =========================================================================
  // SOUTH INTERIOR EXIT VESTIBULE
  // =========================================================================

  _buildInteriorExitVestibule() {
    const vestW = 3.4;
    const vestD = 2.8;
    const vestH = 3.4;
    const doorW = ROOM2_CONFIG.doorOpeningWidth;
    const doorH = ROOM2_CONFIG.doorOpeningHeight;

    const vest = new THREE.Group();
    vest.name = 'Room2InteriorExitVestibule';
    vest.position.set(this.doorLocalX, 0, this.depth / 2);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(vestW, 0.4, vestD + 0.4), this.floorMat);
    floor.position.set(0, -0.2, vestD / 2);
    vest.add(floor);
    this.colliders.push(floor);

    for (const side of [-1, 1]) {
      const sideW = new THREE.Mesh(new THREE.BoxGeometry(0.4, vestH, vestD), this.wetWallMat);
      sideW.position.set(side * (vestW / 2), vestH / 2, vestD / 2);
      vest.add(sideW);
      this.colliders.push(sideW);
    }

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(vestW, 0.4, vestD), this.wetWallMat);
    ceil.position.set(0, vestH, vestD / 2);
    vest.add(ceil);

    const endWall = new THREE.Mesh(new THREE.BoxGeometry(vestW, vestH, 0.4), this.wetWallMat);
    endWall.position.set(0, vestH / 2, vestD);
    vest.add(endWall);
    this.colliders.push(endWall);

    const exitFrame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.22, doorH + 0.14, 0.18), this.steelMat);
    exitFrame.position.set(0, doorH / 2, vestD - 0.22);
    vest.add(exitFrame);

    const exitLeaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.08), this.castIronMat);
    exitLeaf.position.set(0, doorH / 2, vestD - 0.26);
    vest.add(exitLeaf);

    const glowLeaf = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.05, doorH + 0.04, 0.03), this.whiteDoorGlowMat);
    glowLeaf.position.set(0, doorH / 2, vestD - 0.30);
    vest.add(glowLeaf);

    const exitSign = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.32, 0.10), this.greenExitMat);
    exitSign.position.set(0, doorH + 0.22, vestD - 0.28);
    vest.add(exitSign);

    this.group.add(vest);
  }

  // =========================================================================
  // DARK DAMP LIGHTING, FLICKERING LAMP, DRIPPING WATER & LOW MIST
  // =========================================================================

  _buildMoodyLightingAndDrips() {
    // 1. Keep ambient & hemi very low so corners plunge into dark damp shadow!
    const ambient = new THREE.AmbientLight(INTERIOR_LIGHT.roomAmbientColor, INTERIOR_LIGHT.roomAmbient * 1.1);
    ambient.name = 'Room2DarkAmbientLight';
    this.group.add(ambient);

    const hemi = new THREE.HemisphereLight(INTERIOR_LIGHT.roomHemiSky, INTERIOR_LIGHT.roomHemiGround, INTERIOR_LIGHT.roomHemi * 1.1);
    this.group.add(hemi);

    // 2. Main Flickering Overhead Work Lamp suspended over West-Center pump/trench (PointLight #2 of 3)
    const lampRig = new THREE.Group();
    lampRig.position.set(-3.2, 5.2, -1.5);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6), this.wireMat);
    cord.position.y = 0.5;
    lampRig.add(cord);

    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.28, 12, 1, true), this.rustMat);
    lampRig.add(shade);

    this.flickerBulbMat = new THREE.MeshBasicMaterial({ color: 0xcffafe });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), this.flickerBulbMat);
    bulb.position.y = -0.10;
    lampRig.add(bulb);

    this.flickerLamp = new THREE.PointLight(0xa5f3fc, 1.85 * INTERIOR_LIGHT.lampBoost, 16.5, 1.5);
    this.flickerLamp.position.set(0, -0.25, 0);
    lampRig.add(this.flickerLamp);
    this.group.add(lampRig);

    // 3. Dim Sodium Bulkhead Lamp near East Pump/Catwalk (PointLight #3 of 3)
    const sodiumFixture = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.24), this.rustMat);
    sodiumFixture.position.set(8.8, 4.4, 2.8);
    this.group.add(sodiumFixture);

    const dimSodium = new THREE.PointLight(0xd97706, 1.25 * INTERIOR_LIGHT.lampBoost, 14.5, 1.6);
    dimSodium.position.set(8.8, 4.1, 2.8);
    this.group.add(dimSodium);

    // 4. Animated Dripping Water Droplets falling from overhead pipe leaks into puddles/trench
    const dripMat = new THREE.MeshBasicMaterial({ color: 0x99d5de, transparent: true, opacity: 0.72 });
    const dripGeo = new THREE.CylinderGeometry(0.014, 0.024, 0.18, 6);
    const dripSpots = [
      { x: -6.4, z: -0.4, topY: 6.1, botY: -0.10, speed: 5.2, phase: 0.1 },
      { x: -1.8, z: 0.35, topY: 6.1, botY: -0.10, speed: 5.8, phase: 0.45 },
      { x: 3.8, z: -0.2, topY: 6.1, botY: -0.10, speed: 4.9, phase: 0.75 },
      { x: -9.8, z: 5.2, topY: 6.1, botY: 0.02, speed: 5.5, phase: 0.3 },
      { x: 11.4, z: 0.8, topY: 6.1, botY: 0.02, speed: 5.1, phase: 0.62 },
    ];
    dripSpots.forEach((d) => {
      const mesh = new THREE.Mesh(dripGeo, dripMat);
      mesh.position.set(d.x, d.topY, d.z);
      this.group.add(mesh);
      this.dripParticles.push({ ...d, mesh });
    });

    // 5. Low-lying Damp Mist Cards drifting gently over flooded floor & trench
    const mistTex = this._makeCanvasTexture(128, 128, (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(148, 184, 188, 0.32)');
      grad.addColorStop(1, 'rgba(148, 184, 188, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    });
    const mistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const [mx, mz, sc] of [[-7.0, 0.2, 6.5], [-1.0, -0.5, 7.2], [5.5, 0.4, 6.8], [10.5, 1.5, 6.2]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sc, sc * 0.55), mistMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(mx, 0.42, mz);
      this.group.add(m);
      this.mistPlanes.push({ mesh: m, baseX: mx, baseZ: mz });
    }
  }

  /**
   * Spawns a transient expanding water ripple ring when player splashes in Room 2.
   * @param {number} worldX
   * @param {number} worldZ
   */
  spawnFootstepRipple(worldX, worldZ) {
    if (!this.group.visible) return;
    const lx = worldX - this.origin.x;
    const lz = worldZ - this.origin.z;
    const info = isPointInRoom2Water(worldX, worldZ, this.origin.y);
    const ry = info.zoneName === 'CenterDrainageTrench' ? ROOM2_CONFIG.drainageTrench.waterY + 0.015 : 0.032;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.19, 18), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(lx, ry, lz);
    this.group.add(ring);
    this.ripples.push({ mesh: ring, mat: ringMat, age: 0, maxAge: 0.65 });
  }

  /**
   * Per-frame animation for flickering lamp, dripping water, mist, and splash ripples.
   * @param {number} delta
   * @param {number} time
   */
  update(delta, time) {
    if (!this.group.visible) return;
    this.animTime += delta;

    // 1. Eerie ballast flicker on main overhead work lamp
    const intensity = computeRoom2FlickerIntensity(time);
    if (this.flickerLamp) {
      this.flickerLamp.intensity = intensity * INTERIOR_LIGHT.lampBoost;
    }
    if (this.flickerBulbMat) {
      const b = Math.min(1, intensity / 2.0);
      this.flickerBulbMat.color.setRGB(0.25 + b * 0.65, 0.32 + b * 0.65, 0.35 + b * 0.65);
    }

    // 2. Dripping water streaks falling from ceiling pipes into floor water
    for (let i = 0; i < this.dripParticles.length; i++) {
      const d = this.dripParticles[i];
      const span = d.topY - d.botY;
      const t = ((time * d.speed * 0.35 + d.phase) % 1.0);
      const y = d.topY - t * t * span;
      d.mesh.position.y = y;
    }

    // 3. Gentle low mist drift
    for (let i = 0; i < this.mistPlanes.length; i++) {
      const mp = this.mistPlanes[i];
      mp.mesh.position.x = mp.baseX + Math.sin(time * 0.35 + i * 1.4) * 0.7;
      mp.mesh.position.z = mp.baseZ + Math.cos(time * 0.28 + i * 1.1) * 0.4;
    }

    // 4. Expand & fade water splash ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += delta;
      const p = r.age / r.maxAge;
      if (p >= 1.0) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mat.dispose();
        this.ripples.splice(i, 1);
      } else {
        const sc = 1.0 + p * 4.5;
        r.mesh.scale.set(sc, sc, 1);
        r.mat.opacity = 0.45 * (1.0 - p);
      }
    }
  }
}
