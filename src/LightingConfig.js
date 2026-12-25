/**
 * Central tuning for interior (sector / room / lobby) visibility.
 * Raise these to make interiors brighter, lower them for a darker survival-horror mood.
 * Colours are pale blue-grey on purpose: the old near-black colours made the same intensities invisible.
 */
export const INTERIOR_LIGHT = {
  // global scene lights while the player is inside any interior (set in main.js _syncRoomAtmosphere)
  globalAmbient: 0.20,
  globalAmbientColor: 0x9fb0c8,
  globalHemi: 0.22,
  globalHemiSky: 0xb0c0d8,
  globalHemiGround: 0x3a4048,
  // per-interior fill lights (each interior builds its own)
  roomAmbient: 0.24,
  roomAmbientColor: 0xa6b6cc,
  roomHemi: 0.28,
  roomHemiSky: 0xb8c8de,
  roomHemiGround: 0x40464f,
  roomDir: 0.30,
  roomDirColor: 0xc4d2e6,
  // multiplier applied to the interiors' existing lamps / pendants
  lampBoost: 1.7,
  // metal surfaces only light up through reflections: environment-map strength and camera exposure while indoors
  envIntensity: 0.55,
  exposure: 1.3,
  // per-room overrides: pale rooms (Sector 5, Reactor domes) need less light than the dark steel halls
  rooms: {
    sector5: { exposure: 1.0, env: 0.15, ambient: 0.5 },
    reactor: { exposure: 1.0, env: 0.15, ambient: 0.4 },
    turbine: { exposure: 1.3, env: 0.55, ambient: 1.0 },
    room4:   { exposure: 1.3, env: 0.55, ambient: 1.0 },
    room2:   { exposure: 1.4, env: 0.65, ambient: 1.1 },
  },
  // fog: lower = see further
  fogDensity: 0.009,
  fogDensityFlooded: 0.015,
  fogColor: 0x0a0f18,
};

/**
 * Lamp flicker tuning. Every flickering lamp keeps a "perfect" base brightness (its authored intensity) and
 * drifts smoothly around it by a random per-lamp amount, so the room never goes dark between flickers.
 */
export const FLICKER = {
  amplitude: 0.09,     // +-9% around the base brightness (per lamp randomised x0.6..x1.4)
  speed: 0.55,         // overall drift speed (cycles/sec scale); per lamp randomised x0.7..x1.3
  dipDepth: 0.18,      // a rare, slow "weak ballast" dip of up to 18% (never a blackout)
  dipRate: 1.0,        // multiplier on how often dips happen
  roomLamp: { amplitude: 0.16, dipDepth: 0.30 },   // Room 2's single hanging work lamp is allowed to be moodier
};

/**
 * Overall look: desaturated cold grade, vignette (chiaroscuro edges), film grain and floating dust in the air.
 * Set enabled:false (or open the game with ?look=off) to get the plain render back.
 */
export const LOOK = {
  enabled: true,
  saturate: 0.78,      // 1 = full colour; lower = more washed-out cold/grey
  contrast: 1.10,      // pushes darks darker / highlights harder
  brightness: 1.0,
  hueRotate: -4,       // degrees; slight shift towards cold blue-green
  vignette: 0.50,      // edge darkness 0..1
  grain: 0.07,         // film grain strength 0..0.2
  dustCount: 260,      // floating particles in the air (halved on mobile)
  dustRadius: 13,      // metres around the camera
  dustOpacity: 0.30,
};
