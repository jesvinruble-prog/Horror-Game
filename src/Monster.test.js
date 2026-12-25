import test from 'node:test';
import assert from 'node:assert/strict';
import { wrapAngle, angleDiff, yawToward, chooseTurn, pickNearestTarget, classifyNoise, inVisionCone, clipTimeScale } from './Monster.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} !~ ${b}`);

test('wrapAngle / angleDiff take the short way round', () => {
  assert.ok(Math.abs(Math.abs(wrapAngle(3 * Math.PI)) - Math.PI) < 1e-9);
  near(wrapAngle(Math.PI * 2 + 0.3), 0.3);
  near(wrapAngle(-Math.PI * 2 - 0.3), -0.3);
  near(angleDiff(3.0, -3.0), 2 * Math.PI - 6.0);
});

test('yawToward: model faces -Z, positive yaw turns left', () => {
  near(yawToward(0, -1), 0);
  near(yawToward(-1, 0), Math.PI / 2);   // -X is to the left of a -Z facing creature
  near(yawToward(1, 0), -Math.PI / 2);
});

test('chooseTurn picks clip by size and side, null when small', () => {
  assert.equal(chooseTurn(0.5), null);
  assert.equal(chooseTurn(1.5).name, 'TurnLeft90');
  assert.equal(chooseTurn(-1.5).name, 'TurnRight90');
  assert.equal(chooseTurn(3.0).name, 'TurnLeft180');
  assert.equal(chooseTurn(-3.0).name, 'TurnRight180');
  near(chooseTurn(-1.5).yaw, -Math.PI / 2);
});

test('pickNearestTarget ignores dead/indoor/out-of-range and picks the closest', () => {
  const T = (id, x, z, extra = {}) => ({ id, position: { x, z }, isOutdoors: true, isDead: false, ...extra });
  const ts = [T('far', 30, 0), T('near', 5, 0), T('dead', 1, 0, { isDead: true }), T('in', 2, 0, { isOutdoors: false })];
  assert.equal(pickNearestTarget(ts, { x: 0, z: 0 }).target.id, 'near');
  assert.equal(pickNearestTarget(ts, { x: 0, z: 0 }, 3), null);
  assert.equal(pickNearestTarget([], { x: 0, z: 0 }), null);
  // a player hiding in a cupboard is not a valid target
  assert.equal(pickNearestTarget([T('hid', 1, 0, { isHidden: true })], { x: 0, z: 0 }), null);
});

test('classifyNoise: ignore / investigate / hunt by distance', () => {
  const n = { x: 10, z: 0, radius: 10 };
  assert.equal(classifyNoise(n, { x: 0, z: 0 }), 'investigate');
  assert.equal(classifyNoise(n, { x: 7, z: 0 }), 'hunt');
  assert.equal(classifyNoise(n, { x: -5, z: 0 }), 'ignore');
  assert.equal(classifyNoise({ x: 0, z: 0, radius: 0 }, { x: 0, z: 0 }), 'ignore');   // crouching = silent
});

test('inVisionCone respects range and field of view', () => {
  const half = (62 * Math.PI) / 180;
  assert.ok(inVisionCone({ x: 0, z: 0 }, 0, { x: 0, z: -10 }, 32, half));      // dead ahead
  assert.ok(!inVisionCone({ x: 0, z: 0 }, 0, { x: 0, z: 10 }, 32, half));      // behind
  assert.ok(!inVisionCone({ x: 0, z: 0 }, 0, { x: 0, z: -40 }, 32, half));     // too far
  assert.ok(!inVisionCone({ x: 0, z: 0 }, 0, { x: -10, z: -2 }, 32, half));    // ~79 deg off-axis
});

test('clipTimeScale scales and clamps', () => {
  near(clipTimeScale(6, 3), 2);
  near(clipTimeScale(0, 3), 0.2);
});
