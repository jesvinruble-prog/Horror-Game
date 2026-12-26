/**
 * NUCLEAR OPACITY - FIRST-PERSON PLAYER CONTROLLER
 * First-person navigation with pointer lock, smooth crouching, stamina-managed sprint,
 * downward elevation raycasting, footstep audio triggers, and camera snap controls.
 */

import * as THREE from 'three';
import { ROOM4_CONFIG, isPointInRoom4Crater } from './Room4Interior.js';
import { ROOM2_CONFIG, isPointInRoom2Water, getRoom2NoiseRadius } from './Room2Interior.js';
import { isPointInTurbineFloodZone } from './TurbineInterior.js';
import { surfaceFromName } from './Footsteps.js';
import { isPointOnExteriorGravel, getExteriorFootstepNoiseRadius } from './ExteriorProps.js';

export class PlayerController {
  constructor(camera, domElement, mapLoader, audioManager) {
    this.camera = camera;
    this.domElement = domElement || document.body;
    this.mapLoader = mapLoader;
    this.audioManager = audioManager;

    // Movement speeds (m/s)
    this.WALK_SPEED = 3.2;
    this.SPRINT_SPEED = 5.5;
    this.CROUCH_SPEED = 1.6;

    // Camera heights
    this.STANDING_HEIGHT = 1.7;
    this.CROUCHING_HEIGHT = 0.9;
    this.currentEyeHeight = this.STANDING_HEIGHT;
    this.targetEyeHeight = this.STANDING_HEIGHT;

    // Position & orientation
    this.position = new THREE.Vector3().copy(this.mapLoader.playerSpawn);
    this.camera.position.copy(this.position);
    this.pitch = 0; // Look up/down (radians)
    this.yaw = 0;   // Look left/right (radians)
    this._appliedPitch = null;
    this._appliedYaw = null;
    this.mouseSensitivity = 0.0022;

    // Key states
    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
      crouch: false,
      interact: false,
    };

    // Stamina system (0 to 100)
    this.stamina = 100.0;
    this.isExhausted = false;
    this.STAMINA_DRAIN_RATE = 20.0;    // 100 -> 0 in 5 seconds
    this.STAMINA_RECOVERY_RATE = 14.0; // Recovers to 100 in ~7 seconds
    this.RECOVERY_THRESHOLD = 25.0;    // Must recover to 25 to sprint again

    // State flags
    this.isLocked = false;
    this.isFrozen = false;
    this.hideLock = null;     // set while hiding in a cupboard: frozen body, limited head turning, E still works
    this.isCrouched = false;
    this.isMoving = false;
    this.isFreeCam = false;
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.onInteractPressed = null;

    // Monster hearing acoustic event payload
    this.lastNoiseEvent = null;

    // Footstep distance tracker
    this.footstepDistance = 0.0;
    this.lastGroundMesh = null;
    this._wasInWater = false;

    // Raycaster for floor snapping
    this.floorRaycaster = new THREE.Raycaster();
    this.floorRaycaster.ray.direction.set(0, -1, 0);

    // Virtual touch joystick vector
    this.touchMoveVector = new THREE.Vector2(0, 0);

    // Temp vectors for math without GC allocations
    this._moveDirection = new THREE.Vector3();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._groundProbePos = new THREE.Vector3();
    this._colOrigin = new THREE.Vector3();
    this._colTarget = new THREE.Vector3();
    this._colDir = new THREE.Vector3();
    this._colRaycaster = new THREE.Raycaster();

