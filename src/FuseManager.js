/**
 * NUCLEAR OPACITY - ELECTRONIC FUSE & INVENTORY MANAGER
 * Loads the uploaded 3D models (/models/electronic_fuse.glb and /models/flashlight.glb),
 * gives the fuse's center glass core (FuseGlass) a glowing radioactive green finish,
 * renders the uploaded 3D fuse in two hands when carried, and drops the uploaded 3D flashlight
 * onto the floor when swapping items with [E].
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Scales, centers, and applies material styling to a cloned electronic_fuse.glb scene.
 * Preserves metallic end caps (FuseCasing) while making the center glass (FuseGlass) glow radioactive green.
 * @param {THREE.Object3D} model
 * @param {{ targetLength?: number, isViewmodel?: boolean }} [options]
 * @returns {THREE.Group}
 */
export function styleElectronicFuseModel(
  model,
  { targetLength = 0.34, isViewmodel = false, emissiveIntensity = 3.6 } = {}
) {
  const wrapper = new THREE.Group();
  wrapper.name = isViewmodel ? 'UploadedFuseViewmodelMesh' : 'UploadedFuseWorldMesh';

  // Reset transform before measuring actual world-space bounds (including internal GLTF node transforms)
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetLength / maxDim;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  model.position.set(-scaledCenter.x, -scaledCenter.y, -scaledCenter.z);

  model.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = !isViewmodel;
    child.receiveShadow = !isViewmodel;

    const meshName = child.name || '';
    const applyMatStyle = (mat) => {
      if (!mat) return mat;
      const cloned = mat.clone();
      const matName = cloned.name || '';
      const isGlassCore = /glass|core/i.test(matName) || /glass|core/i.test(meshName);

      if (isGlassCore) {
        cloned.color = new THREE.Color(0x22c55e);
        cloned.emissive = new THREE.Color(0x39ff14);
        cloned.emissiveIntensity = emissiveIntensity;
        cloned.roughness = 0.16;
        cloned.metalness = 0.12;
        cloned.transparent = false;
        cloned.opacity = 1.0;
      } else {
        cloned.color = new THREE.Color(0x525d6b);
        cloned.emissive = new THREE.Color(0x000000);
        cloned.emissiveIntensity = 0.0;
        cloned.roughness = 0.30;
        cloned.metalness = 0.85;
      }
      cloned.needsUpdate = true;
      return cloned;
    };

    if (Array.isArray(child.material)) {
      child.material = child.material.map(applyMatStyle);
    } else if (child.material) {
      child.material = applyMatStyle(child.material);
    }
  });

  // Orient the actual measured longest axis horizontally along X (between both hands in POV, flat in world)
  if (size.x >= size.y && size.x >= size.z) {
    wrapper.rotation.set(0, 0, 0);
  } else if (size.z >= size.x && size.z >= size.y) {
    wrapper.rotation.set(0, Math.PI / 2, 0);
  } else {
    wrapper.rotation.set(0, 0, Math.PI / 2);
  }

  wrapper.add(model);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Scales and grounds a cloned flashlight.glb scene so it lies flush on the floor
 * with clear metallic/lens silhouette readability on dark surfaces.
 * @param {THREE.Object3D} model
 * @param {{ targetLength?: number }} [options]
 * @returns {THREE.Group}
 */
