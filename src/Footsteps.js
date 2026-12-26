/**
 * Procedural footsteps.
 *
 * Design notes (from game-audio practice — e.g. Krotos "How to record and mix usable footsteps sound effects":
 * three layers per step = ATTACK (heel/toe impact), BODY (weight) and SPACE (room); the surface decides most of the
 * character; boots are heavy with strong low end; several randomised variations + pitch variation avoid repetition;
 * running must sound different from walking, driven by movement speed; high-pass the lows and keep reverb matched to
 * the room):
 *
 *   attack : short band-limited noise click whose band/length depends on the surface
 *   body   : low sine/triangle thump (boots) — weight
 *   surface: concrete scuff | metal modal ring | grass swish + dry crackle | gravel grains
 *   space  : faint low-passed tail indoors only
 *
 * Every step randomises pitch (+-7 %), level (+-12 %) and grain/crackle timing, and alternates the stereo side.
 * `getStepProfile` is pure (testable); `renderStep` only needs an AudioContext-like object, so it also runs in an
 * OfflineAudioContext (used to render the demo WAVs).
 */

export const STEP_STYLES = {
  // heavy work boots: strong low end, deliberate — the default, fits the slow/tense pacing of the game
  boots: { bodyGain: 0.46, bodyHz: 78, attackGain: 0.20, scuffGain: 0.10, tail: 1.0, bright: 1.0 },
  // lighter trainers: less thump, a bit more scuff/high end
  soft: { bodyGain: 0.30, bodyHz: 96, attackGain: 0.16, scuffGain: 0.14, tail: 0.7, bright: 1.12 },
  // exaggerated dread: very heavy body and longer low tail
  dread: { bodyGain: 0.58, bodyHz: 64, attackGain: 0.17, scuffGain: 0.07, tail: 1.5, bright: 0.85 },
};

export const SURFACES = ['concrete', 'metal', 'grass', 'gravel'];

/**
 * @param {'concrete'|'metal'|'grass'|'gravel'} surface
 * @param {{sprint?:boolean, crouch?:boolean, interior?:boolean, style?:string, rand?:()=>number}} o
 */
export function getStepProfile(surface, o = {}) {
  const rand = o.rand || Math.random;
  const st = STEP_STYLES[o.style] || STEP_STYLES.boots;
  const sprint = !!o.sprint, crouch = !!o.crouch;
  const speed = sprint ? 1 : crouch ? 0.35 : 0.62;
  const level = (crouch ? 0.38 : sprint ? 1.0 : 0.72) * (1 + (rand() - 0.5) * 0.24);
  const pitch = 1 + (rand() - 0.5) * 0.14 + (sprint ? 0.08 : 0);
  const p = {
    surface, sprint, crouch, speed, level, pitch,
    body: { hz: st.bodyHz * pitch * (sprint ? 1.12 : 1), gain: st.bodyGain * level, dur: sprint ? 0.07 : 0.095 },
    attack: { hz: 1800 * st.bright, q: 0.9, gain: st.attackGain * level, dur: 0.008 },
    scuff: { hz: 3200 * st.bright, gain: st.scuffGain * level, dur: sprint ? 0.05 : 0.07 },
    toe: sprint ? { delay: 0.04 + rand() * 0.01, gain: 0.5 } : null,      // run = heel then toe slap
    space: o.interior ? 0.06 * st.tail * level : 0,
    lowpass: crouch ? 2200 : 16000,
    pan: 0,
  };
  switch (surface) {
    case 'metal':
      p.body.gain *= 0.65; p.attack.hz = 2600; p.attack.gain *= 1.2;
      p.metal = { partials: [212, 547, 893, 1337, 1810].map((f) => f * pitch * (1 + (rand() - 0.5) * 0.02)), gain: 0.085 * level, decay: 0.28 + 0.1 * speed };
      p.scuff.gain *= 0.4; p.space *= 1.5;
      break;
    case 'grass':
      p.body.gain *= 0.5; p.body.hz *= 0.8; p.attack.gain *= 0.18; p.attack.hz = 900; p.scuff.gain *= 0.2;
      p.swish = { from: 1100 * pitch, to: 3400 * pitch, gain: 0.17 * level * (0.7 + 0.6 * speed), attack: 0.03, dur: sprint ? 0.17 : 0.24 };
      p.crackle = { count: Math.round((sprint ? 9 : 5) + rand() * 4), gain: 0.11 * level, span: sprint ? 0.14 : 0.2 };
      break;
    case 'gravel':
      p.body.gain *= 0.7; p.attack.gain *= 0.4;
      p.grains = { count: Math.round((sprint ? 22 : 15) + rand() * 6), gain: 0.15 * level, span: sprint ? 0.15 : 0.12, lo: 1500, hi: 5200 };
      break;
    case 'concrete':
    default:
      p.surface = 'concrete';
      break;
  }
  return p;
}

