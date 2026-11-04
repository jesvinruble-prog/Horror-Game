/**
 * NUCLEAR OPACITY - MONSTER CONTROLLER (THE HUMAN DEER)
 * Loads /models/monster.glb (with embedded skeletal skinning & AnimationMixer)
 * plus procedural procedural head twitches, player tracking, stalking locomotion,
 * and cinematic jumpscare sequencer.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class MonsterController {
  constructor(scene, spawnPosition = new THREE.Vector3(0, 0, -10)) {
    this.scene = scene;
    this.spawnPosition = spawnPosition;

    // Monster container object
    this.monsterGroup = new THREE.Group();
    this.monsterGroup.name = 'HumanDeer';
    this.monsterGroup.position.copy(this.spawnPosition);
    this.scene.add(this.monsterGroup);

    // AnimationMixer for embedded GLB skeletal animations
    this.mixer = null;
    this.activeAction = null;

    // Bone rig references
    this.bones = {
      spine: null,
      neck: null,
      head: null,
      arm_l: null,
      arm_r: null,
      leg_l: null,
      leg_r: null,
      jaw: null,
    };

    // Rig animation states
    this.time = 0;
    this.isBoneRigFrozen = false;
    this.isJumpscaring = false;
    this.isDead = false;

    // Erratic neck twitch state
    this.nextTwitchTime = 2.0;
    this.twitchOffset = new THREE.Euler();
    this.twitchTarget = new THREE.Euler();

    // AI navigation & stalking
    this.stalkSpeed = 2.4;
    this.isStalking = true;
    this.detectedByFlashlight = false;

    // Load GLB or build fallback
    this._loadModel();
  }

  /**
   * Loads /models/monster.glb or /monster.glb.
   */
  _loadModel() {
    const loader = new GLTFLoader();
    const candidateUrls = ['/models/monster.glb', '/monster.glb'];

    const tryLoad = (idx) => {
      if (idx >= candidateUrls.length) {
        console.warn('Monster GLB unavailable, using procedural horror figure.');
        this._buildProceduralHumanDeer();
        return;
      }

      loader.load(
        candidateUrls[idx],
        (gltf) => {
          const model = gltf.scene;

          // Auto-scale to exactly 2.6m tall using Box3
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          box.getSize(size);
          const targetHeight = 2.6;
          const scale = size.y > 0 ? targetHeight / size.y : 1.0;
          model.scale.setScalar(scale);

          // Center base flush at y = 0
          const scaledBox = new THREE.Box3().setFromObject(model);
          model.position.y = -scaledBox.min.y;

          // Initialize embedded skeletal animation mixer if clips exist
          if (gltf.animations && gltf.animations.length > 0) {
            this.mixer = new THREE.AnimationMixer(model);
            const clip = gltf.animations[0];
            this.activeAction = this.mixer.clipAction(clip);
            this.activeAction.setLoop(THREE.LoopRepeat, Infinity);
            this.activeAction.play();
          }

          // Map bones from model hierarchy (supports C_Head_J_023, C_Neck_J_022, etc.)
          this._mapBonesFromHierarchy(model);

          // Add glowing piercing red/amber eye lights to head
          this._attachEyeGlow(model);

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              if (child.material) {
                if (Array.isArray(child.material)) {
                  child.material.forEach((m) => {
                    m.roughness = 0.85;
                    m.metalness = 0.2;
                  });
                } else {
                  child.material.roughness = 0.85;
                  child.material.metalness = 0.2;
                }
              }
            }
          });

          this.monsterGroup.add(model);
          console.log('Monster model loaded successfully.');
        },
        undefined,
        () => tryLoad(idx + 1)
      );
    };

    tryLoad(0);
  }

  /**
   * Searches loaded GLTF hierarchy for named bone nodes.
   */
  _mapBonesFromHierarchy(root) {
    root.traverse((node) => {
      const name = node.name.toLowerCase();
      if ((name.includes('head') || name.includes('c_head')) && !this.bones.head) {
        this.bones.head = node;
      } else if ((name.includes('neck') || name.includes('c_neck')) && !this.bones.neck) {
        this.bones.neck = node;
      } else if ((name.includes('spine') || name.includes('c_spine')) && !this.bones.spine) {
        this.bones.spine = node;
      } else if ((name.includes('jaw') || name.includes('mouth')) && !this.bones.jaw) {
        this.bones.jaw = node;
      } else if ((name.includes('leg_l') || name.includes('l_upper_leg') || name.includes('leftleg')) && !this.bones.leg_l) {
        this.bones.leg_l = node;
      } else if ((name.includes('leg_r') || name.includes('r_upper_leg') || name.includes('rightleg')) && !this.bones.leg_r) {
        this.bones.leg_r = node;
      }
    });

    if (!this.bones.head) this.bones.head = root;
    if (!this.bones.spine) this.bones.spine = root;
  }

  /**
   * Attaches piercing glowing eyes to the monster's skull.
   */
  _attachEyeGlow(root) {
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xff2200,
      emissive: 0xff1100,
      emissiveIntensity: 5.0,
      roughness: 0.1,
    });
    const eyeGeo = new THREE.SphereGeometry(0.04, 8, 8);

    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.12, 2.38, 0.26);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.12, 2.38, 0.26);

    const targetParent = this.bones.head || root;
    targetParent.add(leftEye, rightEye);

    // Subtle localized eerie red point light
    const eyeLight = new THREE.PointLight(0xff1100, 0.8, 4.5);
    eyeLight.position.set(0, 2.38, 0.35);
    targetParent.add(eyeLight);
  }

  /**
   * Procedural horror figure "The Human Deer" fallback.
   */
  _buildProceduralHumanDeer() {
    const fleshMat = new THREE.MeshStandardMaterial({
      color: 0x1f1917,
      roughness: 0.9,
      metalness: 0.15,
    });

    const boneMat = new THREE.MeshStandardMaterial({
      color: 0x6e6659,
      roughness: 0.75,
      metalness: 0.1,
    });

    const antlerMat = new THREE.MeshStandardMaterial({
      color: 0x241d18,
      roughness: 0.85,
      metalness: 0.1,
    });

    const eyeGlowMat = new THREE.MeshStandardMaterial({
      color: 0xff3300,
      emissive: 0xff2200,
      emissiveIntensity: 4.5,
      roughness: 0.2,
    });

    const pelvis = new THREE.Group();
    pelvis.position.y = 1.25;
    this.monsterGroup.add(pelvis);

    const spine = new THREE.Group();
    spine.position.y = 0.1;
    pelvis.add(spine);
    this.bones.spine = spine;

    const ribGeo = new THREE.CylinderGeometry(0.28, 0.22, 0.75, 10);
    const ribMesh = new THREE.Mesh(ribGeo, fleshMat);
    ribMesh.position.y = 0.38;
    ribMesh.castShadow = true;
    spine.add(ribMesh);

    for (let i = 0; i < 5; i++) {
      const vert = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.16), boneMat);
      vert.position.set(0, 0.15 + i * 0.12, -0.16);
      vert.castShadow = true;
      spine.add(vert);
    }

    const neck = new THREE.Group();
    neck.position.y = 0.8;
    spine.add(neck);
    this.bones.neck = neck;

    const head = new THREE.Group();
    head.position.set(0, 0.35, 0.05);
    neck.add(head);
    this.bones.head = head;

    const skullGeo = new THREE.ConeGeometry(0.2, 0.55, 8);
    const skullMesh = new THREE.Mesh(skullGeo, boneMat);
    skullMesh.rotation.x = -Math.PI / 2 + 0.35;
    skullMesh.position.set(0, 0.05, 0.18);
    skullMesh.castShadow = true;
    head.add(skullMesh);

    const eyeGeo = new THREE.SphereGeometry(0.038, 8, 8);
    const leftEye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    leftEye.position.set(-0.11, 0.08, 0.24);
    const rightEye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    rightEye.position.set(0.11, 0.08, 0.24);
    head.add(leftEye, rightEye);

    const jaw = new THREE.Group();
    jaw.position.set(0, -0.08, 0.1);
    const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.28), boneMat);
    jawMesh.position.z = 0.14;
    jaw.add(jawMesh);
    head.add(jaw);
    this.bones.jaw = jaw;

    const legL = this._createDigitigradeLeg(fleshMat, antlerMat, -0.2);
    pelvis.add(legL);
    this.bones.leg_l = legL;

    const legR = this._createDigitigradeLeg(fleshMat, antlerMat, 0.2);
    pelvis.add(legR);
    this.bones.leg_r = legR;
  }

  _createDigitigradeLeg(fleshMat, hoofMat, offsetX) {
    const hip = new THREE.Group();
    hip.position.x = offsetX;

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.55, 6), fleshMat);
    thigh.position.set(0, -0.25, -0.08);
    thigh.rotation.x = -0.35;
    thigh.castShadow = true;
    hip.add(thigh);

    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.55, 6), fleshMat);
    calf.position.set(0, -0.65, 0.08);
    calf.rotation.x = 0.45;
    calf.castShadow = true;
    hip.add(calf);

    const hoof = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.16), hoofMat);
    hoof.position.set(0, -1.05, 0.04);
    hoof.castShadow = true;
    hip.add(hoof);

    return hip;
  }

  /**
   * Freezes or unfreezes bone rig animation (for debug key [M]).
   */
  toggleFreeze() {
    this.isBoneRigFrozen = !this.isBoneRigFrozen;
    if (this.mixer) {
      this.mixer.timeScale = this.isBoneRigFrozen ? 0 : 1;
    }
    return this.isBoneRigFrozen;
  }

  getDistanceTo(vec3) {
    return this.monsterGroup.position.distanceTo(vec3);
  }

  /**
   * Main per-frame update loop.
   */
  update(delta, playerPos, isFlashlightShining = false) {
    if (this.isDead || this.isJumpscaring) return;

    this.time += delta;

    // 1. Advance Skeletal Animation Mixer
    if (this.mixer && !this.isBoneRigFrozen) {
      const animSpeed = isFlashlightShining ? 0.4 : 1.0;
      this.mixer.update(delta * animSpeed);
    }

    // 2. Procedural Bone Rig Breathing & Silent-Hill Neck Twitches
    if (!this.isBoneRigFrozen) {
      if (this.bones.spine && !this.mixer) {
        this.bones.spine.rotation.x = Math.sin(this.time * 2.2) * 0.08 + 0.05;
      }

      this.nextTwitchTime -= delta;
      if (this.nextTwitchTime <= 0) {
        this.nextTwitchTime = 1.6 + Math.random() * 0.8;
        this.twitchTarget.set(
          (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.9,
          (Math.random() - 0.5) * 0.5
        );
      }

      this.twitchOffset.x = THREE.MathUtils.lerp(this.twitchOffset.x, this.twitchTarget.x, 0.18);
      this.twitchOffset.y = THREE.MathUtils.lerp(this.twitchOffset.y, this.twitchTarget.y, 0.18);
      this.twitchOffset.z = THREE.MathUtils.lerp(this.twitchOffset.z, this.twitchTarget.z, 0.18);
      this.twitchTarget.set(0, 0, 0);

      // 3. Dynamic Player Tracking
      if (playerPos) {
        const dx = playerPos.x - this.monsterGroup.position.x;
        const dz = playerPos.z - this.monsterGroup.position.z;
        const targetAngle = Math.atan2(dx, dz);

        let angleDiff = targetAngle - this.monsterGroup.rotation.y;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        this.monsterGroup.rotation.y += angleDiff * 0.04;

        if (this.bones.head) {
          this.bones.head.rotation.x = this.twitchOffset.x;
          this.bones.head.rotation.y = this.twitchOffset.y;
          this.bones.head.rotation.z = this.twitchOffset.z;
        }
      }
    }

    // 4. Stalking Locomotion towards player
    if (this.isStalking && playerPos && !this.isBoneRigFrozen) {
      const dist = this.getDistanceTo(playerPos);

      if (dist > 1.8) {
        const effectiveSpeed = isFlashlightShining ? this.stalkSpeed * 0.35 : this.stalkSpeed;
        const moveDir = new THREE.Vector3()
          .subVectors(playerPos, this.monsterGroup.position)
          .normalize();
        moveDir.y = 0;

        this.monsterGroup.position.addScaledVector(moveDir, effectiveSpeed * delta);

        if (!this.mixer) {
          const legSwing = Math.sin(this.time * 4.5) * 0.45;
          if (this.bones.leg_l) this.bones.leg_l.rotation.x = legSwing;
          if (this.bones.leg_r) this.bones.leg_r.rotation.x = -legSwing;
        }
      }
    }
  }

  /**
   * Scripted Jumpscare Sequencer.
   */
  triggerJumpscare(camera, playerController, audioManager, onFinished) {
    if (this.isJumpscaring) return;
    this.isJumpscaring = true;

    playerController.freeze();

    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();

    const targetMonsterPos = new THREE.Vector3()
      .copy(camera.position)
      .addScaledVector(forward, 1.35);
    targetMonsterPos.y = playerController.position.y;
    this.monsterGroup.position.copy(targetMonsterPos);

    this.monsterGroup.lookAt(camera.position.x, this.monsterGroup.position.y, camera.position.z);

    const headWorldPos = new THREE.Vector3();
    if (this.bones.head) {
      this.bones.head.getWorldPosition(headWorldPos);
    } else {
      headWorldPos.copy(this.monsterGroup.position).add(new THREE.Vector3(0, 2.2, 0));
    }

    playerController.lookAt(headWorldPos, 1.0);
    audioManager.playJumpscareStinger();

    const overlay = document.getElementById('jumpscare-overlay');
    if (overlay) overlay.classList.add('active');

    const startTime = performance.now();
    const jumpscareDuration = 2500;

    const animateJumpscare = () => {
      const elapsed = performance.now() - startTime;

      if (elapsed < jumpscareDuration) {
        if (this.mixer) {
          this.mixer.update(0.04);
        }
        if (this.bones.jaw) {
          this.bones.jaw.rotation.x = (Math.random() * 0.8) + 0.2;
        }
        if (this.bones.head) {
          this.bones.head.rotation.z = (Math.random() - 0.5) * 0.6;
          this.bones.head.rotation.y = (Math.random() - 0.5) * 0.6;
        }

        this.monsterGroup.position.lerp(camera.position, 0.015);
        requestAnimationFrame(animateJumpscare);
      } else {
        if (overlay) overlay.classList.remove('active');

        const deathScreen = document.getElementById('death-screen');
        if (deathScreen) deathScreen.classList.add('active');

        playerController.unlock();
        this.isDead = true;
        this.isJumpscaring = false;

        if (typeof onFinished === 'function') {
          onFinished();
        }
      }
    };

    requestAnimationFrame(animateJumpscare);
  }

  resetToSpawn() {
    this.monsterGroup.position.copy(this.spawnPosition);
    this.isDead = false;
    this.isJumpscaring = false;
    this.isBoneRigFrozen = false;
    this.monsterGroup.rotation.set(0, 0, 0);
    if (this.mixer) {
      this.mixer.timeScale = 1;
    }
  }
}