export function styleDroppedFlashlightModel(model, { targetLength = 0.34 } = {}) {
  const wrapper = new THREE.Group();
  wrapper.name = 'UploadedDroppedFlashlightMesh';

  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetLength / maxDim;
  model.scale.setScalar(scale);

  // Recompute scaled bounds to center X/Z and place bottom flush at Y = 0
  model.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(model);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  model.position.x = -scaledCenter.x;
  model.position.z = -scaledCenter.z;
  model.position.y = -scaledBox.min.y;

  model.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;

    const enhanceMaterial = (mat) => {
      if (!mat) return mat;
      const cloned = mat.clone();
      const matName = cloned.name || '';
      const lum = cloned.color ? (cloned.color.r * 0.299 + cloned.color.g * 0.587 + cloned.color.b * 0.114) : 0;

      if (/02___default|lens|glass|bulb/i.test(matName) || lum > 0.72) {
        cloned.color = new THREE.Color(0xfff6e5);
        cloned.emissive = new THREE.Color(0xffe4b8);
        cloned.emissiveIntensity = 0.45;
        cloned.roughness = 0.12;
        cloned.metalness = 0.1;
      } else if (/03___default|grip|handle/i.test(matName)) {
        cloned.color = new THREE.Color(0x3a414d);
        cloned.roughness = 0.46;
        cloned.metalness = 0.55;
      } else {
        // Lift pitch-black [0,0,0] FlashlightMat to anodized gunmetal so specular highlights show silhouette
        cloned.color = lum < 0.05 ? new THREE.Color(0x282e38) : cloned.color;
        cloned.roughness = 0.34;
        cloned.metalness = 0.78;
      }
      cloned.needsUpdate = true;
      return cloned;
    };

    if (Array.isArray(child.material)) {
      child.material = child.material.map(enhanceMaterial);
    } else if (child.material) {
      child.material = enhanceMaterial(child.material);
    }
  });

  wrapper.add(model);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Hard-to-find candidate spawn pools strictly inside the 3 target interior buildings:
 * 1. Reactor Containment (origin 550, 30, 400)
 * 2. Auxiliary Pump House (origin 1000, 30, 400)
 * 3. Turbine Hall (origin 700, 30, 400)
 *
 * No fuses ever spawn in Sector 5 Depot (400, 30, 400) or Reactor Building / Room 4 (850, 30, 400).
 */
export const FUSE_ROOM_POOLS = {
  reactorContainment: {
    roomName: 'Reactor Containment',
    candidates: [
      { x: 558.45, y: 30.06, z: 414.55, spot: 'Behind Dome 1 East Control Console (North)' },
      { x: 558.45, y: 30.06, z: 419.30, spot: 'Behind Dome 1 East Control Console (South)' },
      { x: 552.40, y: 30.06, z: 425.70, spot: 'Dome 1 South-East Perimeter Wall Shadow' },
      { x: 543.75, y: 30.06, z: 410.65, spot: 'Dome 1 North-West Containment Pocket' },
      { x: 552.15, y: 30.06, z: 393.85, spot: 'Transfer Hallway North-East Airlock Recess' },
      { x: 547.80, y: 30.06, z: 374.45, spot: 'Dome 2 North Rim Behind Spent Fuel Pool' },
      { x: 558.75, y: 30.06, z: 384.60, spot: 'Dome 2 East Perimeter Shadow Beside Pool' },
    ],
  },
  auxiliaryPumpHouse: {
    roomName: 'Auxiliary Pump House',
    candidates: [
      { x: 983.90, y: 30.06, z: 392.20, spot: 'North-West Corner Behind Catwalk Stair Foot' },
      { x: 983.85, y: 30.06, z: 407.60, spot: 'South-West Corner Behind Electrical Breaker Box' },
      { x: 1004.80, y: 30.06, z: 392.40, spot: 'Under North Catwalk Behind Pump P-02' },
      { x: 1009.85, y: 29.74, z: 399.65, spot: 'Submerged in East End of Drainage Trench' },
      { x: 1016.25, y: 30.06, z: 392.60, spot: 'North-East Dark Alcove Behind Surge Tank #1' },
      { x: 1016.15, y: 30.06, z: 407.45, spot: 'South-East Corner Behind Surge Tank #2' },
      { x: 1010.70, y: 33.26, z: 392.80, spot: 'Far East End of Upper Grated Catwalk' },
    ],
  },
  turbineHall: {
    roomName: 'Turbine Hall',
    candidates: [
      { x: 687.40, y: 30.06, z: 377.60, spot: 'South-West Corner Behind Turbine Control Bay' },
      { x: 712.40, y: 30.06, z: 377.50, spot: 'South-East Corner East of MCC Switchgear' },
      { x: 687.60, y: 30.06, z: 408.00, spot: 'West Wall Gap Behind Feedwater Pump #1' },
      { x: 687.60, y: 30.06, z: 416.00, spot: 'West Wall Gap Behind Feedwater Pump #2' },
      { x: 712.60, y: 30.06, z: 395.00, spot: 'East Wall Gap Behind Lube Oil Reservoir' },
      { x: 712.50, y: 30.06, z: 415.00, spot: 'East Wall Gap Behind Condensate Polisher' },
      { x: 705.20, y: 30.06, z: 422.40, spot: 'Far North Corridor Behind Turbine Pedestal' },
      { x: 705.45, y: 31.86, z: 394.00, spot: 'Upper Pedestal East Aisle Behind MSR Vessel' },
      { x: 695.10, y: 31.86, z: 415.80, spot: 'Upper Pedestal North-West Corner Beside Exciter' },
    ],
  },
};