    this._bindEvents();
  }

  _bindEvents() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Keyboard listeners
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => this._onKeyUp(e));

    // Pointer lock mouse movement
    document.addEventListener('mousemove', (e) => this._onMouseMove(e));

    // Pointer lock state changes
    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.domElement;
    });
  }

  /** Surface type under the player from the ground mesh's material / mesh name ('grass' | 'gravel' | null). */
  _groundSurface() {
    const m = this.lastGroundMesh;
    if (!m) return null;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    return surfaceFromName(`${mats.map((x) => x && x.name).join(' ')} ${m.name || ''}`);
  }

  _playStep(surface, isSprinting, interior, isCatwalk) {
    const a = this.audioManager;
    if (typeof a.playSurfaceStep === 'function') a.playSurfaceStep(surface, isSprinting, this.isCrouched, interior);
    else if (surface === 'gravel' && typeof a.playGravelFootstep === 'function') a.playGravelFootstep(isSprinting, this.isCrouched);
    else a.playFootstep(isSprinting, isCatwalk);
  }

  _onKeyDown(e) {
    if (this.isFrozen && !(this.hideLock && e.code === 'KeyE')) return;

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.keys.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.keys.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.keys.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.keys.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keys.sprint = true;
        break;
      case 'KeyC':
        if (e.repeat) break;
        // Toggle crouch
        this.isCrouched = !this.isCrouched;
        this.targetEyeHeight = this.isCrouched ? this.CROUCHING_HEIGHT : this.STANDING_HEIGHT;
        const crosshair = document.getElementById('crosshair');
        if (crosshair) crosshair.classList.toggle('crouched', this.isCrouched);
        break;
      case 'KeyE':
        if (e.repeat) break;
        this.keys.interact = true;
        if (this.onInteractPressed) {
          this.onInteractPressed();
        }
        break;
    }
  }

  _onKeyUp(e) {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.keys.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.keys.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.keys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.keys.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keys.sprint = false;
        break;
      case 'KeyE':
        this.keys.interact = false;
        break;
    }
  }

  _onMouseMove(e) {
    if (!this.isLocked || (this.isFrozen && !this.hideLock)) return;

    const movementX = e.movementX || 0;
    const movementY = e.movementY || 0;

    // Ignore bogus single-event OS/Chromium PointerLock recenter edge-warp spikes
    if (Math.abs(movementX) > 700 || Math.abs(movementY) > 700) {
      return;
    }

    this.yaw -= movementX * this.mouseSensitivity;
    this.pitch -= movementY * this.mouseSensitivity;

    // Clamp vertical look between -85° and +85°
    const maxPitch = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));
    if (this.hideLock) {
      const h = this.hideLock;
      let dy = this.yaw - h.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw = h.yaw + Math.max(-h.yawRange, Math.min(h.yawRange, dy));
      this.pitch = Math.max(h.pitchMin, Math.min(h.pitchMax, this.pitch));
    }

    this._updateCameraRotation();
  }

  _updateCameraRotation() {
    this._euler.set(this.pitch, this.yaw, 0);
    this.camera.quaternion.setFromEuler(this._euler);
    this._appliedPitch = this.pitch;
    this._appliedYaw = this.yaw;
  }

  /**
   * Smooth touch look control for mobile & tablet screens.
   * @param {number} deltaX - Horizontal touch swipe distance
   * @param {number} deltaY - Vertical touch swipe distance
   */
  applyTouchLook(deltaX, deltaY) {
    if (this.isFrozen) return;

    const touchSensitivity = 0.0038;
    this.yaw -= deltaX * touchSensitivity;
    this.pitch -= deltaY * touchSensitivity;

    // Clamp vertical look between -85° and +85°
    const maxPitch = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));

    this._updateCameraRotation();
  }

  /**
   * Request Pointer Lock on container element.
   */
  lock() {
    this.domElement.requestPointerLock?.();
  }

  /**
   * Unlock Pointer Lock.
   */
  unlock() {
    if (document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  /**
   * Freeze player controls (used for jumpscares and death).
   */
  freeze() {
    this.isFrozen = true;
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.sprint = false;
  }

  /**
   * Unfreeze player controls.
   */
  unfreeze() {
    this.isFrozen = false;
  }

  /**
   * Snap or rotate camera to face a target point (e.g. interactive door or objective).
   * @param {THREE.Vector3} targetPos
   * @param {number} t - Interpolation alpha (1.0 = instant snap)
   */
  lookAt(targetPos, t = 1.0) {
    const dir = new THREE.Vector3().subVectors(targetPos, this.camera.position);
    const lenSq = dir.lengthSq();
    if (lenSq < 1e-6) return;
    dir.multiplyScalar(1 / Math.sqrt(lenSq));

    const maxPitch = Math.PI / 2 - 0.05;
    const targetPitch = Math.max(
      -maxPitch,
      Math.min(maxPitch, Math.asin(Math.max(-1, Math.min(1, dir.y))))
    );
    const horizSq = dir.x * dir.x + dir.z * dir.z;
    const targetYaw = horizSq > 1e-5 ? Math.atan2(-dir.x, -dir.z) : this.yaw;

    if (t >= 1.0) {
      this.pitch = targetPitch;
      this.yaw = targetYaw;
    } else {
      this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, t);
      // Angular yaw interpolation
      let diff = (targetYaw - this.yaw) % (Math.PI * 2);
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > Math.PI) diff -= Math.PI * 2;
      this.yaw += diff * t;
    }
    this._updateCameraRotation();
  }

  /**
   * Per-frame update loop.
   * @param {number} delta - Delta time in seconds
   */
  update(delta) {
    if (this.isFrozen && !this.isFreeCam) return;

    if (this.pitch !== this._appliedPitch || this.yaw !== this._appliedYaw) {
      this._updateCameraRotation();
    }

    // Smooth crouch eye-height transition
    this.currentEyeHeight = THREE.MathUtils.damp(
      this.currentEyeHeight,
      this.targetEyeHeight,
      12,
      delta
    );

    // Compute input movement vector in camera planar direction
    this._moveDirection.set(0, 0, 0);

    if (this.keys.forward) this._moveDirection.z -= 1;
    if (this.keys.backward) this._moveDirection.z += 1;
    if (this.keys.left) this._moveDirection.x -= 1;
    if (this.keys.right) this._moveDirection.x += 1;

    // Mobile / Tablet virtual joystick input
    if (this.touchMoveVector && (Math.abs(this.touchMoveVector.x) > 0.001 || Math.abs(this.touchMoveVector.y) > 0.001)) {
      this._moveDirection.x += this.touchMoveVector.x;
      this._moveDirection.z += this.touchMoveVector.y;
    }

    this.isMoving = this._moveDirection.lengthSq() > 0.0001;

    // Determine current speed and update stamina
    let isSprinting = false;
    let currentSpeed = this.WALK_SPEED;

    if (this.isCrouched) {
      currentSpeed = this.CROUCH_SPEED;
      // Recover stamina slowly while crouching
      this.stamina = Math.min(100, this.stamina + this.STAMINA_RECOVERY_RATE * 0.75 * delta);
    } else if (this.keys.sprint && this.isMoving && !this.isExhausted) {
      isSprinting = true;
      currentSpeed = this.SPRINT_SPEED;
      this.stamina -= this.STAMINA_DRAIN_RATE * delta;

      if (this.stamina <= 0) {
        this.stamina = 0;
        this.isExhausted = true; // Forced walking until threshold reached
      }
    } else {
      // Walking or idle: replenish stamina
      this.stamina += this.STAMINA_RECOVERY_RATE * delta;
      if (this.stamina >= this.RECOVERY_THRESHOLD) {
        this.isExhausted = false;
      }
      if (this.stamina > 100) {
        this.stamina = 100;
      }
    }

    // Apply movement with obstacle collision detection
    if (this.isMoving) {
      this._moveDirection.normalize();

      // Transform direction by camera yaw only (horizontal plane)
      const cos = Math.cos(this.yaw);
      const sin = Math.sin(this.yaw);
      const moveX = (this._moveDirection.x * cos + this._moveDirection.z * sin) * currentSpeed * delta;
      const moveZ = (-this._moveDirection.x * sin + this._moveDirection.z * cos) * currentSpeed * delta;

      // Test X movement collision
      const nextX = this.position.x + moveX;
      if (!this._checkCollision(nextX, this.position.z)) {
        this.position.x = nextX;
      }

      // Test Z movement collision
      const nextZ = this.position.z + moveZ;
      if (!this._checkCollision(this.position.x, nextZ)) {
        this.position.z = nextZ;
      }

      if (this.isInsideSector5) {
        // Uniform warehouse boundary clamp: X: [392.2, 406.85], Z: [389.2, 410.8]
        // Stops player cleanly at the front impact rail of the pallet racks with zero gap and zero teleporting
        this.position.x = Math.max(392.2, Math.min(406.85, this.position.x));
        this.position.z = Math.max(389.2, Math.min(410.8, this.position.z));
      } else if (this.isInsideReactor) {
        // Sector 02 Reactor Complex broad envelope clamp (Origin: 550, 30, 400)
        this.position.x = Math.max(538.0, Math.min(560.0, this.position.x));
        this.position.z = Math.max(372.0, Math.min(428.0, this.position.z));
      } else if (this.isInsideSector3) {
        // Sector 03 Turbine Generator Hall envelope clamp (Origin: 700, 30, 400; 28m x 48m + south vestibule)
        this.position.x = Math.max(686.9, Math.min(713.1, this.position.x));
        this.position.z = Math.max(372.5, Math.min(423.1, this.position.z));
      } else if (this.isInsideRoom4) {
        // Sector 04 Reactor Building envelope clamp (Origin: 850, 30, 400; 34.8m x 18.1m + north exit vestibule)
        const ox = ROOM4_CONFIG.origin.x;
        const oz = ROOM4_CONFIG.origin.z;
        const doorWorldX = ox + ROOM4_CONFIG.doorLocalX;
        if (this.position.z < oz - 8.65) {
          this.position.x = Math.max(doorWorldX - 1.65, Math.min(doorWorldX + 1.65, this.position.x));
          this.position.z = Math.max(oz - 11.75, this.position.z);
        } else {
          this.position.x = Math.max(ox - 16.75, Math.min(ox + 16.75, this.position.x));
          this.position.z = Math.min(oz + 8.55, this.position.z);
        }
      } else if (this.isInsideRoom2) {
        // Room 02 Auxiliary Pump House envelope clamp (Origin: 1000, 30, 400; 34.8m x 18.1m + south exit vestibule)
        const ox = ROOM2_CONFIG.origin.x;
        const oz = ROOM2_CONFIG.origin.z;
        const doorWorldX = ox + ROOM2_CONFIG.doorLocalX;
        if (this.position.z > oz + 8.65) {
          this.position.x = Math.max(doorWorldX - 1.45, Math.min(doorWorldX + 1.45, this.position.x));
          this.position.z = Math.min(oz + 11.45, this.position.z);
        } else {
          this.position.x = Math.max(ox - 16.75, Math.min(ox + 16.75, this.position.x));
          this.position.z = Math.max(oz - 8.55, this.position.z);
        }
      } else {
        // Soft clamp within exterior perimeter containment fence (fence is at X: [-77.40, 76.20], Z: [-128.40, 125.20])
        const minX = this.mapLoader?.usingFallback ? -122 : -76.6;
        const maxX = this.mapLoader?.usingFallback ? 122 : 75.4;
        const minZ = this.mapLoader?.usingFallback ? -122 : -127.6;
        const maxZ = this.mapLoader?.usingFallback ? 122 : 124.4;
        this.position.x = Math.max(minX, Math.min(maxX, this.position.x));
        this.position.z = Math.max(minZ, Math.min(maxZ, this.position.z));
      }

      // Accumulate distance for footstep audio & water splash / monster hearing propagation
      const distStep = Math.hypot(moveX, moveZ);
      this.footstepDistance += distStep;

      const isCatwalk = this.mapLoader.isCatwalkSurface(this.lastGroundMesh);
      const isExterior =
        !this.isInsideSector5 &&
        !this.isInsideReactor &&
        !this.isInsideSector3 &&
        !this.isInsideRoom4 &&
        !this.isInsideRoom2;

      const room2Water = (this.isInsideRoom2 && !isCatwalk)
        ? isPointInRoom2Water(this.position.x, this.position.z, this.position.y)
        : { inWater: false, depth: 0, zoneName: null };

      const turbineFlooded = (this.isInsideSector3 && !isCatwalk)
        ? isPointInTurbineFloodZone(this.position.x, this.position.z, this.position.y)
        : false;

      const inWater = room2Water.inWater || turbineFlooded;
      const enteredWaterStep = inWater && !this._wasInWater && this.footstepDistance >= 0.25;
      this._wasInWater = inWater;

      const stepInterval = isSprinting ? 1.45 : this.isCrouched ? 2.8 : 2.1;
      if (this.footstepDistance >= stepInterval || enteredWaterStep) {
        this.footstepDistance = 0;
        const waterZoneName = room2Water.inWater
          ? room2Water.zoneName
          : (turbineFlooded ? 'TurbineEastFloodZone' : null);

        const gravelInfo = isExterior
          ? isPointOnExteriorGravel(this.position.x, this.position.z)
          : { onGravel: false, zoneName: null };

        if (inWater) {
          if (typeof this.audioManager.playWaterSplash === 'function') {
            this.audioManager.playWaterSplash(isSprinting, this.isCrouched);
          } else {
            this.audioManager.playFootstep(isSprinting, false);
          }
          if (room2Water.inWater && this.mapLoader.room2Interior && typeof this.mapLoader.room2Interior.spawnFootstepRipple === 'function') {
            this.mapLoader.room2Interior.spawnFootstepRipple(this.position.x, this.position.z);
          }
          if (turbineFlooded && this.mapLoader.turbineInterior && typeof this.mapLoader.turbineInterior.spawnFootstepRipple === 'function') {
            this.mapLoader.turbineInterior.spawnFootstepRipple(this.position.x, this.position.z);
          }
        } else if (gravelInfo.onGravel) {
          this._playStep('gravel', isSprinting, false, isCatwalk);
        } else if (isExterior && this._groundSurface() === 'grass') {
          this._playStep('grass', isSprinting, false, isCatwalk);
        } else if (isExterior && this._groundSurface() === 'gravel') {
          this._playStep('gravel', isSprinting, false, isCatwalk);
        } else {
          this._playStep(isCatwalk ? 'metal' : 'concrete', isSprinting, !isExterior, isCatwalk);
        }

        const noiseRadius = isExterior
          ? getExteriorFootstepNoiseRadius(isSprinting, this.isCrouched, gravelInfo.onGravel)
          : getRoom2NoiseRadius(isSprinting, this.isCrouched, inWater);
        const noiseType = inWater
          ? 'water_splash'
          : (gravelInfo.onGravel ? 'gravel_crunch' : (isCatwalk ? 'catwalk_step' : 'footstep'));

        this.lastNoiseEvent = {
          type: noiseType,
          radius: noiseRadius,
          x: this.position.x,
          y: this.position.y,
          z: this.position.z,
          zoneName: waterZoneName || gravelInfo.zoneName,
          isSprinting,
          isCrouched: this.isCrouched,
          inWater,
          onGravel: gravelInfo.onGravel,
          timestamp: Date.now(),
        };
        if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
          window.dispatchEvent(new CustomEvent('player-noise', { detail: this.lastNoiseEvent }));
        }
      }
    }

    // Ground raycast for elevation snap (steps, ramps, catwalks)
    if (!this.isFreeCam) {
      if (this.isInsideSector5 || this.isInsideReactor) {
        // Flat reinforced concrete floor at Y = 30.1
        // Rigid floor lock: player stays cleanly grounded with zero jitter
        this.position.y = 30.1;
      } else if (this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2) {
        // Multi-level Interior (Ground floor 30.0, recessed Room 2 trench 29.68, raised platform/catwalk + stairs)
        this._groundProbePos.set(this.position.x, this.position.y + 2.5, this.position.z);
        this.floorRaycaster.ray.origin.copy(this._groundProbePos);

        const intersects = this.floorRaycaster.intersectObjects(this.mapLoader.colliders, true)
          .filter((h) => !(h.object && h.object.userData && h.object.userData.isRailingBarrier));
        if (intersects.length > 0) {
          const hit = intersects[0];
          this.lastGroundMesh = hit.object;
          const targetGroundY = hit.point.y;
          if (targetGroundY - this.position.y <= 0.55) {
            if (Math.abs(targetGroundY - this.position.y) < 0.001) {
              this.position.y = targetGroundY;
            } else {
              this.position.y = THREE.MathUtils.damp(this.position.y, targetGroundY, 18, delta);
            }
          }
        } else {
          this.position.y = THREE.MathUtils.damp(this.position.y, 30.0, 12, delta);
        }
        const floorSafetyMin = this.isInsideRoom2 ? 29.40 : 29.85;
        if (this.position.y < floorSafetyMin) {
          this.position.y = 30.0;
        }
      } else {
        this._groundProbePos.set(this.position.x, this.position.y + 2.5, this.position.z);
        this.floorRaycaster.ray.origin.copy(this._groundProbePos);

        const intersects = this.floorRaycaster.intersectObjects(this.mapLoader.colliders, true);
        if (intersects.length > 0) {
          const hit = intersects[0];
          this.lastGroundMesh = hit.object;
          const targetGroundY = hit.point.y;

          // Only snap to elevation if step up is walkable (<= 0.35m)
          if (targetGroundY - this.position.y <= 0.35) {
            this.position.y = THREE.MathUtils.damp(this.position.y, targetGroundY, 16, delta);
          }
        } else {
          // Fallback to ground Y
          this.position.y = THREE.MathUtils.damp(this.position.y, this.mapLoader.playerSpawn.y, 8, delta);
        }

        // Safety guard against falling under the map
        const safetyMinY = this.mapLoader.playerSpawn.y - 5.0;
        if (this.position.y < safetyMinY) {
          this.position.y = this.mapLoader.playerSpawn.y;
        }
      }

      this.camera.position.set(
        this.position.x,
        this.position.y + this.currentEyeHeight,
        this.position.z
      );
    }
  }

  /**
   * Checks horizontal obstacle and wall collisions.
   * @param {number} targetX
   * @param {number} targetZ
   * @returns {boolean}
   */
  _checkCollision(targetX, targetZ) {
    const radius = 0.45; // Player body collision radius

    // 1. Direct solid volumetric hitboxes when inside Sector 5 interior
    if (this.isInsideSector5) {
      // a) Pallet Racks Entire Structure Hitbox (along East wall)
      // Front rail at X = 407.3, spans back to concrete East wall at 409.0, Z spans [391.8, 408.2]
      const rackMinX = 407.3 - radius; // 406.85
      const rackMaxX = 409.5;
      const rackMinZ = 391.8 - radius;
      const rackMaxZ = 408.2 + radius;

      if (targetX >= rackMinX && targetX <= rackMaxX && targetZ >= rackMinZ && targetZ <= rackMaxZ) {
        return true; // Solid collision with pallet rack!
      }

      // b) Radioactive Waste Drum Staging Bund Hitbox (near rear)
      // Bund center at (404.4, 392.0), width 4.2 (X: [402.3, 406.5]), depth 4.4 (Z: [389.8, 394.2])
      const radMinX = 402.3 - radius;
      const radMaxX = 406.5 + radius;
      const radMinZ = 389.8 - radius;
      const radMaxZ = 394.2 + radius;

      if (targetX >= radMinX && targetX <= radMaxX && targetZ >= radMinZ && targetZ <= radMaxZ) {
        return true; // Collision with radioactive staging bund & barrels!
      }

      // c) Sector 5 North Wall Lever, Fusebox & 3-Fuse Receptacle (X: 398.17..402.27, Z: 389.2)
      if (targetX >= 398.2 && targetX <= 402.3 && targetZ <= 389.8) {
        return true;
      }
    }

    // 2. Direct solid volumetric hitboxes when inside Sector 02 Reactor Complex
    if (this.isInsideReactor) {
      const localX = targetX - 550.0;
      const localZ = targetZ - 400.0;

      // Check navigable zones:
      // a) Entrance Vestibule
      const inVestibule = localX >= -12.1 && localX <= -9.4 && Math.abs(localZ - 16.92) <= 1.55;
      // b) Dome 1 Chamber (radius 9.4m)
      const distDome1 = Math.hypot(localX, localZ - 16.92);
      const inDome1 = distDome1 <= 9.4;
      // c) Connecting Transfer Hallway
      const inHallway = Math.abs(localX) <= 2.5 && Math.abs(localZ) <= 8.2;
      // d) Dome 2 Chamber (radius 9.4m)
      const distDome2 = Math.hypot(localX, localZ - (-16.92));
      const inDome2 = distDome2 <= 9.4;

      // If not inside any interior room space -> solid containment wall!
      if (!inVestibule && !inDome1 && !inHallway && !inDome2) {
        return true;
      }

      // Dome 1: Biological Shield & Reactor Core Pit (radius 2.9m)
      if (distDome1 < 2.9) {
        return true;
      }

      // Dome 1: Reactor Control Desk along East wall
      if (localX >= 7.2 && localX <= 9.2 && Math.abs(localZ - 16.92) <= 1.9) {
        return true;
      }

      // Dome 2: Spent Fuel Pool curbs (width 5.2m, length 8.2m)
      // Walkable inspection bridge passes through center (|dz| <= 0.65)
      const dzPool = Math.abs(localZ - (-16.92));
      if (Math.abs(localX) <= 2.85 && dzPool <= 4.35) {
        if (dzPool > 0.65) {
          return true; // Curb / pool barrier collision
        }
      }
    }

    // 3. Sector 04 Reactor Building (Room 4) crater rim & exit wall check
    if (this.isInsideRoom4) {
      if (isPointInRoom4Crater(targetX, targetZ)) {
        return true;
      }
    }

    if (!this.mapLoader || !this.mapLoader.colliders || this.mapLoader.colliders.length === 0) {
      return false;
    }

    // 2. Multi-elevation raycast checks against 3D mesh colliders
    const probeHeights = [0.35, 1.0];
    for (let i = 0; i < probeHeights.length; i++) {
      const checkHeight = probeHeights[i];
      this._colOrigin.set(this.position.x, this.position.y + checkHeight, this.position.z);
      this._colTarget.set(targetX, this.position.y + checkHeight, targetZ);
      this._colDir.subVectors(this._colTarget, this._colOrigin);
      const dist = this._colDir.length();

      if (dist < 0.0001) continue;
      const maxDist = radius + dist;
      this._colDir.normalize();

      this._colRaycaster.set(this._colOrigin, this._colDir);
      this._colRaycaster.near = 0;
      this._colRaycaster.far = maxDist;
      const intersects = this._colRaycaster.intersectObjects(this.mapLoader.colliders, true);

      for (const hit of intersects) {
        if (hit.distance < maxDist) {
          // Allow climbing walkable stair steps
          if (hit.object && hit.object.userData && hit.object.userData.isWalkableStep) {
            continue;
          }
          // Solid railing & staircase barriers block unconditionally from all angles
          if (hit.object && hit.object.userData && hit.object.userData.isRailingBarrier) {
            return true;
          }
          // Ignore horizontal floors/ground planes
          if (hit.face && hit.face.normal) {
            if (hit.face.normal.y > 0.6) {
              continue;
            }
          }
          return true; // Wall or obstacle collision detected
        }
      }
    }

    // 3. Radial body-clearance check around target point against interior staircase & catwalk railing barriers
    // Prevents diagonal or parallel grazing slip-through off stairs and platforms
    if (this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2 || this.isInsideReactor || this.isInsideSector5) {
      const barrierColliders = this.mapLoader.colliders.filter(
        (c) => c && c.userData && c.userData.isRailingBarrier
      );
      if (barrierColliders.length > 0) {
        const railRadius = 0.36;
        const diag = 0.70710678;
        const radialDirs = [
          new THREE.Vector3(1, 0, 0),
          new THREE.Vector3(-1, 0, 0),
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(0, 0, -1),
          new THREE.Vector3(diag, 0, diag),
          new THREE.Vector3(-diag, 0, diag),
          new THREE.Vector3(diag, 0, -diag),
          new THREE.Vector3(-diag, 0, -diag),
        ];
        const moveVecX = targetX - this.position.x;
        const moveVecZ = targetZ - this.position.z;

        for (const h of probeHeights) {
          const checkOrigin = new THREE.Vector3(targetX, this.position.y + h, targetZ);
          for (const rDir of radialDirs) {
            // Only test directions that move closer or perpendicular along target step
            const rc = new THREE.Raycaster(checkOrigin, rDir, 0, railRadius);
            const hits = rc.intersectObjects(barrierColliders, true);
            if (hits.length > 0 && hits[0].distance < railRadius) {
              // If already inside railRadius at current position, only block if moving closer toward hit
              const curOrigin = new THREE.Vector3(this.position.x, this.position.y + h, this.position.z);
              const curRc = new THREE.Raycaster(curOrigin, rDir, 0, railRadius);
              const curHits = curRc.intersectObjects(barrierColliders, true);
              if (curHits.length === 0 || hits[0].distance < curHits[0].distance - 0.0005) {
                if (moveVecX * rDir.x + moveVecZ * rDir.z > 0.0001) {
                  return true;
                }
              }
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Resets player position to spawn.
   * @param {THREE.Vector3} [customPos]
   * @param {number} [customYaw]
   */
  resetToSpawn(customPos = null, customYaw = null) {
    if (customPos) {
      this.position.copy(customPos);
    } else {
      this.position.copy(this.mapLoader.playerSpawn);
    }
    this.camera.position.set(
      this.position.x,
      this.position.y + this.STANDING_HEIGHT,
      this.position.z
    );
    this.pitch = 0;
    // Default yaw: face North towards the nuclear complex, reactor dome & cooling towers
    this.yaw = customYaw !== null ? customYaw : -0.1;
    this._updateCameraRotation();
    this.stamina = 100;
    this.isExhausted = false;
    this.isCrouched = false;
    this.targetEyeHeight = this.STANDING_HEIGHT;
    this.currentEyeHeight = this.STANDING_HEIGHT;
  }

  /**
   * Instantly teleports player to a specific position and facing orientation.
   * @param {THREE.Vector3} targetPos
   * @param {number|null} [yaw=null]
   * @param {number} [pitch=0]
   */
  teleport(targetPos, yaw = null, pitch = 0) {
    this.position.copy(targetPos);
    if (yaw !== null) this.yaw = yaw;
    this.pitch = pitch;
    this._updateCameraRotation();
    this.camera.position.set(
      this.position.x,
      this.position.y + this.currentEyeHeight,
      this.position.z
    );
  }

  /**
   * Cycles to the next open outdoor facility spawn point.
   * @returns {string} Spawn name
   */
  cycleSpawnPoint() {
    if (this.mapLoader && typeof this.mapLoader.getNextOutdoorSpawn === 'function') {
      const nextSpawn = this.mapLoader.getNextOutdoorSpawn();
      if (nextSpawn) {
        this.resetToSpawn(nextSpawn.pos, nextSpawn.yaw);
        return nextSpawn.name;
      }
    }
    this.resetToSpawn();
    return 'Default Outdoor Spawn';
  }
}