const _noiseCache = new WeakMap();
function noiseBuffer(ctx) {
  let b = _noiseCache.get(ctx);
  if (!b) {
    const len = Math.floor(ctx.sampleRate * 1.0);
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    _noiseCache.set(ctx, b);
  }
  return b;
}

/** Schedules one noise burst through a filter and an envelope. */
function burst(ctx, dest, t, { type = 'bandpass', hz = 2000, q = 1, gain = 0.1, attack = 0.002, dur = 0.05, hzEnd = null }) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(hz, t); f.Q.value = q;
  if (hzEnd) f.frequency.exponentialRampToValueAtTime(hzEnd, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + Math.max(0.0005, attack));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.02);
}

function thump(ctx, dest, t, hz, gain, dur) {
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(hz * 1.6, t); o.frequency.exponentialRampToValueAtTime(Math.max(28, hz * 0.55), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
}

function ring(ctx, dest, t, hz, gain, decay) {
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(hz, t);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + decay + 0.02);
}

/** Plays (schedules) one footstep. `foot` alternates -1 / +1 for a slight stereo swing. Returns the profile used. */
export function renderStep(ctx, destination, profile, t = ctx.currentTime, foot = 1) {
  const p = profile;
  // per-step bus: high-pass (no sub rumble), optional crouch low-pass, pan
  const bus = ctx.createGain(); bus.gain.value = 1;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 42;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = p.lowpass;
  bus.connect(hp); hp.connect(lp);
  let tail = lp;
  if (ctx.createStereoPanner) { const pan = ctx.createStereoPanner(); pan.pan.value = foot * 0.12; lp.connect(pan); tail = pan; }
  tail.connect(destination);
  const strike = (at, k) => {                                    // one foot contact (k = relative strength)
    thump(ctx, bus, at, p.body.hz, p.body.gain * k, p.body.dur);
    burst(ctx, bus, at, { hz: p.attack.hz, q: p.attack.q, gain: p.attack.gain * k, dur: p.attack.dur, attack: 0.0008 });
    if (p.scuff.gain > 0.002) burst(ctx, bus, at + 0.012, { type: 'highpass', hz: p.scuff.hz, gain: p.scuff.gain * k, dur: p.scuff.dur, attack: 0.006 });
  };
  strike(t, 1);
  if (p.toe) strike(t + p.toe.delay, p.toe.gain);
  if (p.metal) for (const [i, f] of p.metal.partials.entries()) ring(ctx, bus, t, f, p.metal.gain / (1 + i * 0.55), p.metal.decay / (1 + i * 0.25));
  if (p.swish) burst(ctx, bus, t + 0.005, { type: 'bandpass', hz: p.swish.from, hzEnd: p.swish.to, q: 0.8, gain: p.swish.gain, attack: p.swish.attack, dur: p.swish.dur });
  if (p.crackle) for (let i = 0; i < p.crackle.count; i++) burst(ctx, bus, t + 0.01 + Math.random() * p.crackle.span, { type: 'highpass', hz: 2600 + Math.random() * 2200, gain: p.crackle.gain * (0.4 + Math.random() * 0.8), attack: 0.0004, dur: 0.004 + Math.random() * 0.006 });
  if (p.grains) for (let i = 0; i < p.grains.count; i++) burst(ctx, bus, t + 0.004 + Math.random() * p.grains.span, { type: 'bandpass', hz: p.grains.lo + Math.random() * (p.grains.hi - p.grains.lo), q: 1.4, gain: p.grains.gain * (0.3 + Math.random() * 0.9), attack: 0.0005, dur: 0.008 + Math.random() * 0.012 });
  if (p.space > 0.002) burst(ctx, bus, t + 0.02, { type: 'lowpass', hz: 900, gain: p.space, attack: 0.02, dur: 0.32 });
  return p;
}

