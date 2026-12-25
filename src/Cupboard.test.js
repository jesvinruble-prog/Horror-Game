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
      near(Math.hypot(s[3], s[4]), 1);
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
