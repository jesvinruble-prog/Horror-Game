/**
 * NUCLEAR OPACITY - INDUSTRIAL MOBILE & TABLET TACTICAL CONTROLS
 * Provides an authentic Cold War / Chernobyl Geiger-styled virtual thumbstick,
 * right-screen inertial camera look zone, and tactile military action buttons
 * exclusively for touch-enabled devices (smartphones and tablets).
 */

export class MobileControls {
  constructor(game) {
    this.game = game;
    this.playerController = game.playerController;
    this.flashlight = game.flashlight;

    // Detect touch capability
    this.isTouch = this.detectTouchDevice();
    this.forceEnabled = false;

    // Joystick state
    this.joystickTouchId = null;
    this.joystickBasePos = { x: 0, y: 0 };
    this.joystickVector = { x: 0, y: 0 };
    this.maxRadius = 66; // Max thumb offset in px (enlarged)
    this.deadzone = 0.08;

    // Look swipe state
    this.lookTouchId = null;
    this.lastLookPos = { x: 0, y: 0 };

    // Action button states
    this.isSprintActive = false;

    // DOM references
    this.container = null;
    this.joystickBase = null;
    this.joystickThumb = null;
    this.lookZone = null;
    this.sprintBtn = null;
    this.crouchBtn = null;
    this.flashlightBtn = null;
    this.interactBtn = null;

    if (this.isTouch || this.forceEnabled) {
      this.init();
    }
  }

  /**
   * Robust touch screen detection for mobile & tablet browsers.
   */
  detectTouchDevice() {
    const hasTouch = (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
    );
    // URL override check (e.g., ?touch=1)
    if (window.location.search.includes('touch=1')) {
      return true;
    }
    return hasTouch;
  }

  init() {
    if (this.container) return;

    document.body.classList.add('touch-device');
    this._createDOM();
    this._bindEvents();
    this._updateBlockerForMobile();
  }

  /**
   * Adapts click blocker overlay for touch ergonomics.
   */
  _updateBlockerForMobile() {
    const prompt = document.querySelector('#blocker .start-prompt');
    if (prompt) {
      prompt.textContent = 'TAP SCREEN TO ENTER FACILITY';
    }

    const grid = document.querySelector('#blocker .controls-grid');
    if (grid) {
      grid.innerHTML = `
        <div class="ctrl-item"><span class="key-tag">LEFT STICK</span> Move & Strafe</div>
        <div class="ctrl-item"><span class="key-tag">RIGHT SWIPE</span> Look & Aim</div>
        <div class="ctrl-item"><span class="key-tag">INTERACT BTN</span> Press E (Doors/Dog)</div>
        <div class="ctrl-item"><span class="key-tag">RUN BTN</span> Toggle Sprint</div>
        <div class="ctrl-item"><span class="key-tag">CROUCH BTN</span> Stealth / Crouch</div>
        <div class="ctrl-item"><span class="key-tag">LAMP BTN</span> Flashlight</div>
      `;
    }
  }