/** Surface name from material / mesh name text (used by the player controller on the downward-ray hit). */
export function surfaceFromName(text) {
  const n = String(text || '').toLowerCase();
  if (/grass|herbe|pelouse|lawn/.test(n)) return 'grass';
  if (/gravel|sand|sable|gravier/.test(n)) return 'gravel';
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Recorded footsteps (CC0): Kenney "Impact Sounds" 1.0 — see public/audio/footsteps/LICENSE-Kenney-ImpactSounds-CC0.txt
// ---------------------------------------------------------------------------------------------------------------
const seq = (prefix) => [0, 1, 2, 3, 4].map((i) => `${prefix}_00${i}`);
export const SAMPLE_FILES = {
  concrete: seq('footstep_concrete'),
  grass: seq('footstep_grass'),
  gravel: seq('footstep_snow'),        // the pack has no gravel: the crunchy snow steps, pitched down, stand in for it
  metal: seq('impactMetal_heavy'),     // catwalk
  weight: seq('impactSoft_heavy'),     // low "body" thud layered under every step so it feels heavy
};

/** Loads and decodes every sample once. Resolves to { surface: [{ buffer, norm }] }. Failed files are skipped. */
export async function loadFootstepSamples(ctx, base = '/audio/footsteps/') {
  const bank = {};
  await Promise.all(Object.entries(SAMPLE_FILES).map(async ([surface, names]) => {
    const list = await Promise.all(names.map(async (n) => {
      try {
        const res = await fetch(`${base}${n}.ogg`);
        if (!res.ok) return null;
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        let peak = 0.0001;
        for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; } }
        return { buffer, norm: 0.8 / peak };
      } catch { return null; }
    }));
    bank[surface] = list.filter(Boolean);
  }));
  return bank;
}

/** Pure: decides which recording / rate / gains / filter to use for one step. `last` = previous variant index (avoid repeats). */
export function getSampleStepPlan(surface, o = {}) {
  const rand = o.rand || Math.random;
  const sprint = !!o.sprint, crouch = !!o.crouch, interior = !!o.interior;
  const S = {
    concrete: { rate: [0.9, 0.99], runRate: [1.04, 1.12], gain: 0.8, weight: 0.38, lp: 6500 },
    grass:    { rate: [0.93, 1.02], runRate: [1.06, 1.14], gain: 0.95, weight: 0.2, lp: 7500 },
    gravel:   { rate: [0.76, 0.84], runRate: [0.88, 0.96], gain: 0.75, weight: 0.3, lp: 6000 },
    metal:    { rate: [0.84, 0.94], runRate: [0.98, 1.08], gain: 0.7, weight: 0.25, lp: 8000 },
  }[surface] || null;
  const s = S || { rate: [0.9, 1], runRate: [1.04, 1.12], gain: 0.8, weight: 0.3, lp: 6500 };
  const r = sprint ? s.runRate : s.rate;
  const level = (crouch ? 0.4 : sprint ? 1.0 : 0.75) * (1 + (rand() - 0.5) * 0.2);
  let variant = Math.floor(rand() * 5);
  if (variant === o.last) variant = (variant + 1 + Math.floor(rand() * 4)) % 5;
  return {
    surface: S ? surface : 'concrete', variant,
    rate: r[0] + rand() * (r[1] - r[0]),
    gain: s.gain * level,
    weightGain: s.weight * level * (sprint ? 1.3 : 1),
    weightVariant: Math.floor(rand() * 5),
    lowpass: crouch ? 2600 : s.lp,
    wet: interior ? (surface === 'metal' ? 0.34 : 0.24) : 0.06,
    pan: 0,
  };
}

/** Decaying-noise impulse response for a cheap, dark room reverb. */
export function makeRoomImpulse(ctx, seconds = 1.1, decay = 3.2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let lp = 0;
    for (let i = 0; i < len; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.35; d[i] = lp * Math.pow(1 - i / len, decay); }   // low-passed noise = dark tail
  }
  return ir;
}

/** Plays one recorded step. Returns false (so the caller can fall back to the synth) when the bank has no such sample. */
export function playSampleStep(ctx, dest, reverbIn, bank, plan, t = ctx.currentTime, foot = 1) {
  const list = bank && bank[plan.surface];
  if (!list || !list.length) return false;
  const s = list[plan.variant % list.length];
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = plan.lowpass; lp.Q.value = 0.5;
  const g = ctx.createGain(); g.gain.value = plan.gain * s.norm;
  const src = ctx.createBufferSource(); src.buffer = s.buffer; src.playbackRate.value = plan.rate;
  src.connect(lp); lp.connect(g);
  let out = g;
  if (ctx.createStereoPanner) { const pan = ctx.createStereoPanner(); pan.pan.value = foot * 0.1; g.connect(pan); out = pan; }
  out.connect(dest);
  if (reverbIn && plan.wet > 0.01) { const send = ctx.createGain(); send.gain.value = plan.wet; out.connect(send); send.connect(reverbIn); }
  src.start(t);
  const w = bank.weight && bank.weight.length ? bank.weight[plan.weightVariant % bank.weight.length] : null;
  if (w && plan.weightGain > 0.01) {
    const wl = ctx.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 220;
    const wg = ctx.createGain(); wg.gain.value = plan.weightGain * w.norm;
    const ws = ctx.createBufferSource(); ws.buffer = w.buffer; ws.playbackRate.value = plan.rate * 0.95;
    ws.connect(wl); wl.connect(wg); wg.connect(dest); ws.start(t);
  }
  return true;
}
