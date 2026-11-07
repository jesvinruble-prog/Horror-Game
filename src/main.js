/**
 * NUCLEAR OPACITY - MAIN ORCHESTRATOR
 * Connects WebGLRenderer, MapLoader, PlayerController, Flashlight,
 * AudioManager, CullingSystem, and HUD UI elements for facility exploration.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AudioManager } from './AudioManager.js';
import { MapLoader } from './MapLoader.js';
import { PlayerController } from './PlayerController.js';
import { Flashlight } from './Flashlight.js';
import { MobileControls } from './MobileControls.js';
import { CullingSystem } from './CullingSystem.js';
import { DogCompanion } from './DogCompanion.js';

class NuclearOpacityGame {
  constructor() {
    window.game = this;
    window.THREE = THREE;
    this.canvas = document.getElementById('webgl-canvas');
    this.clock = new THREE.Clock();
    this.isBlackout = false;
    this.isFreeCam = false;
    this.isInsideSector5 = false;
    this.isTransitioning = false;
    this.cullingSystem = null;
    this.dogCompanion = null;

    // UI elements cache
    this.blocker = document.getElementById('blocker');
    this.debugMenu = document.getElementById('debug-menu');
    this.deathScreen = document.getElementById('death-screen');
    this.staminaFill = document.querySelector('.stamina-fill');
    this.batteryFill = document.querySelector('.battery-fill');
    this.batteryText = document.querySelector('.battery-text');
    this.cpmText = document.querySelector('.geiger-cpm-text');
    this.geigerBar = document.querySelector('.geiger-level-bar');
    this.coordText = document.querySelector('.coord-text');
    this.whiteFlashOverlay = document.getElementById('white-flash-overlay');
    this.doorPrompt = document.getElementById('door-prompt');
    this.doorPromptText = document.querySelector('.door-prompt-text');

    window.gameApp = this;

    this._initThree();
    this._initSystems();
    this._initEventListeners();
    this._startLoop();
  }

  _initThree() {
    // Software WebGL detection guard for headless / low-spec runners
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    // Scene setup with atmospheric deep night sky
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c121c);

    // Atmospheric night fog providing depth without pitch-black harsh cutoff
    this.scene.fog = new THREE.FogExp2(0x0c121c, 0.018);

    // Camera setup
    this.camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / window.innerHeight,
      0.08,
      300
    );
    this.scene.add(this.camera);

    // Initialize Frustum & Occlusion Culling System
    this.cullingSystem = new CullingSystem(this.camera);
    this.isMobileOrTablet = this.cullingSystem.isMobileOrTablet;

    // WebGL Renderer setup with mobile/tablet optimization
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl && !this.isMobileOrTablet,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // On mobile & tablets, clamp DPR to 1.15 to avoid thermal throttling and severe frame lag
    const maxDpr = this.isMobileOrTablet ? 1.15 : 1.35;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = this.isMobileOrTablet ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    // Modern color management
    if ('outputColorSpace' in this.renderer) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }

    // Studio environment reflection for PBR metallic realism
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {
      // Fallback if RoomEnvironment is not available
    }

    // Baseline ambient night illumination (soft facility security with dark shadows)
    this.ambientLight = new THREE.AmbientLight(0x141c28, 0.12);
    this.scene.add(this.ambientLight);

    // Hemispherical natural sky-to-ground fill (subtle cool night sky, dark ground bounce)
    this.hemiLight = new THREE.HemisphereLight(0x222e3d, 0x0c120e, 0.10);
    this.scene.add(this.hemiLight);

    // Directional moonlight for authentic outdoor silhouettes without washing out flashlight shadows
    this.moonLight = new THREE.DirectionalLight(0xa0b8d8, 0.28);
    this.moonLight.position.set(40, 80, 50);
    this.moonLight.castShadow = !this.isSoftwareGl;
    if (this.moonLight.castShadow) {
      const shadowRes = this.isMobileOrTablet ? 512 : 1024;
      this.moonLight.shadow.mapSize.width = shadowRes;
      this.moonLight.shadow.mapSize.height = shadowRes;
      this.moonLight.shadow.camera.near = 10;
      this.moonLight.shadow.camera.far = 220;
      const d = 110;
      this.moonLight.shadow.camera.left = -d;
      this.moonLight.shadow.camera.right = d;
      this.moonLight.shadow.camera.top = d;
      this.moonLight.shadow.camera.bottom = -d;
      this.moonLight.shadow.bias = -0.0008;
    }
    this.scene.add(this.moonLight);
  }

  _initSystems() {
    // 1. Audio Manager (Web Audio API)
    this.audioManager = new AudioManager();

    // 2. Map Loader
    this.mapLoader = new MapLoader(this.scene);
    this.mapLoader.load('/models/nuclearplant.glb').then(() => {
      if (this.playerController) {
        this.playerController.resetToSpawn();
      }
      if (this.cullingSystem) {
        this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.mapGroup);
        if (this.mapLoader.sector5Interior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.sector5Interior.group);
        }
      }
    });

    // 3. Player Controller
    this.playerController = new PlayerController(
      this.camera,
      document.body,
      this.mapLoader,
      this.audioManager
    );
    this.playerController.resetToSpawn();
    this.playerController.onInteractPressed = () => this._handleInteraction();

    // 4. Flashlight attached to camera
    this.flashlight = new Flashlight(this.camera, this.audioManager);

    // 5. Mobile & Tablet tactical virtual controls (Touch devices only)
    this.mobileControls = new MobileControls(this);
    this.isTouchDevice = this.mobileControls.isTouch;

    // 6. Playful Dog Companion at (x: -3.1, y: 6.4, z: 94.4)
    this.dogCompanion = new DogCompanion(this.scene, this.audioManager);
    if (this.dogCompanion.collider && this.mapLoader) {
      this.mapLoader.colliders.push(this.dogCompanion.collider);
    }
  }

  _initEventListeners() {
    // Window Resize
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Blocker Click/Tap-to-Play
    if (this.blocker) {
      const handleStart = (e) => {
        if (e && e.type === 'touchstart') e.preventDefault();
        this.audioManager.unlock();
        if (!this.isTouchDevice) {
          this.playerController.lock();
        }
        this.blocker.style.display = 'none';
      };

      this.blocker.addEventListener('click', handleStart);
      this.blocker.addEventListener('touchstart', handleStart, { passive: false });
    }

    // PointerLock state synchronization (Desktop only)
    document.addEventListener('pointerlockchange', () => {
      if (!this.isTouchDevice && document.pointerLockElement !== document.body) {
        if (this.blocker) this.blocker.style.display = 'flex';
      }
    });

    // Debug Menu Buttons
    document.getElementById('btn-blackout')?.addEventListener('click', () => this.toggleBlackout());
    document.getElementById('btn-freecam')?.addEventListener('click', () => this.toggleFreeCam());
    document.getElementById('btn-spawn')?.addEventListener('click', () => this.cycleSpawnPoint());
    document.getElementById('btn-goto-dog')?.addEventListener('click', () => this.warpToDog());
    document.getElementById('btn-restart')?.addEventListener('click', () => this.restartGame());
    document.getElementById('btn-mobile-touch')?.addEventListener('click', () => this.toggleMobileControls());

    // Global Key Shortcuts
    window.addEventListener('keydown', (e) => {
      switch (e.code) {
        case 'KeyH':
          this.toggleDebugMenu();
          break;
        case 'KeyB':
          this.toggleBlackout();
          break;
        case 'KeyT':
          this.toggleFreeCam();
          break;
        case 'KeyP':
          this.cycleSpawnPoint();
          break;
        case 'KeyG':
          this.warpToDog();
          break;
        case 'KeyJ':
          this.warpToSector5();
          break;
        case 'KeyM':
          this.toggleMobileControls();
          break;
      }
    });
  }

  toggleMobileControls() {
    if (!this.mobileControls) return;
    if (!this.mobileControls.container) {
      this.mobileControls.forceEnabled = true;
      this.mobileControls.init();
      this.isTouchDevice = true;
    } else {
      const isHidden = this.mobileControls.container.style.display === 'none';
      this.mobileControls.container.style.display = isHidden ? 'block' : 'none';
      this.isTouchDevice = isHidden;
      document.body.classList.toggle('touch-device', isHidden);
    }
    const btn = document.getElementById('btn-mobile-touch');
    if (btn) {
      btn.innerHTML = `MOBILE JOYSTICK <span class="key">[M]: ${this.isTouchDevice ? 'ACTIVE' : 'OFF'}</span>`;
    }
  }

  cycleSpawnPoint() {
    if (!this.playerController) return;
    const spawnName = this.playerController.cycleSpawnPoint();
    console.log(`Spawn point set to: ${spawnName}`);
    const badge = document.querySelector('.sector-name');
    if (badge) {
      const original = badge.textContent;
      badge.textContent = `OUTDOOR: ${spawnName.toUpperCase()}`;
      setTimeout(() => {
        if (badge) badge.textContent = original;
      }, 3500);
    }
  }

  warpToDog() {
    if (!this.playerController) return;
    this.isInsideSector5 = false;
    this.playerController.isInsideSector5 = false;
    if (this.dogCompanion && this.dogCompanion.group) {
      this.dogCompanion.group.visible = true;
    }
    // Warp ~2.1m in front of dog facing towards its front/face
    this.playerController.teleport(new THREE.Vector3(-2.4, 6.46, 92.4));
    this.playerController.lookAt(new THREE.Vector3(-3.1, 6.9, 94.4));
    const badge = document.querySelector('.sector-name');
    if (badge) {
      const original = badge.textContent;
      const animName = this.dogCompanion?.currentAnimName?.toUpperCase() || 'CANINE';
      badge.textContent = `COMPANION: ${animName}`;
      setTimeout(() => {
        if (badge) badge.textContent = original;
      }, 3500);
    }
  }

  warpToSector5() {
    this.triggerWhiteScreenTransition(true);
    setTimeout(() => {
      if (this.playerController) {
        this.playerController.teleport(new THREE.Vector3(400.0, 30.1, 397.0), 0.0, 0.0);
      }
    }, 250);
  }

  warpToFusebox() {
    this.triggerWhiteScreenTransition(true);
    setTimeout(() => {
      if (this.playerController) {
        this.playerController.teleport(new THREE.Vector3(400.1, 30.1, 391.4), 0.0, 0.0);
      }
    }, 250);
  }

  toggleDebugMenu() {
    if (!this.debugMenu) return;
    this.debugMenu.classList.toggle('hidden');
  }

  toggleBlackout() {
    this.isBlackout = !this.isBlackout;
    this.ambientLight.intensity = this.isBlackout ? 0.005 : 0.12;
    this.hemiLight.intensity = this.isBlackout ? 0.01 : 0.10;
    this.scene.fog.density = this.isBlackout ? 0.055 : 0.038;
    this.audioManager.toggleBlackoutHum(this.isBlackout);

    const btn = document.getElementById('btn-blackout');
    if (btn) {
      btn.innerHTML = `TOGGLE BLACKOUT <span class="key">[B]: ${this.isBlackout ? 'ON' : 'OFF'}</span>`;
    }
  }

  toggleFreeCam() {
    this.isFreeCam = !this.isFreeCam;
    this.playerController.isFreeCam = this.isFreeCam;
    const btn = document.getElementById('btn-freecam');
    if (btn) {
      btn.innerHTML = `FREE-CAM INSPECT <span class="key">[T]: ${this.isFreeCam ? 'ON' : 'OFF'}</span>`;
    }
  }

  restartGame() {
    if (this.deathScreen) this.deathScreen.classList.remove('active');
    const jumpscareOverlay = document.getElementById('jumpscare-overlay');
    if (jumpscareOverlay) jumpscareOverlay.classList.remove('active');

    this.playerController.resetToSpawn();
    this.playerController.unfreeze();
    this.flashlight.battery = 100;
    this.flashlight.isOn = true;

    // Re-lock controls
    this.playerController.lock();
  }

  /**
   * Proximity detection for Sector 5 exterior and interior doors.
   * Prompts user and auto-triggers on physical touch/collision.
   */
  _checkDoorProximity() {
    if (this.isTransitioning || !this.playerController) return;

    const playerPos = this.playerController.position;

    if (!this.isInsideSector5) {
      // 1. Check Dog Proximity
      if (this.dogCompanion) {
        const dogDist = this.dogCompanion.getDistanceTo(playerPos);
        if (dogDist < 2.8) {
          if (this.doorPrompt) {
            this.doorPrompt.classList.remove('hidden');
            const animName = this.dogCompanion.currentAnimName ? ` [${this.dogCompanion.currentAnimName.toUpperCase()}]` : '';
            if (this.doorPromptText) this.doorPromptText.textContent = `PET PLAYFUL DOG${animName} [E]`;
          }
          return;
        }
      }

      // Exterior Door at Sector 5 Courtyard (Cube.008_black_0): X: 40.38, Y: 7.25, Z: 29.16
      const extDoorPos = this.mapLoader.sector5Interior?.exteriorDoorPos || new THREE.Vector3(40.38, 7.25, 29.16);
      const dist = Math.hypot(playerPos.x - extDoorPos.x, playerPos.z - extDoorPos.z);

      if (dist < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER SECTOR 05 DEPOT';
        }
        // If player physically touches the door (< 1.35m) -> auto trigger white screen transition!
        if (dist < 1.35) {
          this.triggerWhiteScreenTransition(true);
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else {
      // Sector 5 Fusebox interaction prompt
      if (this.mapLoader.sector5Interior) {
        const fbDist = this.mapLoader.sector5Interior.getDistanceToFusebox(playerPos);
        if (fbDist < 2.8) {
          if (this.doorPrompt) {
            this.doorPrompt.classList.remove('hidden');
            if (this.doorPromptText) this.doorPromptText.textContent = 'INSPECT BREAKER FUSEBOX [E]';
          }
          return;
        }
      }

      // Interior Exit Door at Sector 5 Warehouse: X: 400.0, Y: 31.2, Z: 411.6
      const intDoorPos = this.mapLoader.sector5Interior?.interiorDoorPos || new THREE.Vector3(400.0, 31.2, 411.6);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO COURTYARD';
        }
        // If player physically touches the interior door (< 1.35m) -> auto trigger return transition!
        if (dist < 1.35) {
          this.triggerWhiteScreenTransition(false);
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    }
  }

  /**
   * Handle interact key [E] press.
   */
  _handleInteraction() {
    if (this.isTransitioning || !this.playerController) return;
    const playerPos = this.playerController.position;

    if (!this.isInsideSector5) {
      if (this.dogCompanion) {
        const dogDist = this.dogCompanion.getDistanceTo(playerPos);
        if (dogDist < 3.2) {
          this.dogCompanion.interact();
          if (this.doorPromptText) {
            const animName = this.dogCompanion.currentAnimName ? ` [${this.dogCompanion.currentAnimName.toUpperCase()}]` : '';
            this.doorPromptText.textContent = `PET PLAYFUL DOG${animName} [E]`;
          }
          return;
        }
      }

      const extDoorPos = this.mapLoader.sector5Interior?.exteriorDoorPos || new THREE.Vector3(40.38, 7.25, 29.16);
      const dist = Math.hypot(playerPos.x - extDoorPos.x, playerPos.z - extDoorPos.z);
      if (dist < 3.2) {
        this.triggerWhiteScreenTransition(true);
      }
    } else {
      if (this.mapLoader.sector5Interior) {
        const fbDist = this.mapLoader.sector5Interior.getDistanceToFusebox(playerPos);
        if (fbDist < 2.8) {
          this.mapLoader.sector5Interior.interactFusebox();
          if (this.doorPromptText) {
            this.doorPromptText.textContent = 'BREAKER PANEL CYCLED [E]';
          }
          return;
        }
      }

      const intDoorPos = this.mapLoader.sector5Interior?.interiorDoorPos || new THREE.Vector3(400.0, 31.2, 411.6);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.2) {
        this.triggerWhiteScreenTransition(false);
      }
    }
  }

  /**
   * White Screen Flash Transition:
   * Flashes screen pure white for exactly 0.2s (200ms) as requested, moves player, and fades in.
   * @param {boolean} toInterior - True if entering Sector 5, False if exiting to courtyard
   */
  triggerWhiteScreenTransition(toInterior) {
    if (this.isTransitioning) return;
    this.isTransitioning = true;

    // 1. Play synthesized airlock / door latch sound
    this.audioManager.playDoorTransition();

    // 2. Hide door prompt
    if (this.doorPrompt) this.doorPrompt.classList.add('hidden');

    // 3. Flash to solid pure white screen
    if (this.whiteFlashOverlay) {
      this.whiteFlashOverlay.classList.add('active');
    }

    // 4. Hold white screen for 0.2 seconds (200ms)
    setTimeout(() => {
      if (toInterior) {
        this.isInsideSector5 = true;
        this.playerController.isInsideSector5 = true;
        const targetPos = this.mapLoader.sector5Interior?.interiorSpawn || new THREE.Vector3(400.0, 30.1, 409.5);
        this.playerController.teleport(targetPos, 0.0);

        const badge = document.querySelector('.sector-name');
        if (badge) badge.textContent = 'SECTOR 05 - LOGISTICS DEPOT';
        console.log('Entered Sector 5 Interior Warehouse at (400, 30, 409.5)');
      } else {
        this.isInsideSector5 = false;
        this.playerController.isInsideSector5 = false;
        const returnPos = this.mapLoader.sector5Interior?.exteriorReturnPos || new THREE.Vector3(40.38, 6.46, 31.2);
        this.playerController.teleport(returnPos, Math.PI);

        const badge = document.querySelector('.sector-name');
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        console.log('Exited Sector 5 to Courtyard at (40.38, 6.46, 31.2)');
      }

      // Enforce immediate sector portal occlusion culling
      if (this.cullingSystem) {
        this.cullingSystem.update({
          isInsideSector5: this.isInsideSector5,
          mapGroup: this.mapLoader ? this.mapLoader.mapGroup : null,
          sector5Interior: this.mapLoader ? this.mapLoader.sector5Interior : null,
          colliders: this.mapLoader ? this.mapLoader.colliders : []
        });
      }

      // 5. Fade out white screen smoothly
      setTimeout(() => {
        if (this.whiteFlashOverlay) {
          this.whiteFlashOverlay.classList.remove('active');
        }
        setTimeout(() => {
          this.isTransitioning = false;
        }, 220);
      }, 40);
    }, 200);
  }

  _updateHUD() {
    // 1. Stamina Bar
    if (this.staminaFill) {
      const staminaPct = Math.max(0, Math.min(100, this.playerController.stamina));
      this.staminaFill.style.width = `${staminaPct}%`;
      this.staminaFill.classList.toggle('exhausted', this.playerController.isExhausted);
    }

    // 1.5. Coordinate Display
    if (this.coordText) {
      const pos = this.playerController.position;
      this.coordText.textContent = `${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`;
    }

    // 2. Flashlight Battery
    if (this.batteryFill && this.batteryText) {
      const batteryPct = Math.max(0, Math.round(this.flashlight.battery));
      this.batteryFill.style.width = `${batteryPct}%`;
      this.batteryFill.classList.toggle('low', batteryPct < 20);
      this.batteryText.textContent = `${batteryPct}%`;
    }

    // 3. Geiger Counter CPM Digital Readout & Needle Bar (Dynamically reactive)
    if (this.cpmText && this.geigerBar) {
      let cpm = 22 + Math.floor(Math.random() * 5);
      let barPct = 6;
      let isHighRad = false;

      // Elevated radiation detection when near Sector 5 radioactive barrels
      if (this.isInsideSector5 && this.mapLoader.sector5Interior) {
        const radDist = this.mapLoader.sector5Interior.getDistanceToRadiationHotspot(this.playerController.position);
        if (radDist < 7.0) {
          const intensity = Math.max(0, 1.0 - (radDist / 7.0));
          cpm = 24 + Math.floor(intensity * 68 + Math.random() * 8);
          barPct = Math.min(100, Math.round(6 + intensity * 74));
          isHighRad = cpm > 45;

          // Realistic random Geiger ticks based on proximity
          if (Math.random() < intensity * 0.40) {
            this.audioManager.playGeigerClick(radDist);
          }
        }
      }

      this.cpmText.textContent = `${cpm.toLocaleString()} CPM`;
      this.geigerBar.style.width = `${barPct}%`;
      this.cpmText.classList.toggle('geiger-danger', isHighRad);
    }
  }

  _afterDraw(cb) {
    try {
      const gl = this.renderer.getContext();
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          window.setTimeout(poll, 4);
        } else {
          if (sync) gl.deleteSync(sync);
          window.setTimeout(cb, 60);
        }
      };
      window.setTimeout(poll, 4);
    } catch {
      window.setTimeout(cb, 60);
    }
  }

  _startLoop() {
    const tick = () => {
      const delta = Math.min(this.clock.getDelta(), 0.1);
      const time = this.clock.getElapsedTime();

      // 1. Update Player Controller
      this.playerController.update(delta);

      // 2. Update Flashlight viewmodel & battery
      this.flashlight.update(
        delta,
        this.playerController.isMoving,
        this.playerController.keys.sprint && !this.playerController.isExhausted
      );

      // 3. Update Mobile Controls
      if (this.mobileControls) {
        this.mobileControls.update();
      }

      // 4. Update Map Loader
      if (this.mapLoader) {
        this.mapLoader.update(delta, time);
      }

      // 4.5. Update Dog Companion (AnimationMixer & Sector Visibility)
      if (this.dogCompanion) {
        this.dogCompanion.update(delta);
        if (this.dogCompanion.group) {
          this.dogCompanion.group.visible = !this.isInsideSector5;
        }
      }

      // 5. Automated Frustum & Line-Of-Sight Occlusion Culling
      // Automatically hides objects outside camera FOV or blocked behind solid walls/doors
      if (this.cullingSystem) {
        this.cullingSystem.update({
          isInsideSector5: this.isInsideSector5,
          mapGroup: this.mapLoader ? this.mapLoader.mapGroup : null,
          sector5Interior: this.mapLoader ? this.mapLoader.sector5Interior : null,
          colliders: this.mapLoader ? this.mapLoader.colliders : []
        });
      }

      // 6. Blinking red sector alarm beacon
      if (this.mapLoader && this.mapLoader.reactorBeacon) {
        const beaconPulse = Math.sin(time * 4.0);
        this.mapLoader.reactorBeacon.material.emissiveIntensity = beaconPulse > 0 ? 2.5 : 0.2;
      }

      // 7. Check Door Proximity & Trigger
      this._checkDoorProximity();

      // 8. Update HUD UI
      this._updateHUD();

      // 8. Render Scene
      this.renderer.render(this.scene, this.camera);

      // Loop scheduling: paced afterDraw on software WebGL, rAF on GPU
      if (this.isSoftwareGl) {
        this._afterDraw(tick);
      } else {
        requestAnimationFrame(tick);
      }
    };

    tick();
  }
}

// Instantiate game on page load
window.addEventListener('DOMContentLoaded', () => {
  new NuclearOpacityGame();
});
