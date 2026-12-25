import * as THREE from 'three';
import { LOOK } from './LightingConfig.js';

/**
 * Atmosphere layer:
 *  - cold desaturated colour grade + contrast (CSS filter on the canvas, costs nothing on the CPU)
 *  - vignette and film grain overlays
 *  - dust motes drifting through the air (they catch the lamps and the flashlight, which reads as thick air)
 */
export class AtmosphereFX {
  /** @param {THREE.Scene} scene @param {THREE.Camera} camera @param {HTMLCanvasElement} canvas */
  constructor(scene, camera, canvas, { mobile = false } = {}) {
    this.scene = scene; this.camera = camera; this.canvas = canvas;
    const off = typeof location !== 'undefined' && /[?&]look=off/.test(location.search);
    this.enabled = LOOK.enabled && !off;
    this.dust = null;
    if (!this.enabled) return;
    this._applyGrade();
    this._buildOverlays(mobile);
    this._buildDust(mobile);
  }

  _applyGrade() {
    this.canvas.style.filter =
      `saturate(${LOOK.saturate}) contrast(${LOOK.contrast}) brightness(${LOOK.brightness}) hue-rotate(${LOOK.hueRotate}deg)`;
  }

  _buildOverlays(mobile) {
    const v = document.createElement('div');
    v.id = 'fx-vignette';
    v.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:12;` +
      `background:radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,${LOOK.vignette}) 100%);`;
    document.body.appendChild(v);

    if (LOOK.grain > 0) {
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.2 -0.1'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
      const g = document.createElement('div');
      g.id = 'fx-grain';
      g.style.cssText = `position:fixed;inset:-40px;pointer-events:none;z-index:12;opacity:${LOOK.grain};` +
        `mix-blend-mode:overlay;background-image:url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}");`;
      if (!mobile) g.style.animation = 'fx-grain-shift 0.6s steps(6) infinite';
      document.body.appendChild(g);
      const st = document.createElement('style');
      st.textContent = '@keyframes fx-grain-shift{0%{transform:translate(0,0)}20%{transform:translate(-12px,8px)}40%{transform:translate(9px,-14px)}60%{transform:translate(-7px,-6px)}80%{transform:translate(14px,10px)}100%{transform:translate(0,0)}}';
      document.head.appendChild(st);
    }
  }

  _buildDust(mobile) {
    const n = Math.round(LOOK.dustCount * (mobile ? 0.45 : 1));
    const R = LOOK.dustRadius;
    const pos = new Float32Array(n * 3);
    this._vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * R;
      pos[i * 3 + 1] = (Math.random() * 2 - 1) * R * 0.5;
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
      this._vel[i * 3] = (Math.random() - 0.5) * 0.10;
      this._vel[i * 3 + 1] = (Math.random() - 0.5) * 0.04 - 0.01;
      this._vel[i * 3 + 2] = (Math.random() - 0.5) * 0.10;
    }
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d'); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: new THREE.CanvasTexture(c), size: 0.075, sizeAttenuation: true, transparent: true,
      opacity: LOOK.dustOpacity, depthWrite: false, color: 0xcfd8e3, fog: true,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 5;
    this.scene.add(this.dust);
    this._pos = pos; this._R = R;
  }

  /** @param {number} delta seconds */
  update(delta, time) {
    if (!this.dust) return;
    const cam = this.camera.position, p = this._pos, v = this._vel, R = this._R, n = p.length / 3;
    const d = Math.min(delta, 0.1);
    // the cloud follows the player: particles are kept inside a box around the camera (wrapped), world-space drift
    this.dust.position.set(cam.x, cam.y, cam.z);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      p[k] += (v[k] + Math.sin(time * 0.3 + i) * 0.02) * d;
      p[k + 1] += v[k + 1] * d;
      p[k + 2] += (v[k + 2] + Math.cos(time * 0.27 + i * 1.3) * 0.02) * d;
      if (p[k] > R) p[k] -= 2 * R; else if (p[k] < -R) p[k] += 2 * R;
      if (p[k + 1] > R * 0.5) p[k + 1] -= R; else if (p[k + 1] < -R * 0.5) p[k + 1] += R;
      if (p[k + 2] > R) p[k + 2] -= 2 * R; else if (p[k + 2] < -R) p[k + 2] += 2 * R;
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
  }
}
