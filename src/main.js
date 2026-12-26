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
import { MonsterCage, yawToFace } from './MonsterCage.js';
import { Monster, MS as MONSTER_STATE } from './Monster.js';
import { computeRoom4RadiationIntensity } from './Room4Interior.js';
import { FuseManager, findFuseWarpStandPosition } from './FuseManager.js';
import { PlayerCharacterModel } from './PlayerCharacterModel.js';
import { isPointInTurbineLiveWireTrap } from './TurbineInterior.js';
import { INTERIOR_LIGHT } from './LightingConfig.js';
import { lightFlicker } from './LightFlicker.js';
import { AtmosphereFX } from './AtmosphereFX.js';
import { CupboardManager } from './Cupboard.js';

/** Above this reading the Geiger counter stops clicking (the readout keeps updating). */
const GEIGER_CLICK_MAX_CPM = 200;
import { buildSector5Corner } from './Sector5Corner.js';
import { GrassField } from './GrassField.js';
import { STAGE, STAGE_INFO, computeStage, canDo, lockedReason } from './ObjectiveFlow.js';

class NuclearOpacityGame {
  constructor() {
    window.game = this;
    window.THREE = THREE;
    this.canvas = document.getElementById('webgl-canvas');
    this.clock = new THREE.Clock();
    this.isBlackout = false;
    this.isFreeCam = false;
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.isTransitioning = false;
    this.cullingSystem = null;
    this.dogCompanion = null;
    this.monsterCage = null;
    this.monster = null;
    this._monsterTarget = null;
    this._warmedExteriorVersion = -1;
    this._warmedDogGlb = false;
    this._fuseWarpIndex = -1;
    this.objectiveStage = STAGE.FUSES;
    this._truckDebugOverride = false;
    this._objectiveHudKey = '';
    this._valveAudioCooldown = 0;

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
    this.doorPromptKey = document.querySelector('#door-prompt .door-key');
    this.doorPromptText = document.querySelector('.door-prompt-text');
    this.ritchieDialogueEl = document.getElementById('ritchie-dialogue');
    this.ritchieDialogueTextEl = document.getElementById('ritchie-dialogue-text');

    this._initThree();
    this._initSystems();
    this._initEventListeners();
    this._startLoop();
    window.gameApp = this;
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

    // Scene setup with oppressive abyssal horror night sky
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1220);

    // Dense survival-horror night fog so distant unlit geometry dissolves into darkness
    this.scene.fog = new THREE.FogExp2(0x0a1220, 0.0135);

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
    this._fxPending = true;