  _createDOM() {
    this.container = document.createElement('div');
    this.container.id = 'mobile-controls';
    this.container.className = 'mobile-controls-root';

    this.container.innerHTML = `
      <!-- LEFT MOVEMENT JOYSTICK ZONE -->
      <div id="touch-movement-zone" class="touch-movement-zone">
        <div id="joystick-base" class="joystick-base">
          <!-- Industrial reticle & cardinal compass ticks -->
          <div class="reticle-ring"></div>
          <div class="cardinal-marker marker-n">▲ FWD</div>
          <div class="cardinal-marker marker-s">▼ REV</div>
          <div class="cardinal-marker marker-w">◄ L</div>
          <div class="cardinal-marker marker-e">R ►</div>
          <div class="joystick-crosshair-h"></div>
          <div class="joystick-crosshair-v"></div>
          <div class="inner-radiation-core"></div>
          
          <!-- Tactical Thumb Knob -->
          <div id="joystick-thumb" class="joystick-thumb">
            <div class="thumb-knurl"></div>
            <div class="thumb-pip"></div>
          </div>
        </div>
        <div class="joystick-subtext">REACTOR NAV // STICK 01</div>
      </div>

      <!-- RIGHT CAMERA LOOK TOUCHPAD AREA -->
      <div id="touch-look-zone" class="touch-look-zone">
        <div class="look-watermark">
          <span class="sensor-icon">☢</span> SENSOR AIM / SWIPE TRACKPAD
        </div>
      </div>

      <!-- TACTICAL MOBILE ACTION BUTTONS (LOWER RIGHT / SIDE) -->
      <div id="mobile-action-bar" class="mobile-action-bar">
        <!-- Interact E Button -->
        <button id="btn-touch-interact" class="touch-btn touch-btn-interact" aria-label="Interact E">
          <div class="touch-btn-inner">
            <div class="touch-btn-icon">🔘</div>
            <div class="touch-btn-title">[ E ]</div>
          </div>
        </button>

        <!-- Flashlight Button -->
        <button id="btn-touch-lamp" class="touch-btn touch-btn-lamp" aria-label="Toggle Flashlight">
          <div class="touch-btn-inner">
            <div class="touch-btn-icon">💡</div>
            <div class="touch-btn-title">LAMP</div>
            <div class="touch-led touch-led-lamp active"></div>
          </div>
        </button>

        <!-- Sprint Button -->
        <button id="btn-touch-sprint" class="touch-btn touch-btn-sprint" aria-label="Toggle Sprint">
          <div class="touch-btn-inner">
            <div class="touch-btn-icon">⚡</div>
            <div class="touch-btn-title">SPRINT</div>
            <div class="touch-led touch-led-sprint"></div>
          </div>
        </button>

        <!-- Crouch Button -->
        <button id="btn-touch-crouch" class="touch-btn touch-btn-crouch" aria-label="Toggle Crouch">
          <div class="touch-btn-inner">
            <div class="touch-btn-icon">🛡</div>
            <div class="touch-btn-title">CROUCH</div>
            <div class="touch-led touch-led-crouch"></div>
          </div>
        </button>

        <!-- Cycle Spawn Outpost Button -->
        <button id="btn-touch-spawn" class="touch-btn touch-btn-spawn" aria-label="Cycle Outdoor Spawn">
          <div class="touch-btn-inner">
            <div class="touch-btn-icon">📍</div>
            <div class="touch-btn-title">SPAWN</div>
          </div>
        </button>
      </div>
    `;

    document.body.appendChild(this.container);

    // Cache elements
    this.movementZone = document.getElementById('touch-movement-zone');
    this.joystickBase = document.getElementById('joystick-base');
    this.joystickThumb = document.getElementById('joystick-thumb');
    this.lookZone = document.getElementById('touch-look-zone');
    this.interactBtn = document.getElementById('btn-touch-interact');
    this.lampBtn = document.getElementById('btn-touch-lamp');
    this.sprintBtn = document.getElementById('btn-touch-sprint');
    this.crouchBtn = document.getElementById('btn-touch-crouch');
    this.spawnBtn = document.getElementById('btn-touch-spawn');
  }

