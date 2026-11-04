/**
 * NUCLEAR OPACITY - MAP LOADER & ENVIRONMENT ARCHITECTURE
 * Handles loading /models/nuclearplant.glb (or /models/map.glb) with automatic Box3 scale normalization,
 * wall-mounted /models/fusebox.glb, shadow traversal, and an immediate high-fidelity procedural fallback.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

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
    this.monsterSpawn = new THREE.Vector3(0, 6.46, -10);  // Area 4 Reactor Core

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

        if (child.material) {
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

    // 3. PERIMETER SECURITY CONTAINMENT WALLS
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x485260,
      roughness: 0.85,
      metalness: 0.2,
      side: THREE.DoubleSide
    });
    this._createPerimeterWalls(wallMat, wallMat);

    // 4. Atmospheric lighting & beacons
    this._addAtmosphericProps();

    // 5. Compute safe player spawn
    this._updatePlayerSpawn(detectedGrassY);
  }

  _tunePbrMaterial(mat) {
    if (!mat) return;

    // Double-sided to eliminate backface-culled see-through faces
    mat.side = THREE.DoubleSide;

    // Enable environment reflections and specular response
    if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
      mat.envMapIntensity = 1.0;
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

    // 9. PERIMETER SECURITY WALLS (Boundary 260 units)
    this._createPerimeterWalls(reinforcedConcreteMat, weatheredMetalMat);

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

  _createPerimeterWalls(concreteMat, metalMat) {
    const wallThickness = 6;
    const wallHeight = 18;
    const boundary = 132;
    const wallY = wallHeight / 2 - 3.0; // Spans y = -3.0 up to y = +15.0

    const northWall = new THREE.Mesh(new THREE.BoxGeometry(270, wallHeight, wallThickness), concreteMat);
    northWall.position.set(0, wallY, -boundary);

    const southWall = new THREE.Mesh(new THREE.BoxGeometry(270, wallHeight, wallThickness), concreteMat);
    southWall.position.set(0, wallY, boundary);

    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(wallThickness, wallHeight, 270), concreteMat);
    eastWall.position.set(boundary, wallY, 0);

    const westWall = new THREE.Mesh(new THREE.BoxGeometry(wallThickness, wallHeight, 270), concreteMat);
    westWall.position.set(-boundary, wallY, 0);

    const walls = [northWall, southWall, eastWall, westWall];
    walls.forEach((w) => {
      w.castShadow = true;
      w.receiveShadow = true;
      this.mapGroup.add(w);
      this.colliders.push(w);
    });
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
}
