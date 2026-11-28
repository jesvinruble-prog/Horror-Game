/**
 * NUCLEAR OPACITY - DOG COMPANION CONTROLLER
 * Loads /models/playful_dog.glb (with skeletal skinning & AnimationMixer).
 * Positioned at (x: -3.1, y: 6.4, z: 94.4) near the Main Gate Access Walkway.
 * Randomizes animation on every site refresh and loops the chosen animation continuously.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RitchieDialogue } from './RitchieDialogue.js';

export class DogCompanion {
  /**
   * @param {THREE.Scene} scene - The main Three.js scene
   * @param {Object} [audioManager] - Sound effects manager
   * @param {THREE.Vector3} [customPosition] - Override position if provided
   */
  constructor(scene, audioManager = null, customPosition = null) {
    this.scene = scene;
    this.audioManager = audioManager;
    this.position = customPosition || new THREE.Vector3(-3.1, 6.4, 94.4);
    this.name = 'Ritchie';

    // Root container
    this.group = new THREE.Group();
    this.group.name = 'PlayfulDogCompanion';
    this.group.position.copy(this.position);
    // Rotated 180 degrees to face towards the facility buildings and approach road
    this.group.rotation.set(0, 0.45 + Math.PI, 0);
    this.scene.add(this.group);

    // Animation state
    this.mixer = null;
    this.animations = [];
    this.actions = [];
    this.currentAction = null;
    this.currentAnimIndex = -1;
    this.currentAnimName = '';
    this.isLoaded = false;

    // Ritchie 5-line dialogue state
    this.dialogue = new RitchieDialogue();

    // Floating 3D extruded "Ritchie #1" nameplate above dog
    this.nameplateGroup = null;
    this._nameplateTextures = [];
    this._nameplateBaseY = 1.48;
    this._nameplateBobTime = 0;
    this._camWorldPos = new THREE.Vector3();
    this._createNameplate();

    // Collider for obstacle collision
    this.collider = null;
    this._createCollider();

    // Start model loading
    this._loadModel();
  }

  /**
   * Creates a cylinder collider to prevent player from clipping through the dog.
   */
  _createCollider() {
    const colGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.85, 8);
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    this.collider = new THREE.Mesh(colGeo, colMat);
    this.collider.name = 'DogCollider';
    this.collider.position.set(this.position.x, this.position.y + 0.42, this.position.z);
    this.collider.updateMatrixWorld(true);
    this.scene.add(this.collider);
  }

  /**
   * Builds the multi-layer 3D extruded "Ritchie #1" nameplate above the dog:
   * - Chunky rounded sky-cyan (#1AA7E3 / #0D6F9E) extruded contour backing
   * - Raised bright white "Ritchie" lettering
   * - Raised golden-yellow "#1" badge
   */
  _createNameplate() {
    this.nameplateGroup = new THREE.Group();
    this.nameplateGroup.name = 'RitchieNameplate';
    this.nameplateGroup.position.set(0, this._nameplateBaseY, 0);
    this.group.add(this.nameplateGroup);

    if (typeof document === 'undefined') {
      return;
    }

    const cw = 1024;
    const ch = 320;
    const planeW = 1.62;
    const planeH = planeW * (ch / cw);

    const backingFrontCanvas = document.createElement('canvas');
    backingFrontCanvas.width = cw;
    backingFrontCanvas.height = ch;

    const backingSideCanvas = document.createElement('canvas');
    backingSideCanvas.width = cw;
    backingSideCanvas.height = ch;

    const frontFaceCanvas = document.createElement('canvas');
    frontFaceCanvas.width = cw;
    frontFaceCanvas.height = ch;

    const frontRimCanvas = document.createElement('canvas');
    frontRimCanvas.width = cw;
    frontRimCanvas.height = ch;

    const drawNameplateLayers = () => {
      const displayFont = '"Lilita One", "Fredoka", "Arial Black", "Impact", sans-serif';
      const glyphs = [
        { ch: 'R', size: 194, color: '#ffffff', rim: '#cbd5e1', xOffset: 0 },
        { ch: 'i', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -1 },
        { ch: 't', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -2 },
        { ch: 'c', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -2 },
        { ch: 'h', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -2 },
        { ch: 'i', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -1 },
        { ch: 'e', size: 172, color: '#ffffff', rim: '#cbd5e1', xOffset: -2 },
        { ch: '#', size: 160, color: '#f5b800', rim: '#9a5b00', xOffset: 10 },
        { ch: '1', size: 184, color: '#facc15', rim: '#9a5b00', xOffset: -5 }
      ];

      // Measure total width for horizontal centering
      const measureCtx = frontFaceCanvas.getContext('2d');
      measureCtx.textBaseline = 'alphabetic';
      let totalWidth = 0;
      const widths = glyphs.map((g, idx) => {
        measureCtx.font = `900 ${g.size}px ${displayFont}`;
        const w = measureCtx.measureText(g.ch).width;
        totalWidth += w + (idx === 0 ? 0 : g.xOffset);
        return w;
      });

      const startX = (cw - totalWidth) / 2;
      const baselineY = 236;

      // Helper to render backing contour (thick rounded stroke + fill)
      const renderBacking = (canvas, fillColor) => {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, cw, ch);
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = fillColor;
        ctx.fillStyle = fillColor;
        ctx.lineWidth = 54;

        let cursorX = startX;
        glyphs.forEach((g, idx) => {
          if (idx > 0) cursorX += g.xOffset;
          ctx.font = `900 ${g.size}px ${displayFont}`;
          ctx.strokeText(g.ch, cursorX, baselineY);
          ctx.fillText(g.ch, cursorX, baselineY);
          cursorX += widths[idx];
        });
      };

      // Helper to render raised foreground letters (white "Ritchie" + golden "#1")
      const renderForeground = (canvas, useRim) => {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, cw, ch);
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        let cursorX = startX;
        glyphs.forEach((g, idx) => {
          if (idx > 0) cursorX += g.xOffset;
          ctx.font = `900 ${g.size}px ${displayFont}`;
          const col = useRim ? g.rim : g.color;
          ctx.strokeStyle = col;
          ctx.lineWidth = useRim ? 7 : 2;
          ctx.strokeText(g.ch, cursorX, baselineY);
          ctx.fillStyle = col;
          ctx.fillText(g.ch, cursorX, baselineY);
          cursorX += widths[idx];
        });
      };

      renderBacking(backingFrontCanvas, '#0e9cd8');
      renderBacking(backingSideCanvas, '#075985');
      renderForeground(frontRimCanvas, true);
      renderForeground(frontFaceCanvas, false);
    };

    drawNameplateLayers();

    const makeTex = (canvas) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      this._nameplateTextures.push(tex);
      return tex;
    };

    const backingFrontTex = makeTex(backingFrontCanvas);
    const backingSideTex = makeTex(backingSideCanvas);
    const frontRimTex = makeTex(frontRimCanvas);
    const frontFaceTex = makeTex(frontFaceCanvas);

    const planeGeo = new THREE.PlaneGeometry(planeW, planeH);

    // 1. Extruded Cyan Contour Slices (Z: -0.044 -> 0.000)
    const sideMat = new THREE.MeshStandardMaterial({
      map: backingSideTex,
      emissiveMap: backingSideTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.14,
      roughness: 0.45,
      metalness: 0.05,
      alphaTest: 0.45,
      side: THREE.DoubleSide
    });

    for (let i = 0; i < 4; i++) {
      const slice = new THREE.Mesh(planeGeo, sideMat);
      slice.position.z = -0.044 + i * 0.011;
      this.nameplateGroup.add(slice);
    }

    const backingFrontMat = new THREE.MeshStandardMaterial({
      map: backingFrontTex,
      emissiveMap: backingFrontTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.22,
      roughness: 0.35,
      metalness: 0.05,
      alphaTest: 0.45
    });
    const backingFrontMesh = new THREE.Mesh(planeGeo, backingFrontMat);
    backingFrontMesh.position.z = 0.001;
    this.nameplateGroup.add(backingFrontMesh);

    // 2. Raised White & Yellow Lettering Bevel Rim (Z: +0.014) + Front Face (Z: +0.026)
    const frontRimMat = new THREE.MeshStandardMaterial({
      map: frontRimTex,
      emissiveMap: frontRimTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.14,
      roughness: 0.45,
      metalness: 0.05,
      alphaTest: 0.45
    });
    const frontRimMesh = new THREE.Mesh(planeGeo, frontRimMat);
    frontRimMesh.position.z = 0.014;
    this.nameplateGroup.add(frontRimMesh);

    const frontFaceMat = new THREE.MeshStandardMaterial({
      map: frontFaceTex,
      emissiveMap: frontFaceTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.36,
      roughness: 0.30,
      metalness: 0.04,
      alphaTest: 0.45
    });
    const frontFaceMesh = new THREE.Mesh(planeGeo, frontFaceMat);
    frontFaceMesh.position.z = 0.026;
    this.nameplateGroup.add(frontFaceMesh);

    // Re-draw once web fonts (Lilita One) finish loading
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        drawNameplateLayers();
        this._nameplateTextures.forEach((t) => {
          t.needsUpdate = true;
        });
      }).catch(() => {});
    }
  }

  /**
   * Selects a randomized animation index, ensuring it differs from the previous session refresh.
   * @param {number} totalCount - Total number of available animations
   * @returns {number} Selected animation index
   */
  static selectRandomAnimationIndex(totalCount, lastIndex = null) {
    if (!totalCount || totalCount <= 0) return 0;
    if (totalCount === 1) return 0;

    let prev = lastIndex;
    if (prev === null && typeof sessionStorage !== 'undefined') {
      try {
        const stored = sessionStorage.getItem('dog_anim_index');
        if (stored !== null) prev = parseInt(stored, 10);
      } catch {
        // Fallback if sessionStorage is blocked
      }
    }

    let chosen = Math.floor(Math.random() * totalCount);
    // Avoid repeating the exact same animation across successive browser refreshes
    if (prev !== null && !isNaN(prev) && prev >= 0 && prev < totalCount && chosen === prev) {
      chosen = (chosen + 1 + Math.floor(Math.random() * (totalCount - 1))) % totalCount;
    }

    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem('dog_anim_index', String(chosen));
      } catch {
        // Fallback
      }
    }

    return chosen;
  }

  /**
   * Loads /models/playful_dog.glb or /playful_dog.glb.
   */
  _loadModel() {
    if (typeof window === 'undefined') {
      return;
    }

    const loader = new GLTFLoader();
    const candidateUrls = ['/models/playful_dog.glb', '/playful_dog.glb'];

    const tryLoad = (urlIndex) => {
      if (urlIndex >= candidateUrls.length) {
        console.warn('Playful dog model failed to load. Creating fallback.');
        this._createProceduralFallback();
        return;
      }

      const url = candidateUrls[urlIndex];
      loader.load(
        url,
        (gltf) => {
          this._setupModel(gltf);
        },
        undefined,
        (err) => {
          console.warn(`Failed loading dog GLB from "${url}":`, err);
          tryLoad(urlIndex + 1);
        }
      );
    };

    tryLoad(0);
  }

  /**
   * Configures loaded GLTF dog hierarchy, materials, scale, and animation mixer.
   * @param {Object} gltf
   */
  _setupModel(gltf) {
    const model = gltf.scene;

    // The glTF internal hierarchy (Node 3) already scales the raw cm vertices by 0.01.
    // Apply 1.15x scale for a life-sized, visible Shiba Inu companion (~0.95m tall, ~1.3m length)
    model.scale.set(1.15, 1.15, 1.15);
    model.position.set(0, 0, 0);

    model.traverse((child) => {
      if (child.isMesh || child.isSkinnedMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false; // Prevent culling during animation playback
        if (child.material) {
          child.material.side = THREE.DoubleSide;
          child.material.needsUpdate = true;
        }
      }
    });

    this.group.add(model);

    // Setup Skeletal Animation Mixer
    this.animations = gltf.animations || [];
    if (this.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);

      this.actions = this.animations.map((clip) => {
        const action = this.mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat);
        action.clampWhenFinished = false;
        return action;
      });

      // Select randomized animation on page load/refresh
      const randomIndex = DogCompanion.selectRandomAnimationIndex(this.animations.length);
      this.playAnimationByIndex(randomIndex);

      console.log(
        `Playful Dog GLB loaded successfully! Playing random looped animation [${randomIndex}]: "${this.currentAnimName}". Total animations: ${this.animations.length}`
      );
    } else {
      console.log('Playful Dog loaded without animations.');
    }

    // Attach subtle warm collar light for nighttime visibility
    this._attachCollarLight();
    this.isLoaded = true;
  }

  /**
   * Attaches dedicated soft overhead lighting for crystal clear night visibility.
   */
  _attachCollarLight() {
    // Subtle localized lantern glow keeping Ritchie readable without flooding the dark courtyard
    const areaLight = new THREE.PointLight(0xfff0dd, 0.55, 5.5, 2.0);
    areaLight.position.set(0, 2.2, 0);
    this.group.add(areaLight);
  }

  /**
   * Plays the designated animation by index, looping continuously.
   * @param {number} index
   * @param {number} [fadeDuration=0.3]
   */
  playAnimationByIndex(index, fadeDuration = 0.3) {
    if (!this.actions || this.actions.length === 0) return;
    const clampedIndex = Math.max(0, Math.min(this.actions.length - 1, index));
    const nextAction = this.actions[clampedIndex];

    if (this.currentAction && this.currentAction !== nextAction) {
      this.currentAction.fadeOut(fadeDuration);
    }

    nextAction.reset().fadeIn(fadeDuration).play();
    this.currentAction = nextAction;
    this.currentAnimIndex = clampedIndex;
    this.currentAnimName = this.animations[clampedIndex]?.name || `Animation_${clampedIndex}`;
  }

  /**
   * Triggers Ritchie's dialogue interaction when the player presses [E] in front of him.
   * Plays bark audio and advances through Ritchie's 5 dialogue lines with typing animation
   * (never switches the dog's current animation).
   * @returns {{ isOpen: boolean, lineIndex: number, totalLines: number, displayText: string, isComplete: boolean }}
   */
  interact() {
    const state = this.dialogue.advance();

    if (state.isOpen && this.audioManager && typeof this.audioManager.playDogBark === 'function') {
      this.audioManager.playDogBark();
    }

    return state;
  }

  /**
   * Fallback procedural dog model if GLB is missing.
   */
  _createProceduralFallback() {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xc8853b, // Golden Shiba fur
      roughness: 0.8,
      metalness: 0.1
    });

    const dogBody = new THREE.Group();

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.7), bodyMat);
    torso.position.set(0, 0.45, 0);
    torso.castShadow = true;
    dogBody.add(torso);

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.3), bodyMat);
    head.position.set(0, 0.68, 0.35);
    head.castShadow = true;
    dogBody.add(head);

    // Muzzle
    const muzzle = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.12, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
    );
    muzzle.position.set(0, 0.63, 0.52);
    dogBody.add(muzzle);

    // Nose
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 6, 6),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 })
    );
    nose.position.set(0, 0.66, 0.62);
    dogBody.add(nose);

    // 4 Legs
    const legGeo = new THREE.CylinderGeometry(0.045, 0.04, 0.35, 8);
    [
      [-0.12, 0.18, 0.25],
      [0.12, 0.18, 0.25],
      [-0.12, 0.18, -0.25],
      [0.12, 0.18, -0.25]
    ].forEach(([lx, ly, lz]) => {
      const leg = new THREE.Mesh(legGeo, bodyMat);
      leg.position.set(lx, ly, lz);
      leg.castShadow = true;
      dogBody.add(leg);
    });

    // Curled Tail
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 12, Math.PI), bodyMat);
    tail.position.set(0, 0.65, -0.4);
    tail.rotation.x = -Math.PI / 3;
    dogBody.add(tail);

    this.group.add(dogBody);
    this._attachCollarLight();
    this.isLoaded = true;
  }

  /**
   * Distance check from a given 3D position to the dog.
   * @param {THREE.Vector3} vec3
   * @returns {number}
   */
  getDistanceTo(vec3) {
    if (!vec3) return 999.0;
    return this.position.distanceTo(vec3);
  }

  /**
   * Main per-frame update loop.
   * Advances animation mixer, dialogue typing animation, and camera-facing nameplate orientation.
   * @param {number} delta
   * @param {THREE.Camera} [camera]
   */
  update(delta, camera = null, rawDelta = null) {
    if (this.mixer) {
      this.mixer.update(delta);
    }

    this.dialogue.update(rawDelta !== null ? rawDelta : delta);

    if (this.nameplateGroup) {
      this._nameplateBobTime += delta;
      this.nameplateGroup.position.y = this._nameplateBaseY + Math.sin(this._nameplateBobTime * 2.2) * 0.035;

      if (camera) {
        camera.getWorldPosition(this._camWorldPos);
        const dx = this._camWorldPos.x - this.position.x;
        const dz = this._camWorldPos.z - this.position.z;
        const worldYaw = Math.atan2(dx, dz);
        this.nameplateGroup.rotation.y = worldYaw - this.group.rotation.y;
      }
    }
  }

  /**
   * Cleanly disposes dog resources and removes from scene.
   */
  dispose() {
    if (this.mixer) {
      this.mixer.stopAllAction();
    }
    this._nameplateTextures.forEach((tex) => tex.dispose());
    this._nameplateTextures = [];
    if (this.collider && this.collider.parent) {
      this.collider.parent.remove(this.collider);
    }
    if (this.group && this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