  _bindEvents() {
    // 1. Movement Joystick Touch Handlers
    this.movementZone.addEventListener('touchstart', (e) => this._onJoystickTouchStart(e), { passive: false });
    this.movementZone.addEventListener('touchmove', (e) => this._onJoystickTouchMove(e), { passive: false });
    this.movementZone.addEventListener('touchend', (e) => this._onJoystickTouchEnd(e), { passive: false });
    this.movementZone.addEventListener('touchcancel', (e) => this._onJoystickTouchEnd(e), { passive: false });

    // 2. Camera Look Trackpad Handlers
    this.lookZone.addEventListener('touchstart', (e) => this._onLookTouchStart(e), { passive: false });
    this.lookZone.addEventListener('touchmove', (e) => this._onLookTouchMove(e), { passive: false });
    this.lookZone.addEventListener('touchend', (e) => this._onLookTouchEnd(e), { passive: false });
    this.lookZone.addEventListener('touchcancel', (e) => this._onLookTouchEnd(e), { passive: false });

    // 3. Tactical Action Button Handlers
    if (this.interactBtn) {
      this.interactBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.game && typeof this.game._handleInteraction === 'function') {
          this.game._handleInteraction();
        }
      }, { passive: false });
    }

    if (this.lampBtn) {
      this.lampBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._toggleFlashlight();
      }, { passive: false });
    }

    if (this.sprintBtn) {
      this.sprintBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._toggleSprint();
      }, { passive: false });
    }

    if (this.crouchBtn) {
      this.crouchBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._toggleCrouch();
      }, { passive: false });
    }

    if (this.spawnBtn) {
      this.spawnBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof this.game.cycleSpawnPoint === 'function') {
          this.game.cycleSpawnPoint();
        }
      }, { passive: false });
    }
  }

  // --- JOYSTICK LOGIC ---

  _onJoystickTouchStart(e) {
    e.preventDefault();
    if (this.joystickTouchId !== null) return;

    const touch = e.changedTouches[0];
    this.joystickTouchId = touch.identifier;

    const rect = this.joystickBase.getBoundingClientRect();
    this.joystickBasePos = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };

    this.joystickBase.classList.add('active');
    this._processJoystickMove(touch.clientX, touch.clientY);
  }

  _onJoystickTouchMove(e) {
    e.preventDefault();
    if (this.joystickTouchId === null) return;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.joystickTouchId) {
        this._processJoystickMove(touch.clientX, touch.clientY);
        break;
      }
    }
  }

  _processJoystickMove(clientX, clientY) {
    const dx = clientX - this.joystickBasePos.x;
    const dy = clientY - this.joystickBasePos.y;
    const distance = Math.hypot(dx, dy);

    const clampedDist = Math.min(distance, this.maxRadius);
    const angle = Math.atan2(dy, dx);

    const thumbX = Math.cos(angle) * clampedDist;
    const thumbY = Math.sin(angle) * clampedDist;

    // Reposition thumb element
    if (this.joystickThumb) {
      this.joystickThumb.style.transform = `translate(${thumbX}px, ${thumbY}px)`;
    }

    // Normalized vector (-1 to 1)
    const normalizedDist = clampedDist / this.maxRadius;
    if (normalizedDist < this.deadzone) {
      this.joystickVector.x = 0;
      this.joystickVector.y = 0;
    } else {
      // Rescale from deadzone to 1
      const scale = (normalizedDist - this.deadzone) / (1 - this.deadzone);
      this.joystickVector.x = Math.cos(angle) * scale;
      this.joystickVector.y = Math.sin(angle) * scale; // Positive is backward, negative is forward
    }

    // Feed to PlayerController
    if (this.playerController) {
      this.playerController.touchMoveVector.set(this.joystickVector.x, this.joystickVector.y);
    }
  }

  _onJoystickTouchEnd(e) {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.joystickTouchId) {
        this.joystickTouchId = null;
        this.joystickVector.x = 0;
        this.joystickVector.y = 0;

        if (this.joystickThumb) {
          this.joystickThumb.style.transform = 'translate(0px, 0px)';
        }
        if (this.joystickBase) {
          this.joystickBase.classList.remove('active');
        }
        if (this.playerController) {
          this.playerController.touchMoveVector.set(0, 0);
        }
        break;
      }
    }
  }

  // --- LOOK TRACKPAD LOGIC ---

  _onLookTouchStart(e) {
    e.preventDefault();
    if (this.lookTouchId !== null) return;

    const touch = e.changedTouches[0];
    this.lookTouchId = touch.identifier;
    this.lastLookPos = { x: touch.clientX, y: touch.clientY };
    this.lookZone.classList.add('tracking');
  }

  _onLookTouchMove(e) {
    e.preventDefault();
    if (this.lookTouchId === null) return;

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.lookTouchId) {
        const deltaX = touch.clientX - this.lastLookPos.x;
        const deltaY = touch.clientY - this.lastLookPos.y;

        this.lastLookPos.x = touch.clientX;
        this.lastLookPos.y = touch.clientY;

        if (this.playerController && typeof this.playerController.applyTouchLook === 'function') {
          this.playerController.applyTouchLook(deltaX, deltaY);
        }
        break;
      }
    }
  }

  _onLookTouchEnd(e) {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        this.lookZone.classList.remove('tracking');
        break;
      }
    }
  }

  // --- ACTIONS LOGIC ---

  _toggleFlashlight() {
    if (this.flashlight && typeof this.flashlight.toggle === 'function') {
      this.flashlight.toggle();
      const led = this.container.querySelector('.touch-led-lamp');
      if (led) {
        led.classList.toggle('active', this.flashlight.isOn);
      }
      if (this.lampBtn) {
        this.lampBtn.classList.toggle('lamp-on', this.flashlight.isOn);
      }
    }
  }

  _toggleSprint() {
    this.isSprintActive = !this.isSprintActive;
    if (this.playerController) {
      this.playerController.keys.sprint = this.isSprintActive;
    }
    const led = this.container.querySelector('.touch-led-sprint');
    if (led) {
      led.classList.toggle('active', this.isSprintActive);
    }
    if (this.sprintBtn) {
      this.sprintBtn.classList.toggle('btn-active', this.isSprintActive);
    }
  }

  _toggleCrouch() {
    if (this.playerController) {
      this.playerController.isCrouched = !this.playerController.isCrouched;
      this.playerController.targetEyeHeight = this.playerController.isCrouched
        ? this.playerController.CROUCHING_HEIGHT
        : this.playerController.STANDING_HEIGHT;

      const crosshair = document.getElementById('crosshair');
      if (crosshair) {
        crosshair.classList.toggle('crouched', this.playerController.isCrouched);
      }

      const led = this.container.querySelector('.touch-led-crouch');
      if (led) {
        led.classList.toggle('active', this.playerController.isCrouched);
      }
      if (this.crouchBtn) {
        this.crouchBtn.classList.toggle('btn-active', this.playerController.isCrouched);
      }
    }
  }

  /**
   * Per-frame sync for sprint state & battery/LED indicators.
   */
  update() {
    if (!this.container) return;

    // If player stopped moving or exhausted, auto-revert sprint
    if (this.isSprintActive && this.playerController) {
      if (this.playerController.isExhausted) {
        this.isSprintActive = false;
        this.playerController.keys.sprint = false;
        const led = this.container.querySelector('.touch-led-sprint');
        if (led) led.classList.remove('active');
        if (this.sprintBtn) this.sprintBtn.classList.remove('btn-active');
      }
    }

    // Sync flashlight state LED
    if (this.flashlight) {
      const led = this.container.querySelector('.touch-led-lamp');
      if (led) {
        led.classList.toggle('active', this.flashlight.isOn && this.flashlight.battery > 0);
      }
    }
  }
}
