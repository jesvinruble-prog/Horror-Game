/**
 * NUCLEAR OPACITY - EXTERIOR FACILITY INTERACTIVE PROPS & HAZARD ZONES
 * Implements Step 3 exterior architecture:
 * - 5 Yard Floodlight Towers (start OFF, toggle ON when Act I power is restored; unshadowed PointLights for FPS)
 * - Exterior Substation & Path Gravel Noise Zones (footstep crunch radius & audio triggers)
 * - 4 Wall Stun Panels at exterior choke points (120s cooldown, lever throw + stun arc flash)
 * - Area 5 White Escape Truck (/models/lct_3000_95_-_low_poly_model.glb) with rear tailgate zone & swing doors
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const STUN_PANEL_COOLDOWN_SECONDS = 120.0;

export const EXTERIOR_GRAVEL_ZONES = [
  { name: 'SubstationGravelYard', minX: 22.0, maxX: 52.0, minZ: 12.0, maxZ: 40.0 },
  { name: 'CentralGravelPath', minX: -22.0, maxX: 22.0, minZ: -22.0, maxZ: 42.0 },
  { name: 'MainGateGravelVerge', minX: -26.0, maxX: 26.0, minZ: 76.0, maxZ: 104.0 },
  { name: 'WestYardGravelPath', minX: -46.0, maxX: -16.0, minZ: 10.0, maxZ: 62.0 },
];

export const FLOODLIGHT_TOWER_CONFIGS = [
  { id: 'street_courtyard_evac', name: 'South Courtyard & Evac Path Streetlight', x: 31.0, fallbackY: 6.43, z: 44.0, aimX: 35.5, aimZ: 48.0 },
  { id: 'street_reactor_sector5', name: 'Reactor & Sector 5 Path Streetlight', x: 34.5, fallbackY: 6.43, z: 16.0, aimX: 40.5, aimZ: 13.5 },
  { id: 'street_central_corridor', name: 'Central Aux & Turbine Road Streetlight', x: -13.5, fallbackY: 6.44, z: -5.0, aimX: -7.5, aimZ: -5.0 },
];

export const WALL_STUN_PANEL_CONFIGS = [
  {
    id: 'stun_sector5_courtyard',
    label: 'SECTOR 5 STUN BREAKER',
    probeFrom: [43.5, 7.88, 34.0],
    probeTo: [43.5, 7.88, 25.0],
    fallbackPoint: [43.5, 7.88, 29.16],
    fallbackNormal: [0, 0, 1],
  },
  {
    id: 'stun_turbine_east',
    label: 'TURBINE EAST STUN BREAKER',
    probeFrom: [-11.0, 7.88, -10.5],
    probeTo: [-20.0, 7.88, -10.5],
    fallbackPoint: [-16.36, 7.88, -10.5],
    fallbackNormal: [1, 0, 0],
  },
  {
    id: 'stun_room2_road',
    label: 'PUMP HOUSE STUN BREAKER',
    probeFrom: [5.0, 7.88, -11.0],
    probeTo: [5.0, 7.88, -19.0],
    fallbackPoint: [5.0, 7.88, -15.72],
    fallbackNormal: [0, 0, 1],
  },
  {
    id: 'stun_room4_alley',
    label: 'REACTOR ALLEY STUN BREAKER',
    probeFrom: [-3.0, 7.88, -2.0],
    probeTo: [-3.0, 7.88, 7.0],
    fallbackPoint: [-3.0, 7.88, 2.91],
    fallbackNormal: [0, 0, -1],
  },
];

export const ESCAPE_TRUCK_CONFIG = {
  pos: { x: 39.5, y: 6.43, z: 53.5 },
  yaw: 0.85,
  scale: 1.25,
  tailgateLocalOffset: { x: -4.45, y: 0.0, z: 0.0 },
};

/**
 * Pure helper: determines whether world (x, z) lies inside an exterior gravel corridor/substation yard.
 * @param {number} x
 * @param {number} z
 * @returns {{ onGravel: boolean, zoneName: string | null }}
 */
export function isPointOnExteriorGravel(x, z) {
  for (let i = 0; i < EXTERIOR_GRAVEL_ZONES.length; i++) {
    const zone = EXTERIOR_GRAVEL_ZONES[i];
    if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
      return { onGravel: true, zoneName: zone.name };
    }
  }
  return { onGravel: false, zoneName: null };
}

