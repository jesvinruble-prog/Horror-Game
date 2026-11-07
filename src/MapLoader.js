/**
 * NUCLEAR OPACITY - MAP LOADER & ENVIRONMENT ARCHITECTURE
 * Handles loading /models/nuclearplant.glb (or /models/map.glb) with automatic Box3 scale normalization,
 * wall-mounted /models/fusebox.glb, shadow traversal, and an immediate high-fidelity procedural fallback.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sector5Interior } from './Sector5Interior.js';

export class MapLoader {
  constructor(scene) {
    this.scene = scene;
    this.mapGroup = new THREE.Group();
    this.mapGroup.name = 'FacilityComplex';
    this.scene.add(this.mapGroup);

    this.colliders = [];
    this.isLoaded = false;
    this.usingFallback = false;

    // Defined spawn coordinates: Guaranteed open outdoor courtyard outside building interiors
    this.playerSpawn = new THREE.Vector3(35, 6.46, 65);   // South Delivery Courtyard

    // Multiple outdoor spawn vantage points outside all structures
    this.outdoorSpawns = [
      { name: 'South Delivery Courtyard', pos: new THREE.Vector3(35, 6.46, 65), yaw: -0.1 },
      { name: 'Main Gate Access Road', pos: new THREE.Vector3(0, 6.46, 95), yaw: 0.0 },
      { name: 'East Transformer Perimeter', pos: new THREE.Vector3(45, 6.46, 25), yaw: -Math.PI / 4 },
      { name: 'West Exterior Walkway', pos: new THREE.Vector3(-35, 6.46, 70), yaw: 0.1 }
    ];
    this.currentSpawnIndex = 0;

    // Interactive fusebox reference
    this.fuseboxMesh = null;
    this.reactorBeacon = null;

    // Sector 5 Logistics Depot Entrance Door & Abyss Interior
    this.sector5Interior = null;
    this.sector5DoorMesh = null;
    this.sector5DoorMat = null;
    this.sector5DoorLight = null;

    // Catwalk mesh list for footstep audio determination
    this.catwalkMeshes = new Set();
  }

  /**
   * Loads the map GLB (/models/nuclearplant.glb or /models/map.glb) or creates procedural fallback.
   * @param {string} [preferredUrl] - Path to GLB file
   * @param {Function} [onProgress]
   * @returns {Promise<THREE.Group>}
   */
  async load(preferredUrl = '/models/nuclearplant.glb', onProgress = null) {
    const loader = new GLTFLoader();

    // Priority list of paths to check for the facility model
    const candidateUrls = [
      preferredUrl,
      '/models/nuclearplant.glb',
      '/nuclearplant.glb',
      '/models/map.glb',
      '/map.glb'
    ];

    let gltfResult = null;

    for (const url of candidateUrls) {
      try {
        gltfResult = await new Promise((resolve, reject) => {
          loader.load(
            url,
            (gltf) => resolve(gltf),
            (xhr) => {
              if (onProgress && xhr.total) {
                onProgress(xhr.loaded / xhr.total);
              }
            },
            (err) => reject(err)
          );
        });
        if (gltfResult && gltfResult.scene) {
          console.log(`Successfully loaded facility model from: ${url}`);
          break;
        }
      } catch {
        // Try next candidate
      }
    }

    if (gltfResult && gltfResult.scene) {
      this._processGltfModel(gltfResult.scene);
      this.isLoaded = true;
      this._loadFuseboxModel(74.5, 1.8, 28);
      return this.mapGroup;
    } else {
      console.warn('Map GLB unavailable; generating procedural nuclear facility complex.');
      this._buildProceduralFacility();
      this.usingFallback = true;
      this.isLoaded = true;
      this._loadFuseboxModel(74.5, 1.8, 28);
      this._loadAndPlaceBloodSplatters(6.36);
      return this.mapGroup;
    }
  }

  /**
   * Processes loaded GLTF model, centers it, and auto-scales to 260 units wide.
   * @param {THREE.Group} model
   */
  _processGltfModel(model) {
    // 1. Compute initial bounding box and auto-scale to 260 units on X/Z
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const center = new THREE.Vector3();
    box.getCenter(center);

    // Target width on X/Z plane: 260 units
    const maxDimXZ = Math.max(size.x, size.z);
    const targetScale = maxDimXZ > 0 ? 260 / maxDimXZ : 1.0;
    model.scale.setScalar(targetScale);

    // Recompute after scaling to center on X/Z and align ground
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);

    model.position.x = -scaledCenter.x;
    model.position.z = -scaledCenter.z;
    // Align lowest vertex flush to y = 0
    model.position.y = -scaledBox.min.y;

    // Force world matrix calculation so bounding boxes are accurate
    model.updateMatrixWorld(true);

    // PBR traversal, double-sided materials, and ground analysis
    let detectedGrassY = 2.0;

    model.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = true;
        if (child.geometry) {
          if (!child.geometry.boundingSphere) child.geometry.computeBoundingSphere();
          if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        }

        // Check if this is the black door for Sector 5 (Cube.008)
        if (child.name.includes('Cube.008')) {
          const cleanDoorMat = new THREE.MeshBasicMaterial({
            color: 0xf5f5f5,
            side: THREE.DoubleSide,
            toneMapped: false
          });
          child.material = cleanDoorMat;
          child.castShadow = false;
          this.sector5DoorMesh = child;
          this.sector5DoorMat = cleanDoorMat;
        } else if (child.material) {
          if (Array.isArray(child.material)) {
            child.material.forEach((mat) => this._tunePbrMaterial(mat));
          } else {
            this._tunePbrMaterial(child.material);
          }
        }
        this.colliders.push(child);

        const nameLower = (child.name || '').toLowerCase();
        const isGround = nameLower.includes('grass') || nameLower.includes('earth') || nameLower.includes('sol') || nameLower.includes('ground');
        if (isGround) {
          const childBox = new THREE.Box3().setFromObject(child);
          if (childBox.max.y > detectedGrassY) {
            detectedGrassY = childBox.max.y;
          }
        }
      }
    });

    this.mapGroup.add(model);

    // 2. Invisible sub-bedrock safety floor (prevents void drops without rendering any visible black geometry)
    const safetyFloorGeo = new THREE.PlaneGeometry(500, 500);
    const safetyFloorMat = new THREE.MeshBasicMaterial({ visible: false });
    const safetyFloor = new THREE.Mesh(safetyFloorGeo, safetyFloorMat);
    safetyFloor.rotation.x = -Math.PI / 2;
    safetyFloor.position.y = -2.0;
    this.mapGroup.add(safetyFloor);
    this.colliders.push(safetyFloor);

    // 3. PERIMETER SECURITY CONTAINMENT FENCES (snapped flush to map ends with zero gap)
    this._loadAndPlacePerimeterFences(detectedGrassY, {
      minX: -77.40,
      maxX: 76.20,
      minZ: -128.40,
      maxZ: 125.20,
      nx: 43,
      nz: 71
    });

    // 3.5. Sector 5 Architectural Security Entrance Portal
    // User request: remove the ugly billboard white glow that follows the flashlight, make the door clean and crisp.
    const doorPortalGroup = new THREE.Group();
    doorPortalGroup.name = 'Sector5ExteriorDoorPortal';
    doorPortalGroup.position.set(40.38, 7.25, 29.20);

    // Architectural Door Leaf: Clean solid white entrance portal (anchored to building facade, zero billboards)
    const doorLeafMat = new THREE.MeshBasicMaterial({
      color: 0xfafafa,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    const doorLeafGeo = new THREE.PlaneGeometry(1.60, 2.70);
    const doorLeafMesh = new THREE.Mesh(doorLeafGeo, doorLeafMat);
    doorLeafMesh.position.set(0, 0, 0.01);
    doorPortalGroup.add(doorLeafMesh);

    // Industrial Dark Steel Door Frame Trim (header + side jambs + threshold)
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x181c22,
      roughness: 0.60,
      metalness: 0.70
    });
    // Top header
    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.16, 0.22), frameMat);
    topFrame.position.set(0, 1.43, 0.10);
    doorPortalGroup.add(topFrame);

    // Left jamb
    const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.70, 0.22), frameMat);
    leftFrame.position.set(-0.875, 0, 0.10);
    doorPortalGroup.add(leftFrame);

    // Right jamb
    const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.70, 0.22), frameMat);
    rightFrame.position.set(0.875, 0, 0.10);
    doorPortalGroup.add(rightFrame);

    // Concrete Door Threshold Step
    const stepMat = new THREE.MeshStandardMaterial({
      color: 0x424850,
      roughness: 0.90,
      metalness: 0.05
    });
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.65), stepMat);
    stepMesh.position.set(0, -1.35, 0.32);
    doorPortalGroup.add(stepMesh);
    this.colliders.push(stepMesh);

    // Industrial Bulkhead Luminaire Fixture above door (casts soft warm-white ground pool)
    const luminaireHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.50, 0.14, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.5, metalness: 0.8 })
    );
    luminaireHousing.position.set(0, 1.62, 0.22);
    doorPortalGroup.add(luminaireHousing);

    const luminaireLens = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.04, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    luminaireLens.position.set(0, 1.55, 0.22);
    doorPortalGroup.add(luminaireLens);

    // Local, gentle doorway light (fixed in world space, does NOT wash out scene or follow camera)
    this.sector5DoorLight = new THREE.PointLight(0xf2f6ff, 1.2, 5.5);
    this.sector5DoorLight.position.set(0, 1.45, 0.45);
    doorPortalGroup.add(this.sector5DoorLight);

    this.mapGroup.add(doorPortalGroup);

    // 3.55. Architectural Foundation Plinths & Stem Walls
    // Permanently seals all floating gaps beneath facility buildings, generator halls, and structures
    this._sealStructureFoundations(model, detectedGrassY);

    // 3.6. Build Sector 5 Interior warehouse out in the abyss (X: 400, Y: 30, Z: 400)
    this.sector5Interior = new Sector5Interior(this.scene, this.colliders);

    // 4. Atmospheric lighting & beacons
    this._addAtmosphericProps();

    // 5. Compute safe player spawn
    this._updatePlayerSpawn(detectedGrassY);

    // 6. Deploy 3D blood splatter model and environmental decals across the abandoned facility
    this._loadAndPlaceBloodSplatters(detectedGrassY);
  }

  /**
   * Seals gaps beneath all facility buildings, annexes, electrical substations,
   * fuel bays, perimeter walls, and cargo containers by constructing solid,
   * realistic industrial concrete foundation plinths that embed deeply into the ground.
   * @param {THREE.Group} model
   * @param {number} baseGroundY
   */
  _sealStructureFoundations(model, baseGroundY) {
    const foundationGroup = new THREE.Group();
    foundationGroup.name = 'FacilityFoundationPlinths';

    const foundationMat = new THREE.MeshStandardMaterial({
      color: 0x363d45,
      roughness: 0.88,
      metalness: 0.08,
      name: 'IndustrialFoundationConcrete'
    });

    // Curated primary facility building structures that had floating gaps in the source model
    const curatedStructures = [
      // Generator Annex Building (Cube040 - shown in user images image_07673089.png and image_dbcf84f8.png)
      // Original wall base sat at Y = 6.921 with a 0.49m gap above grass at Y = 6.43
      {
        name: 'GeneratorBuilding_Cube040_Foundation',
        minX: 16.50, maxX: 29.38,
        minZ: -57.75, maxZ: 22.25,
        topY: 7.10,
        bottomY: 5.20
      },
      // Electrical Transformer Substation / Switchgear (Cube073)
      // Original base sat at Y = 7.518 with a 1.09m gap above grass at Y = 6.43
      {
        name: 'TransformerSubstation_Cube073_Foundation',
        minX: 46.80, maxX: 53.20,
        minZ: 43.40, maxZ: 46.90,
        topY: 7.68,
        bottomY: 5.20
      },
      // Spent Fuel Pool & Maintenance Bay North (piscine_et_maintenance_réacteur_B)
      // Base sat at Y = 6.606 with gap above ground at Y = 6.364
      {
        name: 'SpentFuelBay_North_Foundation',
        minX: -7.00, maxX: 28.20,
        minZ: 2.60, maxZ: 21.10,
        topY: 6.78,
        bottomY: 5.20
      },
      // Spent Fuel Pool & Maintenance Bay South (piscine_et_maintenance_réacteur_B001)
      {
        name: 'SpentFuelBay_South_Foundation',
        minX: -7.00, maxX: 28.20,
        minZ: -33.90, maxZ: -15.40,
        topY: 6.78,
        bottomY: 5.20
      },
      // West Perimeter Retaining Wall (Cube049)
      {
        name: 'WestPerimeterWall_Cube049_Foundation',
        minX: -64.75, maxX: -64.05,
        minZ: -36.10, maxZ: 125.80,
        topY: 6.78,
        bottomY: 5.20
      },
      // North-West Perimeter Retaining Wall (Cube050)
      {
        name: 'NorthWestPerimeterWall_Cube050_Foundation',
        minX: -64.75, maxX: -64.05,
        minZ: -129.00, maxZ: -57.50,
        topY: 6.78,
        bottomY: 5.20
      },
      // Outer Security Retaining Wall (Cube007)
      {
        name: 'OuterSecurityWall_Cube007_Foundation',
        minX: -65.30, maxX: -64.90,
        minZ: -36.10, maxZ: 118.30,
        topY: 6.80,
        bottomY: 5.20
      },
      // Outer Security Retaining Wall North (Cube009)
      {
        name: 'OuterSecurityWall_Cube009_Foundation',
        minX: -65.30, maxX: -64.90,
        minZ: -128.70, maxZ: -64.10,
        topY: 6.80,
        bottomY: 5.20
      },
      // Cargo Storage Containers on West Exterior Walkway (Cube012, 013, 014, 016, 028, 037, 038, 039)
      {
        name: 'CargoContainer_Pads_Row1',
        minX: -43.2, maxX: -15.8,
        minZ: 53.5, maxZ: 56.1,
        topY: 6.55,
        bottomY: 5.20
      },
      {
        name: 'CargoContainer_Pads_Row2',
        minX: -40.6, maxX: -13.8,
        minZ: 56.0, maxZ: 58.4,
        topY: 6.55,
        bottomY: 5.20
      },
      // Delivery Truck Parking Concrete Pads (Courtyard Logistics)
      {
        name: 'LogisticsTruck_Pads_Courtyard',
        minX: 12.0, maxX: 22.2,
        minZ: 46.0, maxZ: 70.8,
        topY: 6.48,
        bottomY: 5.20
      },
      // Delivery Depot Side Truck Pad
      {
        name: 'LogisticsTruck_Pads_Depot',
        minX: 17.4, maxX: 25.4,
        minZ: 33.2, maxZ: 43.0,
        topY: 6.48,
        bottomY: 5.20
      }
    ];

    curatedStructures.forEach((item) => {
      const width = item.maxX - item.minX;
      const depth = item.maxZ - item.minZ;
      const height = item.topY - item.bottomY;
      const centerX = (item.minX + item.maxX) / 2;
      const centerZ = (item.minZ + item.maxZ) / 2;
      const centerY = (item.topY + item.bottomY) / 2;

      const geo = new THREE.BoxGeometry(width, height, depth);
      const mesh = new THREE.Mesh(geo, foundationMat);
      mesh.name = item.name;
      mesh.position.set(centerX, centerY, centerZ);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      foundationGroup.add(mesh);
      this.colliders.push(mesh);
    });

    // Dynamic scanning pass: Automatically detects any remaining mesh whose bottom sits above terrain ground
    // and builds form-fitting foundations
    const sealedParents = new Set([
      'Cube040', 'Cube073', 'piscine_et_maintenance_réacteur_B',
      'piscine_et_maintenance_réacteur_B001', 'Cube049', 'Cube050',
      'Cube007', 'Cube009', 'Cube012', 'Cube013', 'Cube014',
      'Cube016', 'Cube028', 'Cube037', 'Cube038', 'Cube039',
      'camion003', 'camion004', 'camion005', 'camion006', 'camion007'
    ]);

    model.traverse((child) => {
      if (!child.isMesh || !child.visible) return;
      if (child.name.includes('fence') || child.name.includes('blood') || child.name.includes('Cylinder') || child.name.includes('Icosphere')) return;
      if (child.parent && sealedParents.has(child.parent.name)) return;

      const box = new THREE.Box3().setFromObject(child);
      const sx = box.max.x - box.min.x;
      const sz = box.max.z - box.min.z;
      // Only process architectural objects with physical area
      if (sx < 2.0 || sz < 2.0) return;
      if (box.min.x < -120 || box.max.x > 120 || box.min.z < -150 || box.max.z > 150) return;

      // Check if elevated between ground and ceiling
      if (box.min.y > baseGroundY + 0.05 && box.min.y < 8.5) {
        const topY = box.min.y + 0.10;
        const bottomY = 5.60;
        const width = sx + 0.04;
        const depth = sz + 0.04;
        const height = topY - bottomY;
        const centerX = (box.min.x + box.max.x) / 2;
        const centerZ = (box.min.z + box.max.z) / 2;
        const centerY = (topY + bottomY) / 2;

        const dynGeo = new THREE.BoxGeometry(width, height, depth);
        const dynMesh = new THREE.Mesh(dynGeo, foundationMat);
        dynMesh.name = `AutoFoundation_${child.name}`;
        dynMesh.position.set(centerX, centerY, centerZ);
        dynMesh.castShadow = true;
        dynMesh.receiveShadow = true;
        foundationGroup.add(dynMesh);
        this.colliders.push(dynMesh);
      }
    });

    this.mapGroup.add(foundationGroup);
  }

  _tunePbrMaterial(mat) {
    if (!mat) return;

    // Double-sided to eliminate backface-culled see-through faces
    mat.side = THREE.DoubleSide;

    // Enable environment reflections and specular response with dark shadow preservation
    if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
      mat.envMapIntensity = 0.2;
    }

    // Preserve texture map colors if present
    if (mat.map) {
      mat.map.colorSpace = THREE.SRGBColorSpace;
      if (mat.color) {
        mat.color.setRGB(1.0, 1.0, 1.0);
      }
      return;
    }

    // Material-specific vivid color mapping based on GLTF material names
    const nameLower = (mat.name || '').toLowerCase();

    // 1. Foliage & Trees: Vibrant pine needles and deciduous leaves
    if (nameLower.includes('green') || nameLower.includes('leaf') || nameLower.includes('foliage') || nameLower.includes('arbre')) {
      mat.color.setRGB(0.12, 0.46, 0.16);
      mat.roughness = 0.72;
      mat.metalness = 0.0;
      return;
    }

    // 2. Tree Trunks & Timber: Warm natural wood bark
    if (nameLower.includes('brown') || nameLower.includes('wood') || nameLower.includes('tronc') || nameLower.includes('bark')) {
      mat.color.setRGB(0.36, 0.20, 0.10);
      mat.roughness = 0.85;
      mat.metalness = 0.0;
      return;
    }

    // 3. Grass: Lush vibrant green lawn / courtyard grass
    if (nameLower.includes('grass') || nameLower.includes('herbe') || nameLower.includes('pelouse')) {
      mat.color.setRGB(0.18, 0.54, 0.16);
      mat.roughness = 0.80;
      mat.metalness = 0.0;
      return;
    }

    // 4. Earth / Dirt / Soil: Rich dark loam
    if (nameLower.includes('earth') || nameLower.includes('dirt') || nameLower.includes('soil') || nameLower.includes('terre')) {
      mat.color.setRGB(0.24, 0.15, 0.09);
      mat.roughness = 0.88;
      mat.metalness = 0.0;
      return;
    }

    // 5. Sand & Gravel paths: Warm golden earth
    if (nameLower.includes('sand') || nameLower.includes('sable') || nameLower.includes('gravel')) {
      mat.color.setRGB(0.70, 0.63, 0.44);
      mat.roughness = 0.82;
      mat.metalness = 0.0;
      return;
    }

    // 6. Windows: Translucent cyan reflective facility glass
    if (nameLower.includes('window') || nameLower.includes('glass') || nameLower.includes('vitre')) {
      mat.color.setRGB(0.35, 0.75, 0.86);
      mat.roughness = 0.15;
      mat.metalness = 0.10;
      return;
    }

    // 7. Caution Yellow: High-contrast safety yellow (cranes, railings, barrels)
    if (nameLower.includes('yellow') || nameLower.includes('jaune') || nameLower.includes('hazard')) {
      mat.color.setRGB(0.95, 0.76, 0.12);
      mat.roughness = 0.60;
      mat.metalness = 0.05;
      return;
    }

    // 8. Industrial Blue: Clean vibrant cobalt
    if (nameLower.includes('blue') || nameLower.includes('bleu')) {
      mat.color.setRGB(0.10, 0.42, 0.88);
      mat.roughness = 0.65;
      mat.metalness = 0.05;
      return;
    }

    // 9. Alert Red & Reactor accents
    if (nameLower.includes('dark_red') || nameLower.includes('dark red')) {
      mat.color.setRGB(0.60, 0.15, 0.13);
      mat.roughness = 0.65;
      mat.metalness = 0.05;
      return;
    }
    if (nameLower.includes('red') || nameLower.includes('rouge') || nameLower === 'material') {
      mat.color.setRGB(0.85, 0.10, 0.08);
      mat.roughness = 0.55;
      mat.metalness = 0.05;
      return;
    }

    // 10. Emissive Lights / Headlights / Beacons
    if (nameLower.includes('missif') || nameLower.includes('phare') || nameLower.includes('lamp') || nameLower.includes('light')) {
      mat.color.setRGB(1.0, 0.95, 0.85);
      if (mat.emissive) {
        mat.emissive.setRGB(0.95, 0.80, 0.40);
        mat.emissiveIntensity = 1.4;
      }
      return;
    }

    // 11. Concrete: Realistic weathered pavement grey
    if (nameLower.includes('concrete') || nameLower.includes('beton')) {
      mat.color.setRGB(0.52, 0.54, 0.56);
      mat.roughness = 0.82;
      mat.metalness = 0.05;
      return;
    }

    // 12. Metallic: Structural steel, silos, aluminum vents
    if (nameLower.includes('metallic') || nameLower.includes('metal') || nameLower.includes('acier')) {
      mat.color.setRGB(0.78, 0.80, 0.84);
      mat.roughness = 0.45;
      mat.metalness = 0.70;
      return;
    }

    // 13. Security wire mesh / chain link
    if (nameLower.includes('wire') || nameLower.includes('mesh') || nameLower.includes('grillage')) {
      mat.color.setRGB(0.38, 0.40, 0.42);
      mat.roughness = 0.65;
      mat.metalness = 0.45;
      return;
    }

    // 14. Barriers / Railings
    if (nameLower.includes('barri') || nameLower.includes('fence')) {
      mat.color.setRGB(0.82, 0.82, 0.82);
      mat.roughness = 0.55;
      mat.metalness = 0.30;
      return;
    }

    // 15. Black / Tires / Cables: Soft charcoal tone with visible 3D shape, avoiding flat black voids without desaturating colors
    if (nameLower.includes('black') || nameLower.includes('noir') || nameLower.includes('cable') || nameLower.includes('pneu')) {
      mat.color.setRGB(0.12, 0.13, 0.15);
      mat.roughness = 0.75;
      mat.metalness = 0.15;
      return;
    }

    // 16. Fallback: If material already has a color, ensure it is not pitch black while strictly preserving its natural saturation and hue
    if (mat.color) {
      const maxChannel = Math.max(mat.color.r, mat.color.g, mat.color.b);
      if (maxChannel < 0.08) {
        // Only scale up proportional brightness, NEVER set channels equal
        mat.color.multiplyScalar(0.12 / Math.max(maxChannel, 0.01));
      }
    }
  }


  /**
   * Loads /models/fusebox.glb or creates procedural wall breaker.
   */
  _loadFuseboxModel(x, y, z) {
    const fuseboxGroup = new THREE.Group();
    fuseboxGroup.name = 'BreakerFusebox';
    fuseboxGroup.position.set(x, y, z);

    const loader = new GLTFLoader();
    const candidateUrls = ['/models/fusebox.glb', '/fusebox.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        this._buildProceduralFusebox(fuseboxGroup);
        return;
      }
      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const sz = new THREE.Vector3();
          box.getSize(sz);
          const maxD = Math.max(sz.x, sz.y, sz.z);
          // Scale to ~1.3m tall
          const scale = maxD > 0 ? 1.3 / maxD : 1.0;
          model.scale.setScalar(scale);

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              if (child.material) {
                child.material.roughness = 0.55;
                child.material.metalness = 0.65;
              }
            }
          });

          fuseboxGroup.add(model);

          // Add glowing high-voltage indicator lamp
          const indicator = new THREE.Mesh(
            new THREE.SphereGeometry(0.05, 8, 8),
            new THREE.MeshStandardMaterial({
              color: 0xff3300,
              emissive: 0xff2200,
              emissiveIntensity: 3.0,
            })
          );
          indicator.position.set(0, 0.45, 0.15);
          fuseboxGroup.add(indicator);

          const indLight = new THREE.PointLight(0xff2200, 0.4, 4);
          indLight.position.set(0, 0.45, 0.25);
          fuseboxGroup.add(indLight);
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);

    this.fuseboxMesh = fuseboxGroup;
    this.mapGroup.add(fuseboxGroup);
  }

  _buildProceduralFusebox(group) {
    const boxBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.3, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x323a46, roughness: 0.6, metalness: 0.6 })
    );
    boxBody.castShadow = true;
    group.add(boxBody);

    const indicator = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.04, 8),
      new THREE.MeshStandardMaterial({ color: 0xff3300, emissive: 0xff1100, emissiveIntensity: 2.5 })
    );
    indicator.rotation.x = Math.PI / 2;
    indicator.position.set(0.2, 0.35, 0.24);
    group.add(indicator);
  }

  /**
   * Procedural nuclear facility fallback if GLB is absent.
   */
  _buildProceduralFacility() {
    const industrialGrayMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.88,
      metalness: 0.15,
    });

    const reinforcedConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x282f38,
      roughness: 0.92,
      metalness: 0.08,
    });

    const weatheredMetalMat = new THREE.MeshStandardMaterial({
      color: 0x3d434d,
      roughness: 0.65,
      metalness: 0.55,
    });

    const catwalkGrateMat = new THREE.MeshStandardMaterial({
      color: 0x2a333f,
      roughness: 0.6,
      metalness: 0.7,
    });

    const hazardStripeMat = new THREE.MeshStandardMaterial({
      color: 0xd98b14,
      roughness: 0.7,
      metalness: 0.2,
    });

    // 1. Massive Courtyard Ground Foundation (280 x 280)
    const groundGeo = new THREE.BoxGeometry(280, 2, 280);
    const groundMesh = new THREE.Mesh(groundGeo, reinforcedConcreteMat);
    groundMesh.position.set(0, -1, 0);
    groundMesh.receiveShadow = true;
    this.mapGroup.add(groundMesh);
    this.colliders.push(groundMesh);

    // 2. AREA 4: REACTOR CONTAINMENT BUILDING & COOLING TOWER (Center: 0, 0, -10)
    const reactorGroup = new THREE.Group();
    reactorGroup.position.set(0, 0, -10);

    const reactorBaseGeo = new THREE.CylinderGeometry(24, 26, 32, 24);
    const reactorBase = new THREE.Mesh(reactorBaseGeo, reinforcedConcreteMat);
    reactorBase.position.y = 16;
    reactorBase.castShadow = true;
    reactorBase.receiveShadow = true;
    reactorGroup.add(reactorBase);
    this.colliders.push(reactorBase);

    const domeGeo = new THREE.SphereGeometry(24, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const dome = new THREE.Mesh(domeGeo, industrialGrayMat);
    dome.position.y = 32;
    dome.castShadow = true;
    reactorGroup.add(dome);

    const coolingTowerGeo = new THREE.CylinderGeometry(18, 28, 48, 24, 1, true);
    const coolingTower = new THREE.Mesh(coolingTowerGeo, reinforcedConcreteMat);
    coolingTower.position.set(0, 24, -36);
    coolingTower.castShadow = true;
    coolingTower.receiveShadow = true;
    reactorGroup.add(coolingTower);
    this.colliders.push(coolingTower);

    // Red sector alarm beacon atop dome
    const beaconGeo = new THREE.CylinderGeometry(0.8, 0.8, 2, 12);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff1e1e,
      emissive: 0xff0000,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });
    this.reactorBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    this.reactorBeacon.position.set(0, 56.5, 0);
    reactorGroup.add(this.reactorBeacon);

    const beaconLight = new THREE.PointLight(0xff1111, 2.0, 45);
    beaconLight.position.set(0, 58, 0);
    reactorGroup.add(beaconLight);

    this.mapGroup.add(reactorGroup);

    // 3. AREA 1: TURBINE HALL (x: -60, z: 40)
    const turbineGroup = this._createFacilityBuilding(
      'Area 1: Turbine Hall',
      50, 18, 70,
      -60, 40,
      weatheredMetalMat,
      hazardStripeMat
    );
    this.mapGroup.add(turbineGroup);

    // 4. AREA 2: CONTROL HUB (x: 55, z: -45)
    const controlGroup = this._createFacilityBuilding(
      'Area 2: Control Hub',
      42, 14, 55,
      55, -45,
      reinforcedConcreteMat,
      industrialGrayMat
    );
    this.mapGroup.add(controlGroup);

    // 5. AREA 3: SPENT FUEL STORAGE (x: -65, z: -55)
    const wasteGroup = this._createFacilityBuilding(
      'Area 3: Spent Fuel Storage',
      45, 12, 45,
      -65, -55,
      industrialGrayMat,
      reinforcedConcreteMat
    );
    this.mapGroup.add(wasteGroup);

    // 6. AREA 5: LOADING BAY & DOCKS (x: 75, z: 15) - Player Spawn Zone
    const loadingGroup = this._createLoadingBay(75, 15, reinforcedConcreteMat, weatheredMetalMat, hazardStripeMat);
    this.mapGroup.add(loadingGroup);

    // 7. ELEVATED METAL CATWALKS & RAMPS (y = 3.6m)
    this._createCatwalkNetwork(catwalkGrateMat, weatheredMetalMat);

    // 8. INDUSTRIAL PIPE NETWORK
    this._createPipes(weatheredMetalMat);

    // 9. PERIMETER SECURITY FENCES (Boundary 260 units)
    this._loadAndPlacePerimeterFences(2.0, {
      minX: -125.0,
      maxX: 125.0,
      minZ: -125.0,
      maxZ: 125.0,
      nx: 70,
      nz: 70
    });

    // Compute precise player spawn
    this._updatePlayerSpawn();
  }

  _updatePlayerSpawn(groundY = 6.36) {
    const safeGroundY = Math.max(groundY, 6.36);
    // Guaranteed outdoor delivery courtyard outside building interior (13m+ open clearance, open sky above)
    this.playerSpawn.set(35, safeGroundY + 0.1, 65);
    
    this.outdoorSpawns = [
      { name: 'South Delivery Courtyard', pos: new THREE.Vector3(35, safeGroundY + 0.1, 65), yaw: -0.1 },
      { name: 'Main Gate Access Road', pos: new THREE.Vector3(0, safeGroundY + 0.1, 95), yaw: 0.0 },
      { name: 'East Transformer Perimeter', pos: new THREE.Vector3(45, safeGroundY + 0.1, 25), yaw: -Math.PI / 4 },
      { name: 'West Exterior Walkway', pos: new THREE.Vector3(-35, safeGroundY + 0.1, 70), yaw: 0.1 }
    ];
    this.currentSpawnIndex = 0;
    console.log(`Player spawn set to open outdoor courtyard at (${this.playerSpawn.x}, ${this.playerSpawn.y.toFixed(2)}, ${this.playerSpawn.z})`);
  }

  getNextOutdoorSpawn() {
    if (!this.outdoorSpawns || this.outdoorSpawns.length === 0) return null;
    this.currentSpawnIndex = (this.currentSpawnIndex + 1) % this.outdoorSpawns.length;
    return this.outdoorSpawns[this.currentSpawnIndex];
  }

  _createFacilityBuilding(name, width, height, depth, posX, posZ, wallMat, trimMat) {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(posX, 0, posZ);

    const mainGeo = new THREE.BoxGeometry(width, height, depth);
    const mainMesh = new THREE.Mesh(mainGeo, wallMat);
    mainMesh.position.y = height / 2;
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);
    this.colliders.push(mainMesh);

    const roofTrimGeo = new THREE.BoxGeometry(width + 1.2, 1.0, depth + 1.2);
    const roofTrim = new THREE.Mesh(roofTrimGeo, trimMat);
    roofTrim.position.y = height + 0.5;
    roofTrim.castShadow = true;
    group.add(roofTrim);

    const doorGeo = new THREE.BoxGeometry(4.5, 6, 2);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.9, metalness: 0.1 });
    const door = new THREE.Mesh(doorGeo, doorMat);
    door.position.set(0, 3, depth / 2 + 0.05);
    group.add(door);

    const lampLight = new THREE.PointLight(0xffa520, 0.45, 16);
    lampLight.position.set(0, 6.8, depth / 2 + 1.8);
    group.add(lampLight);

    return group;
  }

  _createLoadingBay(posX, posZ, concreteMat, metalMat, hazardMat) {
    const group = new THREE.Group();
    group.name = 'Area 5: Loading Bay';
    group.position.set(posX, 0, posZ);

    const platformGeo = new THREE.BoxGeometry(32, 1.2, 36);
    const platform = new THREE.Mesh(platformGeo, concreteMat);
    platform.position.set(0, 0.6, 0);
    platform.receiveShadow = true;
    platform.castShadow = true;
    group.add(platform);
    this.colliders.push(platform);

    const rampGeo = new THREE.BoxGeometry(10, 1.2, 8);
    const ramp = new THREE.Mesh(rampGeo, concreteMat);
    ramp.position.set(0, 0.6, 22);
    ramp.rotation.x = 0.15;
    ramp.receiveShadow = true;
    group.add(ramp);
    this.colliders.push(ramp);

    const wallGeo = new THREE.BoxGeometry(32, 14, 2);
    const wall = new THREE.Mesh(wallGeo, concreteMat);
    wall.position.set(0, 7, -17);
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    this.colliders.push(wall);

    const sideWallGeo = new THREE.BoxGeometry(2, 14, 36);
    const sideWall = new THREE.Mesh(sideWallGeo, concreteMat);
    sideWall.position.set(16, 7, 0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);
    this.colliders.push(sideWall);

    return group;
  }

  _createCatwalkNetwork(grateMat, railMat) {
    const catwalkGroup = new THREE.Group();
    catwalkGroup.name = 'Catwalks';

    const segments = [
      { start: new THREE.Vector3(58, 3.6, 15), end: new THREE.Vector3(25, 3.6, 15), width: 3.2 },
      { start: new THREE.Vector3(25, 3.6, 15), end: new THREE.Vector3(25, 3.6, -10), width: 3.2 },
      { start: new THREE.Vector3(-25, 3.6, -10), end: new THREE.Vector3(-35, 3.6, 25), width: 3.2 }
    ];

    segments.forEach((seg) => {
      const length = seg.start.distanceTo(seg.end);
      const mid = new THREE.Vector3().addVectors(seg.start, seg.end).multiplyScalar(0.5);

      const walkGeo = new THREE.BoxGeometry(seg.width, 0.3, length);
      const walkMesh = new THREE.Mesh(walkGeo, grateMat);
      walkMesh.position.copy(mid);
      walkMesh.lookAt(seg.end);
      walkMesh.castShadow = true;
      walkMesh.receiveShadow = true;
      catwalkGroup.add(walkMesh);
      this.colliders.push(walkMesh);
      this.catwalkMeshes.add(walkMesh);

      const pillarGeo = new THREE.CylinderGeometry(0.25, 0.25, 3.6, 8);
      const p1 = new THREE.Mesh(pillarGeo, railMat);
      p1.position.set(seg.start.x, 1.8, seg.start.z);
      const p2 = new THREE.Mesh(pillarGeo, railMat);
      p2.position.set(seg.end.x, 1.8, seg.end.z);
      catwalkGroup.add(p1, p2);
    });

    for (let step = 0; step < 12; step++) {
      const stepH = 0.3;
      const stepD = 0.8;
      const stepMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.0, stepH, stepD),
        grateMat
      );
      stepMesh.position.set(58 + (step * stepD), (step + 0.5) * stepH, 15);
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      catwalkGroup.add(stepMesh);
      this.colliders.push(stepMesh);
      this.catwalkMeshes.add(stepMesh);
    }

    this.mapGroup.add(catwalkGroup);
  }

  _createPipes(metalMat) {
    const pipeGroup = new THREE.Group();
    const pipeGeo = new THREE.CylinderGeometry(0.8, 0.8, 70, 12);
    
    const p1 = new THREE.Mesh(pipeGeo, metalMat);
    p1.rotation.x = Math.PI / 2;
    p1.position.set(-30, 8.5, 15);
    p1.castShadow = true;
    pipeGroup.add(p1);

    this.mapGroup.add(pipeGroup);
  }

  /**
   * Deploys the perimeter security fence model (/models/fence.glb) around every side
   * and corner of the entire map GLB, calculating precise segment sizing and interlocking
   * 90-degree corner joints.
   */
  _loadAndPlacePerimeterFences(groundY = 6.36, config = null) {
    const minX = config ? config.minX : -77.40;
    const maxX = config ? config.maxX : 76.20;
    const minZ = config ? config.minZ : -128.40;
    const maxZ = config ? config.maxZ : 125.20;
    const nx = config ? config.nx : 43;
    const nz = config ? config.nz : 71;

    const widthX = maxX - minX;
    const widthZ = maxZ - minZ;

    // Native unscaled fence.glb segment dimensions (X: 3.555, Y: 2.481, Z: 0.363)
    const NATIVE_LENGTH = 3.555;
    const segmentLengthX = widthX / nx;
    const segmentLengthZ = widthZ / nz;
    // Scale factor to preserve aspect ratio and exact tiling
    const scaleX = segmentLengthX / NATIVE_LENGTH;
    const scaleZ = segmentLengthZ / NATIVE_LENGTH;

    const totalInstances = (nx * 2) + (nz * 2);
    const fenceGroup = new THREE.Group();
    fenceGroup.name = 'PerimeterFenceSystem';

    // 0. Continuous Reinforced Concrete Foundation Footing / Grade Beam
    // Bridges any terrain boundary edge variations and eliminates any gaps under or behind the fence
    const footingMat = new THREE.MeshStandardMaterial({
      color: 0x333b45,
      roughness: 0.90,
      metalness: 0.10
    });
    const footingDepth = 0.8;
    const footingWidth = 2.0; // 1m on either side of fence center line
    const footingY = groundY - 0.35; // Extends from groundY - 0.75 up to groundY + 0.05

    const northFooting = new THREE.Mesh(
      new THREE.BoxGeometry(widthX + footingWidth * 2, footingDepth, footingWidth),
      footingMat
    );
    northFooting.position.set((minX + maxX) / 2, footingY, minZ);
    northFooting.receiveShadow = true;

    const southFooting = new THREE.Mesh(
      new THREE.BoxGeometry(widthX + footingWidth * 2, footingDepth, footingWidth),
      footingMat
    );
    southFooting.position.set((minX + maxX) / 2, footingY, maxZ);
    southFooting.receiveShadow = true;

    const westFooting = new THREE.Mesh(
      new THREE.BoxGeometry(footingWidth, footingDepth, widthZ + footingWidth * 2),
      footingMat
    );
    westFooting.position.set(minX, footingY, (minZ + maxZ) / 2);
    westFooting.receiveShadow = true;

    const eastFooting = new THREE.Mesh(
      new THREE.BoxGeometry(footingWidth, footingDepth, widthZ + footingWidth * 2),
      footingMat
    );
    eastFooting.position.set(maxX, footingY, (minZ + maxZ) / 2);
    eastFooting.receiveShadow = true;

    [northFooting, southFooting, westFooting, eastFooting].forEach((f) => {
      fenceGroup.add(f);
      this.colliders.push(f);
    });

    // 1. Calculate transformation matrices for all 4 sides and 4 corners
    const matrices = [];
    const dummy = new THREE.Object3D();

    // Side 1: North (Z = minZ) - runs parallel to X from minX to maxX, facing South (+Z)
    for (let i = 0; i < nx; i++) {
      const posX = minX + (i + 0.5) * segmentLengthX;
      dummy.position.set(posX, groundY, minZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(scaleX, scaleX, scaleX);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    // Side 2: South (Z = maxZ) - runs parallel to X from minX to maxX, facing North (-Z)
    for (let i = 0; i < nx; i++) {
      const posX = minX + (i + 0.5) * segmentLengthX;
      dummy.position.set(posX, groundY, maxZ);
      dummy.rotation.set(0, Math.PI, 0);
      dummy.scale.set(scaleX, scaleX, scaleX);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    // Side 3: West (X = minX) - runs parallel to Z from minZ to maxZ, facing East (+X)
    for (let j = 0; j < nz; j++) {
      const posZ = minZ + (j + 0.5) * segmentLengthZ;
      dummy.position.set(minX, groundY, posZ);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(scaleZ, scaleZ, scaleZ);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    // Side 4: East (X = maxX) - runs parallel to Z from minZ to maxZ, facing West (-X)
    for (let j = 0; j < nz; j++) {
      const posZ = minZ + (j + 0.5) * segmentLengthZ;
      dummy.position.set(maxX, groundY, posZ);
      dummy.rotation.set(0, -Math.PI / 2, 0);
      dummy.scale.set(scaleZ, scaleZ, scaleZ);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    // 2. Corner Reinforcement Posts
    // Heavy square steel corner posts with hazard yellow caps at the 4 interlocking 90-degree corners
    const cornerCoords = [
      { x: minX, z: minZ }, // North-West
      { x: maxX, z: minZ }, // North-East
      { x: minX, z: maxZ }, // South-West
      { x: maxX, z: maxZ }, // South-East
    ];

    const cornerPostMat = new THREE.MeshStandardMaterial({
      color: 0x3a424e,
      roughness: 0.65,
      metalness: 0.75
    });
    const cornerCapMat = new THREE.MeshStandardMaterial({
      color: 0xffb000,
      roughness: 0.45,
      metalness: 0.25
    });

    cornerCoords.forEach((pt) => {
      const postGeo = new THREE.BoxGeometry(0.56, 3.2, 0.56);
      const post = new THREE.Mesh(postGeo, cornerPostMat);
      post.position.set(pt.x, groundY + 1.6, pt.z);
      post.castShadow = true;
      post.receiveShadow = true;
      fenceGroup.add(post);

      const capGeo = new THREE.BoxGeometry(0.66, 0.14, 0.66);
      const cap = new THREE.Mesh(capGeo, cornerCapMat);
      cap.position.set(pt.x, groundY + 3.25, pt.z);
      cap.castShadow = true;
      cap.receiveShadow = true;
      fenceGroup.add(cap);
    });

    // 3. Invisible Physical Colliders along the 4 perimeter lines
    const colThickness = 1.2;
    const colHeight = 12.0;

    const northCol = new THREE.Mesh(
      new THREE.BoxGeometry(widthX + colThickness, colHeight, colThickness),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    northCol.position.set((minX + maxX) / 2, groundY + colHeight / 2, minZ);

    const southCol = new THREE.Mesh(
      new THREE.BoxGeometry(widthX + colThickness, colHeight, colThickness),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    southCol.position.set((minX + maxX) / 2, groundY + colHeight / 2, maxZ);

    const westCol = new THREE.Mesh(
      new THREE.BoxGeometry(colThickness, colHeight, widthZ + colThickness),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    westCol.position.set(minX, groundY + colHeight / 2, (minZ + maxZ) / 2);

    const eastCol = new THREE.Mesh(
      new THREE.BoxGeometry(colThickness, colHeight, widthZ + colThickness),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    eastCol.position.set(maxX, groundY + colHeight / 2, (minZ + maxZ) / 2);

    const cols = [northCol, southCol, westCol, eastCol];
    cols.forEach((col) => {
      this.colliders.push(col);
      fenceGroup.add(col);
    });

    // 4. Procedural fallback placeholder while GLB loads
    const proceduralFence = this._createProceduralFenceInstanced(matrices, totalInstances, NATIVE_LENGTH);
    fenceGroup.add(proceduralFence);
    this.mapGroup.add(fenceGroup);

    // 5. Load /models/fence.glb or /fence.glb
    const loader = new GLTFLoader();
    const candidateUrls = ['/models/fence.glb', '/fence.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.log('Perimeter fence: using procedural fallback.');
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          console.log(`Loaded perimeter fence model from: ${candidateUrls[idx]}`);
          gltf.scene.updateMatrixWorld(true);

          const subMeshes = [];
          gltf.scene.traverse((child) => {
            if (child.isMesh) {
              // BAKE child.matrixWorld into geometry to normalize the 0.01 FBX scale
              // This guarantees the geometry has the true 3.55m dimensions instead of 355m raw vertices
              const bakedGeom = child.geometry.clone();
              bakedGeom.applyMatrix4(child.matrixWorld);
              bakedGeom.computeVertexNormals();

              const mat = child.material.clone ? child.material.clone() : child.material;
              mat.side = THREE.DoubleSide;
              mat.envMapIntensity = 0.25;

              subMeshes.push({
                geometry: bakedGeom,
                material: mat,
                name: child.name || ''
              });
            }
          });

          if (subMeshes.length > 0) {
            fenceGroup.remove(proceduralFence);

            subMeshes.forEach((item) => {
              const isWire = item.name.includes('01_01_0');
              const inst = new THREE.InstancedMesh(item.geometry, item.material, totalInstances);
              // Only solid concrete base and metal posts cast shadows to eliminate GPU lag!
              inst.castShadow = !isWire;
              inst.receiveShadow = true;
              inst.frustumCulled = true;
              for (let k = 0; k < totalInstances; k++) {
                inst.setMatrixAt(k, matrices[k]);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              fenceGroup.add(inst);
            });
          }
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  _createProceduralFenceInstanced(matrices, count, segmentLength) {
    const group = new THREE.Group();
    group.name = 'ProceduralFencePlaceholder';

    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x4a5460,
      roughness: 0.85,
      metalness: 0.1
    });

    const postMat = new THREE.MeshStandardMaterial({
      color: 0x6e7888,
      roughness: 0.45,
      metalness: 0.75
    });

    const meshMat = new THREE.MeshStandardMaterial({
      color: 0x8a96a8,
      roughness: 0.5,
      metalness: 0.6,
      wireframe: true
    });

    // 1. Concrete base curb
    const curbGeo = new THREE.BoxGeometry(segmentLength, 0.5, 0.36);
    const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, count);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;

    // 2. Wire mesh panel (no castShadow for performance)
    const wireGeo = new THREE.PlaneGeometry(segmentLength, 2.0);
    const wireInst = new THREE.InstancedMesh(wireGeo, meshMat, count);
    wireInst.castShadow = false;
    wireInst.receiveShadow = true;

    // 3. Top metal rail
    const railGeo = new THREE.CylinderGeometry(0.035, 0.035, segmentLength, 8);
    railGeo.rotateZ(Math.PI / 2);
    const railInst = new THREE.InstancedMesh(railGeo, postMat, count);
    railInst.castShadow = true;
    railInst.receiveShadow = true;

    const curbDummy = new THREE.Object3D();
    const wireDummy = new THREE.Object3D();
    const railDummy = new THREE.Object3D();

    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      m.copy(matrices[i]);
      m.decompose(pos, rot, scl);

      // Curb sits at bottom
      curbDummy.position.set(pos.x, pos.y + 0.25 * scl.y, pos.z);
      curbDummy.quaternion.copy(rot);
      curbDummy.scale.copy(scl);
      curbDummy.updateMatrix();
      curbInst.setMatrixAt(i, curbDummy.matrix);

      // Wire mesh sits in middle
      wireDummy.position.set(pos.x, pos.y + 1.5 * scl.y, pos.z);
      wireDummy.quaternion.copy(rot);
      wireDummy.scale.copy(scl);
      wireDummy.updateMatrix();
      wireInst.setMatrixAt(i, wireDummy.matrix);

      // Rail sits at top
      railDummy.position.set(pos.x, pos.y + 2.5 * scl.y, pos.z);
      railDummy.quaternion.copy(rot);
      railDummy.scale.copy(scl);
      railDummy.updateMatrix();
      railInst.setMatrixAt(i, railDummy.matrix);
    }

    curbInst.instanceMatrix.needsUpdate = true;
    wireInst.instanceMatrix.needsUpdate = true;
    railInst.instanceMatrix.needsUpdate = true;

    group.add(curbInst);
    group.add(wireInst);
    group.add(railInst);

    return group;
  }

  isCatwalkSurface(mesh) {
    if (!mesh) return false;
    let curr = mesh;
    while (curr) {
      if (this.catwalkMeshes.has(curr)) return true;
      curr = curr.parent;
    }
    return false;
  }

  _addAtmosphericProps() {
    const postLight = new THREE.PointLight(0xffeedd, 0.4, 25);
    postLight.position.set(30, 4, 30);
    postLight.castShadow = true;
    this.mapGroup.add(postLight);

    // Glowing red beacon atop plant
    if (!this.reactorBeacon) {
      const beaconGeo = new THREE.CylinderGeometry(0.8, 0.8, 2, 12);
      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xff1e1e,
        emissive: 0xff0000,
        emissiveIntensity: 2.0,
      });
      this.reactorBeacon = new THREE.Mesh(beaconGeo, beaconMat);
      this.reactorBeacon.position.set(0, 48, -10);
      this.mapGroup.add(this.reactorBeacon);

      const beaconLight = new THREE.PointLight(0xff1111, 2.2, 50);
      beaconLight.position.set(0, 50, -10);
      this.mapGroup.add(beaconLight);
    }
  }

  /**
   * Samples true terrain elevation and surface normal at (x, z) to plant decals flush to ground.
   * @param {number} x
   * @param {number} z
   * @param {number} [fallbackY=6.43]
   * @returns {{ y: number, normal: THREE.Vector3 }}
   */
  _sampleGroundHeight(x, z, fallbackY = 6.43) {
    if (!this.colliders || this.colliders.length === 0) {
      return { y: fallbackY, normal: new THREE.Vector3(0, 1, 0) };
    }
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(x, fallbackY + 3.5, z),
      new THREE.Vector3(0, -1, 0),
      0.05,
      12.0
    );
    const hits = raycaster.intersectObjects(this.colliders, true);
    if (hits.length > 0) {
      const hit = hits[0];
      const normal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      return { y: hit.point.y, normal };
    }
    return { y: fallbackY, normal: new THREE.Vector3(0, 1, 0) };
  }

  /**
   * Samples true vertical building wall surface by raycasting from outside towards the building.
   * Returns exact surface contact point and world normal.
   * @param {THREE.Vector3} from
   * @param {THREE.Vector3} to
   * @returns {{ point: THREE.Vector3, normal: THREE.Vector3 } | null}
   */
  _sampleWallSurface(from, to) {
    if (!this.colliders || this.colliders.length === 0) return null;
    const dir = new THREE.Vector3().subVectors(to, from);
    const dist = dir.length();
    dir.normalize();
    const raycaster = new THREE.Raycaster(from, dir, 0.05, dist);
    const hits = raycaster.intersectObjects(this.colliders, true);
    for (const h of hits) {
      if (h.face) {
        const wn = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
        if (Math.abs(wn.y) < 0.35) {
          return { point: h.point, normal: wn };
        }
      }
    }
    return null;
  }

  /**
   * Loads small_blood_splatter.glb and distributes rotated, scaled blood sites across the facility.
   * @param {number} groundY
   */
  _loadAndPlaceBloodSplatters(groundY = 6.43) {
    const loader = new GLTFLoader();
    const candidateUrls = [
      '/models/small_blood_splatter.glb',
      '/small_blood_splatter.glb'
    ];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('3D blood splatter GLB unavailable; using procedural organic blood decals.');
        const proceduralGeo = this._createProceduralSplatterGeometry();
        this._spawnBloodSplatters(proceduralGeo, groundY, false);
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          let sourceMesh = null;
          gltf.scene.traverse((child) => {
            if (child.isMesh && !sourceMesh) {
              sourceMesh = child;
            }
          });

          if (sourceMesh && sourceMesh.geometry) {
            console.log(`Loaded 3D blood splatter model from ${candidateUrls[idx]}`);
            this._spawnBloodSplatters(sourceMesh.geometry, groundY, true);
          } else {
            tryLoad(idx + 1);
          }
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  /**
   * Spawns curated, non-repetitive blood splatter locations with varied rotations,
   * non-uniform scales, distinct blood material states, satellite droplets, drag marks, and wall smears.
   * @param {THREE.BufferGeometry} splatterGeometry
   * @param {number} baseGroundY
   * @param {boolean} isGltfMesh - True if loaded from small_blood_splatter.glb
   */
  _spawnBloodSplatters(splatterGeometry, baseGroundY, isGltfMesh) {
    const bloodGroup = new THREE.Group();
    bloodGroup.name = 'HorrorBloodDecorations';

    // 3 distinct blood material ages to ensure zero repetition in appearance
    // 1. Fresh arterial blood (wet, high specular sheen, arterial red)
    const freshMat = new THREE.MeshStandardMaterial({
      color: 0x8e0505,
      roughness: 0.12,
      metalness: 0.08,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2.0,
      polygonOffsetUnits: -2.0,
      depthWrite: false
    });

    // 2. Thick coagulated pooling blood (deep wine-burgundy, viscous surface)
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x540202,
      roughness: 0.20,
      metalness: 0.05,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2.0,
      polygonOffsetUnits: -2.0,
      depthWrite: false
    });

    // 3. Dried oxidized crusted blood (dark brownish-maroon, matte finish)
    const driedMat = new THREE.MeshStandardMaterial({
      color: 0x380505,
      roughness: 0.48,
      metalness: 0.02,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2.0,
      polygonOffsetUnits: -2.0,
      depthWrite: false
    });

    // Curated environmental storytelling positions across the abandoned facility
    const bloodSites = [
      // === ZONE 1: South Delivery Courtyard (Delivery Truck & Courtyard) ===
      { x: 31.0, z: 60.0, scale: 1.8, style: 'fresh', type: 'pool' },     // Struggle pool beside delivery depot (away from spawn point)
      { x: 30.5, z: 68.2, scale: 2.7, style: 'dark', type: 'drag' },      // Behind delivery truck rear doors (drag mark under chassis)
      { x: 37.8, z: 71.5, scale: 1.4, style: 'fresh', type: 'splatter' },  // Passenger side of delivery truck
      { x: 26.0, z: 61.5, scale: 1.2, style: 'dried', type: 'splatter' },  // Near concrete curb / barrier
      { x: 41.5, z: 57.0, scale: 1.6, style: 'dark', type: 'pool' },      // Courtyard walkway junction
      { x: 33.0, z: 53.0, scale: 0.9, style: 'fresh', type: 'droplets' },  // Fleeing droplet trail heading north

      // === ZONE 2: Main Gate & Checkpoint Access Road ===
      { x: 1.0, z: 94.0, scale: 2.5, style: 'dark', type: 'drag' },       // Breached security gate entrance
      { x: -7.5, z: 97.5, scale: 1.5, style: 'fresh', type: 'splatter' },  // Impact beside security guard barrier
      { x: 11.5, z: 89.0, scale: 1.7, style: 'dark', type: 'pool' },      // Access road curve
      { x: -15.0, z: 86.5, scale: 1.1, style: 'dried', type: 'splatter' }, // Roadside gravel verge

      // === ZONE 3: Central Courtyard & High-Voltage Transformer Yard ===
      { x: 44.5, z: 25.5, scale: 2.2, style: 'dark', type: 'pool' },      // Transformer yard struggle site
      { x: 38.0, z: 32.5, scale: 1.3, style: 'fresh', type: 'splatter' },  // Beside electrical switchgear
      { x: 20.0, z: 38.5, scale: 2.0, style: 'dark', type: 'drag' },      // Central courtyard corridor
      { x: 14.5, z: 46.0, scale: 1.4, style: 'dried', type: 'splatter' },  // Pathway intersection
      { x: 27.5, z: 18.0, scale: 1.0, style: 'dried', type: 'droplets' },  // Perimeter transformer fence

      // === ZONE 4: Breaker Station & Fusebox Approach ===
      { x: 74.0, z: 28.0, scale: 2.8, style: 'fresh', type: 'pool' },     // Massive trauma pool right in front of the fusebox!
      { x: 70.8, z: 33.2, scale: 1.9, style: 'dark', type: 'drag' },      // Drag mark along the approach corridor
      { x: 67.2, z: 24.5, scale: 1.5, style: 'fresh', type: 'splatter' },  // Corner of breaker station building

      // === ZONE 5: West Exterior Walkway & Cargo Containers ===
      { x: -35.0, z: 69.5, scale: 2.3, style: 'dark', type: 'drag' },     // Loading dock struggle scene
      { x: -28.5, z: 63.5, scale: 1.6, style: 'fresh', type: 'splatter' }, // Narrow alley between containers
      { x: -41.5, z: 55.5, scale: 1.2, style: 'dried', type: 'splatter' }, // Outer western perimeter
      { x: -21.5, z: 49.5, scale: 1.8, style: 'dark', type: 'pool' },      // Drainage grate curb

      // === ZONE 6: Reactor Core & Cooling Tower Perimeters ===
      { x: 5.5, z: 5.5, scale: 1.7, style: 'dried', type: 'pool' },       // Containment exterior perimeter
      { x: -14.0, z: 15.0, scale: 2.6, style: 'dark', type: 'drag' },     // Deep shadows under cooling tower
      { x: 24.5, z: -8.0, scale: 1.4, style: 'dried', type: 'splatter' }  // Bottom of reactor metal staircase
    ];

    bloodSites.forEach((site, index) => {
      const groundInfo = this._sampleGroundHeight(site.x, site.z, baseGroundY);
      const floorY = groundInfo.y;

      // Select material style
      const activeMat = site.style === 'fresh' ? freshMat : site.style === 'dark' ? darkMat : driedMat;

      // Create primary 3D splatter mesh instance
      // Note: The raw geometry from small_blood_splatter.glb already lies flat in the XZ floor plane (thickness Y ~ 0.0039m).
      // We do NOT apply any X-axis tilt so it stays 100% flush on the floor.
      const splatterMesh = new THREE.Mesh(splatterGeometry, activeMat);
      splatterMesh.castShadow = false;
      splatterMesh.receiveShadow = true;

      // Container group handles distinct rotation and non-uniform scaling per site
      const splatterGroup = new THREE.Group();
      splatterGroup.position.set(site.x, floorY + 0.008, site.z);

      // Random 360-degree rotation around Y axis (spins flat on the floor)
      const yaw = Math.random() * Math.PI * 2;
      splatterGroup.rotation.y = yaw;

      // Non-uniform organic stretching so each silhouette is unique (some round, some oval, some elongated)
      const stretchX = site.scale * (0.82 + Math.random() * 0.40);
      const stretchZ = site.scale * (0.82 + Math.random() * 0.40);
      splatterGroup.scale.set(stretchX, 1.0, stretchZ);

      splatterGroup.add(splatterMesh);
      bloodGroup.add(splatterGroup);

      // For struggle sites, place a secondary smaller 3D model splatter stretched along direction instead of any rectangle
      if (site.type === 'drag') {
        const trailMesh = new THREE.Mesh(splatterGeometry, activeMat);
        const trailGroup = new THREE.Group();
        const trailDist = site.scale * 0.75;
        const trailX = site.x + Math.sin(yaw) * trailDist;
        const trailZ = site.z + Math.cos(yaw) * trailDist;
        const trailGround = this._sampleGroundHeight(trailX, trailZ, floorY);

        trailGroup.position.set(trailX, trailGround.y + 0.009, trailZ);
        trailGroup.rotation.y = yaw + (Math.random() - 0.5) * 0.5;
        trailGroup.scale.set(site.scale * 0.65, 1.0, site.scale * 1.35); // Elongated organic splatter
        trailGroup.add(trailMesh);
        bloodGroup.add(trailGroup);
      }

      // Satellite circular splatter droplets radiating outward from impact
      const dropletCount = site.type === 'pool' ? 6 : 4;
      for (let d = 0; d < dropletCount; d++) {
        const dropAngle = Math.random() * Math.PI * 2;
        const dropDist = 0.35 + Math.random() * (site.scale * 0.75);
        const dropX = site.x + Math.cos(dropAngle) * dropDist;
        const dropZ = site.z + Math.sin(dropAngle) * dropDist;
        const dropGround = this._sampleGroundHeight(dropX, dropZ, floorY);

        const dropRadius = 0.03 + Math.random() * 0.07;
        const dropGeo = new THREE.CircleGeometry(dropRadius, 7);
        const dropMesh = new THREE.Mesh(dropGeo, activeMat);
        dropMesh.rotation.x = -Math.PI / 2;
        dropMesh.position.set(dropX, dropGround.y + 0.010, dropZ);
        dropMesh.scale.set(1.0 + Math.random() * 0.5, 1.0, 1.0);
        bloodGroup.add(dropMesh);
      }
    });

    // --- 3D Blood Splatter Models Attached Directly to Building Walls via Raycast Snapping ---
    const wallProbes = [
      // Generator Building East Wall (facing central courtyard walkway)
      { from: new THREE.Vector3(22, 7.8, 60), to: new THREE.Vector3(5, 7.8, 60), scale: 2.0, style: 'fresh' },
      { from: new THREE.Vector3(22, 8.2, 45), to: new THREE.Vector3(5, 8.2, 45), scale: 1.7, style: 'dark' },
      { from: new THREE.Vector3(22, 7.6, 30), to: new THREE.Vector3(5, 7.6, 30), scale: 1.5, style: 'dried' },

      // Generator Building South Wall (facing South delivery courtyard)
      { from: new THREE.Vector3(-2, 7.8, 88), to: new THREE.Vector3(-2, 7.8, 70), scale: 2.2, style: 'fresh' },
      { from: new THREE.Vector3(4, 8.2, 88), to: new THREE.Vector3(4, 8.2, 70), scale: 1.8, style: 'dark' },

      // HQ / Office Building (West Walkway)
      { from: new THREE.Vector3(-30, 7.8, 15), to: new THREE.Vector3(-15, 7.8, 15), scale: 2.1, style: 'dark' },
      { from: new THREE.Vector3(-30, 8.2, -5), to: new THREE.Vector3(-15, 8.2, -5), scale: 1.6, style: 'dried' },

      // Reactor Building Annex South Wall
      { from: new THREE.Vector3(15, 8.0, 35), to: new THREE.Vector3(15, 8.0, 15), scale: 2.4, style: 'fresh' },

      // Reactor Building Annex East Wall
      { from: new THREE.Vector3(32, 8.0, 12), to: new THREE.Vector3(20, 8.0, 12), scale: 1.7, style: 'dark' }
    ];

    wallProbes.forEach((probe) => {
      const wallHit = this._sampleWallSurface(probe.from, probe.to);
      if (!wallHit) return; // Only place if an actual physical wall is detected

      const activeMat = probe.style === 'fresh' ? freshMat : probe.style === 'dark' ? darkMat : driedMat;
      const wallMesh = new THREE.Mesh(splatterGeometry, activeMat);
      wallMesh.castShadow = false;
      wallMesh.receiveShadow = true;

      const wallGroup = new THREE.Group();
      // Offset by only 2 millimeters from the exact physical wall surface so it is seamlessly attached with zero gap
      wallGroup.position.copy(wallHit.point).addScaledVector(wallHit.normal, 0.002);

      // Orient model normal (+Y in raw geometry) to point directly outwards along the wall surface normal
      wallGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), wallHit.normal);

      // Random rotation around wall surface normal
      wallGroup.rotateY(Math.random() * Math.PI * 2);

      // Non-uniform organic scaling
      const sx = probe.scale * (0.85 + Math.random() * 0.35);
      const sz = probe.scale * (0.85 + Math.random() * 0.35);
      wallGroup.scale.set(sx, 1.0, sz);

      wallGroup.add(wallMesh);
      bloodGroup.add(wallGroup);
    });

    this.mapGroup.add(bloodGroup);
  }

  /**
   * Procedural organic blood splatter geometry fallback if GLB is absent.
   * @returns {THREE.BufferGeometry}
   */
  _createProceduralSplatterGeometry() {
    const shape = new THREE.Shape();
    const points = 16;
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2;
      const r = 0.35 + Math.sin(i * 3.5) * 0.18 + Math.cos(i * 2.1) * 0.12;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }

  /**
   * Per-frame animation update for environment lights, glowing portals, and Sector 5 interior.
   * @param {number} delta
   * @param {number} time
   */
  update(delta, time) {
    // Keep exterior Sector 5 doorway illumination clean, static and grounded
    if (this.sector5DoorLight) {
      this.sector5DoorLight.intensity = 1.2;
    }

    // Update Sector 5 interior warehouse lights and radiation effects
    if (this.sector5Interior) {
      this.sector5Interior.update(delta, time);
    }
  }
}

