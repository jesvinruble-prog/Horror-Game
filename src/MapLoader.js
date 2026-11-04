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

    // Defined spawn coordinates
    this.playerSpawn = new THREE.Vector3(75, 1.7, 15);   // Area 5 Loading Bay
    this.monsterSpawn = new THREE.Vector3(0, 0, -10);    // Area 4 Reactor Core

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

    // PBR traversal, double-sided materials, and structure analysis
    const structuralMeshes = [];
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
        const childBox = new THREE.Box3().setFromObject(child);

        if (isGround) {
          if (childBox.max.y > detectedGrassY) {
            detectedGrassY = childBox.max.y;
          }
        } else {
          structuralMeshes.push({ mesh: child, box: childBox, name: child.name });
        }
      }
    });

    this.mapGroup.add(model);

    // 2. SEAL ALL GAPS UNDER BUILDINGS & OBJECTS (FOUNDATION SKIRTS)
    this._sealGapsUnderStructures(structuralMeshes, detectedGrassY);

    // 3. CONTINUOUS MULTI-LAYER FACILITY GROUND DECK (ELIMINATES ALL VOIDS)
    this._buildSeamlessFacilityGround(detectedGrassY);

    // 4. PERIMETER SECURITY CONTAINMENT WALLS
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x242a33,
      roughness: 0.88,
      metalness: 0.25,
      side: THREE.DoubleSide
    });
    this._createPerimeterWalls(wallMat, wallMat);

    // 5. Atmospheric lighting & beacons
    this._addAtmosphericProps();

    // 6. Compute safe player spawn
    this._updatePlayerSpawn(detectedGrassY);
  }

  /**
   * Generates seamless foundation plinths and grounding skirts under every building and obstacle
   * so that no gap, slit, or pitch-black void can ever be seen beneath structures.
   */
  _sealGapsUnderStructures(structuralMeshes, groundY) {
    const skirtGroup = new THREE.Group();
    skirtGroup.name = 'FoundationSkirts';

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x1b2027,
      roughness: 0.96,
      metalness: 0.1,
      side: THREE.DoubleSide
    });

    const propBaseMat = new THREE.MeshStandardMaterial({
      color: 0x222720,
      roughness: 0.98,
      metalness: 0.05,
      side: THREE.DoubleSide
    });

    for (const item of structuralMeshes) {
      const box = item.box;
      const w = box.max.x - box.min.x;
      const d = box.max.z - box.min.z;
      const h = box.max.y - box.min.y;

      // Buildings, reactor modules, cooling towers, sheds, power halls
      if (h >= 1.2 && Math.max(w, d) >= 0.9) {
        // Skirt extends from slightly inside building base down to deep bedrock (y = -4.0)
        const topY = box.min.y + 0.45;
        const bottomY = -4.0;
        const skirtH = topY - bottomY;

        if (skirtH > 0.1) {
          // Footprint with a tight 0.12m outer concrete curb
          const skirtGeo = new THREE.BoxGeometry(w + 0.24, skirtH, d + 0.24);
          const skirtMesh = new THREE.Mesh(skirtGeo, concreteMat);
          skirtMesh.position.set(
            (box.min.x + box.max.x) / 2,
            bottomY + skirtH / 2,
            (box.min.z + box.max.z) / 2
          );
          skirtMesh.receiveShadow = true;
          skirtMesh.castShadow = true;
          skirtGroup.add(skirtMesh);
          this.colliders.push(skirtMesh);
        }
      }
      // Tree trunks, lamp posts, pipes, crates, exterior equipment
      else if (h >= 0.7 && Math.max(w, d) <= 5.0 && box.min.y >= 0.1) {
        const topY = box.min.y + 0.25;
        const bottomY = -2.0;
        const collarH = topY - bottomY;

        if (collarH > 0.1) {
          const radius = Math.max(0.35, Math.min(w, d) * 0.6);
          const collarGeo = new THREE.CylinderGeometry(radius, radius * 1.15, collarH, 8);
          const collarMesh = new THREE.Mesh(collarGeo, propBaseMat);
          collarMesh.position.set(
            (box.min.x + box.max.x) / 2,
            bottomY + collarH / 2,
            (box.min.z + box.max.z) / 2
          );
          collarMesh.receiveShadow = true;
          skirtGroup.add(collarMesh);
          this.colliders.push(collarMesh);
        }
      }
    }

    this.mapGroup.add(skirtGroup);
  }

  /**
   * Multi-layer ground system covering the entire facility footprint (280x280)
   * flush with the facility terrain deck to completely eliminate edge voids and drop-offs.
   */
  _buildSeamlessFacilityGround(groundY) {
    const groundGroup = new THREE.Group();
    groundGroup.name = 'SeamlessGroundDeck';

    // 1. Primary Full-Facility Tarmac/Asphalt Ground Deck (280 x 280)
    // Top surface sits flush with groundY (approx y = 2.05 to 2.3)
    const deckH = 5.0;
    const deckGeo = new THREE.BoxGeometry(280, deckH, 280);
    const asphaltMat = new THREE.MeshStandardMaterial({
      color: 0x1d2228,
      roughness: 0.95,
      metalness: 0.12,
      side: THREE.DoubleSide
    });
    const mainDeck = new THREE.Mesh(deckGeo, asphaltMat);
    mainDeck.position.set(0, groundY - (deckH / 2) + 0.02, 0);
    mainDeck.receiveShadow = true;
    groundGroup.add(mainDeck);
    this.colliders.push(mainDeck);

    // 2. Wide Facility Grass Extension Verge
    // Seamlessly matches the facility grassy courtyard so green regions blend smoothly
    const grassApronGeo = new THREE.PlaneGeometry(274, 274);
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x3d543e,
      roughness: 0.92,
      metalness: 0.05,
      side: THREE.DoubleSide
    });
    const grassApron = new THREE.Mesh(grassApronGeo, grassMat);
    grassApron.rotation.x = -Math.PI / 2;
    grassApron.position.set(0, groundY - 0.02, 0);
    grassApron.receiveShadow = true;
    groundGroup.add(grassApron);

    // 3. Deep Bedrock Sub-Base (Prevents any void leak if camera passes terrain)
    const bedrockGeo = new THREE.BoxGeometry(300, 8, 300);
    const bedrockMat = new THREE.MeshStandardMaterial({
      color: 0x0c0e12,
      roughness: 0.98,
      metalness: 0.05,
      side: THREE.DoubleSide
    });
    const bedrock = new THREE.Mesh(bedrockGeo, bedrockMat);
    bedrock.position.set(0, -6, 0);
    bedrock.receiveShadow = true;
    groundGroup.add(bedrock);
    this.colliders.push(bedrock);

    this.mapGroup.add(groundGroup);
  }

  _tunePbrMaterial(mat) {
    if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
      mat.roughness = 0.85;
      mat.metalness = 0.25;
      mat.envMapIntensity = 0.4;
    }
    // Set double-sided on all materials to eliminate backface-culled see-through walls
    mat.side = THREE.DoubleSide;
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

  _updatePlayerSpawn(groundY = 2.0) {
    this.playerSpawn.set(0, groundY + 0.1, 30);
    console.log(`Player spawn set to guaranteed surface at y = ${groundY + 0.1}`);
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