/**
 * Selects 1 randomized hidden fuse location per target building (3 total).
 * @param {() => number} [rng=Math.random]
 * @returns {Array<{ roomKey: string, room: string, spot: string, pos: THREE.Vector3 }>}
 */
export function selectRandomRoomFuses(rng = Math.random) {
  const keys = ['reactorContainment', 'auxiliaryPumpHouse', 'turbineHall'];
  return keys.map((roomKey) => {
    const pool = FUSE_ROOM_POOLS[roomKey];
    const rawIdx = Math.floor(rng() * pool.candidates.length);
    const safeIdx = Math.max(0, Math.min(pool.candidates.length - 1, rawIdx));
    const chosen = pool.candidates[safeIdx];
    return {
      roomKey,
      room: pool.roomName,
      spot: chosen.spot,
      pos: new THREE.Vector3(chosen.x, chosen.y, chosen.z),
    };
  });
}

const FUSE_WARP_ROOM_BOUNDS = {
  reactorContainment: { minX: 538.4, maxX: 559.6, minZ: 372.4, maxZ: 427.6, fixedFloorY: 30.1 },
  auxiliaryPumpHouse: { minX: 983.5, maxX: 1016.5, minZ: 391.7, maxZ: 408.3, fixedFloorY: null },
  turbineHall: { minX: 687.2, maxX: 712.8, minZ: 372.8, maxZ: 422.8, fixedFloorY: null },
};

const FUSE_WARP_PROBE_OFFSETS = [
  // Primary viewing ring (1.05m - 1.35m): frames fuse cleanly ahead of player within [E] 2.6m range
  [1.05, 0], [-1.05, 0], [0, 1.05], [0, -1.05],
  [0.85, 0.85], [-0.85, 0.85], [0.85, -0.85], [-0.85, -0.85],
  // Closer ring (0.70m - 0.95m)
  [0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75],
  [0.60, 0.60], [-0.60, 0.60], [0.60, -0.60], [-0.60, -0.60],
  [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4],
  // Tight clearance ring for narrow corners/gaps
  [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45],
  [1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7],
  // Exact fuse coordinate fallback
  [0, 0],
];

/**
 * Resolves a collision-free, same-elevation stand position at or right beside a spawned fuse
 * so warping to it lands inside the target room bounds, never clips walls/equipment,
 * stays on the same platform/catwalk/trench level, and remains well inside [E] pickup range.
 *
 * @param {THREE.Vector3} fusePos
 * @param {string} roomKey
 * @param {(x: number, z: number, y: number) => boolean} [isBlockedFn]
 * @param {(x: number, z: number, y: number) => number|null} [getFloorYFn]
 * @returns {THREE.Vector3}
 */
export function findFuseWarpStandPosition(
  fusePos,
  roomKey,
  isBlockedFn = () => false,
  getFloorYFn = null,
  hasClearSightFn = null
) {
  const bounds = FUSE_WARP_ROOM_BOUNDS[roomKey];
  const baseStandY = bounds?.fixedFloorY ?? Math.max(29.68, fusePos.y - 0.06);
  let fallbackClearSpot = null;

  for (const [ox, oz] of FUSE_WARP_PROBE_OFFSETS) {
    const px = fusePos.x + ox;
    const pz = fusePos.z + oz;

    if (bounds) {
      if (px < bounds.minX || px > bounds.maxX || pz < bounds.minZ || pz > bounds.maxZ) {
        continue;
      }
    }

    let standY = baseStandY;
    if (bounds?.fixedFloorY == null && typeof getFloorYFn === 'function') {
      const probedY = getFloorYFn(px, pz, baseStandY);
      if (typeof probedY === 'number' && Number.isFinite(probedY)) {
        if (Math.abs(probedY - baseStandY) > 0.14) {
          continue; // Avoid stepping off raised catwalk/pedestal or out of drainage trench
        }
        standY = probedY;
      }
    }

    if (!isBlockedFn(px, pz, standY)) {
      const candidate = new THREE.Vector3(px, standY, pz);
      if (typeof hasClearSightFn !== 'function' || hasClearSightFn(px, pz, standY, fusePos)) {
        return candidate;
      }
      if (!fallbackClearSpot) {
        fallbackClearSpot = candidate;
      }
    }
  }

  return fallbackClearSpot || new THREE.Vector3(fusePos.x, baseStandY, fusePos.z);
}

