import test from 'node:test';
import assert from 'node:assert/strict';
import { getStepProfile, getSampleStepPlan, surfaceFromName, SAMPLE_FILES, SURFACES } from './Footsteps.js';
import { ExclusionGrid, deadness, valueNoise, makeRng, makeTuftGeometry, isLowEndDevice, wantsSway } from './GrassField.js';

const fixed = (v) => () => v;

test('running is louder and higher pitched than walking; crouching is quietest', () => {
  for (const s of SURFACES) {
    const walk = getStepProfile(s, { rand: fixed(0.5) }), run = getStepProfile(s, { sprint: true, rand: fixed(0.5) }), crouch = getStepProfile(s, { crouch: true, rand: fixed(0.5) });
    assert.ok(run.level > walk.level && walk.level > crouch.level, s);
    assert.ok(run.body.hz > walk.body.hz, s);
    assert.ok(run.toe && !walk.toe, `${s}: run has a heel+toe double`);
    assert.ok(crouch.lowpass < walk.lowpass);
  }
});

test('grass is soft: no hard attack, but swish + crackle; metal rings; gravel has grains', () => {
  const g = getStepProfile('grass', { rand: fixed(0.5) }), c = getStepProfile('concrete', { rand: fixed(0.5) });
  assert.ok(g.attack.gain < c.attack.gain * 0.5 && g.swish && g.crackle);
  assert.ok(getStepProfile('metal', { rand: fixed(0.5) }).metal.partials.length >= 4);
  assert.ok(getStepProfile('gravel', { rand: fixed(0.5) }).grains.count > 10);
});

test('sample plan never repeats the previous variant and keeps rates sane', () => {
  for (const surface of ['concrete', 'grass', 'gravel', 'metal']) {
    for (let last = 0; last < 5; last++) {
      for (let i = 0; i < 50; i++) {
        const p = getSampleStepPlan(surface, { last, sprint: i % 2 === 0, interior: i % 3 === 0 });
        assert.notEqual(p.variant, last);
        assert.ok(p.variant >= 0 && p.variant < 5 && p.rate > 0.7 && p.rate < 1.2);
      }
    }
  }
  assert.ok(getSampleStepPlan('concrete', { interior: true, rand: fixed(0.5) }).wet > getSampleStepPlan('concrete', { rand: fixed(0.5) }).wet);
  assert.ok(getSampleStepPlan('grass', { sprint: true, rand: fixed(0.5) }).gain > getSampleStepPlan('grass', { crouch: true, rand: fixed(0.5) }).gain);
});

test('every recorded sample file name is declared 5x per surface', () => {
  for (const [k, v] of Object.entries(SAMPLE_FILES)) assert.equal(v.length, 5, k);
});

test('surfaceFromName recognises grass / gravel materials', () => {
  assert.equal(surfaceFromName('grass Cube_grass_0'), 'grass');
  assert.equal(surfaceFromName('Sand patch'), 'gravel');
  assert.equal(surfaceFromName('concrete'), null);
});

test('grass: exclusion grid blocks rectangles and triangles, out of bounds counts as blocked', () => {
  const g = new ExclusionGrid({ minX: 0, maxX: 20, minZ: 0, maxZ: 20 }, 0.5);
  g.blockRect(4, 4, 6, 6, 0);
  assert.ok(g.isBlocked(5, 5) && !g.isBlocked(8, 8) && g.isBlocked(-1, 5));
  g.blockTriangle(10, 10, 14, 10, 10, 14, 0);
  assert.ok(g.isBlocked(11, 11) && !g.isBlocked(13.5, 13.5));
});

test('grass: deadness stays in 0..1 and is patchy; rng is deterministic', () => {
  let lo = 1, hi = 0;
  for (let x = -80; x < 80; x += 3) for (let z = -120; z < 120; z += 3) { const d = deadness(x, z); lo = Math.min(lo, d); hi = Math.max(hi, d); assert.ok(d >= 0 && d <= 1); }
  assert.ok(lo === 0 && hi > 0.5, 'both green and dead areas exist');
  const a = makeRng(5), b = makeRng(5); assert.equal(a(), b());
  assert.ok(valueNoise(1.3, 2.7) >= 0 && valueNoise(1.3, 2.7) <= 1);
});

test('grass tuft geometry has blades with a tapering tip', () => {
  const g = makeTuftGeometry({ blades: 7 });
  assert.equal(g.attributes.position.count, 7 * 8);
  assert.equal(g.index.count, 7 * 3 * 6);
});

test('low-end detection: phones / weak devices lose the wind sway, desktops keep it, URL overrides win', () => {
  const desktop = { navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', hardwareConcurrency: 12, deviceMemory: 16 }, search: '' };
  const phone = { navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile', hardwareConcurrency: 6 }, search: '' };
  const weakPc = { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', hardwareConcurrency: 4 }, search: '' };
  assert.equal(isLowEndDevice(desktop), false);
  assert.equal(isLowEndDevice(phone), true);
  assert.equal(isLowEndDevice(weakPc), true);
  assert.equal(isLowEndDevice({ ...phone, search: '?quality=high' }), false);
  assert.equal(isLowEndDevice({ ...desktop, search: '?quality=low' }), true);
  assert.equal(wantsSway(true, ''), false);
  assert.equal(wantsSway(false, ''), true);
  assert.equal(wantsSway(true, '?sway=on'), true);
  assert.equal(wantsSway(false, '?sway=off'), false);
});
