/**
 * NUCLEAR OPACITY - MAIN ORCHESTRATOR (TESTING MODE - NO MONSTER)
 * Connects WebGLRenderer, MapLoader, PlayerController, Flashlight,
 * AudioManager, and HUD UI elements for facility exploration and testing.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AudioManager } from './AudioManager.js';
import { MapLoader } from './MapLoader.js';
import { PlayerController } from './PlayerController.js';
import { Flashlight } from './Flashlight.js';
import { MobileControls } from './MobileControls.js';

class NuclearOpacityGame {
  constructor() {
    window.game = this;
    window.THREE = THREE;
    this.canvas = document.getElementById('webgl-canvas');
    this.clock = new THREE.Clock();
    this.isBlackout = false;
    this.isFreeCam = false;

    // UI elements cache
    this.blocker = document.getElementById('blocker');
    this.debugMenu = document.getElementById('debug-menu');
    this.deathScreen = document.getElementById('death-screen');
    this.staminaFill = document.querySelector('.stamina-fill');
    this.batteryFill = document.querySelector('.battery-fill');
    this.batteryText = document.querySelector('.battery-text');
    this.cpmText = document.querySelector('.geiger-cpm-text');
    this.geigerBar = document.querySelector('.geiger-level-bar');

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

    // WebGL Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.20;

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

    // Baseline ambient night illumination (soft facility security & overcast moonlight)
    this.ambientLight = new THREE.AmbientLight(0x4a5b74, 0.48);
    this.scene.add(this.ambientLight);

    // Hemispherical natural sky-to-ground fill (cool night sky, soft mossy ground bounce)
    this.hemiLight = new THREE.HemisphereLight(0x647c9d, 0x2e3d32, 0.42);
    this.scene.add(this.hemiLight);

    // Directional moonlight for authentic outdoor depth and soft shadows
    this.moonLight = new THREE.DirectionalLight(0xa8bfe0, 0.55);
    this.moonLight.position.set(40, 80, 50);
    this.moonLight.castShadow = !this.isSoftwareGl;
    if (this.moonLight.castShadow) {
      this.moonLight.shadow.mapSize.width = 1024;
      this.moonLight.shadow.mapSize.height = 1024;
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
    });

    // 3. Player Controller
    this.playerController = new PlayerController(
      this.camera,
      document.body,
      this.mapLoader,
      this.audioManager
    );
    this.playerController.resetToSpawn();

    // 4. Flashlight attached to camera
    this.flashlight = new Flashlight(this.camera, this.audioManager);

    // 5. Mobile & Tablet tactical virtual controls (Touch devices only)
    this.mobileControls = new MobileControls(this);
    this.isTouchDevice = this.mobileControls.isTouch;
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

  toggleDebugMenu() {
    if (!this.debugMenu) return;
    this.debugMenu.classList.toggle('hidden');
  }

  toggleBlackout() {
    this.isBlackout = !this.isBlackout;
    this.ambientLight.intensity = this.isBlackout ? 0.005 : 0.06;
    this.hemiLight.intensity = this.isBlackout ? 0.01 : 0.08;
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

  _updateHUD(distanceToMonster) {
    // 1. Stamina Bar
    if (this.staminaFill) {
      const staminaPct = Math.max(0, Math.min(100, this.playerController.stamina));
      this.staminaFill.style.width = `${staminaPct}%`;
      this.staminaFill.classList.toggle('exhausted', this.playerController.isExhausted);
    }

    // 2. Flashlight Battery
    if (this.batteryFill && this.batteryText) {
      const batteryPct = Math.max(0, Math.round(this.flashlight.battery));
      this.batteryFill.style.width = `${batteryPct}%`;
      this.batteryFill.classList.toggle('low', batteryPct < 20);
      this.batteryText.textContent = `${batteryPct}%`;
    }

    // 3. Geiger Counter CPM Digital Readout & Needle Bar (Safe baseline during test mode)
    if (this.cpmText && this.geigerBar) {
      const cpm = 22 + Math.floor(Math.random() * 5);
      const barPct = 6;
      this.cpmText.textContent = `${cpm.toLocaleString()} CPM`;
      this.geigerBar.style.width = `${barPct}%`;
      this.cpmText.classList.remove('geiger-danger');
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

      // 4. Blinking red sector alarm beacon
      if (this.mapLoader.reactorBeacon) {
        const beaconPulse = Math.sin(this.clock.getElapsedTime() * 4.0);
        this.mapLoader.reactorBeacon.material.emissiveIntensity = beaconPulse > 0 ? 2.5 : 0.2;
      }

      // 5. Update HUD UI
      this._updateHUD(50.0);

      // 5. Render Scene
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