/**
 * Pure helper: computes monster hearing propagation radius for exterior footsteps.
 * Crouch-walking is 100% silent (0m). Gravel amplifies walk/sprint crunch range significantly.
 * @param {boolean} isSprinting
 * @param {boolean} isCrouched
 * @param {boolean} onGravel
 * @returns {number}
 */
export function getExteriorFootstepNoiseRadius(isSprinting = false, isCrouched = false, onGravel = false) {
  if (isCrouched) return 0;
  if (onGravel) {
    return isSprinting ? 22.0 : 14.0;
  }
  return isSprinting ? 14.0 : 7.0;
}

/**
 * Computes the world-space tailgate boarding anchor for the Area 5 Escape Truck.
 * @param {number} [groundY=ESCAPE_TRUCK_CONFIG.pos.y]
 * @returns {THREE.Vector3}
 */
export function computeEscapeTruckTailgateWorldPos(groundY = ESCAPE_TRUCK_CONFIG.pos.y) {
  const local = new THREE.Vector3(
    ESCAPE_TRUCK_CONFIG.tailgateLocalOffset.x,
    ESCAPE_TRUCK_CONFIG.tailgateLocalOffset.y,
    ESCAPE_TRUCK_CONFIG.tailgateLocalOffset.z
  );
  local.applyAxisAngle(new THREE.Vector3(0, 1, 0), ESCAPE_TRUCK_CONFIG.yaw);
  return new THREE.Vector3(
    ESCAPE_TRUCK_CONFIG.pos.x + local.x,
    groundY,
    ESCAPE_TRUCK_CONFIG.pos.z + local.z
  );
}

export class ExteriorPropsManager {
  /**
   * @param {THREE.Object3D} parentGroup - MapLoader.mapGroup or scene root
   * @param {Array<THREE.Object3D>} colliders
   * @param {import('./ExteriorSectionManager.js').ExteriorSectionManager | null} [exteriorSectionManager]
   * @param {(x: number, z: number, fallbackY?: number) => { y: number, normal?: THREE.Vector3 }} [sampleGroundFn]
   * @param {(from: THREE.Vector3, to: THREE.Vector3) => { point: THREE.Vector3, normal: THREE.Vector3 } | null} [sampleWallFn]
   */
  constructor(
    parentGroup,
    colliders,
    exteriorSectionManager = null,
    sampleGroundFn = null,
    sampleWallFn = null
  ) {
    this.parentGroup = parentGroup;
    this.colliders = colliders;
    this.exteriorSectionManager = exteriorSectionManager;
    this.sampleGroundFn = sampleGroundFn;
    this.sampleWallFn = sampleWallFn;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'ExteriorInteractiveProps';
    this.parentGroup.add(this.rootGroup);

    this.floodlightsActive = false;
    this.isBlackout = false;
    this.floodlightTowers = [];

    this.stunPanels = [];

    this.escapeTruckGroup = null;
    this.escapeTruckFallbackGroup = null;
    this.escapeTruckTailgatePos = computeEscapeTruckTailgateWorldPos(ESCAPE_TRUCK_CONFIG.pos.y);
    this.escapeTruckUnlocked = false;
    this.escapeTruckRearDoorLeft = null;
    this.escapeTruckRearDoorRight = null;
    this._rearDoorBaseRotLeft = 0;
    this._rearDoorBaseRotRight = 0;
    this.rearDoorOpenProgress = 0;
    this.escapeBeaconMat = null;
    this.escapeBeaconLight = null;

    this._buildMaterials();
    this._buildFloodlightTowers();
    this._buildWallStunPanels();
    this._buildEscapeTruck();
  }

