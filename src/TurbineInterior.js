/**
 * NUCLEAR OPACITY - SECTOR 03 TURBINE GENERATOR HALL INTERIOR
 *
 * High-detail industrial Turbine Generator Hall positioned in the isolated interior space
 * at (700.0, 30.0, 400.0), paired with an exterior security door assembly embedded directly
 * into the concrete building wall at (-15.9, 6.4, -14.8).
 *
 * Architectural & Engineering Highlights:
 * - Procedural high-resolution PBR canvas textures for epoxy flooring, panel concrete,
 *   ribbed acoustic siding, diamond-plate steel treads, analog gauges, SCADA CRT screens,
 *   MCC switchgear fronts, and industrial unit signage.
 * - Properly placed, wide (2.0m) industrial steel staircases with inclined C-channel stringers,
 *   diamond-plate treads, yellow hazard nosings, handrails, and flush top landings aligned
 *   with guardrail gates onto the Y = 1.8m operating pedestal deck.
 * - Multi-stage 1200 MW Turbo-Generator Train:
 *     * High-Pressure (HP) Turbine with stepped ribbed casing, bolted split flanges,
 *       steam chest, and 4 detailed governor control valve actuators.
 *     * Twin Moisture Separator Reheaters (MSR) with dished end caps, weld rings,
 *       concrete/steel saddle cradles, and flanged crossover piping.
 *     * Dual Low-Pressure (LP1 & LP2) flared exhaust hoods with external stiffener ribs,
 *       expansion collars, and bursting diaphragms.
 *     * Exposed rotating shaft couplings & journal bearing pedestals between units.
 *     * 1200 MW Hydrogen-Cooled Synchronous Generator with finned H2 cooler dome,
 *       warning placards, and 3 Isolated Phase Bus (IPB) ducts terminating cleanly into
 *       an East-Wall High-Voltage Bus Penetration Enclosure.
 *     * Brushless Exciter & shaft turning gear assembly.
 * - 100% physically connected piping & cable tray network (zero floating pipes):
 *     * Insulated Main Steam Headers entering through North wall penetration sleeves,
 *       supported on East-side H-column pipe racks, dropping via flanged elbows & stop valves
 *       into the HP Turbine Steam Chest.
 *     * West-side Feedwater Suction & Discharge Headers connecting both Boiler Feedwater Pumps
 *       to North & South wall flanges with gate valves and handwheels.
 *     * East-side Cooling/Condensate Header connecting the Lube Oil Conditioning Unit coolers.
 *     * Overhead perforated steel cable trays linking MCC Switchgear, Generator, and Control Bay.
 * - Detailed Turbine Control Center (TCC) glass-framed operator bay with SCADA monitors,
 *   labeled annunciator alarm tiles, analog gauges, swivel chairs, and guarded trip pedestal.
 */

import * as THREE from 'three';
import { INTERIOR_LIGHT } from './LightingConfig.js';
import { lightFlicker } from './LightFlicker.js';

export const TURBINE_FLOOD_ZONE = {
  minX: 706.9,
  maxX: 712.3,
  minZ: 402.0,
  maxZ: 408.4,
  wireX: 709.1,
  wireZ: 405.45,
  hazardRadius: 2.35,
  maxFloorY: 31.0,
};

/**
 * Pure helper: returns true when player stands inside the lower-deck flooded Turbine floor puddle.
 * @param {number} worldX
 * @param {number} worldZ
 * @param {number} [worldY=30.0]
 * @returns {boolean}
 */
export function isPointInTurbineFloodZone(worldX, worldZ, worldY = 30.0) {
  if (worldY > TURBINE_FLOOD_ZONE.maxFloorY) return false;
  return (
    worldX >= TURBINE_FLOOD_ZONE.minX &&
    worldX <= TURBINE_FLOOD_ZONE.maxX &&
    worldZ >= TURBINE_FLOOD_ZONE.minZ &&
    worldZ <= TURBINE_FLOOD_ZONE.maxZ
  );
}

/**
 * Pure helper: returns true when player enters the energized high-voltage radius of the severed cable trap.
 * @param {number} worldX
 * @param {number} worldZ
 * @param {number} [worldY=30.0]
 * @returns {boolean}
 */
export function isPointInTurbineLiveWireTrap(worldX, worldZ, worldY = 30.0) {
  if (!isPointInTurbineFloodZone(worldX, worldZ, worldY)) return false;
  const dist = Math.hypot(worldX - TURBINE_FLOOD_ZONE.wireX, worldZ - TURBINE_FLOOD_ZONE.wireZ);
  return dist <= TURBINE_FLOOD_ZONE.hazardRadius;
}

export class TurbineInterior {
  /**
   * @param {THREE.Scene} scene
   * @param {Array<THREE.Object3D>} colliders - Shared array of collision meshes
   */
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;

    // Room root positioned far in the abyss
    this.origin = new THREE.Vector3(700.0, 30.0, 400.0);
    this.group = new THREE.Group();
    this.group.name = 'Sector3TurbineHallInterior';
    this.group.position.copy(this.origin);

    // Hall dimensions (Massive industrial cathedral scale)
    this.width = 28.0;   // X: -14 to +14 (World: 686 to 714)
    this.length = 48.0;  // Z: -24 to +24 (World: 376 to 424)
    this.height = 16.0;  // Y: 0 to 16 (World: 30 to 46)

    // Pedestal dimensions
    this.pedestalW = 12.6; // X: -6.3 to +6.3 (leaves 1.35m walkable side aisles past MSRs)
    this.pedestalL = 34.0; // Z: -16.0 to +18.0 (centered at Z = +1.0)
    this.pedestalH = 1.8;  // Top deck at Y = 1.8m (World Y = 31.8)

    // Player spawn inside Turbine Hall (just inside entrance vestibule, facing North down the hall)
    this.interiorSpawn = new THREE.Vector3(700.0, 30.1, 400.0 - 20.0);
    this.interiorSpawnYaw = Math.PI; // Facing North (+Z)

    // Player return position outside in the facility road/courtyard outside the door
    this.exteriorReturnPos = new THREE.Vector3(-14.2, 6.46, -14.8);
    this.exteriorReturnYaw = -Math.PI / 2; // Facing East (+X), away from door towards courtyard

    // Exact door coordinates
    this.exteriorDoorPos = new THREE.Vector3(-15.9, 6.4, -14.8);
    this.interiorDoorPos = new THREE.Vector3(700.0, 31.2, 400.0 - 24.0 - 3.7);

    // Dynamic animation references
    this.whiteGlowMats = [];
    this.amberBeacons = [];
    this.crtMats = [];
    this.rotorShafts = [];
    this.gaugeNeedles = [];
    this.liveWireSparkLight = null;
    this.liveWireSparkCoreMat = null;
    this.liveWireSparkArcs = [];
    this.floodWaterMat = null;
    this.ripples = [];
    this.dripParticles = [];

    this._buildMaterials();
    this._buildExteriorDoor();
    this._buildHallShell();
    this._buildTurbinePedestal();
    this._buildTurboGeneratorTrain();
    this._buildOverheadGantryCrane();
    this._buildCatwalksAndMezzanines();
    this._buildAuxiliaryMachinery();
    this._buildFloodedLiveWireTrap();
    this._buildSteamAndPipingNetwork();
    this._buildCableTrays();
    this._buildControlStationAndInstrumentation();
    this._buildInteriorExitVestibule();
    this._buildLightingAndAtmosphere();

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

    this.group.updateMatrixWorld(true);

