import { getStepProfile, renderStep, loadFootstepSamples, getSampleStepPlan, playSampleStep, makeRoomImpulse } from './Footsteps.js';
/**
 * NUCLEAR OPACITY - 100% Synthetic Web Audio Sound Engine
 * Zero external audio files. Pure procedural DSP synthesis.
 */

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.isUnlocked = false;

    // Background electrical blackout hum nodes
    this.blackoutOsc1 = null;
    this.blackoutOsc2 = null;
    this.blackoutSub = null;
    this.blackoutGain = null;
    this.isBlackoutActive = false;

    // Geiger counter tracking
    this.lastGeigerClickTime = 0;

    // Heartbeat tracking
    this.lastHeartbeatTime = 0;

    // Sector 03 Turbine Hall Procedural Sound Nodes
    this.turbineHumOsc1 = null;
    this.turbineHumOsc2 = null;
    this.turbineNoiseSrc = null;
    this.turbineGain = null;
    this.isTurbineAudioActive = false;

    // Room 02 Dark Auxiliary Pump House Procedural Ambience
    this.pumpHouseOsc1 = null;
    this.pumpHouseNoiseSrc = null;
    this.pumpHouseGain = null;
    this.isPumpHouseAudioActive = false;
  }

  /**
   * Initializes or unlocks the AudioContext upon user gesture.
   */
  unlock() {
    if (!this.ctx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        console.warn('Web Audio API not supported by this browser.');
        return;
      }
      this.ctx = new AudioContextClass();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch((err) => console.warn('Audio resume error:', err));
    }

    this.isUnlocked = true;
    this._initFootstepSamples();
  }

  /** Loads the recorded (CC0) footsteps once; until they are decoded the synthesised steps are used. */
  _initFootstepSamples() {
    if (this._stepBankPromise || !this.ctx) return;
    try {
      this._stepReverb = this.ctx.createConvolver();
      this._stepReverb.buffer = makeRoomImpulse(this.ctx);
      const rg = this.ctx.createGain(); rg.gain.value = 0.9;
      this._stepReverb.connect(rg); rg.connect(this.masterGain);
    } catch { this._stepReverb = null; }
    this._stepBankPromise = loadFootstepSamples(this.ctx)
      .then((bank) => { this._stepBank = bank; })
      .catch((e) => console.warn('Footstep samples failed to load, using synthesised steps', e));
  }

  /**
   * Helper to create a single-channel white noise buffer.
   * @param {number} seconds
   * @returns {AudioBuffer}
   */
  _createWhiteNoiseBuffer(seconds = 0.1) {
    if (!this.ctx) return null;
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * 1. Geiger Click synthesis.
   * Short, randomized burst of filtered noise.
   * @param {number} distance - Distance to radiation source in world units
   * @returns {boolean} Whether a click was played on this call
   */
  playGeigerClick(distance) {
    if (!this.ctx || !this.isUnlocked) return false;
    if (distance > 40) return false;

    const now = this.ctx.currentTime;
    
    // Frequency calculation: 35m -> ~1 click/sec; 4m or closer -> up to 35 clicks/sec (screaming buzz)
    const normDist = Math.max(0, Math.min(1, (distance - 4) / 32)); // 0 = close (4m), 1 = far (36m)
    // Exponential curve: close = 0.028s interval, far = 1.1s interval
    const baseInterval = 0.028 + Math.pow(normDist, 2.2) * 1.05;
    // Add 25% jitter for authentic radioactive decay Poisson distribution
    const jitter = (Math.random() - 0.5) * (baseInterval * 0.4);
    const interval = Math.max(0.022, baseInterval + jitter);

    if (now - this.lastGeigerClickTime < interval) {
      return false;
    }
    this.lastGeigerClickTime = now;

    // Short noise burst (5ms - 8ms)
    const burstDuration = 0.007;
    const noiseBuffer = this._createWhiteNoiseBuffer(burstDuration);
    if (!noiseBuffer) return false;

    const noiseSource = this.ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    // High-pass filter around 2800Hz - 4200Hz for sharp geiger 'tick'
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(3200 + Math.random() * 800, now);

    // Peak filter for sensor resonance
    const peakFilter = this.ctx.createBiquadFilter();
    peakFilter.type = 'peaking';
    peakFilter.frequency.setValueAtTime(4500, now);
    peakFilter.gain.setValueAtTime(6.0, now);

    // Click gain envelope with sharp exponential decay
    const gainNode = this.ctx.createGain();
    const clickVolume = 0.35 + (1 - normDist) * 0.45;
    gainNode.gain.setValueAtTime(clickVolume, now);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + burstDuration);

    noiseSource.connect(filter);
    filter.connect(peakFilter);
    peakFilter.connect(gainNode);
    gainNode.connect(this.masterGain);

    noiseSource.start(now);
    noiseSource.stop(now + burstDuration);
    return true;
  }

  /**
   * 2-new. Layered procedural footstep (see Footsteps.js): attack + body + surface (+ room) layers, speed-aware
   * (walk / run / crouch), randomised pitch & level, alternating stereo side.
   * @param {'concrete'|'metal'|'grass'|'gravel'} surface
   */
  playSurfaceStep(surface = 'concrete', isSprinting = false, isCrouched = false, interior = false) {
    if (!this.ctx || !this.isUnlocked) return;
    let style = this._stepStyle;
    if (!style) {
      try { style = new URLSearchParams(window.location.search).get('steps') || 'recorded'; } catch { style = 'boots'; }
      this._stepStyle = style;
    }
    this._foot = -(this._foot || 1);
    if (this._stepBank && style !== 'synth') {
      this._lastVariant = this._lastVariant || {};
      const plan = getSampleStepPlan(surface, { sprint: isSprinting, crouch: isCrouched, interior, last: this._lastVariant[surface] });
      this._lastVariant[surface] = plan.variant;
      if (playSampleStep(this.ctx, this.masterGain, this._stepReverb, this._stepBank, plan, this.ctx.currentTime + 0.001, this._foot)) return;
    }
    const profile = getStepProfile(surface, { sprint: isSprinting, crouch: isCrouched, interior, style });
    renderStep(this.ctx, this.masterGain, profile, this.ctx.currentTime + 0.001, this._foot);
  }

  /**
   * 2. Footstep audio generation.
   * Ground: low-frequency muffled thud.
   * Catwalk: sharp metallic ping/resonance.
   * @param {boolean} isSprinting
   * @param {boolean} isCatwalk
   */
  playFootstep(isSprinting = false, isCatwalk = false) {
    if (!this.ctx || !this.isUnlocked) return;

    const now = this.ctx.currentTime;
    const pitchMultiplier = isSprinting ? 1.2 : 1.0;
    const volumeMultiplier = isSprinting ? 1.4 : 0.8;

    if (isCatwalk) {
      // Metallic resonant step
      // Metal clang oscillator
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(380 * pitchMultiplier + Math.random() * 40, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.12);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.Q.setValueAtTime(8, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.25 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      // Concrete thud: low sine drop + gentle noise scuff
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95 * pitchMultiplier, now);
      osc.frequency.exponentialRampToValueAtTime(35, now + 0.09);

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(180, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.4 * volumeMultiplier, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      osc.connect(lowpass);
      lowpass.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + 0.1);

      // Scuff noise
      const noise = this._createWhiteNoiseBuffer(0.04);
      if (noise) {
        const nSrc = this.ctx.createBufferSource();
        nSrc.buffer = noise;
        const nFilter = this.ctx.createBiquadFilter();
        nFilter.type = 'bandpass';
        nFilter.frequency.setValueAtTime(600, now);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.12 * volumeMultiplier, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

        nSrc.connect(nFilter);
        nFilter.connect(nGain);
        nGain.connect(this.masterGain);
        nSrc.start(now);
        nSrc.stop(now + 0.04);
      }
    }
  }

  /**
   * 2b. Shallow water splash footstep synthesis for flooded Room 2 puddles & drainage trench.
   * Produces a wet impact thump, filtered spray burst, and staggered droplet pips.
   * @param {boolean} isSprinting
   * @param {boolean} isCrouched
   */
  playWaterSplash(isSprinting = false, isCrouched = false) {
    if (!this.ctx || !this.isUnlocked) return;

    const now = this.ctx.currentTime;
    const vol = isSprinting ? 1.45 : isCrouched ? 0.50 : 1.05;
    const sprayDur = isSprinting ? 0.34 : isCrouched ? 0.14 : 0.24;

    // 1. Wet boot-in-water hollow thump
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(isSprinting ? 135 : 108, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.12);

    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.36 * vol, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.14);

    // 2. Bandpass-swept white noise water spray
    const noiseBuf = this._createWhiteNoiseBuffer(sprayDur);
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(950 + Math.random() * 250, now);
      filter.frequency.exponentialRampToValueAtTime(2400, now + sprayDur * 0.4);
      filter.frequency.exponentialRampToValueAtTime(680, now + sprayDur);
      filter.Q.setValueAtTime(1.4, now);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.01, now);
      nGain.gain.linearRampToValueAtTime(0.42 * vol, now + 0.02);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + sprayDur);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now);
      src.stop(now + sprayDur + 0.01);
    }

    // 3. Staggered secondary water droplet pips
    const dropCount = isCrouched ? 1 : isSprinting ? 3 : 2;
    for (let i = 0; i < dropCount; i++) {
      const startAt = now + 0.045 + i * 0.048 + Math.random() * 0.02;
      const pip = this.ctx.createOscillator();
      pip.type = 'sine';
      const baseFreq = 820 + Math.random() * 680;
      pip.frequency.setValueAtTime(baseFreq, startAt);
      pip.frequency.exponentialRampToValueAtTime(baseFreq * 1.65, startAt + 0.045);

      const pGain = this.ctx.createGain();
      pGain.gain.setValueAtTime(0.001, startAt);
      pGain.gain.linearRampToValueAtTime(0.14 * vol, startAt + 0.01);
      pGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.055);

      pip.connect(pGain);
      pGain.connect(this.masterGain);
      pip.start(startAt);
      pip.stop(startAt + 0.06);
    }
  }

  /**
   * 2c. Coarse gravel crunch footstep synthesis for exterior substation & path zones.
   * Produces layered high-bandpass pebble scatter bursts.
   * @param {boolean} isSprinting
   * @param {boolean} isCrouched
   */
  playGravelFootstep(isSprinting = false, isCrouched = false) {
    if (!this.ctx || !this.isUnlocked) return;

    const now = this.ctx.currentTime;
    const vol = isSprinting ? 1.25 : isCrouched ? 0.35 : 0.85;
    const dur = isSprinting ? 0.16 : 0.12;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isSprinting ? 120 : 90, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.08);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.24 * vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);

    const noiseBuf = this._createWhiteNoiseBuffer(dur);
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2100 + Math.random() * 650, now);
      bp.Q.setValueAtTime(1.1, now);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.01, now);
      nGain.gain.linearRampToValueAtTime(0.30 * vol, now + 0.012);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now);
      src.stop(now + dur + 0.01);
    }
  }

  /**
   * 2d. High-voltage arc stun panel discharge sound.
   */
  playStunShock() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    const snapBuf = this._createWhiteNoiseBuffer(0.22);
    if (snapBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = snapBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800, now);
      hp.Q.setValueAtTime(2.0, now);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      src.connect(hp);
      hp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.23);
    }

    const buzz = this.ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(120, now);
    buzz.frequency.exponentialRampToValueAtTime(55, now + 0.35);

    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    buzz.connect(bGain);
    bGain.connect(this.masterGain);
    buzz.start(now);
    buzz.stop(now + 0.36);
  }

  /**
   * 2e. Metallic valve wheel ratchet click / lock sound.
   */
  playValveTurn() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540 + Math.random() * 90, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.07);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * 3. Jumpscare Stinger.
   * Terrifying, dissonant cluster + guttural screaming screech + sudden surge.
   */
  playJumpscareStinger() {
    if (!this.ctx || !this.isUnlocked) return;

    const now = this.ctx.currentTime;
    const duration = 2.4;

    // Dissonant detuned sawtooth cluster
    const clusterFreqs = [120, 154, 182, 228, 480, 520, 710];
    clusterFreqs.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      // Pitch bend down terrifyingly
      osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + duration);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + duration);
    });

    // Harsh white noise screech burst
    const noiseBuffer = this._createWhiteNoiseBuffer(duration * 0.8);
    if (noiseBuffer) {
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = noiseBuffer;

      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.setValueAtTime(1800, now);
      screechFilter.Q.setValueAtTime(4.5, now);
      screechFilter.frequency.exponentialRampToValueAtTime(800, now + duration * 0.7);

      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(0.85, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.8);

      noiseSrc.connect(screechFilter);
      screechFilter.connect(noiseGain);
      noiseGain.connect(this.masterGain);

      noiseSrc.start(now);
      noiseSrc.stop(now + duration * 0.8);
    }

    // Heavy low impact boom
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(85, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + 1.2);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.9, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 1.2);
  }

  /**
   * 4. Blackout Transformer Drone.
   * Deep 50Hz/60Hz electrical transformer drone with resonant harmonics.
   * @param {boolean} active
   */
  toggleBlackoutHum(active) {
    if (!this.ctx || !this.isUnlocked) return;

    const now = this.ctx.currentTime;

    if (active && !this.isBlackoutActive) {
      this.isBlackoutActive = true;

      this.blackoutGain = this.ctx.createGain();
      this.blackoutGain.gain.setValueAtTime(0.001, now);
      this.blackoutGain.gain.exponentialRampToValueAtTime(0.28, now + 1.5);
      this.blackoutGain.connect(this.masterGain);

      // Primary 60Hz industrial mains hum
      this.blackoutOsc1 = this.ctx.createOscillator();
      this.blackoutOsc1.type = 'sawtooth';
      this.blackoutOsc1.frequency.setValueAtTime(60, now);

      // 120Hz secondary harmonic
      this.blackoutOsc2 = this.ctx.createOscillator();
      this.blackoutOsc2.type = 'sine';
      this.blackoutOsc2.frequency.setValueAtTime(120, now);

      // 30Hz sub rumble
      this.blackoutSub = this.ctx.createOscillator();
      this.blackoutSub.type = 'sine';
      this.blackoutSub.frequency.setValueAtTime(30, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(280, now);

      this.blackoutOsc1.connect(filter);
      this.blackoutOsc2.connect(filter);
      this.blackoutSub.connect(filter);
      filter.connect(this.blackoutGain);

      this.blackoutOsc1.start(now);
      this.blackoutOsc2.start(now);
      this.blackoutSub.start(now);
    } else if (!active && this.isBlackoutActive) {
      this.isBlackoutActive = false;
      if (this.blackoutGain) {
        this.blackoutGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
        setTimeout(() => {
          try {
            this.blackoutOsc1?.stop();
            this.blackoutOsc2?.stop();
            this.blackoutSub?.stop();
            this.blackoutOsc1?.disconnect();
            this.blackoutOsc2?.disconnect();
            this.blackoutSub?.disconnect();
            this.blackoutGain?.disconnect();
          } catch {
            // Already cleaned up
          }
        }, 850);
      }
    }
  }

  /**
   * Flashlight switch click sound.
   * @param {boolean} on
   */
  playFlashlightClick(on = true) {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 1600 : 1200, now);
    osc.frequency.exponentialRampToValueAtTime(400, now + 0.025);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.025);
  }

  /**
   * Heavy industrial airlock / door transition sound.
   * Plays hydraulic depressurization whoosh and heavy steel latch impact.
   */
  playDoorTransition() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    // 1. Hydraulic depressurization hiss
    const noiseBuffer = this._createWhiteNoiseBuffer(0.35);
    if (noiseBuffer) {
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(300, now + 0.35);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      noiseSrc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      noiseSrc.start(now);
      noiseSrc.stop(now + 0.35);
    }

    // 2. Heavy steel latch clunk
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(35, now + 0.18);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.35, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.18);
  }

  /**
   * Playful canine bark / woof sound synthesis.
   */
  playDogBark() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    // Pitch envelope: quick rise from 220Hz to 440Hz then down to 160Hz
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.22);

    // Formant vocal tract filter for dog "woof/ruff"
    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(680, now);
    formant.Q.setValueAtTime(2.5, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(formant);
    formant.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.25);

    // Secondary subtle lower bark undertone for body
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(140, now);
    subOsc.frequency.exponentialRampToValueAtTime(90, now + 0.2);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.18, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);

    subOsc.start(now);
    subOsc.stop(now + 0.22);
  }

  /**
   * Sector 03 Turbine Hall - Procedural 1200 MW Turbogenerator Ambience
   * Deep 50Hz/100Hz electromagnetic rotor hum with high-pressure steam flow hiss.
   * @param {boolean} active
   */
  setTurbineAmbience(active) {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    if (active) {
      if (this.isTurbineAudioActive) return;
      this.isTurbineAudioActive = true;

      this.turbineGain = this.ctx.createGain();
      this.turbineGain.gain.setValueAtTime(0.001, now);
      this.turbineGain.gain.exponentialRampToValueAtTime(0.35, now + 0.5);
      this.turbineGain.connect(this.masterGain);

      // 1. Fundamental 50Hz generator electromagnetic hum
      this.turbineHumOsc1 = this.ctx.createOscillator();
      this.turbineHumOsc1.type = 'sawtooth';
      this.turbineHumOsc1.frequency.setValueAtTime(50.0, now);

      // Lowpass filter to muffle the harsh harmonics into deep mechanical power
      const filter1 = this.ctx.createBiquadFilter();
      filter1.type = 'lowpass';
      filter1.frequency.setValueAtTime(160, now);

      this.turbineHumOsc1.connect(filter1);
      filter1.connect(this.turbineGain);
      this.turbineHumOsc1.start(now);

      // 2. 100Hz secondary electromagnetic harmonic
      this.turbineHumOsc2 = this.ctx.createOscillator();
      this.turbineHumOsc2.type = 'sine';
      this.turbineHumOsc2.frequency.setValueAtTime(100.0, now);

      const gain2 = this.ctx.createGain();
      gain2.gain.setValueAtTime(0.20, now);
      this.turbineHumOsc2.connect(gain2);
      gain2.connect(this.turbineGain);
      this.turbineHumOsc2.start(now);

      // 3. Continuous high-pressure superheated steam flow hiss
      const noiseBuffer = this._createWhiteNoiseBuffer(2.0);
      if (noiseBuffer) {
        this.turbineNoiseSrc = this.ctx.createBufferSource();
        this.turbineNoiseSrc.buffer = noiseBuffer;
        this.turbineNoiseSrc.loop = true;

        const steamFilter = this.ctx.createBiquadFilter();
        steamFilter.type = 'bandpass';
        steamFilter.frequency.setValueAtTime(950, now);
        steamFilter.Q.setValueAtTime(1.5, now);

        const steamGain = this.ctx.createGain();
        steamGain.gain.setValueAtTime(0.12, now);

        this.turbineNoiseSrc.connect(steamFilter);
        steamFilter.connect(steamGain);
        steamGain.connect(this.turbineGain);
        this.turbineNoiseSrc.start(now);
      }
    } else {
      if (!this.isTurbineAudioActive) return;
      this.isTurbineAudioActive = false;

      if (this.turbineGain) {
        this.turbineGain.gain.setValueAtTime(this.turbineGain.gain.value, now);
        this.turbineGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        setTimeout(() => {
          try {
            if (this.turbineHumOsc1) { this.turbineHumOsc1.stop(); this.turbineHumOsc1.disconnect(); }
            if (this.turbineHumOsc2) { this.turbineHumOsc2.stop(); this.turbineHumOsc2.disconnect(); }
            if (this.turbineNoiseSrc) { this.turbineNoiseSrc.stop(); this.turbineNoiseSrc.disconnect(); }
            if (this.turbineGain) { this.turbineGain.disconnect(); }
          } catch {}
          this.turbineHumOsc1 = null;
          this.turbineHumOsc2 = null;
          this.turbineNoiseSrc = null;
          this.turbineGain = null;
        }, 450);
      }
    }
  }

  /**
   * Heavy industrial wall breaker lever clunk + relay drop sound.
   */
  playBreakerPull() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    // 1. Heavy metallic mechanical latch thud
    const thudOsc = this.ctx.createOscillator();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(145, now);
    thudOsc.frequency.exponentialRampToValueAtTime(38, now + 0.22);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.55, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.25);

    // 2. Crisp steel snap / electrical arc click
    const noiseBuf = this._createWhiteNoiseBuffer(0.08);
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.Q.setValueAtTime(2.5, now);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.085);
    }

    // 3. Secondary relay confirmation chime
    const chime = this.ctx.createOscillator();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(520, now + 0.08);
    chime.frequency.exponentialRampToValueAtTime(360, now + 0.34);

    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.001, now);
    cGain.gain.setValueAtTime(0.16, now + 0.08);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    chime.connect(cGain);
    cGain.connect(this.masterGain);
    chime.start(now + 0.08);
    chime.stop(now + 0.37);
  }

  /**
   * Room 02 Auxiliary Pump House - Damp subterranean sump hum & stagnant trickle hiss.
   * @param {boolean} active
   */
  setPumpHouseAmbience(active) {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;

    if (active) {
      if (this.isPumpHouseAudioActive) return;
      this.isPumpHouseAudioActive = true;

      this.pumpHouseGain = this.ctx.createGain();
      this.pumpHouseGain.gain.setValueAtTime(0.001, now);
      this.pumpHouseGain.gain.exponentialRampToValueAtTime(0.22, now + 0.6);
      this.pumpHouseGain.connect(this.masterGain);

      // Low sump chamber resonance (44Hz)
      this.pumpHouseOsc1 = this.ctx.createOscillator();
      this.pumpHouseOsc1.type = 'triangle';
      this.pumpHouseOsc1.frequency.setValueAtTime(44.0, now);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(115, now);

      this.pumpHouseOsc1.connect(lp);
      lp.connect(this.pumpHouseGain);
      this.pumpHouseOsc1.start(now);

      // Subtle damp pipe condensation / water seepage hiss
      const noiseBuf = this._createWhiteNoiseBuffer(2.0);
      if (noiseBuf) {
        this.pumpHouseNoiseSrc = this.ctx.createBufferSource();
        this.pumpHouseNoiseSrc.buffer = noiseBuf;
        this.pumpHouseNoiseSrc.loop = true;

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(520, now);
        bp.Q.setValueAtTime(2.2, now);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.09, now);

        this.pumpHouseNoiseSrc.connect(bp);
        bp.connect(nGain);
        nGain.connect(this.pumpHouseGain);
        this.pumpHouseNoiseSrc.start(now);
      }
    } else {
      if (!this.isPumpHouseAudioActive) return;
      this.isPumpHouseAudioActive = false;

      if (this.pumpHouseGain) {
        this.pumpHouseGain.gain.setValueAtTime(this.pumpHouseGain.gain.value, now);
        this.pumpHouseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        setTimeout(() => {
          try {
            if (this.pumpHouseOsc1) { this.pumpHouseOsc1.stop(); this.pumpHouseOsc1.disconnect(); }
            if (this.pumpHouseNoiseSrc) { this.pumpHouseNoiseSrc.stop(); this.pumpHouseNoiseSrc.disconnect(); }
            if (this.pumpHouseGain) { this.pumpHouseGain.disconnect(); }
          } catch {}
          this.pumpHouseOsc1 = null;
          this.pumpHouseNoiseSrc = null;
          this.pumpHouseGain = null;
        }, 450);
      }
    }
  }

  // ------------------------------------------------------------------ MONSTER SOUNDS
  /** Distance attenuation helper: 1 at <=1.5m, ~0 at far. */
  _monsterVol(distance, maxDist = 60) {
    if (distance === undefined || distance === null) return 1;
    return Math.max(0, 1 - Math.max(0, distance - 1.5) / maxDist) ** 2;
  }

  /** Heavy steel clang (cage door latch / bars slammed). */
  playCageClang(volume = 1) {
    if (!this.ctx || !this.isUnlocked || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const freqs = [172, 311, 527, 861, 1430];
    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(f * (1 + Math.random() * 0.02), now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22 * volume / (1 + i * 0.7), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.9 + 0.2 * (4 - i) * 0.3);
      osc.connect(g); g.connect(this.masterGain);
      osc.start(now); osc.stop(now + 1.4);
    });
    const nb = this._createWhiteNoiseBuffer(0.12);
    if (nb) {
      const src = this.ctx.createBufferSource(); src.buffer = nb;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.7 * volume, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(hp); hp.connect(g); g.connect(this.masterGain); src.start(now);
    }
    const sub = this.ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(70, now); sub.frequency.exponentialRampToValueAtTime(30, now + 0.35);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.6 * volume, now); sg.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    sub.connect(sg); sg.connect(this.masterGain); sub.start(now); sub.stop(now + 0.4);
  }

  /** Short rattling of bars (several fast metallic ticks). */
  playCageRattle(volume = 1) {
    if (!this.ctx || !this.isUnlocked || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const hits = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < hits; i++) {
      const t = now + i * (0.045 + Math.random() * 0.05);
      const osc = this.ctx.createOscillator(); osc.type = 'square';
      osc.frequency.setValueAtTime(380 + Math.random() * 900, t);
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500 + Math.random() * 1800; bp.Q.value = 6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12 * volume, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.07);
      osc.connect(bp); bp.connect(g); g.connect(this.masterGain); osc.start(t); osc.stop(t + 0.08);
    }
  }

  /** Low guttural growl. intensity 0..1 raises volume and roughness. */
  playMonsterGrowl(volume = 1, intensity = 0.5) {
    if (!this.ctx || !this.isUnlocked || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const dur = 1.1 + intensity * 0.9;
    const osc = this.ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(58 + intensity * 20, now);
    osc.frequency.linearRampToValueAtTime(46, now + dur);
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 22 + intensity * 14;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 18 + intensity * 30;
    lfo.connect(lfoG); lfoG.connect(osc.frequency);
    const form = this.ctx.createBiquadFilter(); form.type = 'bandpass';
    form.frequency.setValueAtTime(260, now); form.frequency.linearRampToValueAtTime(140, now + dur); form.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.5 * volume, now + 0.25);
    g.gain.linearRampToValueAtTime(0.35 * volume, now + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(form); form.connect(g); g.connect(this.masterGain);
    osc.start(now); lfo.start(now); osc.stop(now + dur + 0.05); lfo.stop(now + dur + 0.05);
    const nb = this._createWhiteNoiseBuffer(dur);
    if (nb) {
      const src = this.ctx.createBufferSource(); src.buffer = nb;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const ng = this.ctx.createGain(); ng.gain.setValueAtTime(0.0, now);
      ng.gain.linearRampToValueAtTime(0.28 * volume * (0.4 + intensity), now + 0.3); ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp); lp.connect(ng); ng.connect(this.masterGain); src.start(now);
    }
  }

  /** Aggro roar: rising shriek over a growl, used when the monster starts hunting. */
  playMonsterRoar(volume = 1) {
    if (!this.ctx || !this.isUnlocked || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const dur = 1.9;
    [[180, 2.0], [233, 1.7], [361, 1.4]].forEach(([f, bend], i) => {
      const osc = this.ctx.createOscillator(); osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.6, now);
      osc.frequency.exponentialRampToValueAtTime(f * bend, now + 0.35);
      osc.frequency.exponentialRampToValueAtTime(f * 0.5, now + dur);
      const f1 = this.ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 900 + i * 500; f1.Q.value = 2.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.26 * volume, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(f1); f1.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + dur);
    });
    this.playMonsterGrowl(volume, 1.0);
  }

  /** One heavy footfall. weight 0..1 (walk ~0.5, run ~1). */
  playMonsterStep(volume = 1, weight = 0.6) {
    if (!this.ctx || !this.isUnlocked || volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(95 + Math.random() * 20, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75 * volume * weight, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.22);
    const nb = this._createWhiteNoiseBuffer(0.09);
    if (nb) {
      const src = this.ctx.createBufferSource(); src.buffer = nb;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.35 * volume * weight, now); ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(lp); lp.connect(ng); ng.connect(this.masterGain); src.start(now);
    }
  }

  /** Lub-dub heartbeat. strength 0..1. */
  playHeartbeat(strength = 0.5) {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;
    [0, 0.17].forEach((off, i) => {
      const osc = this.ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(i ? 52 : 62, now + off);
      osc.frequency.exponentialRampToValueAtTime(28, now + off + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + off); g.gain.linearRampToValueAtTime((i ? 0.5 : 0.7) * strength, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, now + off + 0.18);
      osc.connect(g); g.connect(this.masterGain); osc.start(now + off); osc.stop(now + off + 0.2);
    });
  }

  /** Old wooden cupboard door: filtered noise sweep + low creak tone. */
  playCupboardCreak() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;
    const nb = this._createWhiteNoiseBuffer?.(0.5);
    if (nb) {
      const src = this.ctx.createBufferSource(); src.buffer = nb;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
      bp.frequency.setValueAtTime(380, now); bp.frequency.exponentialRampToValueAtTime(900, now + 0.45);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.16, now + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
      src.connect(bp); bp.connect(g); g.connect(this.masterGain || this.ctx.destination); src.start(now); src.stop(now + 0.5);
    }
    const osc = this.ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now); osc.frequency.linearRampToValueAtTime(150, now + 0.4);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0.0001, now); og.gain.exponentialRampToValueAtTime(0.05, now + 0.1); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(og); og.connect(this.masterGain || this.ctx.destination); osc.start(now); osc.stop(now + 0.5);
  }

  /** Soft wooden thud when a cupboard door settles shut. */
  playCupboardThud() {
    if (!this.ctx || !this.isUnlocked) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now); osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.28, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g); g.connect(this.masterGain || this.ctx.destination); osc.start(now); osc.stop(now + 0.25);
  }
}
