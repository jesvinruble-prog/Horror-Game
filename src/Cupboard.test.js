import test from 'node:test';
import assert from 'node:assert/strict';
import { CUPBOARD_SPOTS, CUPBOARD_CONFIG, computeCupboardLayout, isInUseRange, yawToFacing, lookYawForDirection } from './Cupboard.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} !~ ${b}`);

test('every sector room has at least 2 cupboards', () => {
  for (const room of ['sector5', 'turbine', 'room4', 'room2', 'reactor']) {
    assert.ok(CUPBOARD_SPOTS[room].length >= 2, room);
  }
});

test('spots are inside their room footprints (never outdoors)', () => {
  const rooms = { sector5: [400, 400, 18, 24], turbine: [700, 400, 28, 48], room4: [850, 400, 34.8, 18.1], room2: [1000, 400, 34.8, 18.1], reactor: [550, 400, 60, 60] };
  for (const [k, spots] of Object.entries(CUPBOARD_SPOTS)) {
    const [cx, cz, w, l] = rooms[k];
    for (const s of spots) {
      assert.ok(Math.abs(s[0] - cx) <= w / 2 + 0.01 && Math.abs(s[2] - cz) <= l / 2 + 0.01, `${k} ${s}`);
      near(Math.hypot(s[3], s[4]), 1, 1e-3);
    }
  }
});

test('layout: exit and look direction follow the facing', () => {
  const L = computeCupboardLayout([10, 0, 10, 0, 1], 0.8);
  assert.ok(L.exit.z > 10 && Math.abs(L.exit.x - 10) < 1e-9);
  near(L.lookYaw, lookYawForDirection(0, 1));
  near(yawToFacing(1, 0), Math.PI / 2);
  // looking out of the doors (+Z) means yaw pointing to +Z: yaw = atan2(-0,-1) = PI
  near(Math.abs(L.lookYaw), Math.PI);
});

test('isInUseRange: only in front of the doors and close', () => {
  const s = [10, 0, 10, 0, 1];
  assert.ok(isInUseRange(s, 10, 11.2, 0.8, CUPBOARD_CONFIG));
  assert.ok(!isInUseRange(s, 10, 8.5, 0.8, CUPBOARD_CONFIG));   // behind
  assert.ok(!isInUseRange(s, 10, 14, 0.8, CUPBOARD_CONFIG));    // too far
  assert.ok(!isInUseRange(s, 12.5, 11.2, 0.8, CUPBOARD_CONFIG)); // too far sideways
});

import { buildEnterTimeline, buildLeaveTimeline, shortestAngle, HIDE_TIMING } from './Cupboard.js';
import { CORNER_PROPS, CORNER_BOUNDS } from './Sector5Corner.js';

const layoutFor = (fx, fz) => computeCupboardLayout([100, 0, 100, fx, fz], 1.0);

test('shortestAngle wraps to [-PI, PI]', () => {
  near(shortestAngle(0, Math.PI * 1.5), -Math.PI / 2);
  near(shortestAngle(3, -3), 2 * Math.PI - 6);
});

test('enter timeline: starts where the player is, ends inside facing out, doors open then crack', () => {
  for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0.6, 0.8]]) {
    const L = layoutFor(fx, fz);
    const start = { x: 100 + fx * 2.2, z: 100 + fz * 2.2, yaw: 0.3 };
    const tl = buildEnterTimeline(L, start);
    const a = tl.sample(0), z = tl.sample(tl.duration);
    near(a.x, start.x); near(a.z, start.z);
    near(z.x, L.inside.x); near(z.z, L.inside.z);
    near(Math.cos(z.yaw), Math.cos(L.lookYaw), 1e-6); near(Math.sin(z.yaw), Math.sin(L.lookYaw), 1e-6);
    near(z.doorTarget, CUPBOARD_CONFIG.crackAngle);
    // the doors reach full open while the player steps in
    const mid = tl.sample(HIDE_TIMING.walk + HIDE_TIMING.reach + 0.2);
    near(mid.doorTarget, CUPBOARD_CONFIG.openAngle);
    // the body turns a full half circle during the turn phase
    const t3 = HIDE_TIMING.walk + HIDE_TIMING.reach + HIDE_TIMING.step;
    near(Math.abs(tl.sample(t3 + HIDE_TIMING.turn).yaw - tl.sample(t3).yaw), Math.PI, 1e-6);
    // continuous motion: no teleports between frames
    let prev = tl.sample(0);
    for (let t = 0.02; t <= tl.duration; t += 0.02) {
      const s = tl.sample(t);
      assert.ok(Math.hypot(s.x - prev.x, s.z - prev.z) < 0.12, `jump at ${t}`);
      assert.ok(Math.abs(s.yaw - prev.yaw) < 0.35, `yaw jump at ${t}`);
      prev = s;
    }
  }
});

test('leave timeline ends at the exit spot facing out', () => {
  const L = layoutFor(0, 1);
  const tl = buildLeaveTimeline(L, { x: L.inside.x, z: L.inside.z, yaw: L.lookYaw + 0.5 });
  const e = tl.sample(tl.duration);
  near(e.x, L.exit.x); near(e.z, L.exit.z); near(e.yaw, L.lookYaw);
});

test('Sector 5 corner props stay inside the corner and clear of the breaker lever', () => {
  for (const p of CORNER_PROPS) {
    assert.ok(p.x - p.w / 2 >= CORNER_BOUNDS.xMin - 1e-6 && p.x + p.w / 2 <= CORNER_BOUNDS.xMax + 0.01, p.name);
    assert.ok(p.z - p.d / 2 >= CORNER_BOUNDS.zMin - 0.05 && p.z + p.d / 2 <= CORNER_BOUNDS.zMax + 0.01, p.name);
    assert.ok(p.x - p.w / 2 > 1.05 + 1.0, `${p.name} too close to the lever`);   // lever at mirrored x = 1.05
  }
});