    // Default to hidden (Occlusion Culling: player starts outside)
    this.group.visible = false;
    this.scene.add(this.group);
  }

  // =========================================================================
  // PROCEDURAL PBR MATERIALS & CANVAS TEXTURES
  // =========================================================================

  _buildMaterials() {
    // 1. Industrial Epoxy Floor with safety lanes & concrete expansion joints
    this.floorMat = new THREE.MeshStandardMaterial({
      map: this._createFloorTexture(),
      roughness: 0.42,
      metalness: 0.12,
    });

    // 2. Pedestal Top Deck (clean epoxy with subtle grid)
    this.deckMat = new THREE.MeshStandardMaterial({
      map: this._createDeckTexture(),
      roughness: 0.35,
      metalness: 0.18,
    });

    // 3. Concrete Lower Wainscot & Pedestal Walls (formwork panel seams + tie holes)
    this.concreteWallMat = new THREE.MeshStandardMaterial({
      map: this._createConcretePanelTexture(),
      roughness: 0.85,
      metalness: 0.05,
    });

    // 4. Upper Acoustic Ribbed Metal Wall Cladding
    this.upperWallMat = new THREE.MeshStandardMaterial({
      map: this._createRibbedWallTexture(),
      roughness: 0.58,
      metalness: 0.32,
    });

    // 5. Heavy Structural Steel (H-columns, trusses, crane rails, frames)
    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x222831,
      roughness: 0.42,
      metalness: 0.78,
    });

    // 6. Dark Cast Iron / Machine Base
    this.castIronMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.55,
      metalness: 0.65,
    });

    // 7. Diamond-Plate Steel Grating (catwalks, stairs, landings, trench covers)
    this.grateMat = new THREE.MeshStandardMaterial({
      map: this._createDiamondPlateTexture(),
      roughness: 0.48,
      metalness: 0.75,
    });

    // 8. Industrial Machinery Enamel - Powerhouse Seafoam/Teal Steel Casing Texture
    this.turbineEnamelMat = new THREE.MeshStandardMaterial({
      map: this._createTurbineCasingTexture(),
      roughness: 0.34,
      metalness: 0.34,
    });

    // 9. Secondary Machinery Steel Blue Cladding (MSRs, pump motors, heat exchangers)
    this.machineryBlueMat = new THREE.MeshStandardMaterial({
      map: this._createVesselLaggingTexture(),
      roughness: 0.36,
      metalness: 0.42,
    });

    // 10. Safety Crane & Handrail Yellow
    this.craneYellowMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.38,
      metalness: 0.28,
    });

    // 11. Brushed Stainless / Chrome (shafts, valve stems, IPB ducts, fasteners)
    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.22,
      metalness: 0.88,
    });

    // 12. Copper / Brass accents (fittings, sight bezels, grounding straps)
    this.brassMat = new THREE.MeshStandardMaterial({
      color: 0xc28e3a,
      roughness: 0.30,
      metalness: 0.85,
    });

    // 13. Insulated Main Steam Thermal Cladding (silver sheet metal with seam rings)
    this.steamPipeMat = new THREE.MeshStandardMaterial({
      map: this._createPipeCladdingTexture(),
      roughness: 0.30,
      metalness: 0.72,
    });

    // 14. Cooling / Feedwater Pipe (ISO Blue)
    this.waterPipeMat = new THREE.MeshStandardMaterial({
      color: 0x0369a1,
      roughness: 0.42,
      metalness: 0.32,
    });

    // 15. Valve Red / Emergency Trip / Fire Protection Pipe
    this.steamRedPipeMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.40,
      metalness: 0.30,
    });

    // 16. Caution Hazard Stripe Material
    this.hazardMat = this._createHazardTextureMaterial();

    // 17. Clerestory & Partition Glass
    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      roughness: 0.12,
      metalness: 0.80,
      transparent: true,
      opacity: 0.38,
    });

    // 18. Door & Luminaire Luminous Glow
    this.whiteDoorGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.whiteGlowMats.push(this.whiteDoorGlowMat);

    // 19. Green Illuminated Exit / Status Sign
    this.greenExitMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });

    // 20. Amber Caution Beacon
    this.amberBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.0,
      roughness: 0.3,
    });
    this.amberBeacons.push(this.amberBeaconMat);

    // 21. SCADA CRT Telemetry Screen Materials
    this.crtCycleMat = new THREE.MeshStandardMaterial({
      map: this._createCrtScreenTexture('cycle'),
      emissive: 0x10b981,
      emissiveMap: this._createCrtScreenTexture('cycle'),
      emissiveIntensity: 1.2,
      roughness: 0.25,
    });
    this.crtMats.push(this.crtCycleMat);

    this.crtTrendMat = new THREE.MeshStandardMaterial({
      map: this._createCrtScreenTexture('trends'),
      emissive: 0x38bdf8,
      emissiveMap: this._createCrtScreenTexture('trends'),
      emissiveIntensity: 1.2,
      roughness: 0.25,
    });
    this.crtMats.push(this.crtTrendMat);

    // 22. Analog Gauge Dial Face
    this.gaugeDialMat = new THREE.MeshStandardMaterial({
      map: this._createGaugeDialTexture(),
      roughness: 0.35,
      metalness: 0.1,
    });

    // 23. MCC Switchgear Front Panel Texture
    this.mccFaceMat = new THREE.MeshStandardMaterial({
      map: this._createSwitchgearFaceTexture(),
      roughness: 0.45,
      metalness: 0.35,
    });
  }

  _createFloorTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#2d333b';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle concrete noise & wear speckles
    for (let i = 0; i < 3200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 38 + Math.floor(Math.random() * 22);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Concrete expansion joint grid
    ctx.strokeStyle = '#1b1f24';
    ctx.lineWidth = 3;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }

    // Subtle yellow safety border stripe along one edge of tile repeat
    ctx.fillStyle = 'rgba(234, 179, 8, 0.22)';
    ctx.fillRect(0, 0, 10, 512);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 12);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createDeckTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Industrial sea-slate epoxy coating
    ctx.fillStyle = '#2c353d';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 2000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = 'rgba(255,255,255,0.025)';
      ctx.fillRect(x, y, 2, 2);
    }

    ctx.strokeStyle = '#1d242a';
    ctx.lineWidth = 3;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 10);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createConcretePanelTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#606770';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 82 + Math.floor(Math.random() * 26);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Formwork panel joints
    ctx.strokeStyle = '#474d55';
    ctx.lineWidth = 3;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }

    // Form-tie recessed dots
    ctx.fillStyle = '#3c4148';
    for (let x = 32; x < 512; x += 64) {
      for (let y = 32; y < 512; y += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createRibbedWallTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#7b8490';
    ctx.fillRect(0, 0, 256, 256);

    // Vertical corrugated ribbing
    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = '#8b94a0';
      ctx.fillRect(x, 0, 6, 256);
      ctx.fillStyle = '#5e6670';
      ctx.fillRect(x + 8, 0, 4, 256);
    }

    // Horizontal panel seam
    ctx.fillStyle = '#4a515a';
    ctx.fillRect(0, 126, 256, 4);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createDiamondPlateTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#333b45';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#525d6b';
    for (let y = 8; y < 256; y += 24) {
      for (let x = 8; x < 256; x += 24) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((x + y) % 48 === 0 ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillRect(-6, -2, 12, 4);
        ctx.restore();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 12);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createPipeCladdingTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#c9cfd6';
    ctx.fillRect(0, 0, 256, 256);

    // Aluminum jacketing circumferential band seams
    for (let y = 0; y < 256; y += 64) {
      ctx.fillStyle = '#8b939d';
      ctx.fillRect(0, y, 256, 4);
      ctx.fillStyle = '#e5e9ee';
      ctx.fillRect(0, y + 4, 256, 3);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 6);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createHazardTextureMaterial() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#171717';
    ctx.beginPath();
    for (let i = -128; i < 256; i += 32) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 32, 0);
      ctx.lineTo(i + 32 + 128, 128);
      ctx.lineTo(i + 128, 128);
      ctx.closePath();
    }
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 1);
    texture.colorSpace = THREE.SRGBColorSpace;

    return new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.45,
      metalness: 0.15,
    });
  }

  _createTurbineCasingTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#245c52';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(x, y, 3, 2);
    }

    // Steel lagging panel seams
    ctx.strokeStyle = '#173d36';
    ctx.lineWidth = 4;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
    }

    // Highlight bevel lines beside seams
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    for (let p = 4; p < 512; p += 128) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
    }

    // Rivet rows along lagging edges
    ctx.fillStyle = '#9ca3af';
    for (let x = 16; x < 512; x += 32) {
      for (let y = 12; y < 512; y += 128) {
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createVesselLaggingTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1e4268';
    ctx.fillRect(0, 0, 512, 512);

    // Circumferential cladding bands & strap seams
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = '#142c47';
      ctx.fillRect(0, y, 512, 5);
      ctx.fillStyle = '#3b6ca1';
      ctx.fillRect(0, y + 5, 512, 3);
    }

    // Longitudinal lap joints & bolts
    ctx.fillStyle = '#142c47';
    for (let x = 0; x < 512; x += 128) {
      ctx.fillRect(x, 0, 4, 512);
      ctx.fillStyle = '#94a3b8';
      for (let y = 16; y < 512; y += 32) {
        ctx.fillRect(x + 8, y, 4, 4);
      }
      ctx.fillStyle = '#142c47';
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 3);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createSignMaterial(title, subtitle, bgColor = '#0f172a', textColor = '#facc15') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 1024, 256);

    ctx.strokeStyle = textColor;
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, 996, 228);

    // Auto-fit title inside 920px safe inner width
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let titleSize = 68;
    ctx.font = `bold ${titleSize}px monospace`;
    while (ctx.measureText(title).width > 910 && titleSize > 24) {
      titleSize -= 2;
      ctx.font = `bold ${titleSize}px monospace`;
    }
    ctx.fillText(title, 512, subtitle ? 92 : 128);

    if (subtitle) {
      ctx.fillStyle = '#e2e8f0';
      let subSize = 36;
      ctx.font = `bold ${subSize}px monospace`;
      while (ctx.measureText(subtitle).width > 910 && subSize > 16) {
        subSize -= 2;
        ctx.font = `bold ${subSize}px monospace`;
      }
      ctx.fillText(subtitle, 512, 178);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      metalness: 0.25,
    });
  }

  _createCrtScreenTexture(mode) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#04120c';
    ctx.fillRect(0, 0, 256, 192);

    // Subtle grid
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 256; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 192); ctx.stroke();
    }
    for (let y = 0; y < 192; y += 24) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }

    ctx.fillStyle = mode === 'cycle' ? '#34d399' : '#38bdf8';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(mode === 'cycle' ? 'TURBINE CYCLE // UNIT 01' : 'ROTOR VIBRATION & LOAD', 12, 22);

    if (mode === 'cycle') {
      // Schematic boxes for HP -> LP1 -> LP2 -> GEN
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.strokeRect(18, 52, 38, 36);
      ctx.strokeRect(72, 44, 48, 52);
      ctx.strokeRect(134, 44, 48, 52);
      ctx.strokeRect(196, 48, 42, 44);
      ctx.beginPath();
      ctx.moveTo(56, 70); ctx.lineTo(72, 70);
      ctx.moveTo(120, 70); ctx.lineTo(134, 70);
      ctx.moveTo(182, 70); ctx.lineTo(196, 70);
      ctx.stroke();

      ctx.font = '12px monospace';
      ctx.fillText('HP    LP1   LP2   GEN', 22, 114);
      ctx.fillStyle = '#facc15';
      ctx.fillText('RPM: 3000.0   MW: 1184', 18, 146);
      ctx.fillText('MAIN STM: 6.42 MPa', 18, 170);
    } else {
      // Bar charts & waveform
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 16; x < 240; x += 6) {
        const y = 78 + Math.sin(x * 0.14) * 20 + Math.cos(x * 0.31) * 6;
        if (x === 16) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const bars = [0.65, 0.72, 0.58, 0.80, 0.45, 0.68];
      bars.forEach((h, i) => {
        ctx.fillStyle = h > 0.75 ? '#f59e0b' : '#38bdf8';
        ctx.fillRect(20 + i * 36, 172 - h * 50, 22, h * 50);
      });
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createGaugeDialTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.arc(64, 64, 60, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Red danger arc
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(64, 64, 46, -0.3, 0.8);
    ctx.stroke();

    // Tick marks
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    for (let a = -2.4; a <= 0.8; a += 0.32) {
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40);
      ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
      ctx.stroke();
    }

    // Needle
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(96, 40);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(64, 64, 6, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createSwitchgearFaceTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 256, 512);

    // Door perimeter seam
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 236, 492);
    ctx.beginPath();
    ctx.moveTo(10, 250);
    ctx.lineTo(246, 250);
    ctx.stroke();

    // Cooling louvers
    ctx.fillStyle = '#0f172a';
    for (let y = 320; y < 460; y += 14) {
      ctx.fillRect(36, y, 184, 6);
    }

    // Meter window
    ctx.fillStyle = '#020617';
    ctx.fillRect(42, 42, 100, 64);
    ctx.fillStyle = '#22c55e';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('13.8 kV', 52, 80);

    // Warning label
    ctx.fillStyle = '#eab308';
    ctx.fillRect(42, 140, 172, 34);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('HIGH VOLTAGE', 64, 163);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // =========================================================================
  // EXTERIOR DOOR (EMBEDDED AT X: -15.9, Y: 6.4, Z: -14.8)
  // =========================================================================

  _buildExteriorDoor() {
    this.exteriorDoorGroup = new THREE.Group();
    this.exteriorDoorGroup.name = 'Sector3ExteriorDoorAssembly';
    this.exteriorDoorGroup.position.set(-15.9, 7.75, -14.8);

    // 1. Deep structural steel jamb casings (reaching 0.85m deep into -X into the wall)
    const jambGeo = new THREE.BoxGeometry(0.85, 2.70, 0.22);
    const northJamb = new THREE.Mesh(jambGeo, this.steelMat);
    northJamb.position.set(-0.35, 0, 0.90);
    this.exteriorDoorGroup.add(northJamb);

    const southJamb = new THREE.Mesh(jambGeo, this.steelMat);
    southJamb.position.set(-0.35, 0, -0.90);
    this.exteriorDoorGroup.add(southJamb);

    // 2. Heavy steel lintel header & ground threshold sill
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 2.02), this.steelMat);
    lintel.position.set(-0.35, 1.42, 0);
    this.exteriorDoorGroup.add(lintel);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.14, 2.02), this.steelMat);
    sill.position.set(-0.35, -1.35, 0);
    this.exteriorDoorGroup.add(sill);

    // 3. Architectural concrete reveal surround bonding flush to wall
    const revealTop = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.26, 2.30), this.concreteWallMat);
    revealTop.position.set(-0.30, 1.62, 0);
    this.exteriorDoorGroup.add(revealTop);

    const revealN = new THREE.Mesh(new THREE.BoxGeometry(0.40, 2.90, 0.24), this.concreteWallMat);
    revealN.position.set(-0.30, 0.10, 1.08);
    this.exteriorDoorGroup.add(revealN);

    const revealS = new THREE.Mesh(new THREE.BoxGeometry(0.40, 2.90, 0.24), this.concreteWallMat);
    revealS.position.set(-0.30, 0.10, -1.08);
    this.exteriorDoorGroup.add(revealS);

    // 4. Outer frame & heavy steel door slab
    const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.70, 1.76), this.steelMat);
    frameMesh.position.set(0.04, 0, 0);
    this.exteriorDoorGroup.add(frameMesh);

    const slabMesh = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.50, 1.50), this.steelMat);
    slabMesh.position.set(0.06, 0, 0);
    this.exteriorDoorGroup.add(slabMesh);

    // 5. Luminous perimeter seal
    const glowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.52, 1.54), this.whiteDoorGlowMat);
    glowMesh.position.set(0.07, 0, 0);
    this.exteriorDoorGroup.add(glowMesh);

    // 6. Sector 03 Identification Sign Plate above lintel
    const signMat = this._createSignMaterial('SECTOR 03', 'TURBINE GENERATOR HALL', '#0f172a', '#facc15');
    const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 1.50), signMat);
    plateMesh.position.set(0.10, 1.78, 0);
    plateMesh.rotation.y = Math.PI / 2;
    // Correct orientation: face +X
    plateMesh.rotation.y = 0;
    const plateFace = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.34), signMat);
    plateFace.rotation.y = Math.PI / 2;
    plateFace.position.set(0.14, 1.78, 0);
    this.exteriorDoorGroup.add(plateMesh);
    this.exteriorDoorGroup.add(plateFace);

    // 7. Caution hazard stripes & keycard reader
    const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 1.50), this.hazardMat);
    stripeTop.position.set(0.08, 1.18, 0);
    this.exteriorDoorGroup.add(stripeTop);

    const stripeBottom = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 1.50), this.hazardMat);
    stripeBottom.position.set(0.08, -1.18, 0);
    this.exteriorDoorGroup.add(stripeBottom);

    const cardReader = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.16), this.steelMat);
    cardReader.position.set(0.10, 0.10, 0.85);
    this.exteriorDoorGroup.add(cardReader);

    const ledMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.10), this.greenExitMat);
    ledMesh.position.set(0.14, 0.18, 0.85);
    this.exteriorDoorGroup.add(ledMesh);

    const lampHood = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.40), this.steelMat);
    lampHood.position.set(0.18, 2.08, 0);
    this.exteriorDoorGroup.add(lampHood);

    const doorLight = new THREE.PointLight(0xfef08a, 1.0, 3.2, 1.8);
    doorLight.position.set(0.28, 1.95, 0);
    this.exteriorDoorGroup.add(doorLight);

    this.scene.add(this.exteriorDoorGroup);
    this.colliders.push(frameMesh);
  }

  // =========================================================================
  // MAIN HALL SHELL & CEILING (CEILING KEPT AS APPROVED)
  // =========================================================================

  _buildHallShell() {
    const W = this.width;
    const L = this.length;
    const H = this.height;

    // 1. Ground Operating Floor
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(W, 0.4, L), this.floorMat);
    floorMesh.position.set(0, -0.2, 0);
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);
    this.colliders.push(floorMesh);

    // Floor Trench Grates along East & West aisles (drainage & cable trenches)
    for (let tx of [-8.0, 8.0]) {
      const trenchGrate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.03, L - 10.0), this.grateMat);
      trenchGrate.position.set(tx, 0.015, 1.0);
      this.group.add(trenchGrate);
    }

    // Yellow floor safety walkway lines guiding from vestibule around pedestal
    const walkwayLineW = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, L - 8.0), this.craneYellowMat);
    walkwayLineW.position.set(-10.5, 0.008, 0);
    this.group.add(walkwayLineW);

    const walkwayLineE = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, L - 8.0), this.craneYellowMat);
    walkwayLineE.position.set(10.5, 0.008, 0);
    this.group.add(walkwayLineE);

    // 2. High Ceiling / Roof (kept clean)
    const roofMesh = new THREE.Mesh(new THREE.BoxGeometry(W, 0.6, L), this.upperWallMat);
    roofMesh.position.set(0, H + 0.3, 0);
    this.group.add(roofMesh);

    // 3. Lower Concrete Wainscot Walls (from y = 0 to y = 4.5m)
    const wainscotH = 4.5;

    const wallN1 = new THREE.Mesh(new THREE.BoxGeometry(W, wainscotH, 0.6), this.concreteWallMat);
    wallN1.position.set(0, wainscotH / 2, L / 2);
    this.group.add(wallN1);
    this.colliders.push(wallN1);

    // South Wall (Z = -L/2) with opening for entrance airlock vestibule
    const vestW = 4.0;
    const wallS_left = new THREE.Mesh(new THREE.BoxGeometry((W - vestW) / 2, wainscotH, 0.6), this.concreteWallMat);
    wallS_left.position.set(-(W + vestW) / 4, wainscotH / 2, -L / 2);
    this.group.add(wallS_left);
    this.colliders.push(wallS_left);

    const wallS_right = new THREE.Mesh(new THREE.BoxGeometry((W - vestW) / 2, wainscotH, 0.6), this.concreteWallMat);
    wallS_right.position.set((W + vestW) / 4, wainscotH / 2, -L / 2);
    this.group.add(wallS_right);
    this.colliders.push(wallS_right);

    const wallW1 = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, L), this.concreteWallMat);
    wallW1.position.set(-W / 2, wainscotH / 2, 0);
    this.group.add(wallW1);
    this.colliders.push(wallW1);

    const wallE1 = new THREE.Mesh(new THREE.BoxGeometry(0.6, wainscotH, L), this.concreteWallMat);
    wallE1.position.set(W / 2, wainscotH / 2, 0);
    this.group.add(wallE1);
    this.colliders.push(wallE1);

    // Horizontal steel wainscot cap trim around perimeter at Y = 4.5m
    const capN = new THREE.Mesh(new THREE.BoxGeometry(W, 0.16, 0.72), this.steelMat);
    capN.position.set(0, wainscotH, L / 2);
    this.group.add(capN);

    const capW = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, L), this.steelMat);
    capW.position.set(-W / 2, wainscotH, 0);
    this.group.add(capW);

    const capE = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, L), this.steelMat);
    capE.position.set(W / 2, wainscotH, 0);
    this.group.add(capE);

    // 4. Upper Acoustic Ribbed Siding Walls (from y = 4.5m to y = 11.5m)
    const upperH = 7.0;
    const upperY = wainscotH + upperH / 2;

    const wallN2 = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.upperWallMat);
    wallN2.position.set(0, upperY, L / 2);
    this.group.add(wallN2);
    this.colliders.push(wallN2);

    const wallS2 = new THREE.Mesh(new THREE.BoxGeometry(W, upperH, 0.6), this.upperWallMat);
    wallS2.position.set(0, upperY, -L / 2);
    this.group.add(wallS2);
    this.colliders.push(wallS2);

    const wallW2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, L), this.upperWallMat);
    wallW2.position.set(-W / 2, upperY, 0);
    this.group.add(wallW2);
    this.colliders.push(wallW2);

    const wallE2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, upperH, L), this.upperWallMat);
    wallE2.position.set(W / 2, upperY, 0);
    this.group.add(wallE2);
    this.colliders.push(wallE2);

    // 5. Clerestory Ribbon Windows along East Wall (y = 11.5m to 14.5m)
    const windowH = 3.0;
    const windowY = 11.5 + windowH / 2;

    const clerestoryGlass = new THREE.Mesh(new THREE.BoxGeometry(0.1, windowH, L - 2.0), this.glassMat);
    clerestoryGlass.position.set(W / 2 - 0.2, windowY, 0);
    this.group.add(clerestoryGlass);

    for (let z = -L / 2 + 3.0; z < L / 2; z += 4.0) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.3, windowH, 0.2), this.steelMat);
      mullion.position.set(W / 2 - 0.2, windowY, z);
      this.group.add(mullion);
    }

    const wallE_top = new THREE.Mesh(new THREE.BoxGeometry(0.6, H - 14.5, L), this.upperWallMat);
    wallE_top.position.set(W / 2, 14.5 + (H - 14.5) / 2, 0);
    this.group.add(wallE_top);

    const wallW_top = new THREE.Mesh(new THREE.BoxGeometry(0.6, H - 11.5, L), this.upperWallMat);
    wallW_top.position.set(-W / 2, 11.5 + (H - 11.5) / 2, 0);
    this.group.add(wallW_top);

    const wallN_top = new THREE.Mesh(new THREE.BoxGeometry(W, H - 11.5, 0.6), this.upperWallMat);
    wallN_top.position.set(0, 11.5 + (H - 11.5) / 2, L / 2);
    this.group.add(wallN_top);

    const wallS_top = new THREE.Mesh(new THREE.BoxGeometry(W, H - 11.5, 0.6), this.upperWallMat);
    wallS_top.position.set(0, 11.5 + (H - 11.5) / 2, -L / 2);
    this.group.add(wallS_top);

    // 6. Heavy Structural H-Columns + Overhead Roof Cross-Trusses (every 6m)
    const colSpacing = 6.0;
    const numCols = Math.floor(L / colSpacing);

    for (let i = 0; i <= numCols; i++) {
      const z = -L / 2 + i * colSpacing;

      const colW = this._createHBeam(0.6, 0.6, H);
      colW.position.set(-W / 2 + 0.5, H / 2, z);
      this.group.add(colW);
      this.colliders.push(colW);

      const colE = this._createHBeam(0.6, 0.6, H);
      colE.position.set(W / 2 - 0.5, H / 2, z);
      this.group.add(colE);
      this.colliders.push(colE);

      // Anchor baseplates on columns
      const baseW = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.9), this.castIronMat);
      baseW.position.set(-W / 2 + 0.5, 0.07, z);
      this.group.add(baseW);

      const baseE = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.9), this.castIronMat);
      baseE.position.set(W / 2 - 0.5, 0.07, z);
      this.group.add(baseE);

      const truss = this._createRoofTruss(W - 1.0, 1.6);
      truss.position.set(0, H - 0.8, z);
      this.group.add(truss);
    }

    // 7. Crane Runway Girders & Corbel Brackets at Y = 12.0m
    const craneRailGeo = new THREE.BoxGeometry(0.5, 0.8, L);
    const railW = new THREE.Mesh(craneRailGeo, this.steelMat);
    railW.position.set(-W / 2 + 0.8, 12.0, 0);
    this.group.add(railW);

    const railE = new THREE.Mesh(craneRailGeo, this.steelMat);
    railE.position.set(W / 2 - 0.8, 12.0, 0);
    this.group.add(railE);

    // Yellow steel running rail top cap
    const topRailW = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, L), this.chromeMat);
    topRailW.position.set(-W / 2 + 0.8, 12.46, 0);
    this.group.add(topRailW);

    const topRailE = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, L), this.chromeMat);
    topRailE.position.set(W / 2 - 0.8, 12.46, 0);
    this.group.add(topRailE);
  }

  _createHBeam(w, d, h) {
    const group = new THREE.Group();
    const web = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, d - 0.16), this.steelMat);
    group.add(web);
    const flange1 = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), this.steelMat);
    flange1.position.z = d / 2 - 0.04;
    group.add(flange1);
    const flange2 = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), this.steelMat);
    flange2.position.z = -(d / 2 - 0.04);
    group.add(flange2);
    return group;
  }

  _createRoofTruss(span, depth) {
    const group = new THREE.Group();
    const topChord = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.24), this.steelMat);
    topChord.position.y = depth / 2;
    group.add(topChord);

    const btmChord = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.24), this.steelMat);
    btmChord.position.y = -depth / 2;
    group.add(btmChord);

    const numStruts = 12;
    const step = span / numStruts;
    for (let i = 0; i < numStruts; i++) {
      const x = -span / 2 + (i + 0.5) * step;
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.10, depth, 0.10), this.steelMat);
      strut.position.set(x, 0, 0);
      strut.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.45;
      group.add(strut);
    }
    return group;
  }

  // =========================================================================
  // TURBINE PEDESTAL, ARCHITECTURAL BULKHEAD & PROPERLY PLACED STAIRCASES
  // =========================================================================

  _buildTurbinePedestal() {
    const W = this.pedestalW; // 10.0
    const L = this.pedestalL; // 34.0 (Z: -16.0 to +18.0)
    const H = this.pedestalH; // 1.8

    // 1. Solid concrete foundation mass
    const pedMesh = new THREE.Mesh(new THREE.BoxGeometry(W, H, L), this.concreteWallMat);
    pedMesh.position.set(0, H / 2, 1.0);
    this.group.add(pedMesh);
    this.colliders.push(pedMesh);

    // 2. Deck epoxy overlay (flush at Y = 1.80m and walkable collider)
    const deckOverlay = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.02, L - 0.1), this.deckMat);
    deckOverlay.position.set(0, H + 0.01, 1.0);
    this.group.add(deckOverlay);
    this.colliders.push(deckOverlay);

    // 3. Structural concrete pilasters along pedestal side walls (every 4.0m)
    for (let z = -15.0; z <= 17.0; z += 4.0) {
      for (let side of [-1, 1]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.28, H, 0.55), this.steelMat);
        pilaster.position.set(side * (W / 2 + 0.08), H / 2, z);
        this.group.add(pilaster);
      }
    }

    // 4. Detailed South Bulkhead Face (at Z = -16.05, directly facing player on entry)
    const bulkheadZ = -16.05;

    // Corner concrete/steel bumper pilasters
    for (let px of [-5.95, -2.25, 2.25, 5.95]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.36, H, 0.24), this.steelMat);
      pier.position.set(px, H / 2, bulkheadZ);
      this.group.add(pier);
    }

    // Illuminated Unit Identification Plaque centered on South bulkhead (full readable width)
    const unitSignMat = this._createSignMaterial('TURBINE UNIT 01 — 1200 MW', 'OPERATING DECK +1.80M // AUTHORIZED PERSONNEL', '#0f172a', '#facc15');
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.80, 0.08), this.steelMat);
    signBoard.position.set(0, 1.24, bulkheadZ - 0.04);
    this.group.add(signBoard);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(3.86, 0.70), unitSignMat);
    signFace.rotation.y = Math.PI; // Face South (-Z) toward entrance
    signFace.position.set(0, 1.24, bulkheadZ - 0.09);
    this.group.add(signFace);

    // Copper electrical grounding busbar along lower bulkhead
    const busbar = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.06, 0.04), this.brassMat);
    busbar.position.set(0, 0.34, bulkheadZ - 0.04);
    this.group.add(busbar);

    // Foundation Ground-Level Gland Seal & Condenser Gauge Panel mounted on South-East bay (X = +4.10, left of spawn view)
    const gaugeCabinet = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.90, 0.26), this.steelMat);
    gaugeCabinet.position.set(4.10, 1.05, bulkheadZ - 0.12);
    this.group.add(gaugeCabinet);

    const gaugeBezel = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.76, 0.04), this.castIronMat);
    gaugeBezel.position.set(4.10, 1.05, bulkheadZ - 0.24);
    this.group.add(gaugeBezel);

    const gaugeLabelMat = this._createSignMaterial('GLAND SEAL & VACUUM', '', '#0f172a', '#38bdf8');
    const gaugeLabel = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.22), gaugeLabelMat);
    gaugeLabel.rotation.y = Math.PI;
    gaugeLabel.position.set(4.10, 1.62, bulkheadZ - 0.06);
    this.group.add(gaugeLabel);

    for (let gx of [3.60, 4.10, 4.60]) {
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 16), this.gaugeDialMat);
      dial.rotation.x = Math.PI / 2;
      dial.position.set(gx, 1.14, bulkheadZ - 0.27);
      this.group.add(dial);

      const pilot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.03), this.greenExitMat);
      pilot.position.set(gx, 0.84, bulkheadZ - 0.26);
      this.group.add(pilot);

      // Brass impulse sensing tube running cleanly down into floor junction manifold
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8), this.brassMat);
      tube.position.set(gx, 0.31, bulkheadZ - 0.18);
      this.group.add(tube);
    }

    // Fire Hose & Emergency Extinguisher Cabinet mounted on South-West bay (X = -4.10, right of spawn view)
    const fireCab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.10, 0.24), this.steamRedPipeMat);
    fireCab.position.set(-4.10, 1.05, bulkheadZ - 0.12);
    this.group.add(fireCab);

    const fireRecess = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.74, 0.04), this.castIronMat);
    fireRecess.position.set(-4.10, 1.08, bulkheadZ - 0.23);
    this.group.add(fireRecess);

    const fireHose = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.055, 8, 16), this.craneYellowMat);
    fireHose.position.set(-4.20, 1.08, bulkheadZ - 0.25);
    this.group.add(fireHose);

    const fireLatch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), this.chromeMat);
    fireLatch.position.set(-3.65, 1.05, bulkheadZ - 0.25);
    this.group.add(fireLatch);

    const fireGlass = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.02), this.glassMat);
    fireGlass.position.set(-4.10, 1.08, bulkheadZ - 0.27);
    this.group.add(fireGlass);

    const fireSignMat = this._createSignMaterial('FIRE STATION 03', 'CO2 / FOAM REEL', '#7f1d1d', '#ffffff');
    const fireSign = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.24), fireSignMat);
    fireSign.rotation.y = Math.PI;
    fireSign.position.set(-4.10, 1.72, bulkheadZ - 0.06);
    this.group.add(fireSign);

    // Hazard stripe bumper along base of South bulkhead
    const baseBumper = new THREE.Mesh(new THREE.BoxGeometry(W, 0.18, 0.12), this.hazardMat);
    baseBumper.position.set(0, 0.09, bulkheadZ - 0.04);
    this.group.add(baseBumper);

    // 5. Perimeter safety hazard stripe ring on pedestal top deck
    const stripeNorth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.04, 0.45), this.hazardMat);
    stripeNorth.position.set(0, H + 0.02, 1.0 + L / 2 - 0.225);
    this.group.add(stripeNorth);

    const stripeSouth = new THREE.Mesh(new THREE.BoxGeometry(W, 0.04, 0.45), this.hazardMat);
    stripeSouth.position.set(0, H + 0.02, 1.0 - L / 2 + 0.225);
    this.group.add(stripeSouth);

    const stripeEast = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, L), this.hazardMat);
    stripeEast.position.set(W / 2 - 0.225, H + 0.02, 1.0);
    this.group.add(stripeEast);

    const stripeWest = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, L), this.hazardMat);
    stripeWest.position.set(-W / 2 + 0.225, H + 0.02, 1.0);
    this.group.add(stripeWest);

    // 6. Access Stairways (2 wide, properly placed & clearly visible right beside South bulkhead corners)
    // Bottom step starts at Z = -16.2 (visible immediately from entrance), climbs North (+Z)
    // 10 steps × 0.36m run = 3.60m -> top landing spans Z = [-12.6, -10.4] flush with pedestal gate!
    this._buildAccessStairs(-W / 2 - 1.05, -16.2, 'west');
    this._buildAccessStairs(W / 2 + 1.05, -16.2, 'east');

    // 7. Yellow Safety Handrails around pedestal deck (open gates at Z = [-12.6, -10.4])
    this._buildPedestalGuardrails();
  }

  /**
   * Builds a full-scale industrial steel stringer staircase:
   * - Width: 2.0m, 10 steps (0.18m rise × 0.36m run = 3.60m run, 1.8m total rise)
   * - Bottom step rests cleanly on floor Y = 0 at startZ = -16.2 (in front of South bulkhead edge)
   * - Ascends along +Z (North) parallel to pedestal wall up to a 2.0m × 2.2m diamond-plate
   *   top landing at Y = 1.8m (Z = [-12.6, -10.4]) flush with the pedestal deck!
   * - Includes an invisible continuous inclined walkable ramp plane underneath treads so
   *   first-person stair climbing is completely smooth at any framerate or walk speed.
   */
  _buildAccessStairs(centerX, startZ, side) {
    const stairGroup = new THREE.Group();
    stairGroup.name = `TurbinePedestalStairs_${side}`;

    const numSteps = 10;
    const stepH = this.pedestalH / numSteps; // 0.18m
    const stepD = 0.36;                       // 0.36m tread depth
    const stairW = 2.0;                       // wide industrial width
    const runLen = numSteps * stepD;          // 3.60m
    const riseH = this.pedestalH;             // 1.80m
    const diagLen = Math.hypot(runLen, riseH);
    const pitchAngle = Math.atan2(riseH, runLen);

    // Stair-foot yellow floor entry apron & sign at bottom of stairs
    const footApron = new THREE.Mesh(new THREE.BoxGeometry(stairW + 0.1, 0.02, 1.1), this.hazardMat);
    footApron.position.set(centerX, 0.01, startZ - 0.58);
    stairGroup.add(footApron);

    const stairSignMat = this._createSignMaterial('STAIRWAY', 'TO DECK +1.80M', '#0f172a', '#facc15');
    const stairSign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.36), stairSignMat);
    stairSign.rotation.y = Math.PI;
    const signPostX = side === 'west' ? centerX - stairW / 2 + 0.05 : centerX + stairW / 2 - 0.05;
    stairSign.position.set(centerX, 2.38, startZ + 0.10);
    stairGroup.add(stairSign);

    const signArch = new THREE.Mesh(new THREE.BoxGeometry(stairW - 0.04, 0.08, 0.08), this.steelMat);
    signArch.position.set(centerX, 2.58, startZ + 0.14);
    stairGroup.add(signArch);

    for (let px of [centerX - stairW / 2 + 0.05, centerX + stairW / 2 - 0.05]) {
      const portalLeg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.60, 0.08), this.steelMat);
      portalLeg.position.set(px, 1.30, startZ + 0.14);
      stairGroup.add(portalLeg);
    }

    // Invisible smooth inclined walkable ramp for rock-solid upward/downward raycasting
    const smoothRamp = new THREE.Mesh(
      new THREE.BoxGeometry(stairW - 0.16, 0.10, diagLen),
      this.steelMat
    );
    smoothRamp.position.set(centerX, riseH / 2 - 0.04, startZ + runLen / 2);
    smoothRamp.rotation.x = -pitchAngle;
    smoothRamp.visible = false;
    smoothRamp.userData.isWalkableStep = true;
    stairGroup.add(smoothRamp);
    this.colliders.push(smoothRamp);

    for (let i = 0; i < numSteps; i++) {
      const stepY = (i + 0.5) * stepH;
      const stepZ = startZ + (i + 0.5) * stepD;

      // Walkable diamond-plate steel tread
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(stairW - 0.14, 0.05, stepD - 0.01),
        this.grateMat
      );
      tread.position.set(centerX, stepY + stepH * 0.5 - 0.025, stepZ);
      tread.userData.isWalkableStep = true;
      stairGroup.add(tread);
      this.colliders.push(tread);

      // Solid steel step riser plate for realistic closed industrial stairs
      const riser = new THREE.Mesh(
        new THREE.BoxGeometry(stairW - 0.16, stepH, 0.03),
        this.steelMat
      );
      riser.position.set(centerX, stepY, stepZ - stepD * 0.5 + 0.015);
      riser.userData.isWalkableStep = true;
      stairGroup.add(riser);

      // Yellow non-slip safety nosing strip along front edge of each tread
      const nose = new THREE.Mesh(
        new THREE.BoxGeometry(stairW - 0.16, 0.024, 0.05),
        this.craneYellowMat
      );
      nose.position.set(centerX, stepY + stepH * 0.5 + 0.005, stepZ - stepD * 0.5 + 0.03);
      stairGroup.add(nose);
    }

    // Inclined steel C-channel side stringer beams & handrails spanning from floor to top landing
    for (let sx of [-stairW / 2 + 0.05, stairW / 2 - 0.05]) {
      const stringer = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.30, diagLen + 0.15),
        this.steelMat
      );
      stringer.position.set(centerX + sx, riseH / 2 - 0.08, startZ + runLen / 2);
      stringer.rotation.x = -pitchAngle;
      stairGroup.add(stringer);

      // Inclined yellow top handrail + mid-rail
      const railLen = diagLen + 0.15;
      const topRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, railLen, 8),
        this.craneYellowMat
      );
      topRail.rotation.x = Math.PI / 2 - pitchAngle;
      topRail.position.set(centerX + sx, riseH / 2 + 1.02, startZ + runLen / 2);
      stairGroup.add(topRail);

      const midRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, railLen, 8),
        this.craneYellowMat
      );
      midRail.rotation.x = Math.PI / 2 - pitchAngle;
      midRail.position.set(centerX + sx, riseH / 2 + 0.52, startZ + runLen / 2);
      stairGroup.add(midRail);

      // Vertical handrail stanchion posts at bottom, mid, and top of stairs
      for (let t of [0.04, 0.5, 0.98]) {
        const postY = t * riseH + 0.52;
        const postZ = startZ + t * runLen;
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.034, 0.034, 1.08, 8),
          this.craneYellowMat
        );
        post.position.set(centerX + sx, postY, postZ);
        stairGroup.add(post);
      }

      // Solid invisible vertical barrier panels along staircase handrails so player cannot clip through or fall off
      const barrierPanels = 4;
      const segLenZ = runLen / barrierPanels;
      for (let b = 0; b < barrierPanels; b++) {
        const bz = startZ + (b + 0.5) * segLenZ;
        const stepFloorY = (b / barrierPanels) * riseH;
        const panelH = 1.45 + (riseH / barrierPanels);
        const stairRailBarrier = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, panelH, segLenZ + 0.14),
          this.craneYellowMat
        );
        stairRailBarrier.position.set(centerX + sx, stepFloorY + panelH / 2 - 0.12, bz);
        stairRailBarrier.visible = false;
        stairRailBarrier.userData.isRailingBarrier = true;
        stairGroup.add(stairRailBarrier);
        this.colliders.push(stairRailBarrier);
      }
    }

    // Glowing amber beacon atop outer stair-entry post so player clearly sees stair entrance
    const entryPostLight = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 10), this.amberBeaconMat);
    entryPostLight.position.set(signPostX, 1.15, startZ + 0.14);
    stairGroup.add(entryPostLight);

    // Top Landing Platform (at Y = 1.8m, spanning Z = [-12.6, -10.4])
    const landingDepth = 2.2;
    const landingZ = startZ + runLen + landingDepth / 2;

    const landingDeck = new THREE.Mesh(
      new THREE.BoxGeometry(stairW + 0.20, 0.12, landingDepth),
      this.grateMat
    );
    landingDeck.position.set(centerX, riseH - 0.06, landingZ);
    landingDeck.userData.isWalkableStep = true;
    stairGroup.add(landingDeck);
    this.colliders.push(landingDeck);

    // Yellow hazard trim on outer landing edge
    const landingTrim = new THREE.Mesh(
      new THREE.BoxGeometry(stairW + 0.16, 0.04, 0.12),
      this.hazardMat
    );
    landingTrim.position.set(centerX, riseH + 0.01, landingZ + landingDepth / 2 - 0.06);
    stairGroup.add(landingTrim);

    // Heavy vertical steel support columns under the landing corners down to Y = 0
    const outerX = side === 'west' ? centerX - stairW / 2 + 0.08 : centerX + stairW / 2 - 0.08;
    for (let lz of [startZ + runLen + 0.1, startZ + runLen + landingDepth - 0.1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, riseH, 0.15), this.steelMat);
      leg.position.set(outerX, riseH / 2, lz);
      stairGroup.add(leg);
    }

    // Landing Guardrails on the 2 outer edges (North end + outer side; inner side opens directly onto pedestal)
    const sideRailTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, landingDepth), this.craneYellowMat);
    sideRailTop.position.set(outerX, riseH + 1.02, landingZ);
    stairGroup.add(sideRailTop);

    const sideRailMid = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, landingDepth), this.craneYellowMat);
    sideRailMid.position.set(outerX, riseH + 0.52, landingZ);
    stairGroup.add(sideRailMid);

    const northRailTop = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.06, 0.06), this.craneYellowMat);
    northRailTop.position.set(centerX, riseH + 1.02, landingZ + landingDepth / 2 - 0.05);
    stairGroup.add(northRailTop);

    const northRailMid = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.05, 0.05), this.craneYellowMat);
    northRailMid.position.set(centerX, riseH + 0.52, landingZ + landingDepth / 2 - 0.05);
    stairGroup.add(northRailMid);

    // Invisible solid guardrail barrier colliders on outer side & North end of top landing
    // so player stays safely on the landing and steps cleanly through the pedestal gate!
    const northLandingBarrier = new THREE.Mesh(new THREE.BoxGeometry(stairW + 0.2, 1.25, 0.22), this.craneYellowMat);
    northLandingBarrier.position.set(centerX, riseH + 0.55, landingZ + landingDepth / 2 - 0.05);
    northLandingBarrier.visible = false;
    northLandingBarrier.userData.isRailingBarrier = true;
    stairGroup.add(northLandingBarrier);
    this.colliders.push(northLandingBarrier);

    const outerLandingBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.25, landingDepth + 0.2), this.craneYellowMat);
    outerLandingBarrier.position.set(outerX, riseH + 0.55, landingZ);
    outerLandingBarrier.visible = false;
    outerLandingBarrier.userData.isRailingBarrier = true;
    stairGroup.add(outerLandingBarrier);
    this.colliders.push(outerLandingBarrier);

    const cornerPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.08, 8), this.craneYellowMat);
    cornerPost.position.set(outerX, riseH + 0.54, landingZ + landingDepth / 2 - 0.05);
    stairGroup.add(cornerPost);

    const innerCornerPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.08, 8), this.craneYellowMat);
    innerCornerPost.position.set(
      side === 'west' ? centerX + stairW / 2 - 0.05 : centerX - stairW / 2 + 0.05,
      riseH + 0.54,
      landingZ + landingDepth / 2 - 0.05
    );
    stairGroup.add(innerCornerPost);

    this.group.add(stairGroup);
  }

  _buildPedestalGuardrails() {
    const W = this.pedestalW; // 10.0 (X: ±5.0)
    const Y = this.pedestalH; // 1.8
    const railMat = this.craneYellowMat;

    // Gate gap aligned cleanly with stair landings: Z = -12.6 to -10.4
    const gateMinZ = -12.6;
    const gateMaxZ = -10.4;

    const addRailSegment = (x1, z1, x2, z2) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.1) return;
      const cx = (x1 + x2) / 2;
      const cz = (z1 + z2) / 2;
      const angle = Math.atan2(x2 - x1, z2 - z1);

      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), railMat);
      topBar.position.set(cx, Y + 1.02, cz);
      topBar.rotation.y = angle;
      this.group.add(topBar);

      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), railMat);
      midBar.position.set(cx, Y + 0.52, cz);
      midBar.rotation.y = angle;
      this.group.add(midBar);

      const kick = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, len), railMat);
      kick.position.set(cx, Y + 0.06, cz);
      kick.rotation.y = angle;
      this.group.add(kick);

      // Invisible solid barrier collider on guardrail so player uses the stair openings
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.20, 1.25, len + 0.10), railMat);
      barrier.position.set(cx, Y + 0.55, cz);
      barrier.rotation.y = angle;
      barrier.visible = false;
      barrier.userData.isRailingBarrier = true;
      this.group.add(barrier);
      this.colliders.push(barrier);

      const steps = Math.max(1, Math.round(len / 2.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = x1 + (x2 - x1) * t;
        const pz = z1 + (z2 - z1) * t;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.06, 8), railMat);
        post.position.set(px, Y + 0.53, pz);
        this.group.add(post);
      }
    };

    // West edge rails (split around stair landing gate)
    addRailSegment(-W / 2 + 0.1, -15.8, -W / 2 + 0.1, gateMinZ);
    addRailSegment(-W / 2 + 0.1, gateMaxZ, -W / 2 + 0.1, 17.8);

    // East edge rails (split around stair landing gate AND around 24 kV IPB bus ducts at Z = 8.0..12.4)
    addRailSegment(W / 2 - 0.1, -15.8, W / 2 - 0.1, gateMinZ);
    addRailSegment(W / 2 - 0.1, gateMaxZ, W / 2 - 0.1, 8.0);
    addRailSegment(W / 2 - 0.1, 12.4, W / 2 - 0.1, 17.8);

    const busZoneBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.25, 4.4), railMat);
    busZoneBarrier.position.set(W / 2 - 0.1, Y + 0.55, 10.2);
    busZoneBarrier.visible = false;
    busZoneBarrier.userData.isRailingBarrier = true;
    this.group.add(busZoneBarrier);
    this.colliders.push(busZoneBarrier);

    // South edge rail
    addRailSegment(-W / 2 + 0.1, -15.8, W / 2 - 0.1, -15.8);

    // North edge rail
    addRailSegment(-W / 2 + 0.1, 17.8, W / 2 - 0.1, 17.8);
  }

  // =========================================================================
  // 1200 MW TURBO-GENERATOR MACHINE TRAIN (HIGH-DETAIL MULTI-PART)
  // =========================================================================

  _buildTurboGeneratorTrain() {
    const trainGroup = new THREE.Group();
    trainGroup.name = 'TurboGeneratorTrainAssembly';
    trainGroup.position.set(0, this.pedestalH, 1.0); // Local Z: [-16, +18] relative to 1.0 -> [-17, +17]

    const enamel = this.turbineEnamelMat;
    const steel = this.steelMat;
    const iron = this.castIronMat;
    const chrome = this.chromeMat;
    const blue = this.machineryBlueMat;
    const yellow = this.craneYellowMat;

    // -------------------------------------------------------------
    // 1. HIGH-PRESSURE (HP) TURBINE CASING (Z_train = -12.0 -> World Z = 389.0)
    // -------------------------------------------------------------
    const hpGroup = new THREE.Group();
    hpGroup.position.set(0, 1.65, -12.0);

    // Heavy cast iron anchor soleplates bolted to pedestal deck
    for (let sx of [-1.45, 1.45]) {
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.55, 4.4), iron);
      sole.position.set(sx, -1.37, 0);
      hpGroup.add(sole);
    }

    // Stepped multi-ring HP barrel casing
    const hpCoreGeo = new THREE.CylinderGeometry(1.65, 1.65, 3.8, 28);
    hpCoreGeo.rotateX(Math.PI / 2);
    const hpMesh = new THREE.Mesh(hpCoreGeo, enamel);
    hpGroup.add(hpMesh);
    this.colliders.push(hpMesh);

    // Tapered end cones (stepped turbine stages)
    for (let endZ of [-2.15, 2.15]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.65, 0.55, 28), enamel);
      cone.rotation.x = endZ < 0 ? -Math.PI / 2 : Math.PI / 2;
      cone.position.z = endZ;
      hpGroup.add(cone);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.74, 1.74, 0.18, 28), steel);
      collar.rotation.x = Math.PI / 2;
      collar.position.z = endZ * 0.86;
      hpGroup.add(collar);
    }

    // Circumferential structural stiffening ribs
    for (let rz of [-1.2, -0.4, 0.4, 1.2]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(1.66, 0.07, 10, 28), steel);
      rib.position.z = rz;
      hpGroup.add(rib);
    }

    // Heavy Horizontal Bolted Split Flanges along West & East sides + hex bolts
    for (let side of [-1, 1]) {
      const flange = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 4.0), steel);
      flange.position.set(side * 1.70, 0, 0);
      hpGroup.add(flange);

      for (let bz = -1.7; bz <= 1.7; bz += 0.425) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.30, 6), chrome);
        bolt.position.set(side * 1.75, 0, bz);
        hpGroup.add(bolt);
      }
    }

    // High-Pressure Steam Chest & 4 Governor / Main Stop Valve Actuators
    const chestMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 2.8), steel);
    chestMesh.position.set(0, 1.75, 0);
    hpGroup.add(chestMesh);

    // Steam chest top header plate & inlet nozzle flanges (receiving East-side Main Steam pipes!)
    const inletHeader = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 2.6), iron);
    inletHeader.position.set(0, 2.25, 0);
    hpGroup.add(inletHeader);

    for (let vx of [-0.75, 0.75]) {
      for (let vz of [-0.75, 0.75]) {
        const valveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.55, 16), steel);
        valveBody.position.set(vx, 2.60, vz);
        hpGroup.add(valveBody);

        const valveStem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.85, 16), chrome);
        valveStem.position.set(vx, 3.15, vz);
        hpGroup.add(valveStem);

        const servoCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.32, 16), yellow);
        servoCap.position.set(vx, 3.65, vz);
        hpGroup.add(servoCap);
      }
    }

    // Front Governor Pedestal & Blind Flange Face (Z = -2.55, facing entrance!)
    const frontPed = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.05, 0.90), iron);
    frontPed.position.set(0, -0.60, -2.55);
    hpGroup.add(frontPed);

    const frontFlange = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.16, 24), steel);
    frontFlange.rotation.x = Math.PI / 2;
    frontFlange.position.set(0, 0, -2.42);
    hpGroup.add(frontFlange);

    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const fb = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 6), chrome);
      fb.rotation.x = Math.PI / 2;
      fb.position.set(Math.cos(a) * 1.05, Math.sin(a) * 1.05, -2.44);
      hpGroup.add(fb);
    }

    const tachBox = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.42), steel);
    tachBox.position.set(0, 0.55, -2.90);
    hpGroup.add(tachBox);

    const frontGauge = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), this.gaugeDialMat);
    frontGauge.rotation.x = Math.PI / 2;
    frontGauge.position.set(0, 0.55, -3.12);
    hpGroup.add(frontGauge);

    // Side Steam Admission Flange Collars + Motor-Operated Main Steam Stop Valves (Z = -0.4 & +0.4 -> Hall Z = -11.4 & -10.6)
    for (let iz of [-0.4, 0.4]) {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.70, 18), steel);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(1.45, 2.15, iz);
      hpGroup.add(nozzle);

      const stopValveBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 14), blue);
      stopValveBody.position.set(1.85, 2.55, iz);
      hpGroup.add(stopValveBody);

      const handwheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 16), this.steamRedPipeMat);
      handwheel.rotation.x = Math.PI / 2;
      handwheel.position.set(1.85, 2.90, iz);
      hpGroup.add(handwheel);
    }

    trainGroup.add(hpGroup);

    // -------------------------------------------------------------
    // 2. MOISTURE SEPARATOR REHEATERS (MSR) - Flanking HP & LP1
    // Detailed horizontal pressure vessels on heavy concrete/steel saddle cradles
    // -------------------------------------------------------------
    for (let mx of [-3.7, 3.7]) {
      const msrGroup = new THREE.Group();
      msrGroup.position.set(mx, 1.95, -9.0);

      // Cylindrical main pressure vessel shell
      const shellGeo = new THREE.CylinderGeometry(1.15, 1.15, 9.6, 24);
      shellGeo.rotateX(Math.PI / 2);
      const shellMesh = new THREE.Mesh(shellGeo, blue);
      msrGroup.add(shellMesh);
      this.colliders.push(shellMesh);

      // Hemispherical dished end-caps (North & South ends) + bolted manway hatch on South cap
      for (let endZ of [-4.8, 4.8]) {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 14), blue);
        dome.scale.set(1, 1, 0.55);
        dome.position.z = endZ;
        msrGroup.add(dome);

        const endFlange = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 10, 24), steel);
        endFlange.position.z = endZ;
        msrGroup.add(endFlange);
      }

      // South-facing bolted inspection manway door with davit hinge arm
      const manwayDoor = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 18), steel);
      manwayDoor.rotation.x = Math.PI / 2;
      manwayDoor.position.set(0, 0, -5.42);
      msrGroup.add(manwayDoor);

      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.20, 6), chrome);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, -5.44);
        msrGroup.add(bolt);
      }

      const davitArm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.12), yellow);
      davitArm.position.set(0.28, 0.25, -5.48);
      msrGroup.add(davitArm);

      // Circumferential weld/reinforcing bands
      for (let wz of [-3.2, -1.6, 0, 1.6, 3.2]) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.05, 8, 24), steel);
        band.position.z = wz;
        msrGroup.add(band);
      }

      // 3 Heavy Saddle Cradles with gusset webs anchoring MSR down to pedestal deck
      for (let sz of [-3.4, 0, 3.4]) {
        const saddle = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.25, 0.55), iron);
        saddle.position.set(0, -1.32, sz);
        msrGroup.add(saddle);

        const basePad = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.16, 0.72), steel);
        basePad.position.set(0, -1.87, sz);
        msrGroup.add(basePad);
      }

      // Top manway inspection hatch + compact bolted-flange Safety Relief Valve (no floating pipe stubs)
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.35, 16), steel);
      hatch.position.set(0, 1.25, -2.0);
      msrGroup.add(hatch);

      const srvCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.34, 0.16, 14), steel);
      srvCollar.position.set(0, 1.18, 2.2);
      msrGroup.add(srvCollar);

      const srvBody = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.42, 12), this.steamRedPipeMat);
      srvBody.position.set(0, 1.44, 2.2);
      msrGroup.add(srvBody);

      const srvCap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.22, 12), yellow);
      srvCap.position.set(0, 1.72, 2.2);
      msrGroup.add(srvCap);

      trainGroup.add(msrGroup);
    }

    // Flanged Crossover Steam Pipes connecting HP -> MSRs -> LP1 & LP2 (every end enters a casing nozzle)
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(-1.3, 2.5, -10.5), new THREE.Vector3(-3.7, 2.9, -11.5), 0.36);
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(1.3, 2.5, -10.5), new THREE.Vector3(3.7, 2.9, -11.5), 0.36);
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(-3.7, 2.9, -6.5), new THREE.Vector3(-1.1, 4.4, -5.5), 0.40);
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(3.7, 2.9, -6.5), new THREE.Vector3(1.1, 4.4, -5.5), 0.40);
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(-3.7, 2.8, -5.2), new THREE.Vector3(-1.1, 4.4, 1.5), 0.36);
    this._buildFlangedCrossoverPipe(trainGroup, new THREE.Vector3(3.7, 2.8, -5.2), new THREE.Vector3(1.1, 4.4, 1.5), 0.36);

    // -------------------------------------------------------------
    // 3. BEARING PEDESTALS & EXPOSED SPINNING ROTOR COUPLINGS
    // -------------------------------------------------------------
    trainGroup.add(this._createBearingPedestal(new THREE.Vector3(0, 0.85, -9.2)));
    trainGroup.add(this._createBearingPedestal(new THREE.Vector3(0, 0.85, -2.0)));
    trainGroup.add(this._createBearingPedestal(new THREE.Vector3(0, 0.85, 5.0)));
    trainGroup.add(this._createBearingPedestal(new THREE.Vector3(0, 0.85, 13.3)));

    // -------------------------------------------------------------
    // 4. LOW-PRESSURE TURBINES (LP1 at Z = -5.5, LP2 at Z = +1.5)
    // -------------------------------------------------------------
    trainGroup.add(this._createLowPressureTurbine(new THREE.Vector3(0, 1.5, -5.5)));
    trainGroup.add(this._createLowPressureTurbine(new THREE.Vector3(0, 1.5, 1.5)));

    // -------------------------------------------------------------
    // 5. MAIN 1200 MW HYDROGEN-COOLED SYNCHRONOUS GENERATOR (Z = +9.2)
    // -------------------------------------------------------------
    const genGroup = new THREE.Group();
    genGroup.position.set(0, 1.95, 9.2);

    // Stator mounting soleplates
    for (let sx of [-1.6, 1.6]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.70, 6.8), iron);
      foot.position.set(sx, -1.60, 0);
      genGroup.add(foot);
    }

    // Main ribbed stator cylinder (7.0m long, 3.7m diameter)
    const statorGeo = new THREE.CylinderGeometry(1.85, 1.85, 6.8, 28);
    statorGeo.rotateX(Math.PI / 2);
    const statorMesh = new THREE.Mesh(statorGeo, enamel);
    genGroup.add(statorMesh);
    this.colliders.push(statorMesh);

    // Heavy structural stator rings
    for (let gz of [-3.1, -1.5, 0, 1.5, 3.1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.87, 0.08, 10, 28), steel);
      ring.position.z = gz;
      genGroup.add(ring);
    }

    // Stepped end-bells on North & South faces of Generator
    for (let endZ of [-3.55, 3.55]) {
      const endBell = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.80, 0.55, 24), steel);
      endBell.rotation.x = endZ < 0 ? -Math.PI / 2 : Math.PI / 2;
      endBell.position.z = endZ;
      genGroup.add(endBell);
    }

    // Top Hydrogen Cooler Housing with louver vents
    const h2Dome = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.0, 5.4), steel);
    h2Dome.position.set(0, 1.95, 0);
    genGroup.add(h2Dome);

    for (let vz = -2.2; vz <= 2.2; vz += 0.55) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.55, 0.12), iron);
      fin.position.set(0, 2.0, vz);
      genGroup.add(fin);
    }

    // Hydrogen Caution Placard & Nameplate on West face of generator
    const genSignMat = this._createSignMaterial('1200 MW GENERATOR', 'CAUTION: HYDROGEN COOLED', '#7f1d1d', '#facc15');
    const placard = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.5), genSignMat);
    placard.rotation.y = -Math.PI / 2;
    placard.position.set(-1.90, 0.4, 0);
    genGroup.add(placard);

    // Generator Terminal Bus Box (East lower side) feeding Isolated Phase Bus (IPB) Ducts
    const termBox = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.6, 3.6), steel);
    termBox.position.set(1.8, -0.75, 0);
    genGroup.add(termBox);

    // 3 High-Voltage Isolated Phase Bus (IPB) Ducts extending cleanly from terminal box -> East Wall Bus Enclosure!
    // Generator is at X = 0, East wall inner face is X = +13.7m.
    // Bus ducts run from X = +2.1m to X = +13.7m (length = 11.6m, centered at X = +7.9m)
    for (let phase of [-1.2, 0, 1.2]) {
      const busLen = 11.6;
      const busGeo = new THREE.CylinderGeometry(0.36, 0.36, busLen, 18);
      busGeo.rotateZ(Math.PI / 2);
      const busMesh = new THREE.Mesh(busGeo, chrome);
      busMesh.position.set(7.9, -0.75, phase);
      genGroup.add(busMesh);

      // Expansion joint bellows rings along each phase duct
      for (let bx of [3.5, 6.5, 9.5, 12.5]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.05, 8, 18), steel);
        collar.rotation.y = Math.PI / 2;
        collar.position.set(bx, -0.75, phase);
        genGroup.add(collar);
      }
    }

    // Support Saddle & Steel Stanchion Frame holding IPB ducts from ground floor (world Y = 0 -> Y = 3.1m)
    for (let sx of [6.8, 10.5]) {
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.25, 3.4), steel);
      crossBeam.position.set(sx, -1.2, 0);
      genGroup.add(crossBeam);

      for (let sz of [-1.45, 1.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.75, 0.24), steel);
        leg.position.set(sx, -2.55, sz);
        genGroup.add(leg);
      }
    }

    // East Wall Bus Penetration Terminator Cabinet (at X = +13.55m, sealing the IPB ducts into the wall!)
    const wallBusBox = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.1, 4.0), steel);
    wallBusBox.position.set(13.55, -0.75, 0);
    genGroup.add(wallBusBox);

    const hvSignMat = this._createSignMaterial('24 kV BUS DUCT', 'TO GSU TRANSFORMER', '#0f172a', '#ef4444');
    const hvSign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), hvSignMat);
    hvSign.rotation.y = -Math.PI / 2;
    hvSign.position.set(13.20, 0.55, 0);
    genGroup.add(hvSign);

    trainGroup.add(genGroup);

    // -------------------------------------------------------------
    // 6. BRUSHLESS EXCITER & SHAFT TURNING GEAR (Z = +15.2)
    // -------------------------------------------------------------
    const exciterGroup = new THREE.Group();
    exciterGroup.position.set(0, 1.4, 15.2);

    const exciterBase = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 3.2), iron);
    exciterBase.position.y = -1.17;
    exciterGroup.add(exciterBase);

    const exciterMesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.9, 2.9), steel);
    exciterGroup.add(exciterMesh);
    this.colliders.push(exciterMesh);

    // Louvered cooling vents on Exciter sides
    for (let side of [-1, 1]) {
      for (let ez = -0.9; ez <= 0.9; ez += 0.45) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.28), iron);
        vent.position.set(side * 1.16, 0, ez);
        exciterGroup.add(vent);
      }
    }

    // Shaft turning (barring) gear motor & gearbox
    const turnMotor = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.0, 16), blue);
    turnMotor.rotation.z = Math.PI / 2;
    turnMotor.position.set(-1.55, -0.1, -0.5);
    exciterGroup.add(turnMotor);

    const endGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.25, 16), yellow);
    endGuard.rotation.x = Math.PI / 2;
    endGuard.position.set(0, 0.1, 1.55);
    exciterGroup.add(endGuard);

    trainGroup.add(exciterGroup);

    this.group.add(trainGroup);
  }

  _createLowPressureTurbine(position) {
    const group = new THREE.Group();
    group.position.copy(position);

    const steel = this.steelMat;
    const iron = this.castIronMat;
    const enamel = this.turbineEnamelMat;
    const yellow = this.craneYellowMat;

    // 1. Foundation soleplates
    for (let sx of [-2.4, 2.4]) {
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.45, 5.2), iron);
      sole.position.set(sx, -1.28, 0);
      group.add(sole);
    }

    // 2. Massive flared trapezoidal lower exhaust plenum hood
    const lowerHood = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.85, 4.8), enamel);
    lowerHood.position.set(0, -0.15, 0);
    group.add(lowerHood);
    this.colliders.push(lowerHood);

    // External vertical structural stiffener ribs along West & East hood sides
    for (let rz of [-1.8, -0.9, 0, 0.9, 1.8]) {
      for (let side of [-1, 1]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.16), steel);
        rib.position.set(side * 2.95, -0.15, rz);
        group.add(rib);
      }
    }

    // Heavy bolted horizontal mid-flange rim around outer hood + chrome hex bolts
    const rim = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.22, 5.2), steel);
    rim.position.set(0, 0.80, 0);
    group.add(rim);

    for (let bz = -2.2; bz <= 2.2; bz += 0.55) {
      for (let side of [-1, 1]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.32, 6), this.chromeMat);
        bolt.position.set(side * 2.98, 0.80, bz);
        group.add(bolt);
      }
    }

    // Bolted elliptical inspection doors + gland seal pipes down into pedestal deck
    for (let side of [-1, 1]) {
      const inspDoor = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.10, 16), steel);
      inspDoor.rotation.z = Math.PI / 2;
      inspDoor.position.set(side * 2.92, -0.15, 0);
      group.add(inspDoor);

      const glandPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 1.65, 10), this.steamPipeMat);
      glandPipe.position.set(side * 2.55, -0.68, -2.05);
      group.add(glandPipe);

      const glandFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.10, 12), steel);
      glandFlange.position.set(side * 2.55, -1.45, -2.05);
      group.add(glandFlange);
    }

    // 3. Upper arched rotor casing dome + stiffening ribs
    const capGeo = new THREE.CylinderGeometry(2.05, 2.05, 4.6, 24);
    capGeo.rotateX(Math.PI / 2);
    const capMesh = new THREE.Mesh(capGeo, enamel);
    capMesh.position.set(0, 1.45, 0);
    group.add(capMesh);

    for (let cz of [-1.6, 0, 1.6]) {
      const capRib = new THREE.Mesh(new THREE.TorusGeometry(2.07, 0.07, 8, 24), steel);
      capRib.position.set(0, 1.45, cz);
      group.add(capRib);
    }

    // Stepped upper steam admission chest
    const topChest = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 3.0), steel);
    topChest.position.set(0, 3.30, 0);
    group.add(topChest);

    // Vacuum rupture bursting diaphragms on top with flanged collars
    for (let rx of [-1.45, 1.45]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.28, 16), steel);
      collar.position.set(rx, 3.15, 0);
      group.add(collar);

      const diaphragm = new THREE.Mesh(new THREE.CylinderGeometry(0.60, 0.60, 0.10, 16), yellow);
      diaphragm.position.set(rx, 3.32, 0);
      group.add(diaphragm);
    }

    return group;
  }

  _createBearingPedestal(position) {
    const group = new THREE.Group();
    group.position.copy(position);

    // Heavy cast iron pedestal housing
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.25, 1.4), this.castIronMat);
    base.position.y = -0.22;
    group.add(base);
    this.colliders.push(base);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.3, 18), this.steelMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.y = 0.55;
    group.add(cap);

    // Exposed spinning rotor shaft coupling section protruding North & South
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.2, 16), this.chromeMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.y = 0.55;
    group.add(shaft);

    // Bolted coupling flange ring with protruding bolt tabs (spins smoothly in update!)
    const couplingGroup = new THREE.Group();
    couplingGroup.position.set(0, 0.55, 0.95);
    const flangeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.50, 0.16, 16), this.steelMat);
    flangeDisc.rotation.x = Math.PI / 2;
    couplingGroup.add(flangeDisc);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 3) {
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.22), this.craneYellowMat);
      lug.position.set(Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0);
      couplingGroup.add(lug);
    }
    group.add(couplingGroup);
    this.rotorShafts.push(couplingGroup);

    // Safety yellow shaft coupling guard cage
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.38, 16, 1, true, -0.5, Math.PI + 1.0), this.craneYellowMat);
    guard.rotation.x = Math.PI / 2;
    guard.position.set(0, 0.55, 0.95);
    group.add(guard);

    // Lube oil sight glass + copper oil feed line
    const sightGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.24, 10), this.glassMat);
    sightGlass.position.set(0.98, 0.25, 0);
    group.add(sightGlass);

    const oilPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8), this.brassMat);
    oilPipe.position.set(0.98, -0.35, 0.25);
    group.add(oilPipe);

    return group;
  }

  _buildFlangedCrossoverPipe(parent, p1, p2, radius) {
    const mid = new THREE.Vector3((p1.x + p2.x) / 2, Math.max(p1.y, p2.y) + 1.15, (p1.z + p2.z) / 2);
    const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
    const pipeGeo = new THREE.TubeGeometry(curve, 18, radius, 14, false);
    const pipeMesh = new THREE.Mesh(pipeGeo, this.steamPipeMat);
    parent.add(pipeMesh);

    // Add bolted flange rings at start, apex, and end of crossover pipe
    for (let t of [0.04, 0.5, 0.96]) {
      const pt = curve.getPoint(t);
      const tan = curve.getTangent(t);
      const flange = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.04, 0.055, 8, 16), this.steelMat);
      flange.position.copy(pt);
      flange.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
      parent.add(flange);
    }
  }

  // =========================================================================
  // 150-TON OVERHEAD TRAVELLING GANTRY CRANE
  // =========================================================================

  _buildOverheadGantryCrane() {
    this.craneGroup = new THREE.Group();
    this.craneGroup.name = 'Overhead150TonTravellingGantryCrane';
    this.craneGroup.position.set(0, 12.6, 2.0);

    const yellow = this.craneYellowMat;
    const steel = this.steelMat;
    const span = this.width - 1.8; // 26.2m spanning directly onto runway rails!

    // 1. Twin Heavy Box Girders with vertical web stiffeners
    const girderGeo = new THREE.BoxGeometry(span, 1.25, 0.65);

    const girder1 = new THREE.Mesh(girderGeo, yellow);
    girder1.position.set(0, 0, -1.2);
    this.craneGroup.add(girder1);

    const girder2 = new THREE.Mesh(girderGeo, yellow);
    girder2.position.set(0, 0, 1.2);
    this.craneGroup.add(girder2);

    for (let gx = -span / 2 + 2.0; gx <= span / 2 - 2.0; gx += 3.2) {
      for (let gz of [-1.2, 1.2]) {
        const stiff = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.18, 0.72), steel);
        stiff.position.set(gx, 0, gz);
        this.craneGroup.add(stiff);
      }
    }

    // End trucks with flanged crane wheels riding cleanly on rails
    for (let side of [-1, 1]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.65, 3.9), steel);
      truck.position.set(side * (span / 2 - 0.1), -0.25, 0);
      this.craneGroup.add(truck);

      for (let wz of [-1.5, 1.5]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.25, 14), this.chromeMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * (span / 2 - 0.1), -0.40, wz);
        this.craneGroup.add(wheel);
      }
    }

    // Maintenance walkway with yellow safety rail across Girder 1
    const walkway = new THREE.Mesh(new THREE.BoxGeometry(span - 2.0, 0.08, 0.9), this.grateMat);
    walkway.position.set(0, 0.65, -1.9);
    this.craneGroup.add(walkway);

    const craneRail = new THREE.Mesh(new THREE.BoxGeometry(span - 2.0, 0.05, 0.05), yellow);
    craneRail.position.set(0, 1.65, -2.3);
    this.craneGroup.add(craneRail);

    // 2. Heavy Hoist Trolley
    const trolley = new THREE.Group();
    trolley.position.set(0, 0.88, 0);

    trolley.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.45, 3.1), steel));

    for (let dz of [-0.65, 0.65]) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 2.2, 16), steel);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(0, 0.55, dz);
      trolley.add(drum);
    }

    const motorHoist = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.1, 14), this.machineryBlueMat);
    motorHoist.rotation.z = Math.PI / 2;
    motorHoist.position.set(-1.9, 0.55, 0);
    trolley.add(motorHoist);

    // Multi-fall wire ropes & heavy yellow snatch block
    for (let cx of [-0.4, 0.4]) {
      for (let cz of [-0.25, 0.25]) {
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.6, 8), this.chromeMat);
        cable.position.set(cx, -1.8, cz);
        trolley.add(cable);
      }
    }

    const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.45, 0.95), yellow);
    hookBlock.position.set(0, -3.7, 0);
    trolley.add(hookBlock);

    const hazardBand = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.35, 0.98), this.hazardMat);
    hazardBand.position.set(0, -4.1, 0);
    trolley.add(hazardBand);

    const hookTorus = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.12, 12, 24, Math.PI * 1.4), this.castIronMat);
    hookTorus.position.set(0, -4.85, 0);
    trolley.add(hookTorus);

    this.craneGroup.add(trolley);

    // 3. Suspended Glass Operator Cab
    const cabGroup = new THREE.Group();
    cabGroup.position.set(-span / 2 + 3.2, -1.7, -1.2);
    cabGroup.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 1.8), steel));
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.5, 1.7), this.glassMat);
    cabGlass.position.y = -0.2;
    cabGroup.add(cabGlass);
    this.craneGroup.add(cabGroup);

    // 4. Readable 150 TON Capacity Sign on South Girder face
    const craneSignMat = this._createSignMaterial('150 TON CRANE', 'SECTOR 03 // UNIT 01', '#eab308', '#0f172a');
    const signFaceS = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.95), craneSignMat);
    signFaceS.rotation.y = Math.PI;
    signFaceS.position.set(0, 0, -1.56);
    this.craneGroup.add(signFaceS);

    const signFaceN = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.95), craneSignMat);
    signFaceN.position.set(0, 0, 1.56);
    this.craneGroup.add(signFaceN);

    this.group.add(this.craneGroup);
  }

  // =========================================================================
  // ELEVATED CATWALKS & INSPECTION MEZZANINES
  // =========================================================================

  _buildCatwalksAndMezzanines() {
    const W = this.width;
    const L = this.length;
    const catY = 5.5;

    // West Wall Perimeter Catwalk
    const catWest = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, L - 6.0), this.grateMat);
    catWest.position.set(-W / 2 + 1.25, catY, 0);
    this.group.add(catWest);
    this.colliders.push(catWest);

    const railGeo = new THREE.BoxGeometry(0.06, 0.06, L - 6.0);
    const railTop = new THREE.Mesh(railGeo, this.craneYellowMat);
    railTop.position.set(-W / 2 + 2.15, catY + 1.05, 0);
    this.group.add(railTop);

    const railMid = new THREE.Mesh(railGeo, this.craneYellowMat);
    railMid.position.set(-W / 2 + 2.15, catY + 0.55, 0);
    this.group.add(railMid);

    const westCatwalkBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.25, L - 6.0), this.craneYellowMat);
    westCatwalkBarrier.position.set(-W / 2 + 2.15, catY + 0.58, 0);
    westCatwalkBarrier.visible = false;
    westCatwalkBarrier.userData.isRailingBarrier = true;
    this.group.add(westCatwalkBarrier);
    this.colliders.push(westCatwalkBarrier);

    for (let z = -L / 2 + 4.0; z <= L / 2 - 4.0; z += 4.0) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 8), this.craneYellowMat);
      post.position.set(-W / 2 + 2.15, catY + 0.55, z);
      this.group.add(post);

      const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.16), this.steelMat);
      bracket.position.set(-W / 2 + 1.05, catY - 0.12, z);
      this.group.add(bracket);

      // Diagonal knee brace connecting bracket back to wall
      const brace = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.10, 0.10), this.steelMat);
      brace.position.set(-W / 2 + 0.75, catY - 0.55, z);
      brace.rotation.z = 0.65;
      this.group.add(brace);
    }

    // Cross-over Inspection Bridge Catwalk at North end (Z = +19.5m, connecting to West catwalk & East ladder)
    const bridgeMesh = new THREE.Mesh(new THREE.BoxGeometry(W - 3.6, 0.12, 1.6), this.grateMat);
    bridgeMesh.position.set(0, catY, 19.5);
    this.group.add(bridgeMesh);
    this.colliders.push(bridgeMesh);

    const bridgeRailN = new THREE.Mesh(new THREE.BoxGeometry(W - 3.6, 0.06, 0.06), this.craneYellowMat);
    bridgeRailN.position.set(0, catY + 1.05, 20.25);
    this.group.add(bridgeRailN);

    const bridgeRailS = new THREE.Mesh(new THREE.BoxGeometry(W - 3.6, 0.06, 0.06), this.craneYellowMat);
    bridgeRailS.position.set(0, catY + 1.05, 18.75);
    this.group.add(bridgeRailS);

    for (const bz of [20.25, 18.75]) {
      const bridgeBarrier = new THREE.Mesh(new THREE.BoxGeometry(W - 3.6, 1.25, 0.18), this.craneYellowMat);
      bridgeBarrier.position.set(0, catY + 0.58, bz);
      bridgeBarrier.visible = false;
      bridgeBarrier.userData.isRailingBarrier = true;
      this.group.add(bridgeBarrier);
      this.colliders.push(bridgeBarrier);
    }
  }

  // =========================================================================
  // AUXILIARY MACHINERY (CONNECTED & DETAILED)
  // =========================================================================

  _buildAuxiliaryMachinery() {
    const W = this.width;
    const steel = this.steelMat;
    const iron = this.castIronMat;
    const blue = this.machineryBlueMat;
    const yellow = this.craneYellowMat;
    const chrome = this.chromeMat;

    // 1. BOILER FEEDWATER PUMP SKIDS (West Ground Aisle at Z = +8.0m and Z = +16.0m)
    // Connected directly into the West Feedwater Suction & Discharge Headers (at X = -11.8m)!
    for (let pz of [8.0, 16.0]) {
      const pumpGroup = new THREE.Group();
      pumpGroup.position.set(-W / 2 + 4.4, 0, pz); // World X = 690.4, local X = -9.6

      // Heavy steel skid base with yellow hazard border
      const skidBase = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.40, 5.4), iron);
      skidBase.position.y = 0.20;
      pumpGroup.add(skidBase);
      this.colliders.push(skidBase);

      const skidTrim = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.08, 5.44), this.hazardMat);
      skidTrim.position.y = 0.06;
      pumpGroup.add(skidTrim);

      // Drive Motor with ribbed cooling fins & top electrical terminal box
      const motorGeo = new THREE.CylinderGeometry(0.82, 0.82, 2.1, 20);
      motorGeo.rotateX(Math.PI / 2);
      const motor = new THREE.Mesh(motorGeo, blue);
      motor.position.set(0, 1.25, -1.25);
      pumpGroup.add(motor);
      this.colliders.push(motor);

      for (let fz = -2.0; fz <= -0.5; fz += 0.3) {
        const fin = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.035, 6, 20), steel);
        fin.position.set(0, 1.25, fz);
        pumpGroup.add(fin);
      }

      const termBox = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.45, 0.55), steel);
      termBox.position.set(0.75, 1.85, -1.25);
      pumpGroup.add(termBox);

      // Shaft coupling guard between motor & pump
      const coupling = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.65, 14), yellow);
      coupling.rotation.x = Math.PI / 2;
      coupling.position.set(0, 1.25, 0.1);
      pumpGroup.add(coupling);

      // Multi-stage high-pressure barrel pump casing with flanged stage rings
      const pumpCasing = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.8, 20), steel);
      pumpCasing.rotation.x = Math.PI / 2;
      pumpCasing.position.set(0, 1.25, 1.3);
      pumpGroup.add(pumpCasing);

      // Discharge riser going up to Y = 3.8m, then elbowing WEST (-X = -2.2m -> local hall X = -11.8m) straight into the Discharge Header!
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.1, 14), this.waterPipeMat);
      riser.position.set(0, 2.75, 1.3);
      pumpGroup.add(riser);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), this.waterPipeMat);
      elbow.position.set(0, 3.80, 1.3);
      pumpGroup.add(elbow);

      // Horizontal discharge branch connecting directly into West Discharge Header at local X = -2.2m
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.2, 14), this.waterPipeMat);
      branch.rotation.z = Math.PI / 2;
      branch.position.set(-1.1, 3.80, 1.3);
      pumpGroup.add(branch);

      // Flanged isolation gate valve with red handwheel on discharge branch
      const valveFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 14), steel);
      valveFlange.rotation.z = Math.PI / 2;
      valveFlange.position.set(-1.0, 3.80, 1.3);
      pumpGroup.add(valveFlange);

      const handwheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 16), this.steamRedPipeMat);
      handwheel.position.set(-1.0, 4.30, 1.3);
      pumpGroup.add(handwheel);

      // Suction branch connecting pump side straight into West Suction Header at local X = -2.2m, Y = 1.0m
      const suctionBranch = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 2.2, 14), this.waterPipeMat);
      suctionBranch.rotation.z = Math.PI / 2;
      suctionBranch.position.set(-1.1, 1.15, 0.7);
      pumpGroup.add(suctionBranch);

      // Local pressure gauge stand
      const gaugeStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 8), steel);
      gaugeStand.position.set(0.95, 0.8, 1.3);
      pumpGroup.add(gaugeStand);

      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16), this.gaugeDialMat);
      dial.rotation.z = Math.PI / 2;
      dial.position.set(0.95, 1.45, 1.3);
      pumpGroup.add(dial);

      this.group.add(pumpGroup);
    }

    // 2. LUBE OIL CONDITIONING & RESERVOIR SKID (East Ground Aisle at Z = -5.0m)
    // Connected directly to East Cooling Water Header (X = +12.4m, Y = 3.5m) & Pedestal Lube Trench!
    const lubeGroup = new THREE.Group();
    lubeGroup.position.set(W / 2 - 4.0, 0, -5.0); // X = +10.0m

    // Oil spill containment curb around skid
    const curb = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.20, 5.4), this.hazardMat);
    curb.position.y = 0.10;
    lubeGroup.add(curb);

    const tankMesh = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.1, 4.8), steel);
    tankMesh.position.y = 1.15;
    lubeGroup.add(tankMesh);
    this.colliders.push(tankMesh);

    // Bolted inspection hatches & sight level tube on West tank face
    for (let hz of [-1.2, 1.2]) {
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 14), iron);
      hatch.rotation.z = Math.PI / 2;
      hatch.position.set(-1.58, 1.15, hz);
      lubeGroup.add(hatch);
    }

    const oilSignMat = this._createSignMaterial('TURBINE LUBE OIL', 'ISO VG 32 RESERVOIR', '#1e293b', '#facc15');
    const oilSign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), oilSignMat);
    oilSign.rotation.y = -Math.PI / 2;
    oilSign.position.set(-1.57, 1.80, 0);
    lubeGroup.add(oilSign);

    // Twin shell-and-tube lube oil coolers atop tank with cooling water branches into East Header (local X = +2.4 -> world +12.4)
    for (let ox of [-0.75, 0.75]) {
      const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 4.0, 18), blue);
      cooler.rotation.x = Math.PI / 2;
      cooler.position.set(ox, 2.70, 0);
      lubeGroup.add(cooler);

      for (let cz of [-1.8, 1.8]) {
        const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.18, 18), steel);
        endCap.rotation.x = Math.PI / 2;
        endCap.position.set(ox, 2.70, cz);
        lubeGroup.add(endCap);
      }
    }

    // Cooling water riser + horizontal branch connecting Cooler straight into East Cooling Header (local X = +2.4, Y = 3.5)!
    const coolerRiser = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.9, 12), this.waterPipeMat);
    coolerRiser.position.set(0.75, 3.15, 1.2);
    lubeGroup.add(coolerRiser);

    const coolerBranch = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.75, 12), this.waterPipeMat);
    coolerBranch.rotation.z = Math.PI / 2;
    coolerBranch.position.set(1.62, 3.50, 1.2);
    lubeGroup.add(coolerBranch);

    // Underground/floor-trench lube oil supply pipe running West into Pedestal (X = +6.3) with steel wall penetration flange
    const oilSupply = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.2, 12), yellow);
    oilSupply.rotation.z = Math.PI / 2;
    oilSupply.position.set(-2.65, 0.45, 0);
    lubeGroup.add(oilSupply);

    const oilWallFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.14, 14), steel);
    oilWallFlange.rotation.z = Math.PI / 2;
    oilWallFlange.position.set(-3.65, 0.45, 0);
    lubeGroup.add(oilWallFlange);

    // Vapor extractor blower
    const fanCasing = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.50, 14), yellow);
    fanCasing.position.set(-0.4, 2.45, -1.9);
    lubeGroup.add(fanCasing);

    this.group.add(lubeGroup);

    // 2.5. CONDENSATE POLISHER & DEMINERALIZER SKID (East North Ground Aisle at Z = +15.0m)
    // Connected directly into the East Cooling & Condensate Return Header (X = +12.4m, Y = 3.50m)
    const polisherGroup = new THREE.Group();
    polisherGroup.position.set(W / 2 - 4.0, 0, 15.0); // X = +10.0m

    const polSkid = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 6.2), iron);
    polSkid.position.y = 0.14;
    polisherGroup.add(polSkid);
    this.colliders.push(polSkid);

    for (let pz of [-1.8, 0, 1.8]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.75, 20), blue);
      tank.position.set(0, 1.65, pz);
      polisherGroup.add(tank);
      this.colliders.push(tank);

      const topDome = new THREE.Mesh(new THREE.SphereGeometry(0.75, 18, 12), blue);
      topDome.scale.set(1, 0.45, 1);
      topDome.position.set(0, 3.02, pz);
      polisherGroup.add(topDome);

      // Vertical pipe riser from top dome connecting into overhead skid header at Y = 3.50m
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.45, 12), this.waterPipeMat);
      riser.position.set(0, 3.35, pz);
      polisherGroup.add(riser);
    }

    // Skid collector manifold joining all 3 polisher vessels -> East Condensate Header (local X = +2.4 -> hall +12.4)
    const polHeader = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.2, 12), this.waterPipeMat);
    polHeader.rotation.x = Math.PI / 2;
    polHeader.position.set(0, 3.50, 0);
    polisherGroup.add(polHeader);

    const polBranch = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 2.45, 12), this.waterPipeMat);
    polBranch.rotation.z = Math.PI / 2;
    polBranch.position.set(1.22, 3.50, 0);
    polisherGroup.add(polBranch);

    const polSignMat = this._createSignMaterial('CONDENSATE POLISHER', 'RESIN VESSELS 1A-1C', '#0f172a', '#38bdf8');
    const polSign = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.48), polSignMat);
    polSign.rotation.y = -Math.PI / 2;
    polSign.position.set(-0.78, 1.80, 0);
    polisherGroup.add(polSign);

    this.group.add(polisherGroup);

    // 3. HIGH-VOLTAGE MOTOR CONTROL CENTER (MCC) SWITCHGEAR BAY (South-East wall at Z = -22.8m)
    const mccGroup = new THREE.Group();
    mccGroup.position.set(4.5, 0, -22.8);

    const numCabinets = 6;
    for (let c = 0; c < numCabinets; c++) {
      const cx = c * 1.32;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.45, 0.85), steel);
      cab.position.set(cx, 1.225, 0);
      mccGroup.add(cab);
      this.colliders.push(cab);

      const panelFace = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 2.35), this.mccFaceMat);
      panelFace.position.set(cx, 1.225, 0.435);
      mccGroup.add(panelFace);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.10), this.steamRedPipeMat);
      handle.position.set(cx + 0.35, 1.45, 0.46);
      mccGroup.add(handle);

      const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.04), this.greenExitMat);
      statusLed.position.set(cx + 0.35, 1.95, 0.45);
      mccGroup.add(statusLed);

      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), chrome);
      riser.position.set(cx, 3.05, 0);
      mccGroup.add(riser);
    }

    const busway = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.28, 0.55), steel);
    busway.position.set(3.3, 3.65, 0);
    mccGroup.add(busway);

    const mccSignMat = this._createSignMaterial('4.16 kV / 480V MCC BAY', 'AUXILIARY POWER SWITCHGEAR', '#0f172a', '#facc15');
    const mccSign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.55), mccSignMat);
    mccSign.position.set(3.3, 2.85, 0.45);
    mccGroup.add(mccSign);

    this.group.add(mccGroup);
  }

  /**
   * Builds the Flooded Floor Zone + Severed Sparking High-Voltage Live-Wire Trap
   * on the open East lower generator aisle (local X: +6.9..+12.3, Z: +2.0..+8.4).
   */
  _buildFloodedLiveWireTrap() {
    const trapGroup = new THREE.Group();
    trapGroup.name = 'TurbineFloodedLiveWireTrap';

    // 1. Hazard perimeter tape & containment puddle surface
    const poolCenterX = 9.6;
    const poolCenterZ = 5.2;
    const poolW = 5.4;
    const poolL = 6.4;

    const borderNorth = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.16, 0.025, 0.16), this.hazardMat);
    borderNorth.position.set(poolCenterX, 0.013, poolCenterZ - poolL / 2);
    trapGroup.add(borderNorth);

    const borderSouth = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.16, 0.025, 0.16), this.hazardMat);
    borderSouth.position.set(poolCenterX, 0.013, poolCenterZ + poolL / 2);
    trapGroup.add(borderSouth);

    const borderWest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, poolL), this.hazardMat);
    borderWest.position.set(poolCenterX - poolW / 2, 0.013, poolCenterZ);
    trapGroup.add(borderWest);

    const borderEast = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, poolL), this.hazardMat);
    borderEast.position.set(poolCenterX + poolW / 2, 0.013, poolCenterZ);
    trapGroup.add(borderEast);

    this.floodWaterMat = new THREE.MeshStandardMaterial({
      color: 0x0f2936,
      emissive: 0x083344,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.72,
      transparent: true,
      opacity: 0.84,
    });
    const waterGeo = new THREE.PlaneGeometry(poolW - 0.16, poolL - 0.16);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, this.floodWaterMat);
    waterMesh.position.set(poolCenterX, 0.024, poolCenterZ);
    trapGroup.add(waterMesh);

    // 2. Damaged 4.16 kV Junction Box anchored to East concrete wall (X = +13.75, Z = +5.2)
    const jBoxGroup = new THREE.Group();
    jBoxGroup.position.set(this.width / 2 - 0.25, 1.65, poolCenterZ);

    const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.72), this.castIronMat);
    jBoxGroup.add(boxBody);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.84, 0.64), this.steelMat);
    doorPanel.position.set(-0.24, 0, 0.38);
    doorPanel.rotation.y = 0.85; // Blown partially open
    jBoxGroup.add(doorPanel);

    const warnSignMat = this._createSignMaterial('4.16 kV LIVE CABLE', 'HAZARD // FLOODED FLOOR', '#7f1d1d', '#facc15');
    const warnSign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.28), warnSignMat);
    warnSign.rotation.y = -Math.PI / 2;
    warnSign.position.set(-0.18, 0.74, 0);
    jBoxGroup.add(warnSign);

    trapGroup.add(jBoxGroup);

    // 3. Severed armored power cable snaking from wall junction box into puddle floor (local X = 9.1, Z = 5.45)
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(13.68, 1.32, 5.20),
      new THREE.Vector3(13.05, 0.28, 5.12),
      new THREE.Vector3(11.75, 0.045, 5.24),
      new THREE.Vector3(10.25, 0.038, 5.36),
      new THREE.Vector3(9.10, 0.040, 5.45),
    ]);
    const cableGeo = new THREE.TubeGeometry(cableCurve, 28, 0.06, 10, false);
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65, metalness: 0.35 });
    const cableMesh = new THREE.Mesh(cableGeo, cableMat);
    trapGroup.add(cableMesh);

    // Frayed copper strands protruding from severed end into water
    for (let s = 0; s < 4; s++) {
      const strand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.22, 6), this.brassMat);
      strand.position.set(8.98 - s * 0.02, 0.048 + (s % 2) * 0.022, 5.44 + (s - 1.5) * 0.035);
      strand.rotation.z = Math.PI / 2 + (s - 1.5) * 0.16;
      strand.rotation.y = (s - 1.5) * 0.2;
      trapGroup.add(strand);
    }

    // 4. Electric Spark Core, Arcs & Flashing Cyan PointLight
    this.liveWireSparkCoreMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      toneMapped: false,
    });
    const sparkCore = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 10), this.liveWireSparkCoreMat);
    sparkCore.position.set(9.02, 0.065, 5.45);
    trapGroup.add(sparkCore);

    const arcMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    this.liveWireSparkArcs = [];
    for (let a = 0; a < 3; a++) {
      const arc = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.032, 0.032), arcMat.clone());
      arc.position.set(9.00, 0.11, 5.45);
      arc.rotation.y = a * 1.05;
      arc.rotation.z = (a - 1) * 0.30;
      trapGroup.add(arc);
      this.liveWireSparkArcs.push(arc);
    }

    this.liveWireSparkLight = new THREE.PointLight(0x38bdf8, 2.5, 8.5);
    this.liveWireSparkLight.castShadow = false;
    this.liveWireSparkLight.position.set(9.05, 0.35, 5.45);
    trapGroup.add(this.liveWireSparkLight);

    // 5. Overhead condensate pipe drip streaks feeding the flooded puddle (matching Room 2 atmosphere)
    const dripMat = new THREE.MeshBasicMaterial({ color: 0x99d5de, transparent: true, opacity: 0.72 });
    const dripGeo = new THREE.CylinderGeometry(0.014, 0.024, 0.18, 6);
    const dripSpots = [
      { x: 8.6, z: 3.4, topY: 3.48, botY: 0.03, speed: 5.0, phase: 0.12 },
      { x: 10.4, z: 5.1, topY: 3.48, botY: 0.03, speed: 5.6, phase: 0.48 },
      { x: 11.4, z: 7.0, topY: 3.48, botY: 0.03, speed: 4.8, phase: 0.79 },
    ];
    dripSpots.forEach((d) => {
      const dripMesh = new THREE.Mesh(dripGeo, dripMat);
      dripMesh.position.set(d.x, d.topY, d.z);
      trapGroup.add(dripMesh);
      this.dripParticles.push({ ...d, mesh: dripMesh });
    });

    this.group.add(trapGroup);
  }

  /**
   * Spawns a transient expanding water ripple ring when player splashes through the Turbine flooded aisle.
   * @param {number} worldX
   * @param {number} worldZ
   */
  spawnFootstepRipple(worldX, worldZ) {
    if (!this.group.visible) return;
    const lx = worldX - this.origin.x;
    const lz = worldZ - this.origin.z;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.19, 18), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(lx, 0.032, lz);
    this.group.add(ring);
    this.ripples.push({ mesh: ring, mat: ringMat, age: 0, maxAge: 0.65 });
  }

  // =========================================================================
  // 100% PHYSICALLY CONNECTED PIPING NETWORK (ZERO FLOATING PIPES)
  // =========================================================================

  _buildSteamAndPipingNetwork() {
    const W = this.width;
    const L = this.length;
    const steamMat = this.steamPipeMat;
    const blueMat = this.waterPipeMat;
    const steel = this.steelMat;

    // -----------------------------------------------------------------
    // 1. EAST-SIDE INSULATED MAIN STEAM SUPPLY HEADERS (2x Ø0.60m)
    //    Enter through North Wall penetration sleeves (Z = +24.0),
    //    travel cleanly South along East steel pipe-rack brackets attached
    //    to the H-columns (X = +11.0, +12.2, Y = 6.2m), then at Z = -11.0
    //    turn West via flanged elbows straight into the HP Turbine Steam Chest!
    // -----------------------------------------------------------------
    const steamRunZ_start = L / 2;   // +24.0 (North wall)
    const steamRunZ_end = -11.0;     // Aligned directly with HP Turbine at Z_train = -12.0 + 1.0 = -11.0!
    const steamRunLen = steamRunZ_start - steamRunZ_end; // 35.0m
    const steamRunCenterZ = (steamRunZ_start + steamRunZ_end) / 2; // +6.5m

    // Steel Pipe-Rack Cantilever Supports attached to East H-Columns (Z = -6, 0, +6, +12, +18)
    for (let z of [-6.0, 0.0, 6.0, 12.0, 18.0]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.20, 0.22), steel);
      arm.position.set(W / 2 - 1.9, 5.50, z);
      this.group.add(arm);

      const brace = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.14), steel);
      brace.position.set(W / 2 - 1.1, 4.95, z);
      brace.rotation.z = -0.60;
      this.group.add(brace);
    }

    const steamLines = [
      { rackX: 11.2, y: 6.20, inletZ: -11.4, targetX: 1.45 },
      { rackX: 12.4, y: 6.20, inletZ: -10.6, targetX: 1.45 },
    ];

    for (const line of steamLines) {
      const r = 0.42;

      // North wall bolted steel penetration sleeve
      const wallCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.45, 18), steel);
      wallCollar.rotation.x = Math.PI / 2;
      wallCollar.position.set(line.rackX, line.y, L / 2 - 0.25);
      this.group.add(wallCollar);

      // Longitudinal main steam header along East rack
      const runLen = L / 2 - line.inletZ;
      const runPipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, runLen, 18), steamMat);
      runPipe.rotation.x = Math.PI / 2;
      runPipe.position.set(line.rackX, line.y, (L / 2 + line.inletZ) / 2);
      this.group.add(runPipe);

      // Flanged 90° elbow turning West toward HP Turbine
      const elbow1 = new THREE.Mesh(new THREE.SphereGeometry(r + 0.05, 14, 14), steamMat);
      elbow1.position.set(line.rackX, line.y, line.inletZ);
      this.group.add(elbow1);

      // Cross-hall overhead horizontal run (Y = 6.2m -> well above ground, clear below crane girders at Y=12m)
      // Drops down to Y = 3.95m (HP Turbine inlet height = pedestal 1.8 + hp 1.65 + collar 0.50? Let's check:
      // HP group at Y = 1.8 + 1.65 = 3.45m; hpInletCollar at local Y = +2.15 -> World Y = 3.45 + 2.15 = 5.60m!)
      // Look how clean that is: drop from Y = 6.20 down to Y = 5.60m and enter horizontally at X = +1.45m!
      const dropX = 7.0; // Drop cleanly outside East edge of pedestal (X = +6.3)
      const crossLen = line.rackX - dropX;
      const crossPipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, crossLen, 18), steamMat);
      crossPipe.rotation.z = Math.PI / 2;
      crossPipe.position.set((line.rackX + dropX) / 2, line.y, line.inletZ);
      this.group.add(crossPipe);

      // Flange rings along cross-hall pipe
      for (let fx of [line.rackX - 0.6, dropX + 0.6]) {
        const fl = new THREE.Mesh(new THREE.TorusGeometry(r + 0.04, 0.05, 8, 16), steel);
        fl.rotation.y = Math.PI / 2;
        fl.position.set(fx, line.y, line.inletZ);
        this.group.add(fl);
      }

      // Vertical steel hanger rod from roof truss down to cross-pipe at X = 8.5m
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 9.2, 8), steel);
      hanger.position.set(8.5, 10.8, line.inletZ);
      this.group.add(hanger);

      // Drop elbow at X = 5.8, Y = 6.20 -> down to Y = 5.60 -> horizontal stub directly into HP Steam Chest (X = 1.45)
      const elbow2 = new THREE.Mesh(new THREE.SphereGeometry(r + 0.05, 14, 14), steamMat);
      elbow2.position.set(dropX, line.y, line.inletZ);
      this.group.add(elbow2);

      const shortDrop = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.65, 16), steamMat);
      shortDrop.position.set(dropX, (line.y + 5.60) / 2, line.inletZ);
      this.group.add(shortDrop);

      const elbow3 = new THREE.Mesh(new THREE.SphereGeometry(r + 0.05, 14, 14), steamMat);
      elbow3.position.set(dropX, 5.60, line.inletZ);
      this.group.add(elbow3);

      const finalSpan = dropX - line.targetX;
      const finalLeg = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r * 0.88, finalSpan, 16), steamMat);
      finalLeg.rotation.z = Math.PI / 2;
      finalLeg.position.set((dropX + line.targetX) / 2, 5.60, line.inletZ);
      this.group.add(finalLeg);

      // Bolted flange coupling right at HP Turbine Steam Chest entry
      const chestFlange = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06, 8, 16), steel);
      chestFlange.rotation.y = Math.PI / 2;
      chestFlange.position.set(line.targetX + 0.2, 5.60, line.inletZ);
      this.group.add(chestFlange);
    }

    // -----------------------------------------------------------------
    // 2. WEST-SIDE FEEDWATER DISCHARGE & SUCTION HEADERS (ISO-Blue)
    //    Run full length from North Wall flange to South Wall flange (Z = -24 to +24)
    //    at X = -11.8m, Y = 3.80m (discharge) & Y = 1.15m (suction),
    //    receiving both Boiler Feedwater Pumps cleanly with zero disconnected ends!
    // -----------------------------------------------------------------
    for (let hy of [1.15, 3.80]) {
      const headerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, L, 16), blueMat);
      headerPipe.rotation.x = Math.PI / 2;
      headerPipe.position.set(-11.8, hy, 0);
      this.group.add(headerPipe);

      // Wall penetration collars at North & South walls
      for (let wz of [-L / 2 + 0.25, L / 2 - 0.25]) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.40, 16), steel);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(-11.8, hy, wz);
        this.group.add(collar);
      }

      // Steel wall support brackets at every H-column
      for (let bz = -18.0; bz <= 18.0; bz += 6.0) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.18), steel);
        bracket.position.set(-W / 2 + 1.3, hy - 0.38, bz);
        this.group.add(bracket);
      }
    }

    // -----------------------------------------------------------------
    // 3. EAST-SIDE COOLING & CONDENSATE RETURN HEADER (ISO-Blue)
    //    Runs full length from North Wall flange to South Wall flange (Z = -24 to +24)
    //    at X = +12.4m, Y = 3.50m, receiving the Lube Oil Cooler branches cleanly!
    // -----------------------------------------------------------------
    const condensatePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, L, 16), blueMat);
    condensatePipe.rotation.x = Math.PI / 2;
    condensatePipe.position.set(W / 2 - 1.6, 3.50, 0);
    this.group.add(condensatePipe);

    for (let wz of [-L / 2 + 0.25, L / 2 - 0.25]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.40, 16), steel);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(W / 2 - 1.6, 3.50, wz);
      this.group.add(collar);
    }

    for (let bz = -18.0; bz <= 18.0; bz += 6.0) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.18), steel);
      bracket.position.set(W / 2 - 1.0, 3.10, bz);
      this.group.add(bracket);
    }
  }

  // =========================================================================
  // OVERHEAD CABLE TRAYS
  // =========================================================================

  _buildCableTrays() {
    const W = this.width;
    const L = this.length;
    const steel = this.steelMat;

    // West-wall instrumentation & power ladder cable tray at Y = 4.2m
    const trayW = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, L - 2.0), steel);
    trayW.position.set(-W / 2 + 0.9, 4.2, 0);
    this.group.add(trayW);

    // Dark bundled power cables sitting cleanly inside the tray
    const cablesW = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, L - 2.0), this.castIronMat);
    cablesW.position.set(-W / 2 + 0.9, 4.28, 0);
    this.group.add(cablesW);

    // East-wall power cable tray at Y = 4.3m
    const trayE = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, L - 2.0), steel);
    trayE.position.set(W / 2 - 0.9, 4.3, 0);
    this.group.add(trayE);

    const cablesE = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, L - 2.0), this.castIronMat);
    cablesE.position.set(W / 2 - 0.9, 4.38, 0);
    this.group.add(cablesE);
  }

  // =========================================================================
  // TURBINE CONTROL CENTER (TCC) OPERATOR BAY
  // =========================================================================

  _buildControlStationAndInstrumentation() {
    const tccGroup = new THREE.Group();
    tccGroup.name = 'TurbineControlConsoleStation';
    // Positioned cleanly in South-West aisle & angled toward the entrance & center aisle so monitors,
    // annunciator alarms, and console face the player instead of showing a solid back wall!
    tccGroup.position.set(-10.2, 0, -19.2);
    tccGroup.rotation.y = Math.PI * 0.60;

    const steel = this.steelMat;
    const iron = this.castIronMat;

    // 1. Raised anti-static operator bay platform pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.14, 3.6), this.deckMat);
    pad.position.y = 0.07;
    tccGroup.add(pad);
    this.colliders.push(pad);

    // Yellow safety border around platform
    const padTrim = new THREE.Mesh(new THREE.BoxGeometry(4.66, 0.06, 3.66), this.hazardMat);
    padTrim.position.y = 0.03;
    tccGroup.add(padTrim);

    // 2. Overhead canopy / steel frame framing the TCC Bay
    for (let px of [-2.1, 2.1]) {
      for (let pz of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.14), steel);
        post.position.set(px, 1.65, pz);
        tccGroup.add(post);
      }
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.20, 3.5), steel);
    canopy.position.set(0, 3.25, 0);
    tccGroup.add(canopy);

    const tccSignMat = this._createSignMaterial('TURBINE CONTROL BAY', 'LOCAL SUPERVISORY STATION', '#0f172a', '#38bdf8');
    const tccSign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.45), tccSignMat);
    tccSign.position.set(0, 3.25, 1.78);
    tccGroup.add(tccSign);

    const tccLight = new THREE.PointLight(0xe0f2fe, 1.6, 9.0);
    tccLight.position.set(0, 2.9, 0.4);
    tccGroup.add(tccLight);

    // Vertical power/telemetry conduits connecting TCC canopy into West overhead cable tray (Y = 4.2m)
    for (let cx of [-1.2, 1.2]) {
      const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 8), this.chromeMat);
      conduit.position.set(cx, 3.78, -1.3);
      tccGroup.add(conduit);
    }

    // 3. Main Supervisory Control Desk Console
    const deskMesh = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.95, 1.10), steel);
    deskMesh.position.set(0, 0.62, 0.25);
    tccGroup.add(deskMesh);
    this.colliders.push(deskMesh);

    const slopedMesh = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.25, 0.72), iron);
    slopedMesh.position.set(0, 1.16, 0.35);
    slopedMesh.rotation.x = -0.32;
    tccGroup.add(slopedMesh);

    for (let bx = -1.4; bx <= 1.4; bx += 0.35) {
      const btn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.05, 8),
        bx < 0 ? this.greenExitMat : this.amberBeaconMat
      );
      btn.position.set(bx, 1.29, 0.42);
      tccGroup.add(btn);
    }

    // 4. SCADA CRT Telemetry Monitors (alternating Cycle Diagram & Vibration Trends)
    let idx = 0;
    for (let c = -1.26; c <= 1.26; c += 0.84) {
      const monBox = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.56, 0.46), steel);
      monBox.position.set(c, 1.62, 0.05);
      tccGroup.add(monBox);

      const scrMat = idx % 2 === 0 ? this.crtCycleMat : this.crtTrendMat;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.46), scrMat);
      screen.position.set(c, 1.62, 0.29);
      tccGroup.add(screen);
      idx++;
    }

    // 5. Overhead Alarm Annunciator Tile Matrix
    const annun = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.75, 0.22), steel);
    annun.position.set(0, 2.48, 0.10);
    tccGroup.add(annun);

    for (let ax = -1.3; ax <= 1.3; ax += 0.43) {
      for (let ay = 2.30; ay <= 2.66; ay += 0.34) {
        const isAlarm = (Math.abs(ax) > 0.75 && ay > 2.5);
        const tileMat = isAlarm ? this.amberBeaconMat : this.greenExitMat;
        const tile = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.24), tileMat);
        tile.position.set(ax, ay, 0.22);
        tccGroup.add(tile);
      }
    }

    // 6. Operator Industrial Swivel Chair
    const chairGroup = new THREE.Group();
    chairGroup.position.set(0.3, 0.14, 1.25);
    const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.28, 0.45, 10), steel);
    chairStem.position.y = 0.225;
    chairGroup.add(chairStem);
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.10, 0.55), iron);
    chairSeat.position.y = 0.48;
    chairGroup.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.55, 0.10), iron);
    chairBack.position.set(0, 0.78, 0.24);
    chairGroup.add(chairBack);
    tccGroup.add(chairGroup);

    // 7. Emergency Manual Turbine Trip Pedestal (guarded red mushroom button)
    const tripPed = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.05, 12), this.craneYellowMat);
    tripPed.position.set(1.9, 0.60, 0.75);
    tccGroup.add(tripPed);
    this.colliders.push(tripPed);

    const tripBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.10, 16), this.steamRedPipeMat);
    tripBtn.position.set(1.9, 1.18, 0.75);
    tccGroup.add(tripBtn);

    this.group.add(tccGroup);
  }

  // =========================================================================
  // INTERIOR EXIT AIRLOCK VESTIBULE
  // =========================================================================

  _buildInteriorExitVestibule() {
    const vestGroup = new THREE.Group();
    vestGroup.name = 'TurbineInteriorExitVestibule';
    vestGroup.position.set(0, 0, -this.length / 2);

    const steel = this.steelMat;
    const wainscot = this.concreteWallMat;

    const vestDepth = 4.0;
    const vestWidth = 3.6;
    const vestHeight = 3.8;

    const vestFloor = new THREE.Mesh(new THREE.BoxGeometry(vestWidth, 0.4, vestDepth + 0.4), this.floorMat);
    vestFloor.position.set(0, -0.2, -vestDepth / 2);
    vestFloor.receiveShadow = true;
    vestGroup.add(vestFloor);
    this.colliders.push(vestFloor);

    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.4, vestHeight, vestDepth), wainscot);
    wallL.position.set(-vestWidth / 2, vestHeight / 2, -vestDepth / 2);
    vestGroup.add(wallL);
    this.colliders.push(wallL);

    const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.4, vestHeight, vestDepth), wainscot);
    wallR.position.set(vestWidth / 2, vestHeight / 2, -vestDepth / 2);
    vestGroup.add(wallR);
    this.colliders.push(wallR);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(vestWidth, 0.4, vestDepth), wainscot);
    ceil.position.set(0, vestHeight, -vestDepth / 2);
    vestGroup.add(ceil);

    const endWallL = new THREE.Mesh(new THREE.BoxGeometry((vestWidth - 1.8) / 2, vestHeight, 0.4), wainscot);
    endWallL.position.set(-(vestWidth + 1.8) / 4, vestHeight / 2, -vestDepth);
    vestGroup.add(endWallL);
    this.colliders.push(endWallL);

    const endWallR = new THREE.Mesh(new THREE.BoxGeometry((vestWidth - 1.8) / 2, vestHeight, 0.4), wainscot);
    endWallR.position.set((vestWidth + 1.8) / 4, vestHeight / 2, -vestDepth);
    vestGroup.add(endWallR);
    this.colliders.push(endWallR);

    const endWallTop = new THREE.Mesh(new THREE.BoxGeometry(1.8, vestHeight - 2.7, 0.4), wainscot);
    endWallTop.position.set(0, 2.7 + (vestHeight - 2.7) / 2, -vestDepth);
    vestGroup.add(endWallTop);

    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.80, 2.70, 0.20), steel);
    doorFrame.position.set(0, 1.35, -vestDepth + 0.1);
    vestGroup.add(doorFrame);
    this.colliders.push(doorFrame);

    const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.50, 2.50, 0.08), steel);
    doorLeaf.position.set(0, 1.35, -vestDepth + 0.12);
    vestGroup.add(doorLeaf);

    const glowLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.54, 2.52, 0.02), this.whiteDoorGlowMat);
    glowLeaf.position.set(0, 1.35, -vestDepth + 0.14);
    vestGroup.add(glowLeaf);

    const pushBar = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.08, 0.08), this.craneYellowMat);
    pushBar.position.set(0, 1.20, -vestDepth + 0.20);
    vestGroup.add(pushBar);

    const exitSign = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.35, 0.12), this.greenExitMat);
    exitSign.position.set(0, 2.95, -vestDepth + 0.15);
    vestGroup.add(exitSign);

    const airlockLight = new THREE.PointLight(0xfef08a, 0.35, 4.5, 2.0);
    airlockLight.position.set(0, vestHeight - 0.4, -vestDepth / 2);
    vestGroup.add(airlockLight);

    this.group.add(vestGroup);
  }

  // =========================================================================
  // LIGHTING & ATMOSPHERE
  // =========================================================================

  _buildLightingAndAtmosphere() {
    const L = this.length;
    const H = this.height;

    // Dark industrial horror lighting so shadowed aisles require the player's flashlight
    const hallAmbient = new THREE.AmbientLight(INTERIOR_LIGHT.roomAmbientColor, INTERIOR_LIGHT.roomAmbient);
    hallAmbient.name = 'TurbineHallAmbientLight';
    this.group.add(hallAmbient);

    const hallHemi = new THREE.HemisphereLight(INTERIOR_LIGHT.roomHemiSky, INTERIOR_LIGHT.roomHemiGround, INTERIOR_LIGHT.roomHemi);
    this.group.add(hallHemi);

    const topDirLight = new THREE.DirectionalLight(INTERIOR_LIGHT.roomDirColor, INTERIOR_LIGHT.roomDir);
    topDirLight.position.set(6, 28, -8);
    this.group.add(topDirLight);

    // Dim entry threshold emergency bulb
    const entryLight = new THREE.PointLight(0xffcf8c, 0.45 * INTERIOR_LIGHT.lampBoost, 7.5, 2.0);
    lightFlicker.register(entryLight);
    entryLight.position.set(0, 3.4, -19.5);
    this.group.add(entryLight);

    // Dim industrial pendant luminaires along the turbine hall
    const rowX = [-7.0, 7.0];
    const spacingZ = 12.0;

    for (let x of rowX) {
      for (let z = -L / 2 + 8.0; z <= L / 2 - 8.0; z += spacingZ) {
        const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.65, 0.45, 16), this.steelMat);
        fixture.position.set(x, H - 1.2, z);
        this.group.add(fixture);

        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 6), this.steelMat);
        cable.position.set(x, H - 0.6, z);
        this.group.add(cable);

        const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.08, 16), this.whiteDoorGlowMat);
        bulb.position.set(x, H - 1.4, z);
        this.group.add(bulb);

        const light = new THREE.PointLight(0xffcf99, 0.24 * INTERIOR_LIGHT.lampBoost, 13.0, 2.0);
        light.position.set(x, H - 2.0, z);
        this.group.add(light);
        lightFlicker.register(light);
      }
    }

    // Subtle overhead spotlights onto the Turbo-Generator train
    for (let sz of [-8.0, 2.0, 11.0]) {
      const spot = new THREE.SpotLight(0x94d2e6, 0.55, 18.0, Math.PI / 4, 0.55, 2.0);
      spot.position.set(0, H - 1.5, sz);
      spot.target.position.set(0, 2.5, sz);
      this.group.add(spot);
      this.group.add(spot.target);
    }

    // Amber Caution Beacons on pedestal corners
    const beaconGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12);
    for (let [bx, bz] of [
      [-this.pedestalW / 2 + 0.35, -15.6],
      [this.pedestalW / 2 - 0.35, -15.6],
      [-this.pedestalW / 2 + 0.35, 17.6],
      [this.pedestalW / 2 - 0.35, 17.6],
    ]) {
      const beacon = new THREE.Mesh(beaconGeo, this.amberBeaconMat);
      beacon.position.set(bx, this.pedestalH + 0.12, bz);
      this.group.add(beacon);
    }
  }

  /**
   * Per-frame animation update:
   * Rotates exposed turbine shaft couplings, pulses caution beacons, and flickers SCADA monitors.
   */
  update(delta, time) {
    if (!this.group.visible) return;

    // Spin exposed turbo-generator shaft couplings
    for (const shaft of this.rotorShafts) {
      shaft.rotation.z += delta * 14.0;
    }

    // Pulse amber hazard beacons
    const beaconPulse = Math.sin(time * 5.0);
    for (const mat of this.amberBeacons) {
      mat.emissiveIntensity = beaconPulse > 0 ? 2.4 : 0.6;
    }

    // Subtle CRT monitor flicker
    const crtFlicker = 1.15 + Math.sin(time * 18.0) * 0.12 + (Math.random() - 0.5) * 0.05;
    for (const mat of this.crtMats) {
      mat.emissiveIntensity = crtFlicker;
    }

    // Intermittent high-voltage severed live-wire spark bursts & water reflection shimmer
    const sparkBurst = (Math.sin(time * 17.3) * Math.cos(time * 29.7)) > 0.05;
    if (this.liveWireSparkLight) {
      this.liveWireSparkLight.intensity = sparkBurst ? (3.4 + Math.sin(time * 48.0) * 1.1) : 0.65;
    }
    if (this.liveWireSparkCoreMat) {
      this.liveWireSparkCoreMat.color.setHex(sparkBurst ? 0xf0f9ff : 0x38bdf8);
    }
    for (let i = 0; i < this.liveWireSparkArcs.length; i++) {
      const arc = this.liveWireSparkArcs[i];
      arc.visible = true;
      arc.material.opacity = sparkBurst ? 0.95 : 0.32;
      arc.rotation.y = time * 12.0 + i * 1.1;
      arc.scale.x = sparkBurst
        ? (0.9 + 0.65 * Math.abs(Math.sin(time * 22.0 + i)))
        : (0.45 + 0.2 * Math.sin(time * 14.0 + i));
    }
    if (this.floodWaterMat) {
      this.floodWaterMat.emissiveIntensity = sparkBurst ? 0.85 : 0.35;
    }

    // Dripping water streaks from East condensate header into flooded puddle
    for (let i = 0; i < this.dripParticles.length; i++) {
      const d = this.dripParticles[i];
      const span = d.topY - d.botY;
      const t = (time * d.speed * 0.35 + d.phase) % 1.0;
      d.mesh.position.y = d.topY - t * t * span;
    }

    // Expand & fade footstep splash ripples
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
        r.mat.opacity = 0.48 * (1.0 - p);
      }
    }
  }
}