export class FuseManager {
  constructor(scene, camera, audioManager) {
    this.scene = scene;
    this.camera = camera;
    this.audioManager = audioManager;

    this.uncollectedFuses = [];
    this.droppedFuses = [];
    this.droppedFlashlights = [];

    // Cached GLTF templates once loaded
    this.fuseTemplate = null;
    this.flashlightTemplate = null;

    // Inventory state: 'flashlight' | 'fuse'
    this.heldItem = 'flashlight';

    // Two-handed fuse carry viewmodel parented to camera
    this.fuseViewmodelGroup = new THREE.Group();
    this.fuseViewmodelGroup.name = 'TwoHandedFuseViewmodel';
    this.fuseViewmodelGroup.position.set(0.0, -0.21, -0.45);
    this.fuseViewmodelGroup.rotation.set(-0.18, 0, 0);
    this.fuseViewmodelGroup.visible = false;
    this.camera.add(this.fuseViewmodelGroup);

    this.heldFuseMeshSlot = new THREE.Group();
    this.heldFuseMeshSlot.name = 'HeldFuseMeshSlot';
    this.fuseViewmodelGroup.add(this.heldFuseMeshSlot);

    this._buildFuseViewmodel();
    this._spawnRandomFuses();
    this._preloadModels();
  }

  _preloadModels() {
    if (typeof window === 'undefined') return;
    const loader = new GLTFLoader();

    // 1. Load uploaded electronic_fuse.glb
    const fuseUrls = ['/models/electronic_fuse.glb', '/electronic_fuse.glb'];
    const tryLoadFuse = (idx) => {
      if (idx >= fuseUrls.length) return;
      loader.load(
        fuseUrls[idx],
        (gltf) => {
          this.fuseTemplate = gltf.scene;
          this._upgradeAllFuseMeshes();
          console.log('Loaded uploaded electronic_fuse.glb for world, dropped, and 2-handed held fuse.');
        },
        undefined,
        () => tryLoadFuse(idx + 1)
      );
    };
    tryLoadFuse(0);

    // 2. Load uploaded flashlight.glb for ground drops
    const flashUrls = ['/models/flashlight.glb', '/flashlight.glb'];
    const tryLoadFlashlight = (idx) => {
      if (idx >= flashUrls.length) return;
      loader.load(
        flashUrls[idx],
        (gltf) => {
          this.flashlightTemplate = gltf.scene;
          this._upgradeDroppedFlashlights();
          console.log('Loaded uploaded flashlight.glb for ground drops.');
        },
        undefined,
        () => tryLoadFlashlight(idx + 1)
      );
    };
    tryLoadFlashlight(0);
  }

  _upgradeAllFuseMeshes() {
    if (!this.fuseTemplate) return;

    // Upgrade 2-handed held viewmodel fuse
    this.heldFuseMeshSlot.clear();
    const heldModel = styleElectronicFuseModel(this.fuseTemplate.clone(true), {
      targetLength: 0.30,
      isViewmodel: true,
    });
    this.heldFuseMeshSlot.add(heldModel);

    // Upgrade uncollected world fuses (keep stealthy size & subtle emissive so they stay hard to spot)
    this.uncollectedFuses.forEach((group) => {
      if (group.userData?.collected) return;
      const slot = group.userData?.meshSlot;
      if (slot) {
        const isHidden = Boolean(group.userData?.hiddenWorldFuse);
        slot.clear();
        slot.add(
          styleElectronicFuseModel(this.fuseTemplate.clone(true), {
            targetLength: isHidden ? 0.27 : 0.34,
            isViewmodel: false,
            emissiveIntensity: isHidden ? 1.45 : 3.4,
          })
        );
      }
    });

    // Upgrade dropped fuses
    this.droppedFuses.forEach((item) => {
      const slot = item.mesh?.userData?.meshSlot;
      if (slot) {
        slot.clear();
        slot.add(
          styleElectronicFuseModel(this.fuseTemplate.clone(true), {
            targetLength: 0.32,
            isViewmodel: false,
          })
        );
      }
    });
  }

  _upgradeDroppedFlashlights() {
    if (!this.flashlightTemplate) return;
    this.droppedFlashlights.forEach((item) => {
      const slot = item.mesh?.userData?.meshSlot;
      if (slot) {
        slot.clear();
        slot.add(
          styleDroppedFlashlightModel(this.flashlightTemplate.clone(true), {
            targetLength: 0.34,
          })
        );
      }
    });
  }