  _buildMaterials() {
    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.90,
      metalness: 0.06,
    });
    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.52,
      metalness: 0.72,
    });
    this.castIronMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.56,
      metalness: 0.65,
    });
    this.hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd99a18,
      roughness: 0.62,
      metalness: 0.20,
    });
    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.24,
      metalness: 0.88,
    });
    this.redHandleMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.40,
      metalness: 0.30,
    });
  }

  _createPlateMaterial(title, subtitle, bgHex = '#0f172a', accentHex = '#38bdf8') {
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
      ctx.font = 'bold 34px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, canvas.width / 2, 82);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(subtitle, canvas.width / 2, 138);
    }
    const tex = new THREE.CanvasTexture(canvas);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.42,
      metalness: 0.15,
    });
  }

  _sampleGroundY(x, z, fallbackY) {
    if (typeof this.sampleGroundFn === 'function') {
      const info = this.sampleGroundFn(x, z, fallbackY);
      if (info && typeof info.y === 'number' && Number.isFinite(info.y)) {
        return info.y;
      }
    }
    return fallbackY;
  }

  // =========================================================================
  // 1. 3 CITY 90-DEGREE STREETLIGHTS (Start OFF; shadow-casting real light)
  // =========================================================================

  _buildFloodlightTowers() {
    const isMobileOrTablet =
      typeof navigator !== 'undefined' &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    const shadowMapRes = isMobileOrTablet ? 512 : 1024;

    FLOODLIGHT_TOWER_CONFIGS.forEach((cfg) => {
      const groundY = this._sampleGroundY(cfg.x, cfg.z, cfg.fallbackY);
      const towerGroup = new THREE.Group();
      towerGroup.name = `YardStreetlight_${cfg.id}`;
      towerGroup.position.set(cfg.x, groundY, cfg.z);

      // Orient local +Z horizontally out over the road toward (aimX, aimZ)
      const dx = cfg.aimX - cfg.x;
      const dz = cfg.aimZ - cfg.z;
      towerGroup.rotation.y = Math.atan2(dx, dz);

      // 1. Cast-iron flanged streetlamp pedestal base + collider
      const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.42, 12), this.castIronMat);
      basePlinth.position.set(0, 0.21, 0);
      basePlinth.castShadow = true;
      basePlinth.receiveShadow = true;
      towerGroup.add(basePlinth);
      this.colliders.push(basePlinth);

      // Anchor collar ring
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.16, 12), this.steelMat);
      collar.position.set(0, 0.50, 0);
      towerGroup.add(collar);

      // 2. Vertical tapered city streetlight pole (8.2m tall)
      const mastH = 8.2;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.145, mastH, 12), this.steelMat);
      mast.position.set(0, 0.42 + mastH / 2, 0);
      mast.castShadow = true;
      mast.receiveShadow = true;
      towerGroup.add(mast);

      // Access junction hatch near lower mast
      const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.08), this.castIronMat);
      hatch.position.set(0, 1.35, 0.14);
      towerGroup.add(hatch);

      // 3. Sharp 90-degree horizontal cantilever arm extending out over the path (+Z)
      const armY = 8.48;
      const armLen = 2.65;

      // 90-degree elbow collar + diagonal support gusset
      const elbow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.28), this.castIronMat);
      elbow.position.set(0, armY, 0.06);
      towerGroup.add(elbow);

      const gusset = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.05, 8), this.steelMat);
      gusset.position.set(0, armY - 0.36, 0.44);
      gusset.rotation.x = Math.PI / 4;
      towerGroup.add(gusset);

      const horizArm = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.078, armLen, 10), this.steelMat);
      horizArm.rotation.x = Math.PI / 2;
      horizArm.position.set(0, armY, armLen / 2);
      horizArm.castShadow = true;
      towerGroup.add(horizArm);

      // 4. Downward cobrahead streetlamp luminaire at the tip of the 90-degree arm
      const headZ = armLen + 0.15;
      const luminaireHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.72), this.castIronMat);
      luminaireHousing.position.set(0, armY + 0.02, headZ);
      // Do not shadow its own underside bulb
      luminaireHousing.castShadow = false;
      towerGroup.add(luminaireHousing);

      const lensMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0xfff3d6,
        emissiveIntensity: 0.0,
        roughness: 0.18,
      });
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.56), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, armY - 0.062, headZ);
      towerGroup.add(lens);

      // 5. Real shadow-casting SpotLight:
      //    - distance = 0: light propagates indefinitely until occluded by walls/buildings
      //    - castShadow = true (kept constant; intensity switches Standby <-> High-Voltage <-> Blackout)
      const light = new THREE.SpotLight(0xffcf8c, 38.0, 0, Math.PI / 4.2, 0.78, 1.65);
      light.castShadow = true;
      light.shadow.mapSize.set(shadowMapRes, shadowMapRes);
      light.shadow.camera.near = 0.6;
      light.shadow.camera.far = 140;
      light.shadow.bias = -0.00045;
      light.shadow.normalBias = 0.035;
      light.position.set(0, armY - 0.14, headZ);
      light.target.position.set(0, 0, headZ + 1.4);
      towerGroup.add(light);
      towerGroup.add(light.target);

      this.rootGroup.add(towerGroup);
      this.exteriorSectionManager?.registerDynamicObject(`floodlight_${cfg.id}`, towerGroup, {
        padding: 0.8,
      });

      this.floodlightTowers.push({
        id: cfg.id,
        name: cfg.name,
        group: towerGroup,
        light,
        lensMats: [lensMat],
        coneMeshes: [],
      });
    });

    this._applyStreetlightState();
  }

  _applyStreetlightState() {
    this.floodlightTowers.forEach((tower) => {
      if (this.isBlackout) {
        tower.light.intensity = 0.0;
        tower.lensMats.forEach((mat) => {
          mat.color.setHex(0x334155);
          mat.emissive.setHex(0xfff3d6);
          mat.emissiveIntensity = 0.0;
        });
      } else if (this.floodlightsActive) {
        tower.light.color.setHex(0xfff1d6);
        tower.light.intensity = 115.0;
        tower.light.angle = Math.PI / 3.4;
        tower.light.penumbra = 0.62;
        tower.light.decay = 1.25;
        tower.lensMats.forEach((mat) => {
          mat.color.setHex(0xfff8eb);
          mat.emissive.setHex(0xfff3d6);
          mat.emissiveIntensity = 3.4;
        });
      } else {
        // Dim eerie sodium-amber horror streetlight pool on dark yard paths
        tower.light.color.setHex(0xffcf8c);
        tower.light.intensity = 38.0;
        tower.light.angle = Math.PI / 4.2;
        tower.light.penumbra = 0.78;
        tower.light.decay = 1.65;
        tower.lensMats.forEach((mat) => {
          mat.color.setHex(0xffdfa8);
          mat.emissive.setHex(0xffc878);
          mat.emissiveIntensity = 1.35;
        });
      }
    });
  }

  /**
   * Switches the 3 City Streetlights between Horror Standby and High-Voltage Powered ON.
   * @param {boolean} active
   */
  setYardFloodlightsActive(active) {
    this.floodlightsActive = Boolean(active);
    this._applyStreetlightState();
  }

  /**
   * Cuts all 3 City Streetlights strictly to 0 during Facility Blackout, restoring previous state when cleared.
   * @param {boolean} blackout
   */
  setBlackout(blackout) {
    this.isBlackout = Boolean(blackout);
    this._applyStreetlightState();
  }

  // =========================================================================
  // 2. 4 EXTERIOR WALL STUN PANELS (120s cooldown)
  // =========================================================================

  _buildWallStunPanels() {
    const forwardZ = new THREE.Vector3(0, 0, 1);

    WALL_STUN_PANEL_CONFIGS.forEach((cfg) => {
      const from = new THREE.Vector3(...cfg.probeFrom);
      const to = new THREE.Vector3(...cfg.probeTo);
      const sampled = typeof this.sampleWallFn === 'function' ? this.sampleWallFn(from, to) : null;

      const mountPoint = sampled?.point
        ? sampled.point.clone()
        : new THREE.Vector3(...cfg.fallbackPoint);
      const wallNormal = sampled?.normal
        ? sampled.normal.clone().normalize()
        : new THREE.Vector3(...cfg.fallbackNormal).normalize();

      const panelGroup = new THREE.Group();
      panelGroup.name = `ExteriorWallStunPanel_${cfg.id}`;
      panelGroup.position.copy(mountPoint).addScaledVector(wallNormal, 0.02);
      panelGroup.quaternion.setFromUnitVectors(forwardZ, wallNormal);

      // Rear steel backing plate + cast-iron switchgear housing
      const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.14, 0.05), this.steelMat);
      backPlate.position.set(0, 0, 0.025);
      panelGroup.add(backPlate);

      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.98, 0.22), this.castIronMat);
      housing.position.set(0, 0, 0.14);
      panelGroup.add(housing);
      this.colliders.push(housing);

      // Hazard warning bars top/bottom
      for (const ty of [-0.44, 0.44]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.06, 0.03), this.hazardMat);
        strip.position.set(0, ty, 0.26);
        panelGroup.add(strip);
      }

      // Sign plate
      const plateMat = this._createPlateMaterial('ARC STUN PANEL', 'HIGH VOLTAGE [E]', '#0f172a', '#38bdf8');
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.18), plateMat);
      plate.position.set(0, 0.31, 0.265);
      panelGroup.add(plate);

      // Armed (Cyan) & Cooldown (Amber) status lamps
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x0c4a6e,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.6,
        roughness: 0.25,
      });
      const statusLed = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 12), ledMat);
      statusLed.rotation.x = Math.PI / 2;
      statusLed.position.set(0, 0.15, 0.25);
      panelGroup.add(statusLed);

      // Slotted throw track & pivoting red T-bar lever
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.04), this.steelMat);
      slot.position.set(0, -0.17, 0.25);
      panelGroup.add(slot);

      const leverPivot = new THREE.Group();
      leverPivot.name = `StunLeverPivot_${cfg.id}`;
      leverPivot.position.set(0, -0.17, 0.27);
      leverPivot.rotation.x = 0.78;

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10), this.chromeMat);
      hub.rotation.z = Math.PI / 2;
      leverPivot.add(hub);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.34, 8), this.chromeMat);
      shaft.position.set(0, 0.17, 0);
      leverPivot.add(shaft);

      const tGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.28, 10), this.redHandleMat);
      tGrip.rotation.z = Math.PI / 2;
      tGrip.position.set(0, 0.34, 0);
      leverPivot.add(tGrip);

      panelGroup.add(leverPivot);

      // Permanent unshadowed discharge flash light (intensity 0 until triggered)
      const flashLight = new THREE.PointLight(0x38bdf8, 0.0, 12.0, 1.6);
      flashLight.castShadow = false;
      flashLight.position.set(0, 0.1, 0.75);
      panelGroup.add(flashLight);

      // Conduit down into concrete ground
      const dropPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 8), this.steelMat);
      dropPipe.position.set(0, -1.22, 0.12);
      panelGroup.add(dropPipe);

      this.rootGroup.add(panelGroup);
      this.exteriorSectionManager?.registerDynamicObject(`stun_${cfg.id}`, panelGroup, {
        padding: 0.7,
      });

      this.stunPanels.push({
        id: cfg.id,
        label: cfg.label,
        worldPos: panelGroup.position.clone(),
        group: panelGroup,
        leverPivot,
        ledMat,
        flashLight,
        cooldownRemaining: 0,
        flashTimer: 0,
        animProgress: 0,
      });
    });
  }

  /**
   * Returns nearest exterior Wall Stun Panel within [E] range (2.65m), or null.
   * @param {THREE.Vector3} playerWorldPos
   */
  getNearbyStunPanel(playerWorldPos) {
    if (!playerWorldPos) return null;
    let best = null;
    let bestDist = 2.65;
    for (const panel of this.stunPanels) {
      const d = Math.hypot(playerWorldPos.x - panel.worldPos.x, playerWorldPos.z - panel.worldPos.z);
      if (d < bestDist && Math.abs(playerWorldPos.y - (panel.worldPos.y - 1.45)) < 2.2) {
        bestDist = d;
        best = panel;
      }
    }
    return best;
  }

  /**
   * Triggers a Wall Stun Panel discharge if armed, initiating its 120-second cooldown.
   * @param {string} panelId
   * @returns {{ triggered: boolean, cooldownRemaining: number, panel: object | null }}
   */
  triggerStunPanel(panelId) {
    const panel = this.stunPanels.find((p) => p.id === panelId) || null;
    if (!panel) return { triggered: false, cooldownRemaining: 0, panel: null };
    if (panel.cooldownRemaining > 0) {
      return { triggered: false, cooldownRemaining: panel.cooldownRemaining, panel };
    }
    panel.cooldownRemaining = STUN_PANEL_COOLDOWN_SECONDS;
    panel.flashTimer = 0.65;
    panel.ledMat.color.setHex(0x78350f);
    panel.ledMat.emissive.setHex(0xf59e0b);
    panel.ledMat.emissiveIntensity = 1.8;
    panel.flashLight.intensity = 4.5;
    return { triggered: true, cooldownRemaining: panel.cooldownRemaining, panel };
  }

  // =========================================================================
  // 3. AREA 5 WHITE ESCAPE TRUCK & TAILGATE EVAC ZONE
  // =========================================================================

  _buildEscapeTruck() {
    const cfg = ESCAPE_TRUCK_CONFIG;
    const groundY = this._sampleGroundY(cfg.pos.x, cfg.pos.z, cfg.pos.y);

    const truckGroup = new THREE.Group();
    truckGroup.name = 'Area5WhiteEscapeTruck';
    truckGroup.position.set(cfg.pos.x, groundY, cfg.pos.z);
    truckGroup.rotation.y = cfg.yaw;
    this.escapeTruckGroup = truckGroup;
    this.escapeTruckTailgatePos = computeEscapeTruckTailgateWorldPos(groundY);

    // 1. Solid chassis collision hull matching scaled LCT-3000 box truck footprint
    const chassisCollider = new THREE.Mesh(
      new THREE.BoxGeometry(7.5, 3.2, 3.25),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    chassisCollider.position.set(0, 1.6, 0);
    truckGroup.add(chassisCollider);
    this.colliders.push(chassisCollider);

    // 2. Rear tailgate Evac Beacon & permanent unshadowed local PointLight
    this.escapeBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    const evacBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12), this.escapeBeaconMat);
    evacBeacon.position.set(-3.68, 3.52, 0);
    this.escapeBeaconMesh = evacBeacon;
    truckGroup.add(evacBeacon);

    this.escapeBeaconLight = new THREE.PointLight(0xef4444, 0.65, 9.5, 1.5);
    this.escapeBeaconLight.castShadow = false;
    this.escapeBeaconLight.position.set(-4.3, 2.2, 0);
    truckGroup.add(this.escapeBeaconLight);

    // 4. Composite white box-truck fallback (visible immediately & in headless tests; replaced when GLB loads)
    this.escapeTruckFallbackGroup = this._createProceduralWhiteTruckFallback();
    truckGroup.add(this.escapeTruckFallbackGroup);

    this.rootGroup.add(truckGroup);
    this.exteriorSectionManager?.registerDynamicObject('escapeTruck', truckGroup, {
      padding: 0.9,
    });

    // 5. Async GLB upgrade in browser
    if (typeof window !== 'undefined') {
      const loader = new GLTFLoader();
      const urls = ['/models/lct_3000_95_-_low_poly_model.glb', '/lct_3000_95_-_low_poly_model.glb'];
      const tryLoad = (idx) => {
        if (idx >= urls.length) return;
        loader.load(
          urls[idx],
          (gltf) => {
            const model = gltf.scene;
            model.name = 'Area5WhiteEscapeTruckGLB';
            model.scale.setScalar(cfg.scale);
            model.updateMatrixWorld(true);

            const box = new THREE.Box3().setFromObject(model);
            const center = new THREE.Vector3();
            box.getCenter(center);
            model.position.x -= center.x;
            model.position.z -= center.z;
            model.position.y -= box.min.y;

            const whitePaintMat = new THREE.MeshStandardMaterial({
              color: 0xf1f5f9,
              roughness: 0.42,
              metalness: 0.18,
              side: THREE.DoubleSide,
            });

            let nodeLeft = null;
            let nodeLeftInner = null;
            let nodeRight = null;
            let nodeRightInner = null;

            model.traverse((child) => {
              const name = child.name || '';
              if (name === 'LCT300095_Reardoor_Left') nodeLeft = child;
              else if (name === 'LCT300095_Reardoor_Left_Inner') nodeLeftInner = child;
              else if (name === 'LCT300095_Reardoor_Right') nodeRight = child;
              else if (name === 'LCT300095_Reardoor_Right_Inner') nodeRightInner = child;

              if (!child.isMesh) return;
              child.castShadow = true;
              child.receiveShadow = true;

              const repaintWhite = (mat) => {
                if (!mat) return mat;
                const matName = (mat.name || '').toLowerCase();
                if (matName.includes('bodymat') || matName.includes('body')) {
                  return whitePaintMat;
                }
                const cloned = mat.clone();
                cloned.side = THREE.DoubleSide;
                return cloned;
              };

              if (Array.isArray(child.material)) {
                child.material = child.material.map(repaintWhite);
              } else if (child.material) {
                child.material = repaintWhite(child.material);
              }
            });

            if (this.escapeTruckFallbackGroup) {
              truckGroup.remove(this.escapeTruckFallbackGroup);
              this.escapeTruckFallbackGroup = null;
            }
            truckGroup.add(model);
            truckGroup.updateMatrixWorld(true);

            const invTruck = truckGroup.matrixWorld.clone().invert();

            // Mount left & right rear door assemblies onto outer-edge vertical hinges
            if (nodeLeft && nodeRight) {
              const boxL = new THREE.Box3().setFromObject(nodeLeft).applyMatrix4(invTruck);
              const boxR = new THREE.Box3().setFromObject(nodeRight).applyMatrix4(invTruck);

              const leftHinge = new THREE.Group();
              leftHinge.name = 'EscapeTruckLeftDoorHinge';
              leftHinge.position.set(boxL.min.x + 0.05, boxL.min.y, boxL.min.z + 0.03);
              truckGroup.add(leftHinge);
              leftHinge.updateMatrixWorld(true);
              leftHinge.attach(nodeLeft);
              if (nodeLeftInner) leftHinge.attach(nodeLeftInner);

              const rightHinge = new THREE.Group();
              rightHinge.name = 'EscapeTruckRightDoorHinge';
              rightHinge.position.set(boxR.min.x + 0.05, boxR.min.y, boxR.max.z - 0.03);
              truckGroup.add(rightHinge);
              rightHinge.updateMatrixWorld(true);
              rightHinge.attach(nodeRight);
              if (nodeRightInner) rightHinge.attach(nodeRightInner);

              this.escapeTruckRearDoorLeft = leftHinge;
              this.escapeTruckRearDoorRight = rightHinge;
              this._rearDoorBaseRotLeft = 0;
              this._rearDoorBaseRotRight = 0;
            }

            this.exteriorSectionManager?.refreshDynamicObjectBounds('escapeTruck');
          },
          undefined,
          () => tryLoad(idx + 1)
        );
      };
      tryLoad(0);
    }
  }

  _createProceduralWhiteTruckFallback() {
    const g = new THREE.Group();
    g.name = 'ProceduralWhiteTruckFallback';

    const whiteBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.16 });
    const cabTrimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.25 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85, metalness: 0.08 });

    // Cargo box (-X rear)
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(5.1, 2.65, 3.1), whiteBodyMat);
    cargo.position.set(-1.15, 2.25, 0);
    g.add(cargo);

    // Cab (+X front)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.15, 2.25, 2.95), whiteBodyMat);
    cab.position.set(2.55, 1.95, 0);
    g.add(cab);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 2.55), glassMat);
    windshield.position.set(3.62, 2.35, 0);
    g.add(windshield);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.42, 2.6), cabTrimMat);
    chassis.position.set(0, 0.72, 0);
    g.add(chassis);

    // 4 Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.38, 16);
    wheelGeo.rotateX(Math.PI / 2);
    for (const [wx, wz] of [[-2.1, -1.42], [-2.1, 1.42], [2.4, -1.42], [2.4, 1.42]]) {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(wx, 0.56, wz);
      g.add(wheel);
    }

    // Swinging rear doors fallback (hinged at outer edges)
    const doorGeo = new THREE.BoxGeometry(0.10, 2.35, 1.45);
    const leftHinge = new THREE.Group();
    leftHinge.position.set(-3.72, 2.15, -1.48);
    const leftDoor = new THREE.Mesh(doorGeo, whiteBodyMat);
    leftDoor.position.set(0, 0, 0.74);
    leftHinge.add(leftDoor);

    const rightHinge = new THREE.Group();
    rightHinge.position.set(-3.72, 2.15, 1.48);
    const rightDoor = new THREE.Mesh(doorGeo, whiteBodyMat);
    rightDoor.position.set(0, 0, -0.74);
    rightHinge.add(rightDoor);

    g.add(leftHinge, rightHinge);
    this.escapeTruckRearDoorLeft = leftHinge;
    this.escapeTruckRearDoorRight = rightHinge;
    this._rearDoorBaseRotLeft = 0;
    this._rearDoorBaseRotRight = 0;

    return g;
  }

  /**
   * Checks whether player is standing at the Area 5 Escape Truck rear tailgate zone.
   * @param {THREE.Vector3} playerWorldPos
   * @returns {boolean}
   */
  isNearEscapeTruckTailgate(playerWorldPos) {
    if (!playerWorldPos || !this.escapeTruckTailgatePos) return false;
    const dist = Math.hypot(
      playerWorldPos.x - this.escapeTruckTailgatePos.x,
      playerWorldPos.z - this.escapeTruckTailgatePos.z
    );
    return dist < 3.2;
  }

  /**
   * Unlocks or locks the Escape Truck evac doors & switches the tailgate beacon red <-> green.
   * @param {boolean} unlocked
   */
  setEscapeTruckUnlocked(unlocked) {
    this.escapeTruckUnlocked = Boolean(unlocked);
    if (this.escapeBeaconMat) {
      this.escapeBeaconMat.color.setHex(this.escapeTruckUnlocked ? 0x052e16 : 0x7f1d1d);
      this.escapeBeaconMat.emissive.setHex(this.escapeTruckUnlocked ? 0x22c55e : 0xef4444);
      this.escapeBeaconMat.emissiveIntensity = this.escapeTruckUnlocked ? 2.8 : 1.8;
    }
    if (this.escapeBeaconLight) {
      this.escapeBeaconLight.color.setHex(this.escapeTruckUnlocked ? 0x22c55e : 0xef4444);
      this.escapeBeaconLight.intensity = this.escapeTruckUnlocked ? 1.85 : 0.65;
    }
  }

  /**
   * Per-frame update for Stun Panel cooldowns/animations and Escape Truck tailgate doors.
   * @param {number} delta
   * @param {number} _time
   */
  update(delta, _time = 0) {
    // 1. Stun panel cooldown timers & lever throw animation
    for (let i = 0; i < this.stunPanels.length; i++) {
      const panel = this.stunPanels[i];
      if (panel.cooldownRemaining > 0) {
        panel.cooldownRemaining = Math.max(0, panel.cooldownRemaining - delta);
        if (panel.cooldownRemaining === 0) {
          panel.ledMat.color.setHex(0x0c4a6e);
          panel.ledMat.emissive.setHex(0x38bdf8);
          panel.ledMat.emissiveIntensity = 2.6;
        }
      }

      if (panel.flashTimer > 0) {
        panel.flashTimer = Math.max(0, panel.flashTimer - delta);
        panel.flashLight.intensity = (panel.flashTimer / 0.65) * 4.5;
      } else if (panel.flashLight.intensity !== 0) {
        panel.flashLight.intensity = 0;
      }

      const targetPull = panel.cooldownRemaining > 0 ? 1.0 : 0.0;
      const step = delta * 3.5;
      if (panel.animProgress < targetPull) {
        panel.animProgress = Math.min(targetPull, panel.animProgress + step);
      } else if (panel.animProgress > targetPull) {
        panel.animProgress = Math.max(targetPull, panel.animProgress - step);
      }
      panel.leverPivot.rotation.x = THREE.MathUtils.lerp(0.78, 2.20, panel.animProgress);
    }

    // 2. Escape truck rear doors smooth swing open/closed
    const targetDoor = this.escapeTruckUnlocked ? 1.0 : 0.0;
    const doorStep = delta * 2.4;
    if (this.rearDoorOpenProgress < targetDoor) {
      this.rearDoorOpenProgress = Math.min(targetDoor, this.rearDoorOpenProgress + doorStep);
    } else if (this.rearDoorOpenProgress > targetDoor) {
      this.rearDoorOpenProgress = Math.max(targetDoor, this.rearDoorOpenProgress - doorStep);
    }

    if (this.escapeTruckRearDoorLeft) {
      this.escapeTruckRearDoorLeft.rotation.y = this._rearDoorBaseRotLeft - this.rearDoorOpenProgress * 2.05;
    }
    if (this.escapeTruckRearDoorRight) {
      this.escapeTruckRearDoorRight.rotation.y = this._rearDoorBaseRotRight + this.rearDoorOpenProgress * 2.05;
    }
  }
}
