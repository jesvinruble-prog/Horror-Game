import test from 'node:test';
import assert from 'node:assert/strict';
import { GridNavigator, lineClear } from './MonsterNavigator.js';

// 40x40 world, 1m cells. Vertical wall at x=20 spanning z in [0,30) with a gap at z>=30.
function makeNav(extraBlock = () => false, cellSize = 1) {
  return new GridNavigator({
    cellSize,
    isCellWalkable: (ix, iz) => {
      if (ix < 0 || iz < 0 || ix >= 40 || iz >= 40) return false;
      if (ix === 20 && iz < 30) return false;
      return !extraBlock(ix, iz);
    },
  });
}

function runToEnd(search, budget = 6, maxCalls = 5000) {
  let calls = 0;
  while (search.status === 'searching' && calls++ < maxCalls) search.step(budget);
  return calls;
}

test('finds a path around a wall through the gap and never crosses blocked cells', () => {
  const nav = makeNav();
  const s = nav.startSearch(5.5, 5.5, 35.5, 5.5);
  runToEnd(s);
  assert.equal(s.status, 'found');
  const pts = s.path;
  assert.ok(pts.length >= 3, 'must detour, not go straight');
  assert.ok(pts.some((p) => p.z >= 29.5), 'path must pass through the gap at z>=30');
  // sample along every segment: every sampled point must lie in a walkable cell
  for (let i = 1; i < pts.length; i++) {
    for (let t = 0; t <= 1; t += 0.05) {
      const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t;
      const z = pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t;
      const [ix, iz] = nav.toCell(x, z);
      assert.equal(nav.walkable(ix, iz), true, `segment crosses blocked cell ${ix},${iz}`);
    }
  }
  const last = pts[pts.length - 1];
  assert.ok(Math.hypot(last.x - 35.5, last.z - 5.5) < 0.01, 'ends on the requested goal');
});

test('straight line is used when nothing is in the way', () => {
  const nav = makeNav();
  const s = nav.startSearch(2.5, 2.5, 15.5, 12.5);
  runToEnd(s);
  assert.equal(s.status, 'found');
  assert.ok(s.path.length <= 3, `expected smoothing to a near-straight path, got ${s.path.length} points`);
});

test('fails when the goal is sealed off', () => {
  // ring of blocked cells around (35,5)
  const ring = (ix, iz) => Math.max(Math.abs(ix - 35), Math.abs(iz - 5)) === 2;
  const nav = makeNav(ring);
  const s = nav.startSearch(5.5, 5.5, 35.5, 5.5);
  runToEnd(s);
  assert.equal(s.status, 'failed');
});

test('respects the per-step probe budget (never exceeds it) and still converges across calls', () => {
  const nav = makeNav();
  const s = nav.startSearch(5.5, 5.5, 35.5, 5.5);
  const before = nav.probeCount;
  let maxPerStep = 0;
  let calls = 0;
  while (s.status === 'searching' && calls++ < 5000) {
    const p0 = nav.probeCount;
    s.step(3);
    maxPerStep = Math.max(maxPerStep, nav.probeCount - p0);
  }
  assert.equal(s.status, 'found');
  assert.ok(maxPerStep <= 3, `probes per step must be <= budget, saw ${maxPerStep}`);
  assert.ok(calls > 5, 'a long path should need several budgeted steps');
  assert.ok(nav.probeCount > before);
});

test('a repeat search is served almost entirely from the cache', () => {
  const nav = makeNav();
  runToEnd(nav.startSearch(5.5, 5.5, 35.5, 5.5), 6);
  const p = nav.probeCount;
  const s2 = nav.startSearch(5.5, 5.5, 35.5, 5.5);
  runToEnd(s2, 6);
  assert.equal(s2.status, 'found');
  // Not exactly zero: a budget-interrupted first search re-queues nodes, which can reorder equal-priority
  // nodes, so an uninterrupted repeat may touch a few different frontier cells. It must still be <5% new work.
  assert.ok(nav.probeCount - p <= p * 0.05, `repeat search probed ${nav.probeCount - p} new cells (first: ${p})`);
});

test('goal inside an obstacle snaps to the nearest walkable cell', () => {
  const nav = makeNav((ix, iz) => ix >= 30 && ix <= 33 && iz >= 10 && iz <= 13);
  const s = nav.startSearch(5.5, 12.5, 31.5, 11.5);
  runToEnd(s);
  assert.equal(s.status, 'found');
  const [ix, iz] = nav.toCell(s.path[s.path.length - 1].x, s.path[s.path.length - 1].z);
  assert.equal(nav.walkable(ix, iz), true);
});

test('lineClear treats unknown cells as blocked', () => {
  const nav = makeNav();
  assert.equal(lineClear(nav, { x: 1.5, z: 1.5 }, { x: 5.5, z: 1.5 }), false);
  for (let ix = 0; ix < 10; ix++) nav.walkable(ix, 1);
  assert.equal(lineClear(nav, { x: 1.5, z: 1.5 }, { x: 5.5, z: 1.5 }), true);
});