    // WebGL Renderer setup with mobile/tablet optimization
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl && !this.isMobileOrTablet,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: this.isSoftwareGl,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // On mobile & tablets, clamp DPR to 1.15 to avoid thermal throttling and severe frame lag
    const maxDpr = this.isMobileOrTablet ? 1.15 : 1.35;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = this.isMobileOrTablet ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    // Modern color management
    if ('outputColorSpace' in this.renderer) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }

    // Subtle metallic IBL rim reflection (heavily damped so dark horror shadows remain pitch-dark)
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      if ('environmentIntensity' in this.scene) {
        this.scene.environmentIntensity = 0.05;
      }
      pmrem.dispose();
    } catch {
      // Fallback if RoomEnvironment is not available
    }

    // Dim horror baseline ambient & sky fill (unlit areas sink into deep shadow)
    this.ambientLight = new THREE.AmbientLight(0x1a2740, 0.16);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0x2a3d5c, 0x0a0f14, 0.24);
    this.scene.add(this.hemiLight);

    // Faint cold moonlight for distant industrial tower silhouettes only
    this.moonLight = new THREE.DirectionalLight(0x8fa9d0, 0.6);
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
      if (this.mapLoader.sector5Interior) {
        this.mapLoader.sector5Interior.onFloodlightsPoweredChange = (on) => {
          this.mapLoader.setYardFloodlightsActive(on);
          const flBtn = document.getElementById('btn-floodlights');
          if (flBtn) {
            flBtn.innerHTML = `YARD FLOODLIGHTS <span class="key">${on ? 'ON' : 'OFF'}</span>`;
          }
        };
      }
      if (this.cullingSystem) {
        this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.mapGroup);
        if (this.mapLoader.sector5Interior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.sector5Interior.group);
        }
        if (this.mapLoader.reactorInterior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.reactorInterior.group);
        }
        if (this.mapLoader.turbineInterior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.turbineInterior.group);
        }
        if (this.mapLoader.room4Interior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.room4Interior.group);
        }
        if (this.mapLoader.room2Interior) {
          this.cullingSystem.enableMeshFrustumCulling(this.mapLoader.room2Interior.group);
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

    // 4. Flashlight with physical world-space beam anchored to held 3D flashlight
    this.flashlight = new Flashlight(this.camera, this.audioManager, {
      scene: this.scene,
      isSoftwareGl: this.isSoftwareGl,
    });

    // 5. Mobile & Tablet tactical virtual controls (Touch devices only)
    this.mobileControls = new MobileControls(this);
    this.isTouchDevice = this.mobileControls.isTouch;

    // 6. Playful Dog Companion at (x: -3.1, y: 6.4, z: 94.4)
    this.dogCompanion = new DogCompanion(this.scene, this.audioManager);
    if (this.dogCompanion.collider && this.mapLoader) {
      this.mapLoader.colliders.push(this.dogCompanion.collider);
    }
    if (this.mapLoader && this.mapLoader.exteriorSectionManager) {
      const dp = this.dogCompanion.position;
      this.mapLoader.exteriorSectionManager.registerDynamicObject('dogCompanion', this.dogCompanion.group, {
        fixedBox: new THREE.Box3(
          new THREE.Vector3(dp.x - 1.6, dp.y - 0.2, dp.z - 1.6),
          new THREE.Vector3(dp.x + 1.6, dp.y + 2.6, dp.z + 1.6)
        )
      });
    }

    // 6.5. Caged monster near the spawn (cage + animated model + hunting AI)
    this._initMonster();
    this._initCupboards();

    // 7. Electronic Fuse & Inventory Manager (Rooms 1, 2, 3 randomized fuse spawns & flashlight drop/pickup)
    this.fuseManager = new FuseManager(this.scene, this.camera, this.audioManager);

    // 8. Player Character Model & 1st/3rd Person View Manager
    this.playerCharacterModel = new PlayerCharacterModel(
      this.scene,
      this.camera,
      this.playerController,
      { flashlight: this.flashlight, fuseManager: this.fuseManager }
    );
  }

  _initEventListeners() {
    // Window Resize
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Blocker Click/Tap-to-Play (also supports ?autostart=1 for direct boot)
    if (this.blocker) {
      if (typeof window !== 'undefined' && window.location.search.includes('autostart=1')) {
        this.blocker.style.display = 'none';
      }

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
    document.getElementById('btn-floodlights')?.addEventListener('click', () => this.toggleYardFloodlights());
    document.getElementById('btn-evac-truck')?.addEventListener('click', () => this.toggleEscapeTruck());
    document.getElementById('btn-warp-fuse')?.addEventListener('click', () => this.warpToNextFuse());
    document.getElementById('btn-freecam')?.addEventListener('click', () => this.toggleFreeCam());
    document.getElementById('btn-spawn')?.addEventListener('click', () => this.cycleSpawnPoint());
    document.getElementById('btn-goto-turbine')?.addEventListener('click', () => this.warpToTurbine());
    document.getElementById('btn-goto-reactor4')?.addEventListener('click', () => this.warpToRoom4());
    document.getElementById('btn-goto-reactor')?.addEventListener('click', () => this.warpToReactor());
    document.getElementById('btn-goto-sector5')?.addEventListener('click', () => this.warpToSector5());
    document.getElementById('btn-goto-room2')?.addEventListener('click', () => this.warpToRoom2());
    document.getElementById('btn-goto-dog')?.addEventListener('click', () => this.warpToDog());
    document.getElementById('btn-goto-cage')?.addEventListener('click', () => this.warpToMonsterCage());
    document.getElementById('btn-release-monster')?.addEventListener('click', () => this.releaseMonster());
    document.getElementById('btn-restart')?.addEventListener('click', () => this.restartGame());
    document.getElementById('btn-mobile-touch')?.addEventListener('click', () => this.toggleMobileControls());
    document.getElementById('btn-fullscreen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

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
          if (e.repeat) break;
          this.warpToNextFuse();
          break;
        case 'KeyP':
          this.cycleSpawnPoint();
          break;
        case 'KeyG':
          this.warpToDog();
          break;
        case 'Digit3':
          this.warpToTurbine();
          break;
        case 'Digit4':
          this.warpToRoom4();
          break;
        case 'Digit2':
          this.warpToReactor();
          break;
        case 'Digit5':
          this.warpToSector5();
          break;
        case 'Digit6':
          this.warpToRoom2();
          break;
        case 'KeyM':
          this.toggleMobileControls();
          break;
        case 'KeyK':
          this.releaseMonster();
          break;
        case 'KeyN':
          if (this.monster) console.log('Monster preview clip:', this.monster.previewNext());
          break;
        case 'KeyJ':
          this.warpToMonsterCage();
          break;
        case 'KeyR':
          if (this.deathScreen && this.deathScreen.classList.contains('active')) this.restartGame();
          break;
      }
    });
  }

  // ---------------------------------------------------------------- MONSTER (cage + AI)
  _isPlayerIndoors() {
    return this.isInsideSector5 || this.isInsideReactor || this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2;
  }

  /** Target list the monster hunts. Single-player today: one entry. Add remote players here later. */
  _getMonsterTargets() {
    const pc = this.playerController;
    const t = this._monsterTarget;
    t.position = pc.position;
    t.isCrouched = pc.isCrouched;
    t.isOutdoors = !this._isPlayerIndoors();
    t.isDead = !!(this.deathScreen && this.deathScreen.classList.contains('active'));
    return this._monsterTargets;
  }

  // ---------------------------------------------------------------- HIDING CUPBOARDS
  _initCupboards() {
    if (!this.mapLoader || !this.playerController) return;
    this.cupboards = new CupboardManager({
      mapLoader: this.mapLoader,
      playerController: this.playerController,
      audioManager: this.audioManager,
      onHideStart: () => {
        this._hiding = true;
        // the body is only shown in first person as a pair of arms; leave third person for the duration
        const pcm = this.playerCharacterModel;
        this._viewBeforeHide = pcm?.viewMode || 'first';
        if (pcm && pcm.viewMode !== 'first') pcm.toggleViewMode('first');
        this._flashlightWasOn = Boolean(this.flashlight?.isOn);
        this.flashlight?.turnOff?.();
        const m = this.playerCharacterModel;
        if (m) {
          if (m.characterModel) m.characterModel.visible = false;
          if (m.characterHeldFlashlight) m.characterHeldFlashlight.visible = false;
          if (m.characterHeldFuse) m.characterHeldFuse.visible = false;
          if (m.flashlight?.modelMesh) m.flashlight.modelMesh.visible = false;
          if (this.fuseManager?.fuseViewmodelGroup) this.fuseManager.fuseViewmodelGroup.visible = false;
        }
        if (this._monsterTarget) this._monsterTarget.isHidden = true;
        if (this.doorPrompt) this.doorPrompt.classList.add('hidden');
      },
      onHideEnd: () => {
        this._hiding = false;
        if (this._viewBeforeHide && this._viewBeforeHide !== 'first' && this.playerCharacterModel) this.playerCharacterModel.toggleViewMode(this._viewBeforeHide);
        this._viewBeforeHide = null;
        if (this._flashlightWasOn) this.flashlight?.turnOn?.();
        if (this._monsterTarget) this._monsterTarget.isHidden = false;
      },
    });
    this.cupboards.load().then((n) => {
      console.log(`[cupboards] placed ${n}`);
      try { if (this.mapLoader.sector5Interior?.group) buildSector5Corner(this.mapLoader.sector5Interior.group, this.mapLoader.colliders); } catch (e) { console.warn('Sector 5 corner dressing failed', e); }
    }).catch((e) => console.warn('Cupboards failed to load', e));
  }

  _initMonster() {
    if (!this.mapLoader || !this.playerController) return;
    const spawn = this.mapLoader.playerSpawn;
    // Open concrete ~14 m north-east of the spawn, door facing the spawn so the player sees it at the start.
    const cx = 47; const cz = 57;
    const groundY = this.mapLoader._sampleGroundHeight(cx, cz, spawn.y).y;
    const yaw = yawToFace({ x: cx, z: cz }, { x: spawn.x, z: spawn.z });

    this.monsterCage = new MonsterCage(this.scene, { x: cx, z: cz, groundY, yaw });
    this.monsterCage.attachColliders(this.mapLoader.colliders);

    this._monsterTarget = { id: 'player', position: this.playerController.position, isCrouched: false, isOutdoors: true, isDead: false, controller: this.playerController };
    this._monsterTargets = [this._monsterTarget];

    this.monster = new Monster({
      scene: this.scene,
      cage: this.monsterCage,
      mapLoader: this.mapLoader,
      audioManager: this.audioManager,
      camera: this.camera,
      getTargets: () => this._getMonsterTargets(),
    });
    this.monster.onJumpscareStart = () => {
      document.getElementById('jumpscare-overlay')?.classList.add('active');
    };
    this.monster.onCaught = () => {
      document.getElementById('jumpscare-overlay')?.classList.remove('active');
      document.exitPointerLock?.();
      this.deathScreen?.classList.add('active');
    };

    const esm = this.mapLoader.exteriorSectionManager;
    if (esm) {
      const c = this.monsterCage.layout.center;
      esm.registerDynamicObject('monsterCage', this.monsterCage.group, {
        fixedBox: new THREE.Box3(
          new THREE.Vector3(c.x - 5.5, c.y - 0.5, c.z - 5.5),
          new THREE.Vector3(c.x + 5.5, c.y + 5.5, c.z + 5.5)
        ),
      });
      esm.registerDynamicObject('monster', this.monster.root, {
        isDynamicPosition: true,
        fixedBox: new THREE.Box3(new THREE.Vector3(-4.5, -1, -4.5), new THREE.Vector3(4.5, 6, 4.5)),
      });
    }
  }

  /** Debug: free the monster right now. */
  releaseMonster() {
    this.monster?.forceRelease();
  }

  /** Debug: stand ~14 m from the cage looking at it (same spot as the start view). */
  warpToMonsterCage() {
    if (!this.playerController || !this.monsterCage) return;
    this.isInsideSector5 = false; this.isInsideReactor = false; this.isInsideSector3 = false;
    this.isInsideRoom4 = false; this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false; this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false; this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    this._syncRoomAtmosphere();
    const L = this.monsterCage.layout;
    const stand = L.doorPos.clone().addScaledVector(L.forward, 12);
    this.playerController.teleport(new THREE.Vector3(stand.x, L.center.y + 0.1, stand.z));
    this.playerController.lookAt(new THREE.Vector3(L.center.x, L.center.y + 1.2, L.center.z));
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
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    this.audioManager?.setTurbineAmbience(false);
    this.audioManager?.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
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
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    this.audioManager?.setTurbineAmbience(false);
    this.audioManager?.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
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

  warpToSector5(targetPos = null, yaw = 0, pitch = 0) {
    if (!this.playerController) return;
    this.isInsideSector5 = true;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = true;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    this.audioManager?.setTurbineAmbience(false);
    this.audioManager?.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
    if (this.dogCompanion?.group) {
      this.dogCompanion.group.visible = false;
    }
    if (this.mapLoader?.sector5Interior?.group) {
      this.mapLoader.sector5Interior.group.visible = true;
    }
    if (this.mapLoader?.reactorInterior?.group) {
      this.mapLoader.reactorInterior.group.visible = false;
    }
    if (this.mapLoader?.turbineInterior?.group) {
      this.mapLoader.turbineInterior.group.visible = false;
    }
    if (this.mapLoader?.room4Interior?.group) {
      this.mapLoader.room4Interior.group.visible = false;
    }
    if (this.mapLoader?.room2Interior?.group) {
      this.mapLoader.room2Interior.group.visible = false;
    }
    const pos = targetPos || new THREE.Vector3(400.0, 30.1, 397.0);
    this.playerController.teleport(pos, yaw, pitch);
    const badge = document.querySelector('.sector-name');
    if (badge) badge.textContent = 'SECTOR 05 - LOGISTICS DEPOT';
  }

  warpToReactor(targetPos = null, yaw = -Math.PI / 2, pitch = 0) {
    if (!this.playerController) return;
    this.isInsideSector5 = false;
    this.isInsideReactor = true;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = true;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    if (this.dogCompanion?.group) {
      this.dogCompanion.group.visible = false;
    }
    if (this.mapLoader?.mapGroup) {
      this.mapLoader.mapGroup.visible = false;
    }
    if (this.mapLoader?.sector5Interior?.group) {
      this.mapLoader.sector5Interior.group.visible = false;
    }
    if (this.mapLoader?.reactorInterior?.group) {
      this.mapLoader.reactorInterior.group.visible = true;
    }
    if (this.mapLoader?.turbineInterior?.group) {
      this.mapLoader.turbineInterior.group.visible = false;
    }
    if (this.mapLoader?.room4Interior?.group) {
      this.mapLoader.room4Interior.group.visible = false;
    }
    if (this.mapLoader?.room2Interior?.group) {
      this.mapLoader.room2Interior.group.visible = false;
    }
    const pos = targetPos || (this.mapLoader?.reactorInterior?.interiorSpawn || new THREE.Vector3(550.0 - 8.2, 30.1, 400.0 + 16.92));
    this.playerController.teleport(pos, yaw, pitch);
    const badge = document.querySelector('.sector-name');
    if (badge) badge.textContent = 'SECTOR 02 // REACTOR CONTAINMENT COMPLEX';
    this.audioManager.setTurbineAmbience(false);
    this.audioManager.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
  }

  warpToTurbine(targetPos = null, yaw = Math.PI, pitch = 0) {
    if (!this.playerController) return;
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = true;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = true;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    if (this.dogCompanion?.group) {
      this.dogCompanion.group.visible = false;
    }
    if (this.mapLoader?.mapGroup) {
      this.mapLoader.mapGroup.visible = false;
    }
    if (this.mapLoader?.sector5Interior?.group) {
      this.mapLoader.sector5Interior.group.visible = false;
    }
    if (this.mapLoader?.reactorInterior?.group) {
      this.mapLoader.reactorInterior.group.visible = false;
    }
    if (this.mapLoader?.turbineInterior?.group) {
      this.mapLoader.turbineInterior.group.visible = true;
    }
    if (this.mapLoader?.room4Interior?.group) {
      this.mapLoader.room4Interior.group.visible = false;
    }
    if (this.mapLoader?.room2Interior?.group) {
      this.mapLoader.room2Interior.group.visible = false;
    }
    const pos = targetPos || (this.mapLoader?.turbineInterior?.interiorSpawn || new THREE.Vector3(700.0, 30.1, 400.0 - 19.5));
    this.playerController.teleport(pos, yaw, pitch);
    const badge = document.querySelector('.sector-name');
    if (badge) badge.textContent = 'SECTOR 03 // TURBINE GENERATOR COMPLEX';
    this.audioManager.setTurbineAmbience(true);
    this.audioManager.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
    if (this.flashlight && this.flashlight.battery < 50) {
      this.flashlight.battery = 100;
      this.flashlight.isOn = true;
    }
  }

  warpToRoom4(targetPos = null, yaw = null, pitch = 0) {
    if (!this.playerController) return;
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = true;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = true;
    this.playerController.isInsideRoom2 = false;
    if (this.dogCompanion?.group) {
      this.dogCompanion.group.visible = false;
    }
    if (this.mapLoader?.mapGroup) {
      this.mapLoader.mapGroup.visible = false;
    }
    if (this.mapLoader?.sector5Interior?.group) {
      this.mapLoader.sector5Interior.group.visible = false;
    }
    if (this.mapLoader?.reactorInterior?.group) {
      this.mapLoader.reactorInterior.group.visible = false;
    }
    if (this.mapLoader?.turbineInterior?.group) {
      this.mapLoader.turbineInterior.group.visible = false;
    }
    if (this.mapLoader?.room4Interior?.group) {
      this.mapLoader.room4Interior.group.visible = true;
    }
    if (this.mapLoader?.room2Interior?.group) {
      this.mapLoader.room2Interior.group.visible = false;
    }
    const r4 = this.mapLoader?.room4Interior;
    const pos = targetPos || (r4?.interiorSpawn || new THREE.Vector3(840.175, 30.1, 393.05));
    const spawnYaw = yaw !== null ? yaw : (r4?.interiorSpawnYaw ?? -2.22);
    this.playerController.teleport(pos, spawnYaw, pitch);
    const badge = document.querySelector('.sector-name');
    if (badge) badge.textContent = 'SECTOR 04 // REACTOR BUILDING';
    this.audioManager.setTurbineAmbience(false);
    this.audioManager.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();
    if (this.flashlight && this.flashlight.battery < 50) {
      this.flashlight.battery = 100;
      this.flashlight.isOn = true;
    }
  }

  warpToRoom2(targetPos = null, yaw = null, pitch = 0) {
    if (!this.playerController) return;
    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = true;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = true;
    if (this.dogCompanion?.group) {
      this.dogCompanion.group.visible = false;
    }
    if (this.mapLoader?.mapGroup) {
      this.mapLoader.mapGroup.visible = false;
    }
    if (this.mapLoader?.sector5Interior?.group) {
      this.mapLoader.sector5Interior.group.visible = false;
    }
    if (this.mapLoader?.reactorInterior?.group) {
      this.mapLoader.reactorInterior.group.visible = false;
    }
    if (this.mapLoader?.turbineInterior?.group) {
      this.mapLoader.turbineInterior.group.visible = false;
    }
    if (this.mapLoader?.room4Interior?.group) {
      this.mapLoader.room4Interior.group.visible = false;
    }
    if (this.mapLoader?.room2Interior?.group) {
      this.mapLoader.room2Interior.group.visible = true;
    }
    const r2 = this.mapLoader?.room2Interior;
    const pos = targetPos || (r2?.interiorSpawn || new THREE.Vector3(990.075, 30.0, 406.95));
    const spawnYaw = yaw !== null ? yaw : (r2?.interiorSpawnYaw ?? (-Math.PI / 4));
    this.playerController.teleport(pos, spawnYaw, pitch);
    const badge = document.querySelector('.sector-name');
    if (badge) badge.textContent = 'ROOM 02 // AUXILIARY PUMP HOUSE';
    this.audioManager.setTurbineAmbience(false);
    this.audioManager.setPumpHouseAmbience(true);
    this._syncRoomAtmosphere();
    if (this.flashlight && this.flashlight.battery < 50) {
      this.flashlight.battery = 100;
      this.flashlight.isOn = true;
    }
  }

  /**
   * Cycles [T] through the exact 3 randomized fuse positions across
   * Reactor Containment, Auxiliary Pump House, and Turbine Hall.
   */
  warpToNextFuse() {
    if (!this.playerController || !this.fuseManager || this.isTransitioning) return;
    if (!this.mapLoader?.isLoaded) return;

    const targets = this.fuseManager.getFuseWarpTargets();
    if (!targets || targets.length === 0) return;

    if (this.isFreeCam) {
      this.toggleFreeCam();
    }

    this._fuseWarpIndex = (this._fuseWarpIndex + 1) % targets.length;
    const target = targets[this._fuseWarpIndex];

    if (target.roomKey === 'reactorContainment') {
      this.warpToReactor();
    } else if (target.roomKey === 'auxiliaryPumpHouse') {
      this.warpToRoom2();
    } else if (target.roomKey === 'turbineHall') {
      this.warpToTurbine();
    } else {
      return;
    }

    const colliders = this.mapLoader?.colliders || [];
    const probeRay = new THREE.Raycaster();
    const probeOrigin = new THREE.Vector3();
    const downDir = new THREE.Vector3(0, -1, 0);
    const sightDir = new THREE.Vector3();

    const isBlockedAt = (px, pz, py) => {
      this.playerController.position.set(px, py, pz);
      return (
        this.playerController._checkCollision(px, pz) ||
        this.playerController._checkCollision(px + 0.04, pz) ||
        this.playerController._checkCollision(px - 0.04, pz) ||
        this.playerController._checkCollision(px, pz + 0.04) ||
        this.playerController._checkCollision(px, pz - 0.04)
      );
    };

    const getFloorYAt = (px, pz, py) => {
      probeOrigin.set(px, py + 1.2, pz);
      probeRay.set(probeOrigin, downDir);
      probeRay.near = 0;
      probeRay.far = 3.0;
      const hits = probeRay.intersectObjects(colliders, true)
        .filter((h) => !(h.object && h.object.userData && h.object.userData.isRailingBarrier));
      return hits.length > 0 ? hits[0].point.y : null;
    };

    const activeRoomGroup =
      target.roomKey === 'reactorContainment'
        ? this.mapLoader?.reactorInterior?.group
        : target.roomKey === 'auxiliaryPumpHouse'
          ? this.mapLoader?.room2Interior?.group
          : this.mapLoader?.turbineInterior?.group;

    const _orthoDir = new THREE.Vector3();
    const _radialDirs = [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1),
    ];
    const _isSolidVisualHit = (h) => {
      const obj = h.object;
      if (!obj || !obj.visible) return false;
      if (obj.userData?.isWalkableStep || obj.userData?.isRailingBarrier) return false;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && (mat.visible === false || (mat.transparent && mat.opacity < 0.6))) return false;
      return true;
    };

    const hasClearSightAt = (px, pz, py, fusePos) => {
      const eyeY = py + 1.66;
      const testRoot = activeRoomGroup || colliders;

      // 1. Ensure camera eye itself isn't pressed right up against a vertical pipe/conduit/post
      for (const rDir of _radialDirs) {
        probeOrigin.set(px, eyeY, pz);
        probeRay.set(probeOrigin, rDir);
        probeRay.near = 0.0;
        probeRay.far = 0.30;
        const nearHits = activeRoomGroup
          ? probeRay.intersectObject(testRoot, true)
          : probeRay.intersectObjects(colliders, true);
        if (nearHits.some(_isSolidVisualHit)) {
          return false;
        }
      }

      // 2. Test a 3-ray bundle (center + +/-0.16m lateral) at eye and waist height toward fuse
      const targetPtX = fusePos.x;
      const targetPtY = fusePos.y + 0.08;
      const targetPtZ = fusePos.z;
      const dx = targetPtX - px;
      const dz = targetPtZ - pz;
      const hLen = Math.hypot(dx, dz);
      if (hLen < 0.15) return true;
      _orthoDir.set(-dz / hLen, 0, dx / hLen);

      const eyeLevels = [eyeY, py + 0.85];
      const lateralOffsets = [0, 0.16, -0.16];

      for (const yLevel of eyeLevels) {
        for (const lat of lateralOffsets) {
          const ox = px + _orthoDir.x * lat;
          const oz = pz + _orthoDir.z * lat;
          probeOrigin.set(ox, yLevel, oz);
          sightDir.set(targetPtX - ox, targetPtY - yLevel, targetPtZ - oz);
          const dist = sightDir.length();
          if (dist < 0.15) continue;
          sightDir.multiplyScalar(1 / dist);
          probeRay.set(probeOrigin, sightDir);
          probeRay.near = 0.0;
          probeRay.far = Math.max(0.1, dist - 0.16);

          const hits = activeRoomGroup
            ? probeRay.intersectObject(testRoot, true)
            : probeRay.intersectObjects(colliders, true);

          if (hits.some(_isSolidVisualHit)) {
            return false;
          }
        }
      }
      return true;
    };

    const standPos = findFuseWarpStandPosition(
      target.pos,
      target.roomKey,
      isBlockedAt,
      getFloorYAt,
      hasClearSightAt
    );

    this.playerController.teleport(standPos);
    this.playerController.lookAt(new THREE.Vector3(target.pos.x, target.pos.y + 0.04, target.pos.z));

    if (this.cullingSystem) {
      this.cullingSystem.update({
        isInsideSector5: this.isInsideSector5,
        isInsideReactor: this.isInsideReactor,
        isInsideSector3: this.isInsideSector3,
        isInsideRoom4: this.isInsideRoom4,
        isInsideRoom2: this.isInsideRoom2,
        mapGroup: this.mapLoader ? this.mapLoader.mapGroup : null,
        sector5Interior: this.mapLoader ? this.mapLoader.sector5Interior : null,
        reactorInterior: this.mapLoader ? this.mapLoader.reactorInterior : null,
        turbineInterior: this.mapLoader ? this.mapLoader.turbineInterior : null,
        room4Interior: this.mapLoader ? this.mapLoader.room4Interior : null,
        room2Interior: this.mapLoader ? this.mapLoader.room2Interior : null,
        colliders,
        exteriorSectionManager: this.mapLoader ? this.mapLoader.exteriorSectionManager : null,
      });
    }

    const badge = document.querySelector('.sector-name');
    if (badge) {
      const statusSuffix = target.collected ? ' (COLLECTED)' : '';
      badge.textContent = `FUSE ${this._fuseWarpIndex + 1}/${targets.length} // ${target.room.toUpperCase()}${statusSuffix}`;
    }

    this._checkDoorProximity();
    this._updateHUD();
    if (this.playerCharacterModel) {
      this.playerCharacterModel.update(
        0.016,
        this.playerController.position,
        this.playerController.yaw,
        false,
        false
      );
      this._syncFlashlightWorldBeam();
    }
    this.camera.updateMatrixWorld(true);
    this.renderer?.render(this.scene, this.camera);
  }

  _syncFlashlightWorldBeam() {
    if (!this.flashlight) return;
    const pcm = this.playerCharacterModel;
    const aim = pcm?.getAimState?.() || null;
    this.flashlight.syncWorldBeam({
      nozzleAnchor: pcm?.getFlashlightNozzleAnchor?.() || null,
      camera: this.camera,
      viewMode: pcm?.viewMode || 'first',
      colliders: this.mapLoader?.colliders || null,
      aimOrigin: aim?.aimOrigin || null,
      aimForward: aim?.aimForward || null,
    });
  }

  _syncRoomAtmosphere() {
    const isInsideAny =
      this.isInsideSector5 ||
      this.isInsideReactor ||
      this.isInsideSector3 ||
      this.isInsideRoom4 ||
      this.isInsideRoom2;

    if (isInsideAny) {
      const IL = INTERIOR_LIGHT;
      const roomKey = this.isInsideSector5 ? 'sector5' : this.isInsideReactor ? 'reactor' : this.isInsideSector3 ? 'turbine'
        : this.isInsideRoom4 ? 'room4' : this.isInsideRoom2 ? 'room2' : null;
      const prof = (roomKey && IL.rooms[roomKey]) || { exposure: IL.exposure, env: IL.envIntensity, ambient: 1.0 };
      this.renderer.toneMappingExposure = this.isBlackout ? 0.96 : prof.exposure;
      if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = this.isBlackout ? 0.05 : prof.env;
      if (this.moonLight) this.moonLight.intensity = 0.0;
      if (this.ambientLight) { this.ambientLight.color.setHex(IL.globalAmbientColor); this.ambientLight.intensity = this.isBlackout ? 0.004 : IL.globalAmbient * prof.ambient; }
      if (this.hemiLight) {
        this.hemiLight.color.setHex(IL.globalHemiSky); this.hemiLight.groundColor.setHex(IL.globalHemiGround);
        this.hemiLight.intensity = this.isBlackout ? 0.006 : IL.globalHemi * prof.ambient;
      }
      if (this.scene?.fog) {
        this.scene.fog.density = this.isBlackout ? 0.055 : (this.isInsideRoom2 ? IL.fogDensityFlooded : IL.fogDensity);
        this.scene.fog.color.setHex(IL.fogColor);
        if (this.scene.background?.setHex) this.scene.background.setHex(IL.fogColor);
      }
    } else {
      this.renderer.toneMappingExposure = 0.96;
      if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.05;
      if (this.moonLight) this.moonLight.intensity = this.isBlackout ? 0.012 : 0.6;
      if (this.ambientLight) { this.ambientLight.color.setHex(0x1a2740); this.ambientLight.intensity = this.isBlackout ? 0.005 : 0.16; }
      if (this.hemiLight) {
        this.hemiLight.color.setHex(0x2a3d5c); this.hemiLight.groundColor.setHex(0x0a0f14);
        this.hemiLight.intensity = this.isBlackout ? 0.008 : 0.24;
      }
      if (this.scene?.fog) {
        this.scene.fog.density = this.isBlackout ? 0.055 : 0.0135;
        this.scene.fog.color.setHex(this.isBlackout ? 0x030508 : 0x0a1220);
        if (this.scene.background?.setHex) this.scene.background.setHex(this.isBlackout ? 0x030508 : 0x0a1220);
      }
    }
  }

  toggleDebugMenu() {
    if (!this.debugMenu) return;
    this.debugMenu.classList.toggle('hidden');
  }

  toggleBlackout() {
    this.isBlackout = !this.isBlackout;
    this.mapLoader?.exteriorProps?.setBlackout?.(this.isBlackout);
    this._syncRoomAtmosphere();
    this.audioManager.toggleBlackoutHum(this.isBlackout);

    const btn = document.getElementById('btn-blackout');
    if (btn) {
      btn.innerHTML = `TOGGLE BLACKOUT <span class="key">[B]: ${this.isBlackout ? 'ON' : 'OFF'}</span>`;
    }
  }

  toggleYardFloodlights() {
    if (!this.mapLoader) return;
    const next = !this.mapLoader.exteriorProps?.floodlightsActive;
    this.mapLoader.setYardFloodlightsActive(next);
    const btn = document.getElementById('btn-floodlights');
    if (btn) {
      btn.innerHTML = `YARD FLOODLIGHTS <span class="key">${next ? 'ON' : 'OFF'}</span>`;
    }
  }

  toggleEscapeTruck() {
    if (!this.mapLoader) return;
    const next = !this._truckDebugOverride;
    this._truckDebugOverride = next;
    this.mapLoader.setEscapeTruckUnlocked(next || this.objectiveStage >= STAGE.ESCAPE);
    const btn = document.getElementById('btn-evac-truck');
    if (btn) {
      btn.innerHTML = `ESCAPE TRUCK <span class="key">${next ? 'UNLOCKED' : 'LOCKED'}</span>`;
    }
  }

  toggleFreeCam() {
    this.isFreeCam = !this.isFreeCam;
    this.playerController.isFreeCam = this.isFreeCam;
    const btn = document.getElementById('btn-freecam');
    if (btn) {
      btn.innerHTML = `FREE-CAM INSPECT <span class="key">${this.isFreeCam ? 'ON' : 'OFF'}</span>`;
    }
  }

  restartGame() {
    this.cupboards?.forceExit();
    if (this.deathScreen) this.deathScreen.classList.remove('active');
    const jumpscareOverlay = document.getElementById('jumpscare-overlay');
    if (jumpscareOverlay) jumpscareOverlay.classList.remove('active');

    this.isInsideSector5 = false;
    this.isInsideReactor = false;
    this.isInsideSector3 = false;
    this.isInsideRoom4 = false;
    this.isInsideRoom2 = false;
    this.playerController.isInsideSector5 = false;
    this.playerController.isInsideReactor = false;
    this.playerController.isInsideSector3 = false;
    this.playerController.isInsideRoom4 = false;
    this.playerController.isInsideRoom2 = false;
    this.audioManager?.setTurbineAmbience(false);
    this.audioManager?.setPumpHouseAmbience(false);
    this._syncRoomAtmosphere();

    this.playerController.resetToSpawn();
    this.playerController.unfreeze();
    if (this.monster) this.monster.reset();
    this.flashlight.battery = 100;
    this.flashlight.isOn = true;

    // Re-lock controls
    this.playerController.lock();
  }

  /**
   * Mission order (see ObjectiveFlow.js). Derives the current step from the real world state, drives the
   * objective HUD, locks/unlocks the valves + truck, and tells interactions which actions are allowed right now.
   */
  _syncObjectives() {
    const ml = this.mapLoader;
    if (!ml) return;
    const s5 = ml.sector5Interior, reactor = ml.reactorInterior, r4 = ml.room4Interior;
    const state = {
      fuses: s5?.insertedFuseCount ?? 0,
      leverPulled: Boolean(s5?.wallLeverPulled),
      valveA: Boolean(reactor?.valves?.A?.locked),
      valveB: Boolean(reactor?.valves?.B?.locked),
      masterPulled: Boolean(r4?.wallLeverPulled),
    };
    const stage = computeStage(state);
    const changed = stage !== this.objectiveStage;
    this.objectiveStage = stage;
    const unlockTruck = stage >= STAGE.ESCAPE || this._truckDebugOverride;
    if (ml.exteriorProps && ml.exteriorProps.escapeTruckUnlocked !== unlockTruck) ml.setEscapeTruckUnlocked(unlockTruck);

    const info = STAGE_INFO[stage];
    const text = info.hint(state);
    const key = `${stage}|${text}`;
    if (key !== this._objectiveHudKey) {
      this._objectiveHudKey = key;
      const hud = document.getElementById('objective-hud');
      if (hud) {
        hud.querySelector('.objective-step').textContent = `STEP ${stage + 1}/5 // ${info.title}`;
        hud.querySelector('.objective-text').textContent = text;
        if (changed) { hud.classList.remove('flash'); void hud.offsetWidth; hud.classList.add('flash'); }
      }
      if (changed) this.audioManager?.playBreakerPull?.();
    }
  }

  /** True when the mission order allows this action right now. */
  _can(action) { return canDo(action, this.objectiveStage); }

  /**
   * Proximity detection for Sector 5 and Sector 02 Reactor exterior and interior doors.
   * Prompts user and auto-triggers on physical touch/collision.
   */
  _checkDoorProximity() {
    if (this.isTransitioning || !this.playerController) return;
    this._syncObjectives();

    const playerPos = this.playerController.position;

    // Hiding in a cupboard
    if (this.cupboards) {
      if (this.cupboards.state === 'hidden') {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = '';
          if (this.doorPromptText) this.doorPromptText.textContent = 'LEAVE CUPBOARD';
        }
        return;
      }
      if (this.cupboards.isBusy) { this.doorPrompt?.classList.add('hidden'); return; }
    }

    // 0. Check Fuse / Dropped Flashlight Proximity
    if (this.fuseManager) {
      const nearby = this.fuseManager.getNearbyInteractable(playerPos);
      if (nearby) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = '';
          if (this.doorPromptText) {
            this.doorPromptText.textContent = nearby.type === 'fuse' || nearby.type === 'dropped_fuse'
              ? 'PICK UP FUSE [E]'
              : 'PICK UP FLASHLIGHT [E]';
          }
        }
        return;
      }
    }

    // Hiding cupboard within reach?
    if (this.cupboards?.getNearby(playerPos)) {
      if (this.doorPrompt) {
        this.doorPrompt.classList.remove('hidden');
        if (this.doorPromptKey) this.doorPromptKey.style.display = '';
        if (this.doorPromptText) this.doorPromptText.textContent = 'HIDE IN CUPBOARD';
      }
      return;
    }

    if (!this.isInsideSector5 && !this.isInsideReactor && !this.isInsideSector3 && !this.isInsideRoom4 && !this.isInsideRoom2) {
      // 1. Check Dog Proximity (Ritchie)
      if (this.dogCompanion) {
        const dogDist = this.dogCompanion.getDistanceTo(playerPos);
        if (dogDist < 2.8) {
          if (this.doorPrompt) {
            this.doorPrompt.classList.remove('hidden');
            if (this.doorPromptKey) this.doorPromptKey.style.display = '';
            if (this.doorPromptText) {
              const dState = this.dogCompanion.dialogue.getState();
              if (!dState.isOpen) {
                this.doorPromptText.textContent = 'TALK TO RITCHIE';
              } else if (dState.lineIndex + 1 >= dState.totalLines) {
                this.doorPromptText.textContent = 'CLOSE';
              } else {
                this.doorPromptText.textContent = `NEXT (${dState.lineIndex + 1}/${dState.totalLines})`;
              }
            }
          }
          return;
        } else if (dogDist >= 5.0 && this.dogCompanion.dialogue.isOpen) {
          this.dogCompanion.dialogue.close();
          this._syncRitchieDialogueUI(this.dogCompanion.dialogue.getState());
        }
      }

      // 1.5 Check Exterior Wall Stun Panel Proximity
      const stunPanel = this.mapLoader.exteriorProps?.getNearbyStunPanel(playerPos);
      if (stunPanel) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (stunPanel.cooldownRemaining > 0) {
            if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
            if (this.doorPromptText) {
              this.doorPromptText.textContent = `${stunPanel.label} RECHARGING (${Math.ceil(stunPanel.cooldownRemaining)}s)`;
            }
          } else {
            if (this.doorPromptKey) this.doorPromptKey.style.display = '';
            if (this.doorPromptText) {
              this.doorPromptText.textContent = `TRIGGER ${stunPanel.label}`;
            }
          }
        }
        return;
      }

      // 1.6 Check Area 5 Escape Truck Tailgate Zone
      if (this.mapLoader.exteriorProps?.isNearEscapeTruckTailgate(playerPos)) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          const unlocked = this.mapLoader.exteriorProps.escapeTruckUnlocked;
          if (this.doorPromptKey) this.doorPromptKey.style.display = unlocked ? '' : 'none';
          if (this.doorPromptText) {
            this.doorPromptText.textContent = unlocked
              ? 'BOARD WHITE ESCAPE TRUCK'
              : lockedReason('truck', this.objectiveStage);
          }
        }
        return;
      }

      if (this.doorPromptKey) this.doorPromptKey.style.display = '';

      // 2. Exterior Door at Sector 5 Courtyard (X: 40.38, Y: 7.25, Z: 29.16)
      const extDoorPos = this.mapLoader.sector5Interior?.exteriorDoorPos || new THREE.Vector3(40.38, 7.25, 29.16);
      const distSector5 = Math.hypot(playerPos.x - extDoorPos.x, playerPos.z - extDoorPos.z);

      // 3. Exterior Door at Sector 02 Reactor Dome 1 Vestibule (X: 46.12, Y: 7.6, Z: 8.11)
      const reactorDoorPos = this.mapLoader.reactorInterior?.exteriorDoorPos || new THREE.Vector3(46.12, 7.6, 8.11);
      const distReactor = Math.hypot(playerPos.x - reactorDoorPos.x, playerPos.z - reactorDoorPos.z);

      // 4. Exterior Door at Sector 03 Turbine Hall Annex (X: -15.9, Y: 6.4, Z: -14.8)
      const turbineDoorPos = this.mapLoader.turbineInterior?.exteriorDoorPos || new THREE.Vector3(-15.9, 6.4, -14.8);
      const distTurbine = Math.hypot(playerPos.x - turbineDoorPos.x, playerPos.z - turbineDoorPos.z);

      // 5. Exterior Oversized Door at Sector 04 Reactor Building (X: 0.8, Y: 6.7, Z: 2.9)
      const room4DoorPos = this.mapLoader.room4Interior?.exteriorDoorPos || new THREE.Vector3(0.8, 6.7, 2.9);
      const distRoom4 = Math.hypot(playerPos.x - room4DoorPos.x, playerPos.z - room4DoorPos.z);

      // 6. Exterior Door at Room 02 Auxiliary Pump House (X: 0.7, Y: 6.6, Z: -15.8)
      const room2DoorPos = this.mapLoader.room2Interior?.exteriorDoorPos || new THREE.Vector3(0.7, 6.6, -15.8);
      const distRoom2 = Math.hypot(playerPos.x - room2DoorPos.x, playerPos.z - room2DoorPos.z);

      if (distSector5 < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER SECTOR 05 DEPOT [E]';
        }
        if (distSector5 < 1.35) {
          this.triggerWhiteScreenTransition('sector5_interior');
        }
      } else if (distReactor < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER REACTOR CONTAINMENT [E]';
        }
        if (distReactor < 1.35) {
          this.triggerWhiteScreenTransition('reactor_interior');
        }
      } else if (distTurbine < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER TURBINE HALL [E]';
        }
        if (distTurbine < 1.35) {
          this.triggerWhiteScreenTransition('turbine_interior');
        }
      } else if (distRoom4 < 3.4) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER REACTOR BUILDING [E]';
        }
        if (distRoom4 < 1.55) {
          this.triggerWhiteScreenTransition('room4_interior');
        }
      } else if (distRoom2 < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'ENTER AUXILIARY PUMP HOUSE [E]';
        }
        if (distRoom2 < 1.35) {
          this.triggerWhiteScreenTransition('room2_interior');
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else if (this.isInsideSector5) {
      const s5 = this.mapLoader.sector5Interior;
      const holdingFuse = this.fuseManager?.heldItem === 'fuse';

      // 1. Master 3-Fuse Receptacle insertion when carrying a fuse
      if (s5 && holdingFuse && s5.isNearFuseReceptacle(playerPos) && s5.insertedFuseCount < 3) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = '';
          if (this.doorPromptText) {
            this.doorPromptText.textContent = `INSERT FUSE (${s5.insertedFuseCount}/3)`;
          }
        }
        return;
      }

      // 2. Wall Lever / Fusebox Status
      if (s5 && s5.isNearWallLever(playerPos)) {
        if (this.doorPrompt) {
          if (s5.wallLeverPulled && s5.wallLeverEngagedAge >= 1.8) {
            if (s5.isNearFuseReceptacle(playerPos) && s5.insertedFuseCount < 3) {
              this.doorPrompt.classList.remove('hidden');
              if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
              if (this.doorPromptText) {
                this.doorPromptText.textContent = `MASTER RECEPTACLE (${s5.insertedFuseCount}/3 FUSES)`;
              }
            } else {
              this.doorPrompt.classList.add('hidden');
            }
          } else {
            this.doorPrompt.classList.remove('hidden');
            const leverLocked = !s5.wallLeverPulled && !this._can('sector5Lever');
            if (this.doorPromptKey) {
              this.doorPromptKey.style.display = (s5.wallLeverPulled || leverLocked) ? 'none' : '';
            }
            if (this.doorPromptText) {
              this.doorPromptText.textContent = s5.wallLeverPulled
                ? 'MAIN LEVER ENGAGED'
                : leverLocked ? lockedReason('sector5Lever', this.objectiveStage) : 'PULL WALL LEVER DOWN';
            }
          }
        }
        return;
      }

      // 3. Master Receptacle status when standing directly in front of receptacle without a fuse
      if (s5 && s5.isNearFuseReceptacle(playerPos)) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) {
            const pState = s5.getAct1PowerState();
            this.doorPromptText.textContent = pState.yardFloodlightsActive
              ? 'YARD FLOODLIGHTS ONLINE (3/3 FUSES)'
              : `MASTER RECEPTACLE (${s5.insertedFuseCount}/3 FUSES)`;
          }
        }
        return;
      }

      // 4. Safe-Room Blast Door Scrubber Panel
      if (s5 && s5.isNearScrubberPanel(playerPos)) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          const depleted = s5.scrubberBatterySeconds <= 0;
          if (this.doorPromptKey) this.doorPromptKey.style.display = depleted ? 'none' : '';
          if (this.doorPromptText) {
            this.doorPromptText.textContent = depleted
              ? 'SCRUBBER BATTERY DEPLETED'
              : `${s5.scrubberActive ? 'OPEN' : 'SEAL'} AIRLOCK SCRUBBER (${Math.ceil(s5.scrubberBatterySeconds)}s)`;
          }
        }
        return;
      }

      if (this.doorPromptKey) this.doorPromptKey.style.display = '';

      // Interior Exit Door at Sector 5 Warehouse: X: 400.0, Y: 31.2, Z: 411.6
      const intDoorPos = s5?.interiorDoorPos || new THREE.Vector3(400.0, 31.2, 411.6);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 2.8) {
        if (s5?.scrubberActive) {
          if (this.doorPrompt) {
            this.doorPrompt.classList.remove('hidden');
            if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
            if (this.doorPromptText) this.doorPromptText.textContent = 'AIRLOCK SEALED BY SCRUBBER';
          }
        } else {
          if (this.doorPrompt) {
            this.doorPrompt.classList.remove('hidden');
            if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO COURTYARD [E]';
          }
          if (dist < 1.35) {
            this.triggerWhiteScreenTransition('sector5_exterior');
          }
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else if (this.isInsideReactor) {
      const reactor = this.mapLoader.reactorInterior;
      const nearbyValve = reactor?.getNearbyValve(playerPos);
      if (nearbyValve) {
        const v = reactor.valves[nearbyValve];
        const valvesLocked = !v.locked && !this._can('valves');
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = (v.locked || valvesLocked) ? 'none' : '';
          if (this.doorPromptText) {
            this.doorPromptText.textContent = v.locked
              ? `VALVE ${nearbyValve} VENTED`
              : valvesLocked ? lockedReason('valves', this.objectiveStage)
              : `HOLD TO VENT VALVE ${nearbyValve} (${Math.round(v.progress * 100)}%)`;
          }
        }
        return;
      }

      if (this.doorPromptKey) this.doorPromptKey.style.display = '';

      // Interior Exit Door at Sector 02 Reactor Dome 1 Airlock (X: 538.5, Y: 31.2, Z: 416.92)
      const intDoorPos = reactor?.interiorDoorPos || new THREE.Vector3(550.0 - 11.5, 31.2, 400.0 + 16.92);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO FACILITY GROUNDS [E]';
        }
        if (dist < 1.35) {
          this.triggerWhiteScreenTransition('reactor_exterior');
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else if (this.isInsideSector3) {
      // Interior Exit Door at Sector 03 Turbine Hall Vestibule (X: 700.0, Y: 31.2, Z: 372.3)
      const intDoorPos = this.mapLoader.turbineInterior?.interiorDoorPos || new THREE.Vector3(700.0, 31.2, 400.0 - 24.0 - 3.7);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = '';
          if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO FACILITY GROUNDS [E]';
        }
        if (dist < 1.35) {
          this.triggerWhiteScreenTransition('turbine_exterior');
        }
      } else if (isPointInTurbineLiveWireTrap(playerPos.x, playerPos.z, playerPos.y)) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) this.doorPromptText.textContent = 'HIGH-VOLTAGE LIVE WIRE IN FLOODED AISLE';
        }
      } else {
        if (this.doorPromptKey) this.doorPromptKey.style.display = '';
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else if (this.isInsideRoom4) {
      const r4 = this.mapLoader.room4Interior;
      if (r4 && r4.isNearWallLever(playerPos)) {
        if (this.doorPrompt) {
          if (r4.wallLeverPulled && r4.wallLeverEngagedAge >= 1.8) {
            this.doorPrompt.classList.add('hidden');
          } else {
            this.doorPrompt.classList.remove('hidden');
            const masterLocked = !r4.wallLeverPulled && !this._can('masterSwitch');
            if (this.doorPromptKey) {
              this.doorPromptKey.style.display = (r4.wallLeverPulled || masterLocked) ? 'none' : '';
            }
            if (this.doorPromptText) {
              this.doorPromptText.textContent = r4.wallLeverPulled
                ? 'MASTER SWITCH ENGAGED // GET TO THE TRUCK'
                : masterLocked ? lockedReason('masterSwitch', this.objectiveStage) : 'THROW MASTER SWITCH';
            }
          }
        }
        return;
      }

      if (this.doorPromptKey) this.doorPromptKey.style.display = '';

      const intDoorPos = r4?.interiorDoorPos || new THREE.Vector3(840.175, 31.5, 388.35);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 3.4) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO FACILITY GROUNDS [E]';
        }
        if (dist < 1.55) {
          this.triggerWhiteScreenTransition('room4_exterior');
        }
      } else {
        if (this.doorPrompt && !this.doorPrompt.classList.contains('hidden')) {
          this.doorPrompt.classList.add('hidden');
        }
      }
    } else if (this.isInsideRoom2) {
      const r2 = this.mapLoader.room2Interior;
      const intDoorPos = r2?.interiorDoorPos || new THREE.Vector3(990.075, 31.4, 411.25);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);

      if (dist < 2.8) {
        if (this.doorPrompt) {
          this.doorPrompt.classList.remove('hidden');
          if (this.doorPromptKey) this.doorPromptKey.style.display = '';
          if (this.doorPromptText) this.doorPromptText.textContent = 'EXIT TO FACILITY GROUNDS [E]';
        }
        if (dist < 1.35) {
          this.triggerWhiteScreenTransition('room2_exterior');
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

    // Hiding in a cupboard: E leaves it (or is ignored while the doors swing)
    if (this.cupboards && (this.cupboards.isBusy || this.cupboards.state === 'hidden')) { this.cupboards.interact(); return; }

    if (this.fuseManager) {
      const nearby = this.fuseManager.getNearbyInteractable(playerPos);
      if (nearby) {
        const msg = this.fuseManager.interact(playerPos, this.flashlight);
        if (msg && this.doorPromptText) {
          this.doorPromptText.textContent = msg;
        }
        return;
      }
    }

    if (this.cupboards?.interact()) return;

    if (!this.isInsideSector5 && !this.isInsideReactor && !this.isInsideSector3 && !this.isInsideRoom4 && !this.isInsideRoom2) {
      if (this.dogCompanion) {
        const dogDist = this.dogCompanion.getDistanceTo(playerPos);
        if (dogDist < 3.2) {
          const state = this.dogCompanion.interact();
          this._syncRitchieDialogueUI(state);
          if (state.isOpen) {
            this._startRitchieTypingTimer();
          } else {
            this._stopRitchieTypingTimer();
          }
          if (this.doorPromptText) {
            if (!state.isOpen) {
              this.doorPromptText.textContent = 'TALK TO RITCHIE';
            } else if (state.lineIndex + 1 >= state.totalLines) {
              this.doorPromptText.textContent = 'CLOSE';
            } else {
              this.doorPromptText.textContent = `NEXT (${state.lineIndex + 1}/${state.totalLines})`;
            }
          }
          return;
        }
      }

      const stunPanel = this.mapLoader.exteriorProps?.getNearbyStunPanel(playerPos);
      if (stunPanel) {
        const res = this.mapLoader.exteriorProps.triggerStunPanel(stunPanel.id);
        if (res.triggered) {
          this.audioManager?.playStunShock?.();
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) this.doorPromptText.textContent = `${stunPanel.label} DISCHARGED`;
        }
        return;
      }

      if (this.mapLoader.exteriorProps?.isNearEscapeTruckTailgate(playerPos)) {
        if (this.mapLoader.exteriorProps.escapeTruckUnlocked) {
          this.audioManager?.playDoorTransition?.();
          if (this.doorPromptText) this.doorPromptText.textContent = 'EVACUATION READY // ENGINE RUNNING';
        } else {
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) this.doorPromptText.textContent = lockedReason('truck', this.objectiveStage);
        }
        return;
      }

      const extDoorPos = this.mapLoader.sector5Interior?.exteriorDoorPos || new THREE.Vector3(40.38, 7.25, 29.16);
      const distSector5 = Math.hypot(playerPos.x - extDoorPos.x, playerPos.z - extDoorPos.z);
      if (distSector5 < 3.2) {
        this.triggerWhiteScreenTransition('sector5_interior');
        return;
      }

      const reactorDoorPos = this.mapLoader.reactorInterior?.exteriorDoorPos || new THREE.Vector3(46.12, 7.6, 8.11);
      const distReactor = Math.hypot(playerPos.x - reactorDoorPos.x, playerPos.z - reactorDoorPos.z);
      if (distReactor < 3.2) {
        this.triggerWhiteScreenTransition('reactor_interior');
        return;
      }

      const turbineDoorPos = this.mapLoader.turbineInterior?.exteriorDoorPos || new THREE.Vector3(-15.9, 6.4, -14.8);
      const distTurbine = Math.hypot(playerPos.x - turbineDoorPos.x, playerPos.z - turbineDoorPos.z);
      if (distTurbine < 3.2) {
        this.triggerWhiteScreenTransition('turbine_interior');
        return;
      }

      const room4DoorPos = this.mapLoader.room4Interior?.exteriorDoorPos || new THREE.Vector3(0.8, 6.7, 2.9);
      const distRoom4 = Math.hypot(playerPos.x - room4DoorPos.x, playerPos.z - room4DoorPos.z);
      if (distRoom4 < 3.4) {
        this.triggerWhiteScreenTransition('room4_interior');
        return;
      }

      const room2DoorPos = this.mapLoader.room2Interior?.exteriorDoorPos || new THREE.Vector3(0.7, 6.6, -15.8);
      const distRoom2 = Math.hypot(playerPos.x - room2DoorPos.x, playerPos.z - room2DoorPos.z);
      if (distRoom2 < 3.2) {
        this.triggerWhiteScreenTransition('room2_interior');
        return;
      }
    } else if (this.isInsideSector5) {
      const s5 = this.mapLoader.sector5Interior;
      if (s5 && this.fuseManager?.heldItem === 'fuse' && s5.isNearFuseReceptacle(playerPos) && s5.insertedFuseCount < 3) {
        if (this.fuseManager.consumeHeldFuse(this.flashlight)) {
          s5.insertNextFuse();
          this.audioManager?.playBreakerPull?.();
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) {
            const count = s5.insertedFuseCount;
            this.doorPromptText.textContent = count >= 3
              ? '3/3 FUSES SOCKETED'
              : `FUSE SOCKETED (${count}/3)`;
          }
        }
        return;
      }
      if (s5 && !s5.wallLeverPulled && s5.isNearWallLever(playerPos)) {
        if (!this._can('sector5Lever')) {
          if (this.doorPromptText) this.doorPromptText.textContent = lockedReason('sector5Lever', this.objectiveStage);
          return;
        }
        if (s5.triggerWallLever()) {
          this.audioManager.playBreakerPull();
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) this.doorPromptText.textContent = 'MAIN LEVER ENGAGED';
        }
        return;
      }
      if (s5 && s5.isNearScrubberPanel(playerPos)) {
        const scRes = s5.toggleSafeRoomScrubber();
        if (scRes.changed) {
          this.audioManager?.playDoorTransition?.();
        }
        return;
      }
      const intDoorPos = s5?.interiorDoorPos || new THREE.Vector3(400.0, 31.2, 411.6);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.2 && !s5?.scrubberActive) {
        this.triggerWhiteScreenTransition('sector5_exterior');
      }
    } else if (this.isInsideReactor) {
      const reactor = this.mapLoader.reactorInterior;
      const nearbyValve = reactor?.getNearbyValve(playerPos);
      if (nearbyValve) {
        if (!reactor.valves[nearbyValve]?.locked && this._can('valves')) {
          this.audioManager?.playValveTurn?.();
        }
        return;
      }
      const intDoorPos = reactor?.interiorDoorPos || new THREE.Vector3(550.0 - 11.5, 31.2, 400.0 + 16.92);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.2) {
        this.triggerWhiteScreenTransition('reactor_exterior');
      }
    } else if (this.isInsideSector3) {
      const intDoorPos = this.mapLoader.turbineInterior?.interiorDoorPos || new THREE.Vector3(700.0, 31.2, 400.0 - 24.0 - 3.7);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.2) {
        this.triggerWhiteScreenTransition('turbine_exterior');
      }
    } else if (this.isInsideRoom4) {
      const r4 = this.mapLoader.room4Interior;
      if (r4 && !r4.wallLeverPulled && r4.isNearWallLever(playerPos)) {
        if (!this._can('masterSwitch')) {
          if (this.doorPromptText) this.doorPromptText.textContent = lockedReason('masterSwitch', this.objectiveStage);
          return;
        }
        if (r4.triggerWallLever()) {
          this.audioManager.playBreakerPull();
          if (this.doorPromptKey) this.doorPromptKey.style.display = 'none';
          if (this.doorPromptText) this.doorPromptText.textContent = 'MAIN LEVER ENGAGED';
        }
        return;
      }
      const intDoorPos = r4?.interiorDoorPos || new THREE.Vector3(840.175, 31.5, 388.35);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.4) {
        this.triggerWhiteScreenTransition('room4_exterior');
      }
    } else if (this.isInsideRoom2) {
      const r2 = this.mapLoader.room2Interior;
      const intDoorPos = r2?.interiorDoorPos || new THREE.Vector3(990.075, 31.4, 411.25);
      const dist = Math.hypot(playerPos.x - intDoorPos.x, playerPos.z - intDoorPos.z);
      if (dist < 3.2) {
        this.triggerWhiteScreenTransition('room2_exterior');
      }
    }
  }

  _startRitchieTypingTimer() {
    this._stopRitchieTypingTimer();
    let lastMs = performance.now();
    this._ritchieTypingTimer = window.setInterval(() => {
      if (!this.dogCompanion || !this.dogCompanion.dialogue.isOpen) {
        this._stopRitchieTypingTimer();
        return;
      }
      const now = performance.now();
      const dt = Math.min(Math.max((now - lastMs) / 1000, 0), 0.25);
      lastMs = now;
      if (this.dogCompanion.dialogue.update(dt)) {
        this._syncRitchieDialogueUI(this.dogCompanion.dialogue.getState());
      }
      if (this.dogCompanion.dialogue.isLineComplete()) {
        this._stopRitchieTypingTimer();
      }
    }, 26);
  }

  _stopRitchieTypingTimer() {
    if (this._ritchieTypingTimer) {
      window.clearInterval(this._ritchieTypingTimer);
      this._ritchieTypingTimer = null;
    }
  }

  _syncRitchieDialogueUI(state) {
    if (!this.ritchieDialogueEl || !this.ritchieDialogueTextEl) return;
    if (!state || !state.isOpen) {
      this._stopRitchieTypingTimer();
      this.ritchieDialogueEl.classList.add('hidden');
      this.ritchieDialogueTextEl.textContent = '';
      return;
    }
    this.ritchieDialogueEl.classList.remove('hidden');
    if (this.ritchieDialogueTextEl.textContent !== state.displayText) {
      this.ritchieDialogueTextEl.textContent = state.displayText;
    }
  }

  /**
   * White Screen Flash Transition:
   * Flashes screen pure white for exactly 0.2s (200ms) as requested, moves player, and fades in.
   * @param {string|boolean} targetDest - Target sector destination
   */
  triggerWhiteScreenTransition(targetDest) {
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
      const badge = document.querySelector('.sector-name');

      if (targetDest === 'sector5_interior' || targetDest === true) {
        this.isInsideSector5 = true;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = true;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const targetPos = this.mapLoader.sector5Interior?.interiorSpawn || new THREE.Vector3(400.0, 30.1, 409.5);
        this.playerController.teleport(targetPos, this.mapLoader.sector5Interior?.interiorSpawnYaw ?? 0.0);
        if (badge) badge.textContent = 'SECTOR 05 - LOGISTICS DEPOT';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Entered Sector 5 Interior Warehouse at (400, 30, 409.5)');
      } else if (targetDest === 'reactor_interior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = true;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = true;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const targetPos = this.mapLoader.reactorInterior?.interiorSpawn || new THREE.Vector3(550.0 - 8.2, 30.1, 400.0 + 16.92);
        this.playerController.teleport(targetPos, this.mapLoader.reactorInterior?.interiorSpawnYaw ?? (-Math.PI / 2));
        if (badge) badge.textContent = 'SECTOR 02 // REACTOR CONTAINMENT COMPLEX';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Entered Sector 02 Reactor Complex at (541.8, 30.1, 416.92)');
      } else if (targetDest === 'turbine_interior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = true;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = true;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        if (this.mapLoader?.mapGroup) this.mapLoader.mapGroup.visible = false;
        if (this.mapLoader?.sector5Interior?.group) this.mapLoader.sector5Interior.group.visible = false;
        if (this.mapLoader?.reactorInterior?.group) this.mapLoader.reactorInterior.group.visible = false;
        if (this.mapLoader?.turbineInterior?.group) this.mapLoader.turbineInterior.group.visible = true;
        if (this.mapLoader?.room4Interior?.group) this.mapLoader.room4Interior.group.visible = false;
        if (this.mapLoader?.room2Interior?.group) this.mapLoader.room2Interior.group.visible = false;
        const targetPos = this.mapLoader.turbineInterior?.interiorSpawn || new THREE.Vector3(700.0, 30.1, 400.0 - 19.5);
        this.playerController.teleport(targetPos, this.mapLoader.turbineInterior?.interiorSpawnYaw ?? Math.PI);
        if (badge) badge.textContent = 'SECTOR 03 // TURBINE GENERATOR COMPLEX';
        this.audioManager.setTurbineAmbience(true);
        this.audioManager.setPumpHouseAmbience(false);
        if (this.flashlight && this.flashlight.battery < 50) {
          this.flashlight.battery = 100;
          this.flashlight.isOn = true;
        }
        console.log('Entered Sector 03 Turbine Hall at (700.0, 30.1, 380.5) facing North');
      } else if (targetDest === 'room4_interior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = true;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = true;
        this.playerController.isInsideRoom2 = false;
        if (this.mapLoader?.mapGroup) this.mapLoader.mapGroup.visible = false;
        if (this.mapLoader?.sector5Interior?.group) this.mapLoader.sector5Interior.group.visible = false;
        if (this.mapLoader?.reactorInterior?.group) this.mapLoader.reactorInterior.group.visible = false;
        if (this.mapLoader?.turbineInterior?.group) this.mapLoader.turbineInterior.group.visible = false;
        if (this.mapLoader?.room4Interior?.group) this.mapLoader.room4Interior.group.visible = true;
        if (this.mapLoader?.room2Interior?.group) this.mapLoader.room2Interior.group.visible = false;
        const r4 = this.mapLoader.room4Interior;
        const targetPos = r4?.interiorSpawn || new THREE.Vector3(840.175, 30.1, 393.05);
        this.playerController.teleport(targetPos, r4?.interiorSpawnYaw ?? -2.22);
        if (badge) badge.textContent = 'SECTOR 04 // REACTOR BUILDING';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        if (this.flashlight && this.flashlight.battery < 50) {
          this.flashlight.battery = 100;
          this.flashlight.isOn = true;
        }
        console.log('Entered Sector 04 Reactor Building at (840.18, 30.1, 393.05)');
      } else if (targetDest === 'room2_interior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = true;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = true;
        if (this.mapLoader?.mapGroup) this.mapLoader.mapGroup.visible = false;
        if (this.mapLoader?.sector5Interior?.group) this.mapLoader.sector5Interior.group.visible = false;
        if (this.mapLoader?.reactorInterior?.group) this.mapLoader.reactorInterior.group.visible = false;
        if (this.mapLoader?.turbineInterior?.group) this.mapLoader.turbineInterior.group.visible = false;
        if (this.mapLoader?.room4Interior?.group) this.mapLoader.room4Interior.group.visible = false;
        if (this.mapLoader?.room2Interior?.group) this.mapLoader.room2Interior.group.visible = true;
        const r2 = this.mapLoader.room2Interior;
        const targetPos = r2?.interiorSpawn || new THREE.Vector3(990.075, 30.0, 406.95);
        this.playerController.teleport(targetPos, r2?.interiorSpawnYaw ?? (-Math.PI / 4));
        if (badge) badge.textContent = 'ROOM 02 // AUXILIARY PUMP HOUSE';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(true);
        if (this.flashlight && this.flashlight.battery < 50) {
          this.flashlight.battery = 100;
          this.flashlight.isOn = true;
        }
        console.log('Entered Room 02 Auxiliary Pump House at (990.08, 30.0, 406.95)');
      } else if (targetDest === 'room2_exterior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const returnPos = this.mapLoader.room2Interior?.exteriorReturnPos || new THREE.Vector3(0.7, 6.439, -13.3);
        this.playerController.teleport(returnPos, this.mapLoader.room2Interior?.exteriorReturnYaw ?? Math.PI);
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Exited Room 02 Auxiliary Pump House to Grounds at (0.7, 6.44, -13.3)');
      } else if (targetDest === 'room4_exterior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const returnPos = this.mapLoader.room4Interior?.exteriorReturnPos || new THREE.Vector3(0.8, 6.495, 0.2);
        this.playerController.teleport(returnPos, this.mapLoader.room4Interior?.exteriorReturnYaw ?? 0.0);
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Exited Sector 04 Reactor Building to Grounds at (0.8, 6.50, 0.2)');
      } else if (targetDest === 'reactor_exterior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const returnPos = this.mapLoader.reactorInterior?.exteriorReturnPos || new THREE.Vector3(43.5, 6.46, 8.11);
        this.playerController.teleport(returnPos, this.mapLoader.reactorInterior?.exteriorReturnYaw ?? (Math.PI / 2));
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Exited Sector 02 to Grounds at (43.5, 6.46, 8.11)');
      } else if (targetDest === 'turbine_exterior') {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const returnPos = this.mapLoader.turbineInterior?.exteriorReturnPos || new THREE.Vector3(-14.2, 6.46, -14.8);
        this.playerController.teleport(returnPos, this.mapLoader.turbineInterior?.exteriorReturnYaw ?? (-Math.PI / 2));
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Exited Sector 03 to Grounds at (-14.2, 6.46, -14.8)');
      } else {
        this.isInsideSector5 = false;
        this.isInsideReactor = false;
        this.isInsideSector3 = false;
        this.isInsideRoom4 = false;
        this.isInsideRoom2 = false;
        this.playerController.isInsideSector5 = false;
        this.playerController.isInsideReactor = false;
        this.playerController.isInsideSector3 = false;
        this.playerController.isInsideRoom4 = false;
        this.playerController.isInsideRoom2 = false;
        const returnPos = this.mapLoader.sector5Interior?.exteriorReturnPos || new THREE.Vector3(40.38, 6.46, 31.2);
        this.playerController.teleport(returnPos, this.mapLoader.sector5Interior?.exteriorReturnYaw ?? Math.PI);
        if (badge) badge.textContent = 'SECTOR 09 - CRITICAL';
        this.audioManager.setTurbineAmbience(false);
        this.audioManager.setPumpHouseAmbience(false);
        console.log('Exited Sector 5 to Courtyard at (40.38, 6.46, 31.2)');
      }

      // Enforce immediate sector portal occlusion culling & room atmosphere
      this._syncRoomAtmosphere();
      if (this.cullingSystem) {
        this.cullingSystem.update({
          isInsideSector5: this.isInsideSector5,
          isInsideReactor: this.isInsideReactor,
          isInsideSector3: this.isInsideSector3,
          isInsideRoom4: this.isInsideRoom4,
          isInsideRoom2: this.isInsideRoom2,
          mapGroup: this.mapLoader ? this.mapLoader.mapGroup : null,
          sector5Interior: this.mapLoader ? this.mapLoader.sector5Interior : null,
          reactorInterior: this.mapLoader ? this.mapLoader.reactorInterior : null,
          turbineInterior: this.mapLoader ? this.mapLoader.turbineInterior : null,
          room4Interior: this.mapLoader ? this.mapLoader.room4Interior : null,
          room2Interior: this.mapLoader ? this.mapLoader.room2Interior : null,
          colliders: this.mapLoader ? this.mapLoader.colliders : [],
          exteriorSectionManager: this.mapLoader ? this.mapLoader.exteriorSectionManager : null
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

      // Elevated radiation detection when near Sector 5 radioactive barrels or Sector 2 Reactor / Spent Fuel
      if (this.isInsideSector5 && this.mapLoader.sector5Interior) {
        const radDist = this.mapLoader.sector5Interior.getDistanceToRadiationHotspot(this.playerController.position);
        if (radDist < 7.0) {
          const intensity = Math.max(0, 1.0 - (radDist / 7.0));
          cpm = 24 + Math.floor(intensity * 68 + Math.random() * 8);
          barPct = Math.min(100, Math.round(6 + intensity * 74));
          isHighRad = cpm > 45;

          // Realistic random Geiger ticks based on proximity
          if (cpm <= GEIGER_CLICK_MAX_CPM && Math.random() < intensity * 0.40) {
            this.audioManager.playGeigerClick(radDist);
          }
        }
      } else if (this.isInsideReactor) {
        const pPos = this.playerController.position;
        const steamMask = this.mapLoader?.reactorInterior?.getSteamHissIntensity(pPos) || 0;
        const distCore = Math.hypot(pPos.x - 550.0, pPos.z - 416.92);
        const distFuel = Math.hypot(pPos.x - 550.0, pPos.z - 383.08);
        const minDist = Math.min(distCore, distFuel);
        if (minDist < 10.0) {
          const intensity = Math.max(0, 1.0 - (minDist / 10.0));
          cpm = 65 + Math.floor(intensity * 380 + Math.random() * 25);
          barPct = Math.min(100, Math.round(18 + intensity * 78));
          isHighRad = true;
          if (cpm <= GEIGER_CLICK_MAX_CPM && Math.random() < (0.15 + intensity * 0.45) * (1 - steamMask * 0.85)) {
            this.audioManager.playGeigerClick(minDist);
          }
        } else {
          cpm = 45 + Math.floor(Math.random() * 12);
          barPct = 14;
        }
      } else if (this.isInsideSector3) {
        cpm = 16 + Math.floor(Math.random() * 5);
        barPct = 4;
        isHighRad = false;
      } else if (this.isInsideRoom4) {
        const { distance: craterDist, intensity } = computeRoom4RadiationIntensity(this.playerController.position);
        cpm = 90 + Math.floor(intensity * 780 + Math.random() * 32);
        barPct = Math.min(100, Math.round(22 + intensity * 76));
        isHighRad = cpm > 120;
        if (cpm <= GEIGER_CLICK_MAX_CPM && intensity > 0.15 && Math.random() < 0.12 + intensity * 0.50) {
          this.audioManager.playGeigerClick(craterDist);
        }
      } else if (this.isInsideRoom2) {
        cpm = 29 + Math.floor(Math.random() * 9);
        barPct = 10;
        isHighRad = false;
      }

      // Add proximity radiation boost from uncollected electronic fuses
      if (this.fuseManager) {
        const fuseBoost = this.fuseManager.getProximityRadiationBoost(this.playerController.position).radiationBoost;
        if (fuseBoost > 0) {
          cpm += fuseBoost;
          barPct = Math.min(100, barPct + Math.round(fuseBoost * 0.1));
          if (fuseBoost > 150) isHighRad = true;
          if (cpm <= GEIGER_CLICK_MAX_CPM && Math.random() < 0.35) {
            this.audioManager.playGeigerClick(2.0);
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

      // 3.5. Reactor Double-Lock Valve hold progression
      const reactor = this.mapLoader?.reactorInterior;
      if (reactor) {
        if (this.isInsideReactor && this.playerController && !this.isTransitioning) {
          const nearbyValve = reactor.getNearbyValve(this.playerController.position);
          const holdingE = Boolean(this.playerController.keys?.interact);
          this._valveAudioCooldown = Math.max(0, (this._valveAudioCooldown || 0) - delta);
          for (const id of ['A', 'B']) {
            if (id === nearbyValve && holdingE && !reactor.valves[id].locked && this._can('valves')) {
              const prevLocked = reactor.valves[id].locked;
              const res = reactor.setValveHoldState(id, true, delta);
              if (this._valveAudioCooldown <= 0 || (!prevLocked && res?.locked)) {
                this.audioManager?.playValveTurn?.();
                this._valveAudioCooldown = 0.45;
              }
            } else if (reactor.valves[id].held) {
              reactor.setValveHoldState(id, false, delta);
            }
          }
        } else {
          for (const id of ['A', 'B']) {
            if (reactor.valves[id].held) {
              reactor.setValveHoldState(id, false, delta);
            }
          }
        }
      }

      // 4. Update Map Loader
      if (this.mapLoader) {
        this.mapLoader.update(delta, time);
      }

      // 4.55. Atmosphere: cold grade, vignette, grain, floating dust
      if (this._fxPending && this.renderer) {
        this._fxPending = false;
        try { this.atmosphereFX = new AtmosphereFX(this.scene, this.camera, this.canvas, { mobile: this.isMobileOrTablet }); } catch (e) { console.warn('AtmosphereFX disabled', e); }
      }
      this.atmosphereFX?.update(delta, time);
      // Exterior grass: built once the map's colliders exist (skipped with ?grass=off)
      if (!this.grass && !this._grassTried && this.mapLoader?.isLoaded && !this.mapLoader.usingFallback) {
        this._grassTried = true;
        try {
          if (new URLSearchParams(window.location.search).get('grass') !== 'off') {
            this.grass = new GrassField(this.scene, this.mapLoader.colliders, { mobile: this.isMobileOrTablet });
            console.log('[grass]', this.grass.stats);
          }
        } catch (e) { console.warn('Grass disabled', e); }
      }
      if (this.grass) {
        const outdoors = !(this.isInsideSector5 || this.isInsideReactor || this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2);
        this.grass.setVisible(outdoors);
        if (outdoors) this.grass.update(time, this.playerController?.position);
      }

      // 4.6. Update Fuse Manager (glowing world fuses)
      if (this.fuseManager) {
        this.fuseManager.update(delta, time);
      }

      // 4.7. Update Player Character Model & Animations (1st / 3rd person) + Sync 3D Flashlight World Beam
      this.cupboards?.update(delta);
      if (this.playerCharacterModel && this.playerController && !this._hiding) {
        this.playerCharacterModel.update(
          delta,
          this.playerController.position,
          this.playerController.yaw,
          this.playerController.isMoving,
          this.playerController.keys.sprint && !this.playerController.isExhausted
        );
      }
      this._syncFlashlightWorldBeam();

      // 4.4. Caged monster: cage lamp/door + hunting AI (hidden by section manager while player is indoors)
      if (this.monster) {
        this.monster.update(delta, time);
      }
      lightFlicker.update(time);

      // 4.5. Update Dog Companion (AnimationMixer, Nameplate Billboard & Sector Visibility)
      if (this.dogCompanion) {
        this.dogCompanion.update(delta, this.camera, 0);
        if (this.dogCompanion.dialogue.isOpen) {
          if (this.isInsideSector5 || this.isInsideReactor || this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2) {
            this.dogCompanion.dialogue.close();
            this._syncRitchieDialogueUI(this.dogCompanion.dialogue.getState());
          }
        }
        if (this.dogCompanion.group && (!this.mapLoader || !this.mapLoader.exteriorSectionManager)) {
          this.dogCompanion.group.visible = !this.isInsideSector5 && !this.isInsideReactor && !this.isInsideSector3 && !this.isInsideRoom4 && !this.isInsideRoom2;
        }
      }

      const isInsideAnyInterior = this.isInsideSector5 || this.isInsideReactor || this.isInsideSector3 || this.isInsideRoom4 || this.isInsideRoom2;
      if (this.moonLight) {
        this.moonLight.castShadow = !this.isSoftwareGl && !isInsideAnyInterior;
      }

      if (this.dogCompanion?.isLoaded && !this._warmedDogGlb) {
        this._warmedDogGlb = true;
        this.mapLoader?.exteriorSectionManager?.refreshDynamicObjectBounds('dogCompanion');
      }

      const extMgr = this.mapLoader?.exteriorSectionManager;
      if (extMgr && extMgr.sectionList.length > 0 && extMgr.version !== this._warmedExteriorVersion && !this.isTransitioning) {
        extMgr.warmUp(this.renderer, this.scene, this.camera, {
          isSoftwareGl: this.isSoftwareGl
        });
        this._warmedExteriorVersion = extMgr.version;
      }

      // 5. Automated Frustum & Line-Of-Sight Occlusion Culling
      // Automatically hides objects outside camera FOV or blocked behind solid walls/doors
      if (this.cullingSystem) {
        this.cullingSystem.update({
          isInsideSector5: this.isInsideSector5,
          isInsideReactor: this.isInsideReactor,
          isInsideSector3: this.isInsideSector3,
          isInsideRoom4: this.isInsideRoom4,
          isInsideRoom2: this.isInsideRoom2,
          mapGroup: this.mapLoader ? this.mapLoader.mapGroup : null,
          sector5Interior: this.mapLoader ? this.mapLoader.sector5Interior : null,
          reactorInterior: this.mapLoader ? this.mapLoader.reactorInterior : null,
          turbineInterior: this.mapLoader ? this.mapLoader.turbineInterior : null,
          room4Interior: this.mapLoader ? this.mapLoader.room4Interior : null,
          room2Interior: this.mapLoader ? this.mapLoader.room2Interior : null,
          colliders: this.mapLoader ? this.mapLoader.colliders : [],
          exteriorSectionManager: this.mapLoader ? this.mapLoader.exteriorSectionManager : null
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