  /**
   * Creates an electronic fuse root group using the uploaded electronic_fuse.glb if loaded
   * (or a temporary fallback inside meshSlot that auto-upgrades when GLB load completes).
   * @param {boolean} isViewmodel
   * @returns {THREE.Group}
   */
  createFuseMesh(isViewmodel = false, { hiddenWorldFuse = false } = {}) {
    const group = new THREE.Group();
    group.name = isViewmodel ? 'FuseViewmodel' : 'WorldFuseObject';

    const meshSlot = new THREE.Group();
    meshSlot.name = 'FuseMeshSlot';
    group.add(meshSlot);
    group.userData.meshSlot = meshSlot;
    group.userData.hiddenWorldFuse = hiddenWorldFuse;

    if (this.fuseTemplate) {
      meshSlot.add(
        styleElectronicFuseModel(this.fuseTemplate.clone(true), {
          targetLength: isViewmodel ? 0.30 : (hiddenWorldFuse ? 0.27 : 0.32),
          isViewmodel,
          emissiveIntensity: isViewmodel ? 3.6 : (hiddenWorldFuse ? 1.45 : 3.4),
        })
      );
    } else {
      meshSlot.add(this._createFallbackFusePlaceholder(isViewmodel, hiddenWorldFuse));
    }

    if (!isViewmodel) {
      // Hidden world fuses get only an ultra-short-range 0.75m dim glint (no obvious green wall halo)
      const glowLight = hiddenWorldFuse
        ? new THREE.PointLight(0x39ff14, 0.14, 0.75, 2.0)
        : new THREE.PointLight(0x39ff14, 0.70, 2.2, 1.8);
      glowLight.position.set(0, 0.05, 0);
      group.add(glowLight);
    }

    return group;
  }

