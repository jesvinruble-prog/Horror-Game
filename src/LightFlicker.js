import * as THREE from 'three';
import { FLICKER } from './LightingConfig.js';

const TAU = Math.PI * 2;
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Smooth multiplier centred on 1.0 (1 = the lamp's perfect base brightness).
 * Three slow sines with unrelated frequencies give an organic drift; a rare slow dip imitates a tired ballast.
 * Always within [1 - amplitude - dipDepth, 1 + amplitude]; never steps or strobes.
 * @param {number} time seconds
 * @param {number} seed any number, different per lamp
 * @param {{amplitude?:number, speed?:number, dipDepth?:number, dipRate?:number}} [opts]
 */
export function smoothFlicker(time, seed, opts = {}) {
  const amp = opts.amplitude ?? FLICKER.amplitude;
  const speed = opts.speed ?? FLICKER.speed;
  const dipDepth = opts.dipDepth ?? FLICKER.dipDepth;
  const dipRate = opts.dipRate ?? FLICKER.dipRate;
  const p1 = seed * 1.713, p2 = seed * 2.971 + 1.1, p3 = seed * 4.137 + 2.3, p4 = seed * 0.911 + 0.7, p5 = seed * 1.377 + 3.9;
  const n = 0.5 * Math.sin(TAU * speed * 0.31 * time + p1)
          + 0.3 * Math.sin(TAU * speed * 0.77 * time + p2)
          + 0.2 * Math.sin(TAU * speed * 1.63 * time + p3);        // -1..1
  const d = Math.sin(TAU * dipRate * 0.037 * time + p4) * Math.sin(TAU * dipRate * 0.053 * time + p5);
  const dip = smoothstep(0.80, 0.98, d);                            // 0 almost always, ramps up smoothly
  return 1 + amp * n - dipDepth * dip;
}

/** Keeps a list of lamps and drives each around its own authored brightness. */
export class LightFlickerManager {
  constructor() { this.items = []; }

  /**
   * @param {THREE.Light} light  its current intensity becomes the "perfect" base
   * @param {{amplitude?:number, speed?:number, dipDepth?:number, material?:THREE.Material, rand?:()=>number}} [opts]
   *        `material` (with emissiveIntensity or a colour) follows the same flicker so the visible tube matches the light
   */
  register(light, opts = {}) {
    const rand = opts.rand ?? Math.random;
    const item = {
      light,
      base: light.intensity,
      seed: rand() * 100,
      opts: {
        amplitude: (opts.amplitude ?? FLICKER.amplitude) * (0.6 + 0.8 * rand()),
        speed: (opts.speed ?? FLICKER.speed) * (0.7 + 0.6 * rand()),
        dipDepth: opts.dipDepth ?? FLICKER.dipDepth,
        dipRate: 0.6 + 0.8 * rand(),
      },
      material: opts.material || null,
      baseEmissive: opts.material && 'emissiveIntensity' in opts.material ? opts.material.emissiveIntensity : null,
      baseColor: opts.material && !('emissiveIntensity' in opts.material) && opts.material.color ? opts.material.color.clone() : null,
    };
    this.items.push(item);
    return item;
  }

  update(time) {
    for (const it of this.items) {
      if (!it.light.parent) continue;
      const m = smoothFlicker(time, it.seed, it.opts);
      it.light.intensity = it.base * m;
      if (it.material) {
        if (it.baseEmissive !== null) it.material.emissiveIntensity = it.baseEmissive * m;
        else if (it.baseColor) it.material.color.copy(it.baseColor).multiplyScalar(m);
      }
    }
  }
}

export const lightFlicker = new LightFlickerManager();
