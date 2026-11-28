/**
 * NUCLEAR OPACITY - MAP LOADER & ENVIRONMENT ARCHITECTURE
 * Handles loading /models/nuclearplant.glb (or /models/map.glb) with automatic Box3 scale normalization,
 * wall-mounted /models/fusebox.glb, shadow traversal, and an immediate high-fidelity procedural fallback.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sector5Interior } from './Sector5Interior.js';
import { ReactorInterior } from './ReactorInterior.js';
import { TurbineInterior } from './TurbineInterior.js';
import { Room4Interior } from './Room4Interior.js';
import { Room2Interior } from './Room2Interior.js';
import { ExteriorSectionManager } from './ExteriorSectionManager.js';
import { ExteriorPropsManager } from './ExteriorProps.js';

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
      { name: 'Sector 03 Turbine Hall Door', pos: new THREE.Vector3(-12.5, 6.46, -14.8), yaw: -Math.PI / 2 },
      { name: 'Sector 02 Reactor Dome Door', pos: new THREE.Vector3(42.5, 6.46, 8.11), yaw: -Math.PI / 2 },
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

    // Sector 02 Reactor Containment Complex Abyss Interior
    this.reactorInterior = null;

    // Sector 03 Turbine Generator Hall Abyss Interior
    this.turbineInterior = null;

    // Sector 04 Reactor Building Abyss Interior (Room 4)
    this.room4Interior = null;

    // Room 02 Dark Auxiliary Pump House Abyss Interior
    this.room2Interior = null;

    // Catwalk mesh list for footstep audio determination
    this.catwalkMeshes = new Set();

    // Spatial grid sectioning & frustum culling manager for exterior map
    this.exteriorSectionManager = new ExteriorSectionManager({ cellSize: 16, cellHeight: 20 });
    this.mapGroup.add(this.exteriorSectionManager.rootGroup);
    this._proceduralFenceObjects = [];
    this.exteriorProps = null;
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
    const excludeObjects = new Set();

    model.traverse((child) => {
      if (child.isMesh) {
        const meshName = child.name || '';
        const parentName = child.parent?.name || '';
        // Remove the inner West cutoff corrugated wall + barbed wire (Cube049/050) that clipped
        // the West ground edge and crashed into the South perimeter fence, plus GLB streetlights
        // (Cube007/009) and floating stray Plane001.
        const excludeRegex = /^(Cube\.?049|Cube\.?050|Cube\.?007|Cube\.?009|Plane\.?001)/i;
        if (excludeRegex.test(meshName) || excludeRegex.test(parentName)) {
          child.visible = false;
          child.castShadow = false;
          child.receiveShadow = false;
          excludeObjects.add(child);
          return;
        }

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

        const nameLower = meshName.toLowerCase();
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

    // Partition exterior facility GLB into small 16m x 20m x 16m spatial grid sections.
    // Original model stays visible=false inside mapGroup so this.colliders raycasts remain 100% intact.
    this.exteriorSectionManager.buildFromStaticRoot(model, { excludeObjects });

    // 2. Invisible sub-bedrock safety floor (prevents void drops without rendering any visible black geometry)
    const safetyFloorGeo = new THREE.PlaneGeometry(500, 500);
    const safetyFloorMat = new THREE.MeshBasicMaterial({ visible: false });
    const safetyFloor = new THREE.Mesh(safetyFloorGeo, safetyFloorMat);
    safetyFloor.visible = false;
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

    // Tight threshold bulkhead light (dimmed for horror atmosphere; does not bleed through walls)
    this.sector5DoorLight = new THREE.PointLight(0xf2f6ff, 0.42, 2.8, 2.0);
    this.sector5DoorLight.position.set(0, 1.48, 0.28);
    doorPortalGroup.add(this.sector5DoorLight);

    this.mapGroup.add(doorPortalGroup);
    this.exteriorSectionManager.registerDynamicObject('sector5DoorPortal', doorPortalGroup, { padding: 1.0 });

    // 3.6. Build Sector 5 Interior warehouse out in the abyss (X: 400, Y: 30, Z: 400)
    this.sector5Interior = new Sector5Interior(this.scene, this.colliders);

    // 3.7. Build Sector 02 Reactor Containment Complex out in the abyss (X: 550, Y: 30, Z: 400)
    this.reactorInterior = new ReactorInterior(this.scene, this.colliders);
    if (this.reactorInterior.exteriorDoorGroup) {
      this.exteriorSectionManager.registerDynamicObject('reactorExteriorDoor', this.reactorInterior.exteriorDoorGroup, { padding: 0.6 });
    }

    // 3.8. Build Sector 03 Turbine Generator Hall out in the abyss (X: 700, Y: 30, Z: 400)
    this.turbineInterior = new TurbineInterior(this.scene, this.colliders);
    if (this.turbineInterior.exteriorDoorGroup) {
      this.exteriorSectionManager.registerDynamicObject('turbineExteriorDoor', this.turbineInterior.exteriorDoorGroup, { padding: 0.6 });
    }

    // 3.9. Build Sector 04 Reactor Building (Room 4) out in the abyss (X: 850, Y: 30, Z: 400)
    this.room4Interior = new Room4Interior(this.scene, this.colliders);
    if (this.room4Interior.exteriorDoorGroup) {
      this.exteriorSectionManager.registerDynamicObject('room4ExteriorDoor', this.room4Interior.exteriorDoorGroup, { padding: 0.6 });
    }

    // 3.10. Build Room 02 Dark Auxiliary Pump House out in the abyss (X: 1000, Y: 30, Z: 400)
    this.room2Interior = new Room2Interior(this.scene, this.colliders);
    if (this.room2Interior && this.room2Interior.catwalkMeshes) {
      this.room2Interior.catwalkMeshes.forEach((m) => this.catwalkMeshes.add(m));
    }
    if (this.room2Interior && this.room2Interior.exteriorDoorGroup) {
      this.exteriorSectionManager.registerDynamicObject('room2ExteriorDoor', this.room2Interior.exteriorDoorGroup, { padding: 0.6 });
    }

    // 4. Atmospheric lighting & beacons
    this._addAtmosphericProps();

    // 5. Compute safe player spawn
    this._updatePlayerSpawn(detectedGrassY);

    // 6. Deploy 3D blood splatter model and environmental decals across the abandoned facility
    this._loadAndPlaceBloodSplatters(detectedGrassY);

    // 7. Deploy exterior interactive props (5 yard floodlight towers, 4 wall stun panels, Area 5 escape truck)
    this._initExteriorProps(Math.max(detectedGrassY, 6.43));
  }

  _tunePbrMaterial(mat) {
    if (!mat) return;

    // Double-sided rendering & shadow casting to prevent light bleed through thin single-face walls
    mat.side = THREE.DoubleSide;
    mat.shadowSide = THREE.DoubleSide;

    // Enable environment reflections and specular response with dark shadow preservation
    if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
      mat.envMapIntensity = 0.08;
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
          this.exteriorSectionManager.refreshDynamicObjectBounds('breakerFusebox');
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);

    this.fuseboxMesh = fuseboxGroup;
    this.mapGroup.add(fuseboxGroup);
    this.exteriorSectionManager.registerDynamicObject('breakerFusebox', fuseboxGroup, {
      fixedBox: new THREE.Box3(
        new THREE.Vector3(x - 1.2, y - 1.2, z - 1.2),
        new THREE.Vector3(x + 1.2, y + 1.2, z + 1.2)
      )
    });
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

    const procStaticGroup = new THREE.Group();
    procStaticGroup.name = 'ProceduralFacilityStatic';

    // 1. Massive Courtyard Ground Foundation (280 x 280)
    const groundGeo = new THREE.BoxGeometry(280, 2, 280);
    const groundMesh = new THREE.Mesh(groundGeo, reinforcedConcreteMat);
    groundMesh.position.set(0, -1, 0);
    groundMesh.receiveShadow = true;
    procStaticGroup.add(groundMesh);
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
    this.reactorBeacon.position.set(0, 56.5, -10);
    this.mapGroup.add(this.reactorBeacon);
    this.exteriorSectionManager.registerDynamicObject('reactorBeacon', this.reactorBeacon, { padding: 1.0 });

    const beaconLight = new THREE.PointLight(0xff1111, 2.0, 45);
    beaconLight.position.set(0, 58, -10);
    this.mapGroup.add(beaconLight);

    procStaticGroup.add(reactorGroup);

    // 3. AREA 1: TURBINE HALL (x: -60, z: 40)
    const turbineGroup = this._createFacilityBuilding(
      'Area 1: Turbine Hall',
      50, 18, 70,
      -60, 40,
      weatheredMetalMat,
      hazardStripeMat
    );
    procStaticGroup.add(turbineGroup);

    // 4. AREA 2: CONTROL HUB (x: 55, z: -45)
    const controlGroup = this._createFacilityBuilding(
      'Area 2: Control Hub',
      42, 14, 55,
      55, -45,
      reinforcedConcreteMat,
      industrialGrayMat
    );
    procStaticGroup.add(controlGroup);

    // 5. AREA 3: SPENT FUEL STORAGE (x: -65, z: -55)
    const wasteGroup = this._createFacilityBuilding(
      'Area 3: Spent Fuel Storage',
      45, 12, 45,
      -65, -55,
      industrialGrayMat,
      reinforcedConcreteMat
    );
    procStaticGroup.add(wasteGroup);

    // 6. AREA 5: LOADING BAY & DOCKS (x: 75, z: 15) - Player Spawn Zone
    const loadingGroup = this._createLoadingBay(75, 15, reinforcedConcreteMat, weatheredMetalMat, hazardStripeMat);
    procStaticGroup.add(loadingGroup);

    this.mapGroup.add(procStaticGroup);

    // 7. ELEVATED METAL CATWALKS & RAMPS (y = 3.6m)
    this._createCatwalkNetwork(catwalkGrateMat, weatheredMetalMat);

    // 8. INDUSTRIAL PIPE NETWORK
    this._createPipes(weatheredMetalMat);

    this.exteriorSectionManager.buildFromStaticRoot(procStaticGroup);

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

    // Deploy exterior interactive props in procedural fallback too
    this._initExteriorProps(6.43);
  }

  _updatePlayerSpawn(groundY = 6.36) {
    const safeGroundY = Math.max(groundY, 6.36);
    // Guaranteed outdoor delivery courtyard outside building interior (13m+ open clearance, open sky above)
    this.playerSpawn.set(35, safeGroundY + 0.1, 65);
    
    this.outdoorSpawns = [
      { name: 'South Delivery Courtyard', pos: new THREE.Vector3(35, safeGroundY + 0.1, 65), yaw: -0.1 },
      { name: 'Sector 04 Reactor Building Door', pos: new THREE.Vector3(0.8, 6.495 + 0.1, -3.5), yaw: Math.PI },
      { name: 'Room 02 Auxiliary Pump House Door', pos: new THREE.Vector3(0.7, 6.439 + 0.1, -12.6), yaw: 0.0 },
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
      col.visible = false;
      this.colliders.push(col);
      fenceGroup.add(col);
    });

    // Partition corner posts & caps into their spatial corner sections
    this.mapGroup.add(fenceGroup);
    this.exteriorSectionManager.partitionChildrenIntoSections(fenceGroup);

    // 4. Procedural fallback placeholder while GLB loads (partitioned per spatial cell)
    const procItems = this._createProceduralFenceSpec(NATIVE_LENGTH);
    this._proceduralFenceObjects = this.exteriorSectionManager.addInstancedItems(procItems, matrices);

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
              bakedGeom.computeBoundingBox();

              const mat = child.material.clone ? child.material.clone() : child.material;
              mat.side = THREE.DoubleSide;
              mat.envMapIntensity = 0.08;

              // Only low-poly solid posts/curbs (01_2_01_0, 64 tris) cast shadows; skip 3,280-tri lattice (02_02_0) & wire plane (01_01_0)
              const isSolidPost = (child.name || '').includes('01_2_01_0');
              subMeshes.push({
                geometry: bakedGeom,
                material: mat,
                name: child.name || '',
                castShadow: isSolidPost,
                receiveShadow: true
              });
            }
          });

          if (subMeshes.length > 0) {
            // Remove procedural fence chunks cleanly and insert spatially partitioned GLB fence chunks
            this.exteriorSectionManager.removeSectionObjects(this._proceduralFenceObjects);
            this._proceduralFenceObjects = [];
            this.exteriorSectionManager.addInstancedItems(subMeshes, matrices);
          }
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  _createProceduralFenceSpec(segmentLength) {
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

    const curbGeo = new THREE.BoxGeometry(segmentLength, 0.5, 0.36);
    curbGeo.translate(0, 0.25, 0);
    curbGeo.computeBoundingBox();

    const wireGeo = new THREE.PlaneGeometry(segmentLength, 2.0);
    wireGeo.translate(0, 1.5, 0);
    wireGeo.computeBoundingBox();

    const railGeo = new THREE.CylinderGeometry(0.035, 0.035, segmentLength, 8);
    railGeo.rotateZ(Math.PI / 2);
    railGeo.translate(0, 2.5, 0);
    railGeo.computeBoundingBox();

    return [
      { geometry: curbGeo, material: curbMat, castShadow: true, receiveShadow: true, name: 'ProcFenceCurb' },
      { geometry: wireGeo, material: meshMat, castShadow: false, receiveShadow: true, name: 'ProcFenceWire' },
      { geometry: railGeo, material: postMat, castShadow: true, receiveShadow: true, name: 'ProcFenceRail' }
    ];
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
      this.exteriorSectionManager.registerDynamicObject('reactorBeacon', this.reactorBeacon, { padding: 1.0 });

      const beaconLight = new THREE.PointLight(0xff1111, 0.9, 24, 2.0);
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

  _bakeBloodSplatterAsset(rawGeometry) {
    if (typeof document === 'undefined' || !rawGeometry || !rawGeometry.attributes?.position) {
      return { geometry: rawGeometry, alphaMap: null };
    }
    rawGeometry.computeBoundingBox();
    const bb = rawGeometry.boundingBox;
    const minX = bb.min.x;
    const maxX = bb.max.x;
    const minZ = bb.min.z;
    const maxZ = bb.max.z;
    const spanX = Math.max(0.05, maxX - minX);
    const spanZ = Math.max(0.05, maxZ - minZ);
    const padX = spanX * 0.04;
    const padZ = spanZ * 0.04;
    const totalW = spanX + padX * 2;
    const totalD = spanZ + padZ * 2;

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#ffffff';

    const pos = rawGeometry.attributes.position;
    const idx = rawGeometry.index;
    const triCount = (idx ? idx.count : pos.count);
    const toPx = (x) => ((x - (minX - padX)) / totalW) * size;
    const toPy = (z) => ((z - (minZ - padZ)) / totalD) * size;

    ctx.beginPath();
    for (let i = 0; i + 2 < triCount; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      ctx.moveTo(toPx(pos.getX(i0)), toPy(pos.getZ(i0)));
      ctx.lineTo(toPx(pos.getX(i1)), toPy(pos.getZ(i1)));
      ctx.lineTo(toPx(pos.getX(i2)), toPy(pos.getZ(i2)));
      ctx.closePath();
    }
    ctx.fill();

    const alphaMap = new THREE.CanvasTexture(canvas);
    alphaMap.needsUpdate = true;

    const quadGeo = new THREE.PlaneGeometry(totalW, totalD);
    quadGeo.rotateX(-Math.PI / 2);
    quadGeo.translate((minX + maxX) * 0.5, 0.002, (minZ + maxZ) * 0.5);
    quadGeo.computeBoundingBox();
    quadGeo.computeBoundingSphere();

    return { geometry: quadGeo, alphaMap };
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

    const baked = isGltfMesh
      ? this._bakeBloodSplatterAsset(splatterGeometry)
      : { geometry: splatterGeometry, alphaMap: null };
    const decalGeo = baked.geometry;

    // 3 distinct blood material ages to ensure zero repetition in appearance
    const mkMat = (color, roughness, metalness, alphaMap = null) => new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2.0,
      polygonOffsetUnits: -2.0,
      depthWrite: false,
      ...(alphaMap ? { alphaMap, alphaTest: 0.45 } : {})
    });

    // Droplet solid materials (used on CircleGeometry satellite drops)
    const freshDropMat = mkMat(0x8e0505, 0.12, 0.08, null);
    const darkDropMat = mkMat(0x540202, 0.20, 0.05, null);
    const driedDropMat = mkMat(0x380505, 0.48, 0.02, null);

    // Splatter silhouette materials (uses exact GLB-baked alpha cutout when available)
    const freshMat = baked.alphaMap ? mkMat(0x8e0505, 0.12, 0.08, baked.alphaMap) : freshDropMat;
    const darkMat = baked.alphaMap ? mkMat(0x540202, 0.20, 0.05, baked.alphaMap) : darkDropMat;
    const driedMat = baked.alphaMap ? mkMat(0x380505, 0.48, 0.02, baked.alphaMap) : driedDropMat;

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
      const activeDropMat = site.style === 'fresh' ? freshDropMat : site.style === 'dark' ? darkDropMat : driedDropMat;

      // Create primary 3D splatter mesh instance
      const splatterMesh = new THREE.Mesh(decalGeo, activeMat);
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

      // For struggle sites, place a secondary smaller 3D model splatter stretched along direction
      if (site.type === 'drag') {
        const trailMesh = new THREE.Mesh(decalGeo, activeMat);
        trailMesh.castShadow = false;
        trailMesh.receiveShadow = true;
        const trailGroup = new THREE.Group();
        const trailDist = site.scale * 0.75;
        const trailX = site.x + Math.sin(yaw) * trailDist;
        const trailZ = site.z + Math.cos(yaw) * trailDist;
        const trailGround = this._sampleGroundHeight(trailX, trailZ, floorY);

        trailGroup.position.set(trailX, trailGround.y + 0.009, trailZ);
        trailGroup.rotation.y = yaw + (Math.random() - 0.5) * 0.5;
        trailGroup.scale.set(site.scale * 0.65, 1.0, site.scale * 1.35);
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
        const dropMesh = new THREE.Mesh(dropGeo, activeDropMat);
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
      const wallMesh = new THREE.Mesh(decalGeo, activeMat);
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
    this.exteriorSectionManager.buildFromStaticRoot(bloodGroup);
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

    // Update Sector 02 Reactor Containment Complex lights and radiation effects
    if (this.reactorInterior) {
      this.reactorInterior.update(delta, time);
    }

    // Update Sector 03 Turbine Generator Hall dynamic lights and telemetry
    if (this.turbineInterior) {
      this.turbineInterior.update(delta, time);
    }

    // Update Sector 04 Reactor Building (Room 4) Cherenkov crater & CRT monitors
    if (this.room4Interior) {
      this.room4Interior.update(delta, time);
    }

    // Update Room 02 Auxiliary Pump House flickering lamp, dripping water & puddle ripples
    if (this.room2Interior) {
      this.room2Interior.update(delta, time);
    }

    // Update exterior stun panels & escape truck rear tailgate doors
    if (this.exteriorProps) {
      this.exteriorProps.update(delta, time);
    }
  }

  _initExteriorProps(groundY = 6.43) {
    if (this.exteriorProps) return;
    this.exteriorProps = new ExteriorPropsManager(
      this.mapGroup,
      this.colliders,
      this.exteriorSectionManager,
      (x, z, fallbackY = groundY) => this._sampleGroundHeight(x, z, fallbackY),
      (from, to) => this._sampleWallSurface(from, to)
    );
  }

  setYardFloodlightsActive(active) {
    if (this.exteriorProps) {
      this.exteriorProps.setYardFloodlightsActive(active);
    }
  }

  setEscapeTruckUnlocked(unlocked) {
    if (this.exteriorProps) {
      this.exteriorProps.setEscapeTruckUnlocked(unlocked);
    }
  }
}