  _createFallbackFusePlaceholder(isViewmodel = false, hiddenWorldFuse = false) {
    const group = new THREE.Group();
    const scaleFactor = isViewmodel ? 1.0 : (hiddenWorldFuse ? 0.68 : 0.85);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.35,
      metalness: 0.85,
    });
    const radioactiveGreenMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x39ff14,
      emissiveIntensity: hiddenWorldFuse ? 1.45 : 3.5,
      roughness: 0.2,
      metalness: 0.1,
    });

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03 * scaleFactor, 0.03 * scaleFactor, 0.16 * scaleFactor, 16),
      radioactiveGreenMat
    );
    if (isViewmodel) core.rotation.z = Math.PI / 2;
    else core.rotation.x = Math.PI / 2;
    group.add(core);

    const capGeo = new THREE.CylinderGeometry(0.036 * scaleFactor, 0.036 * scaleFactor, 0.035 * scaleFactor, 16);
    const leftCap = new THREE.Mesh(capGeo, bodyMat);
    const rightCap = new THREE.Mesh(capGeo, bodyMat);
    if (isViewmodel) {
      leftCap.rotation.z = Math.PI / 2;
      rightCap.rotation.z = Math.PI / 2;
      leftCap.position.x = -0.095 * scaleFactor;
      rightCap.position.x = 0.095 * scaleFactor;
    } else {
      leftCap.rotation.x = Math.PI / 2;
      rightCap.rotation.x = Math.PI / 2;
      leftCap.position.z = -0.095 * scaleFactor;
      rightCap.position.z = 0.095 * scaleFactor;
    }
    group.add(leftCap, rightCap);
    return group;
  }

  _buildFuseViewmodel() {
    // Populate center fuse slot exclusively with uploaded electronic_fuse.glb (no extra procedural hands/arms)
    if (this.fuseTemplate) {
      this.heldFuseMeshSlot.add(
        styleElectronicFuseModel(this.fuseTemplate.clone(true), {
          targetLength: 0.30,
          isViewmodel: true,
        })
      );
    } else {
      this.heldFuseMeshSlot.add(this._createFallbackFusePlaceholder(true));
    }

    // Subtle radioactive green light from the carried fuse core (no extra geometry)
    const handGlow = new THREE.PointLight(0x39ff14, 0.55, 1.0, 2.0);
    handGlow.position.set(0, 0.045, 0.025);
    this.fuseViewmodelGroup.add(handGlow);
  }

  _spawnRandomFuses() {
    const selectedSpots = selectRandomRoomFuses(Math.random);

    selectedSpots.forEach((spot, idx) => {
      const fuseObj = this.createFuseMesh(false, { hiddenWorldFuse: true });
      fuseObj.position.copy(spot.pos);
      fuseObj.rotation.y = Math.random() * Math.PI * 2;
      fuseObj.userData = {
        ...fuseObj.userData,
        id: `fuse_${idx + 1}`,
        roomKey: spot.roomKey,
        room: spot.room,
        spot: spot.spot,
        collected: false,
        baseY: spot.pos.y,
      };
      this.scene.add(fuseObj);
      this.uncollectedFuses.push(fuseObj);
      console.log(
        `Spawned hidden electronic fuse in ${spot.room} (${spot.spot}) at (${spot.pos.x.toFixed(2)}, ${spot.pos.y.toFixed(2)}, ${spot.pos.z.toFixed(2)})`
      );
    });
  }

  /**
   * Returns the 3 spawned room fuse targets in deterministic room order
   * (Reactor Containment, Auxiliary Pump House, Turbine Hall) for [T] warp cycling.
   * @returns {Array<{ index: number, id: string, roomKey: string, room: string, spot: string, collected: boolean, pos: THREE.Vector3 }>}
   */
  getFuseWarpTargets() {
    return this.uncollectedFuses.map((fuseObj, index) => ({
      index,
      id: fuseObj.userData?.id || `fuse_${index + 1}`,
      roomKey: fuseObj.userData?.roomKey,
      room: fuseObj.userData?.room,
      spot: fuseObj.userData?.spot,
      collected: Boolean(fuseObj.userData?.collected),
      pos: fuseObj.position.clone(),
    }));
  }

  getProximityRadiationBoost(playerPos) {
    let nearestDist = 999;
    this.uncollectedFuses.forEach((f) => {
      if (!f.userData.collected) {
        const d = playerPos.distanceTo(f.position);
        if (d < nearestDist) nearestDist = d;
      }
    });

    if (nearestDist < 5.5) {
      const intensity = Math.max(0, 1.0 - nearestDist / 5.5);
      return {
        nearestDist,
        radiationBoost: Math.round(Math.pow(intensity, 1.35) * 680),
      };
    }
    return { nearestDist, radiationBoost: 0 };
  }

  getNearbyInteractable(playerPos) {
    let closest = null;
    let minDist = 2.6;

    this.uncollectedFuses.forEach((f) => {
      if (!f.userData.collected) {
        const d = playerPos.distanceTo(f.position);
        if (d < minDist) {
          minDist = d;
          closest = { type: 'fuse', target: f, dist: d };
        }
      }
    });

    this.droppedFlashlights.forEach((df) => {
      const d = playerPos.distanceTo(df.position);
      if (d < minDist) {
        minDist = d;
        closest = { type: 'flashlight', target: df, dist: d };
      }
    });

    this.droppedFuses.forEach((dfuse) => {
      const d = playerPos.distanceTo(dfuse.position);
      if (d < minDist) {
        minDist = d;
        closest = { type: 'dropped_fuse', target: dfuse, dist: d };
      }
    });

    return closest;
  }

  interact(playerPos, flashlightSystem) {
    const nearby = this.getNearbyInteractable(playerPos);
    if (!nearby) return null;

    if (nearby.type === 'fuse') {
      if (this.heldItem !== 'flashlight') {
        return 'HANDS FULL // PICK UP FLASHLIGHT [E] TO DROP FUSE';
      }
      const fuse = nearby.target;
      fuse.userData.collected = true;
      fuse.visible = false;
      this.scene.remove(fuse);

      this.heldItem = 'fuse';
      if (flashlightSystem) {
        flashlightSystem.viewmodelGroup.visible = false;
        flashlightSystem.spotLight.intensity = 0;
        flashlightSystem.ambientSpill.intensity = 0;
      }
      this.fuseViewmodelGroup.visible = true;

      const flashlightGroundMesh = this._createDroppedFlashlightMesh(flashlightSystem);
      flashlightGroundMesh.position.set(playerPos.x, playerPos.y + 0.005, playerPos.z);
      flashlightGroundMesh.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(flashlightGroundMesh);
      this.droppedFlashlights.push({
        mesh: flashlightGroundMesh,
        position: flashlightGroundMesh.position.clone(),
      });

      this.audioManager?.playFlashlightClick?.(false);
      return 'PICKED UP FUSE // FLASHLIGHT DROPPED';
    } else if (nearby.type === 'flashlight') {
      const df = nearby.target;
      this.scene.remove(df.mesh);
      this.droppedFlashlights = this.droppedFlashlights.filter((item) => item !== df);

      const wasHoldingFuse = this.heldItem === 'fuse';
      this.heldItem = 'flashlight';
      this.fuseViewmodelGroup.visible = false;
      if (flashlightSystem) {
        flashlightSystem.viewmodelGroup.visible = true;
        flashlightSystem._updateLightIntensity?.();
      }

      if (wasHoldingFuse) {
        const droppedFuseMesh = this.createFuseMesh(false);
        droppedFuseMesh.position.set(playerPos.x, playerPos.y + 0.045, playerPos.z);
        this.scene.add(droppedFuseMesh);
        this.droppedFuses.push({
          mesh: droppedFuseMesh,
          position: droppedFuseMesh.position.clone(),
        });
      }

      this.audioManager?.playFlashlightClick?.(true);
      return 'PICKED UP FLASHLIGHT // FUSE PLACED ON GROUND';
    } else if (nearby.type === 'dropped_fuse') {
      if (this.heldItem !== 'flashlight') {
        return 'HANDS FULL // PICK UP FLASHLIGHT [E] TO DROP FUSE';
      }
      const dfuse = nearby.target;
      this.scene.remove(dfuse.mesh);
      this.droppedFuses = this.droppedFuses.filter((item) => item !== dfuse);

      this.heldItem = 'fuse';
      if (flashlightSystem) {
        flashlightSystem.viewmodelGroup.visible = false;
        flashlightSystem.spotLight.intensity = 0;
        flashlightSystem.ambientSpill.intensity = 0;
      }
      this.fuseViewmodelGroup.visible = true;

      const flashlightGroundMesh = this._createDroppedFlashlightMesh(flashlightSystem);
      flashlightGroundMesh.position.set(playerPos.x, playerPos.y + 0.005, playerPos.z);
      flashlightGroundMesh.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(flashlightGroundMesh);
      this.droppedFlashlights.push({
        mesh: flashlightGroundMesh,
        position: flashlightGroundMesh.position.clone(),
      });

      this.audioManager?.playFlashlightClick?.(false);
      return 'PICKED UP FUSE';
    }

    return null;
  }

  /**
   * Consumes the currently held electronic fuse (e.g. when socketing into Sector 5 Master Receptacle)
   * and restores the player's flashlight viewmodel.
   * @param {import('./Flashlight.js').Flashlight | null} flashlightSystem
   * @returns {boolean}
   */
  consumeHeldFuse(flashlightSystem = null) {
    if (this.heldItem !== 'fuse') return false;
    this.heldItem = 'flashlight';
    this.fuseViewmodelGroup.visible = false;
    if (flashlightSystem) {
      flashlightSystem.viewmodelGroup.visible = true;
      flashlightSystem._updateLightIntensity?.();
    }
    this.audioManager?.playFlashlightClick?.(true);
    return true;
  }

  _createDroppedFlashlightMesh(flashlightSystem = null) {
    const group = new THREE.Group();
    group.name = 'DroppedFlashlightRoot';

    const meshSlot = new THREE.Group();
    meshSlot.name = 'DroppedFlashlightMeshSlot';
    group.add(meshSlot);
    group.userData.meshSlot = meshSlot;

    const sourceModel = this.flashlightTemplate || flashlightSystem?.modelMesh;
    if (sourceModel) {
      meshSlot.add(
        styleDroppedFlashlightModel(sourceModel.clone(true), {
          targetLength: 0.34,
        })
      );
    } else {
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x282e38, roughness: 0.38, metalness: 0.78 });
      const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 12), bodyMat);
      cylinder.rotation.x = Math.PI / 2;
      cylinder.position.y = 0.025;
      meshSlot.add(cylinder);
    }

    // Subtle localized floor glint so player can clearly locate their dropped 3D flashlight in dark rooms
    const glint = new THREE.PointLight(0xffeedd, 0.85, 2.4, 1.8);
    glint.position.set(0, 0.16, 0.06);
    group.add(glint);

    return group;
  }

  update(_delta, _time) {
    // Hidden world fuses remain grounded and motionless so they blend into nooks & corners
  }
}
