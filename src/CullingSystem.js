import * as THREE from 'three';

/**
 * NUCLEAR OPACITY - HIGH PERFORMANCE FRUSTUM & OCCLUSION CULLING SYSTEM
 * 
 * Provides:
 * 1. Frustum Culling: Automatically hides any object that falls outside the camera's field of view (the player's line of sight).
 * 2. Occlusion Culling:
 *    a) Portal/Sector Culling: Completely unloads/hides Sector 5 Interior warehouse when player is in exterior courtyard,
 *       and hides exterior facility map when player is inside Sector 5.
 *    b) Dynamic Raycast Line-Of-Sight Occlusion: Hides objects behind solid walls or closed doors.
 * 3. Mobile & Tablet Performance Throttling:
 *    Limits DPR, distance-culls small props beyond render horizon, and disables distant point lights to prevent mobile GPU thermal lag.
 */
export class CullingSystem {
  constructor(camera) {
    this.camera = camera;
    this.frustum = new THREE.Frustum();
    this.projScreenMatrix = new THREE.Matrix4();
    this.raycaster = new THREE.Raycaster();

    // Cache vectors to prevent garbage collection spikes
    this._rayDir = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._probePos = new THREE.Vector3();
    this._targetWorldPos = new THREE.Vector3();

    // Registered dynamic & static occludable entities
    // Each entry: { id, object, getProbePoints, boundsSphere, boundsBox, currentSector, isOccluded, frameOffset }
    this.occludables = [];

    // Frame counter for round-robin CPU load distribution
    this.frameIndex = 0;

    // Detect mobile or tablet device
    this.isMobileOrTablet = this._detectMobileOrTablet();
    this.maxDetailDistance = this.isMobileOrTablet ? 45.0 : 90.0;
    this.lastExteriorStats = null;
  }

