import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { smoothFlicker, LightFlickerManager } from './LightFlicker.js';
import { FLICKER } from './LightingConfig.js';

test('smoothFlicker stays near 1.0, bounded, and never steps abruptly', () => {
  for (const seed of [0, 1.3, 7, 42.9, 99.5]) {
    let prev = smoothFlicker(0, seed), lo = prev, hi = prev, sum = 0, maxStep = 0, n = 0;
    for (let i = 1; i <= 600 * 60; i++) {
      const v = smoothFlicker(i / 60, seed);
      maxStep = Math.max(maxStep, Math.abs(v - prev)); lo = Math.min(lo, v); hi = Math.max(hi, v); sum += v; n++; prev = v;
    }
    assert.ok(lo >= 1 - FLICKER.amplitude - FLICKER.dipDepth - 1e-9, `low ${lo}`);
    assert.ok(hi <= 1 + FLICKER.amplitude + 1e-9, `high ${hi}`);
    assert.ok(maxStep < 0.01, `step ${maxStep}`);           // smooth at 60 fps
    assert.ok(Math.abs(sum / n - 1) < 0.06, `mean ${sum / n}`);  // base brightness is the average
  }
});

test('manager keeps each lamp around its own base and randomises lamps differently', () => {
  const mgr = new LightFlickerManager(), root = new THREE.Group();
  let r = 0.11; const rand = () => (r = (r * 9301 + 49297) % 233280 / 233280 * 0.999 + 0.0005);
  const a = new THREE.PointLight(0xffffff, 0.5), b = new THREE.PointLight(0xffffff, 2.0);
  root.add(a, b); mgr.register(a, { rand }); mgr.register(b, { rand });
  let diff = 0;
  for (let t = 0; t < 60; t += 0.1) {
    mgr.update(t);
    assert.ok(a.intensity > 0.5 * 0.7 && a.intensity < 0.5 * 1.15);
    assert.ok(b.intensity > 2.0 * 0.7 && b.intensity < 2.0 * 1.15);
    diff += Math.abs(a.intensity / 0.5 - b.intensity / 2.0);
  }
  assert.ok(diff > 0.5, 'lamps should not flicker in lockstep');
});