  _detectMobileOrTablet() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const userAgent = navigator.userAgent || '';
    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    const isSmallScreen = window.innerWidth <= 1024;
    return isMobileUa || (hasTouch && isSmallScreen);
  }

  /**
   * Updates camera frustum from current camera matrices.
   */
  updateFrustum() {
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.projScreenMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
    this.camera.getWorldPosition(this._camPos);
    this.camera.getWorldDirection(this._camDir);
  }

  /**
   * Tests if a world-space bounding sphere is inside or intersecting the camera's FOV.
   * @param {THREE.Sphere} sphere
   * @returns {boolean}
   */
  isSphereInFrustum(sphere) {
    return this.frustum.intersectsSphere(sphere);
  }

  /**
   * Tests if a world-space bounding box is inside or intersecting the camera's FOV.
   * @param {THREE.Box3} box
   * @returns {boolean}
   */
  isBoxInFrustum(box) {
    return this.frustum.intersectsBox(box);
  }

  /**
   * Ensures all meshes under a root Object3D have hardware frustum culling enabled
   * and properly computed bounding spheres.
   * @param {THREE.Object3D} root
   */
  enableMeshFrustumCulling(root) {
    if (!root) return;
    root.traverse((child) => {
      if (child.isMesh) {
        child.frustumCulled = true;
        if (child.geometry) {
          if (!child.geometry.boundingSphere) {
            child.geometry.computeBoundingSphere();
          }
          if (!child.geometry.boundingBox) {
            child.geometry.computeBoundingBox();
          }
        }
      }
    });
  }

  /**
   * Registers an object or group for automated Frustum + Line-Of-Sight Occlusion Culling.
   * @param {string} id - Unique identifier (e.g. 'generator', 'officeFurniture')
   * @param {THREE.Object3D} object - Three.js Object3D / Group / Mesh
   * @param {Object} options
   * @param {Function} [options.getProbePoints] - Returns array of Vector3 world positions to test for occlusion
   * @param {THREE.Sphere} [options.boundsSphere] - Cached world bounding sphere
   * @param {string} [options.sector] - 'exterior' | 'sector5' | 'any'
   * @param {number} [options.radius] - Approximate radius if sphere not provided
   */
  registerOccludable(id, object, options = {}) {
    if (!object) return;

    let sphere = options.boundsSphere || null;
    if (!sphere) {
      const radius = options.radius || 1.8;
      sphere = new THREE.Sphere(new THREE.Vector3(), radius);
    }

    const entry = {
      id,
      object,
      getProbePoints: options.getProbePoints || (() => {
        object.getWorldPosition(this._targetWorldPos);
        return [
          this._targetWorldPos.clone(),
          this._targetWorldPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
          this._targetWorldPos.clone().add(new THREE.Vector3(0, 2.0, 0))
        ];
      }),
      boundsSphere: sphere,
      radius: options.radius || 1.8,
      sector: options.sector || 'any', // 'exterior' | 'sector5' | 'any'
      isOccluded: false,
      frameOffset: this.occludables.length % 3
    };

    // Remove existing if re-registering
    this.occludables = this.occludables.filter(item => item.id !== id);
    this.occludables.push(entry);
  }

  /**
   * Tests if target probe points are blocked from the camera by solid walls/doors.
   * If all probe points are blocked by solid colliders, returns true (occluded).
   * @param {THREE.Vector3[]} probePoints - Target world points
   * @param {THREE.Object3D[]} colliders - Solid walls/doors
   * @param {THREE.Object3D} [ignoreObject] - Object to ignore in raycast
   * @returns {boolean} True if completely occluded behind walls/doors
   */
  checkOcclusion(probePoints, colliders, ignoreObject = null) {
    if (!colliders || colliders.length === 0 || !probePoints || probePoints.length === 0) {
      return false; // Can't prove occluded, keep visible
    }

    let blockedCount = 0;
    const camPos = this._camPos;

    for (let i = 0; i < probePoints.length; i++) {
      const probe = probePoints[i];
      this._rayDir.subVectors(probe, camPos);
      const targetDist = this._rayDir.length();

      if (targetDist < 0.3) {
        // Camera is right on top of object -> visible
        return false;
      }

      this._rayDir.normalize();
      this.raycaster.set(camPos, this._rayDir);
      this.raycaster.far = targetDist;

      const hits = this.raycaster.intersectObjects(colliders, false);

      // Check if any solid obstacle is in front of the probe point
      let isPointBlocked = false;
      for (let h = 0; h < hits.length; h++) {
        const hit = hits[h];
        // Ignore invisible collision triggers/hitboxes (they do not block optical line of sight)
        if (!hit.object || !hit.object.material || hit.object.material.visible === false || hit.object.name === 'DogCollider') {
          continue;
        }
        // Ignore the object itself or non-solid helpers
        if (ignoreObject && (hit.object === ignoreObject || ignoreObject.children.includes(hit.object))) {
          continue;
        }
        // Must be closer than target by at least 0.15m margin to count as an occluder
        if (hit.distance < targetDist - 0.15) {
          isPointBlocked = true;
          break;
        }
      }

      if (isPointBlocked) {
        blockedCount++;
      } else {
        // At least one point has direct line of sight! Object is visible.
        return false;
      }
    }

    // All tested points are obstructed by solid walls/doors
    return blockedCount === probePoints.length;
  }

  /**
   * Main per-frame culling update.
   * Handles:
   * 1. Portal / Sector switching between exterior map and Sector 5 interior warehouse.
   * 2. Frustum culling for registered actors and props.
   * 3. Raycast occlusion culling for objects behind solid walls or closed doors.
   * 4. Distance culling on mobile.
   * 
   * @param {Object} context
   * @param {boolean} context.isInsideSector5
   * @param {boolean} [context.isInsideReactor]
   * @param {boolean} [context.isInsideSector3]
   * @param {THREE.Group} context.mapGroup
   * @param {Sector5Interior} [context.sector5Interior]
   * @param {ReactorInterior} [context.reactorInterior]
   * @param {TurbineInterior} [context.turbineInterior]
   * @param {THREE.Object3D[]} context.colliders
   */
  update({ isInsideSector5, isInsideReactor, isInsideSector3, isInsideRoom4, isInsideRoom2, mapGroup, sector5Interior, reactorInterior, turbineInterior, room4Interior, room2Interior, colliders, exteriorSectionManager = null }) {
    this.frameIndex++;
    this.updateFrustum();

    const isInsideAnyInterior = !!(isInsideSector5 || isInsideReactor || isInsideSector3 || isInsideRoom4 || isInsideRoom2);

    // 1. PORTAL & SECTOR OCCLUSION CULLING
    // Sector 5 Interior Warehouse visibility
    if (sector5Interior && sector5Interior.group) {
      sector5Interior.group.visible = !!isInsideSector5;
    }

    // Sector 02 Reactor Containment Complex visibility
    if (reactorInterior && reactorInterior.group) {
      reactorInterior.group.visible = !!isInsideReactor;
    }
    if (reactorInterior && reactorInterior.exteriorDoorGroup) {
      reactorInterior.exteriorDoorGroup.visible = !isInsideAnyInterior;
    }

    // Sector 03 Turbine Generator Hall visibility
    if (turbineInterior && turbineInterior.group) {
      turbineInterior.group.visible = !!isInsideSector3;
    }
    if (turbineInterior && turbineInterior.exteriorDoorGroup) {
      turbineInterior.exteriorDoorGroup.visible = !isInsideAnyInterior;
    }

    // Sector 04 Reactor Building (Room 4) visibility
    if (room4Interior && room4Interior.group) {
      room4Interior.group.visible = !!isInsideRoom4;
    }
    if (room4Interior && room4Interior.exteriorDoorGroup) {
      room4Interior.exteriorDoorGroup.visible = !isInsideAnyInterior;
    }

    // Room 02 Auxiliary Pump House visibility
    if (room2Interior && room2Interior.group) {
      room2Interior.group.visible = !!isInsideRoom2;
    }
    if (room2Interior && room2Interior.exteriorDoorGroup) {
      room2Interior.exteriorDoorGroup.visible = !isInsideAnyInterior;
    }

    // Exterior facility map visibility
    if (mapGroup) {
      mapGroup.visible = !isInsideAnyInterior;
    }

    // Spatial grid section frustum culling for exterior map & dynamic exterior props
    if (exteriorSectionManager) {
      this.lastExteriorStats = exteriorSectionManager.cull(this.frustum, this._camPos, {
        isInsideAnyInterior,
        maxDistance: this.isMobileOrTablet ? 90 : 125,
        nearbyRadius: 24,
        frustumPadXZ: 1.5,
        cameraForwardY: this._camDir.y
      });
    }

    // 2. REGISTERED PROPS / FURNITURE OCCLUSION CULLING (Distributed Round-Robin)
    const activeColliders = colliders || [];
    for (let i = 0; i < this.occludables.length; i++) {
      const item = this.occludables[i];
      if (!item.object) continue;

      // Sector check
      if (item.sector === 'sector5' && !isInsideSector5) {
        item.object.visible = false;
        continue;
      }
      if (item.sector === 'exterior' && isInsideSector5) {
        item.object.visible = false;
        continue;
      }

      // Update world bounds position
      item.object.getWorldPosition(this._targetWorldPos);
      item.boundsSphere.center.copy(this._targetWorldPos);

      // Distance culling for mobile devices
      if (this.isMobileOrTablet) {
        const dist = this._camPos.distanceTo(this._targetWorldPos);
        if (dist > this.maxDetailDistance) {
          item.object.visible = false;
          continue;
        }
      }

      // 1. Frustum Culling
      const inFrustum = this.isSphereInFrustum(item.boundsSphere);
      if (!inFrustum) {
        item.object.visible = false;
        continue;
      }

      // 2. Line of sight Occlusion check (Round-robin every 3 frames per item)
      if ((this.frameIndex + item.frameOffset) % 3 === 0) {
        const probes = item.getProbePoints();
        const occluded = this.checkOcclusion(probes, activeColliders, item.object);
        item.isOccluded = occluded;
        item.object.visible = !occluded;
      } else {
        item.object.visible = !item.isOccluded;
      }
    }
  }
}
