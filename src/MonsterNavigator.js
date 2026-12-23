/**
 * MonsterNavigator - lazy, budgeted grid A* for the outdoor yard.
 *
 * The map is ~340k triangles of raycast-only colliders, so we never pre-scan it. A cell is only probed
 * (via the injected `isCellWalkable`) the first time A* touches it, the answer is cached, and each search
 * step is limited to a small number of fresh probes so pathing never causes a frame hitch. The monster keeps
 * moving on its previous path / straight-line steering while a new search finishes.
 *
 * Pure logic (no THREE import) so it can be unit-tested with a fake walkability function.
 */

const SQRT2 = Math.SQRT2;

// 8-neighbour offsets: [dx, dz, cost]
const NEIGHBOURS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2],
];

function octile(dx, dz) {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  return (ax + az) + (SQRT2 - 2) * Math.min(ax, az);
}

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(node) {
    const a = this.a;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export class GridNavigator {
  /**
   * @param {Object} opts
   * @param {number} [opts.cellSize=1.25]
   * @param {(ix:number, iz:number, cx:number, cz:number) => boolean} opts.isCellWalkable  probe (expensive; cached here)
   * @param {number} [opts.maxNodes=6000]  hard cap on expanded nodes per search
   */
  constructor({ cellSize = 1.25, isCellWalkable, maxNodes = 6000 } = {}) {
    this.cell = cellSize;
    this.probe = isCellWalkable;
    this.maxNodes = maxNodes;
    this.cache = new Map();       // key -> boolean
    this.probeCount = 0;          // total probes ever performed (for stats / tests)
  }

  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  toCell(x, z) { return [Math.floor(x / this.cell), Math.floor(z / this.cell)]; }
  center(ix, iz) { return [(ix + 0.5) * this.cell, (iz + 0.5) * this.cell]; }

  /** Cached walkability. `spend` is an object {left} so callers can budget fresh probes. Returns undefined if budget exhausted. */
  walkable(ix, iz, spend = null) {
    const k = `${ix},${iz}`;
    const hit = this.cache.get(k);
    if (hit !== undefined) return hit;
    if (spend) {
      if (spend.left <= 0) return undefined;
      spend.left--;
    }
    const [cx, cz] = this.center(ix, iz);
    const ok = !!this.probe(ix, iz, cx, cz);
    this.probeCount++;
    this.cache.set(k, ok);
    return ok;
  }

  /** Force a cell's state (e.g. cells known-good around the cage door). */
  setCell(ix, iz, ok) { this.cache.set(`${ix},${iz}`, ok); }

  clearCache() { this.cache.clear(); }

  /** Nearest walkable cell to a world point (spiral). Uses unbounded probes; only call at search start. */
  nearestWalkable(x, z, maxRing = 4) {
    const [cx, cz] = this.toCell(x, z);
    if (this.walkable(cx, cz)) return [cx, cz];
    for (let r = 1; r <= maxRing; r++) {
      let best = null; let bestD = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (!this.walkable(cx + dx, cz + dz)) continue;
          const [wx, wz] = this.center(cx + dx, cz + dz);
          const d = (wx - x) ** 2 + (wz - z) ** 2;
          if (d < bestD) { bestD = d; best = [cx + dx, cz + dz]; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** Begin an incremental search. */
  startSearch(sx, sz, gx, gz) {
    const s = this.nearestWalkable(sx, sz, 3);
    const g = this.nearestWalkable(gx, gz, 5);
    return new PathSearch(this, s, g, { sx, sz, gx, gz });
  }
}

export class PathSearch {
  constructor(nav, startCell, goalCell, raw) {
    this.nav = nav;
    this.raw = raw;
    this.status = 'searching';   // 'searching' | 'found' | 'failed'
    this.path = null;            // array of {x,z} world points (smoothed)
    this.expanded = 0;
    if (!startCell || !goalCell) { this.status = 'failed'; return; }
    this.goal = goalCell;
    this.open = new MinHeap();
    this.g = new Map();
    this.from = new Map();
    this.closed = new Set();
    const sk = `${startCell[0]},${startCell[1]}`;
    this.g.set(sk, 0);
    this.open.push({ ix: startCell[0], iz: startCell[1], f: octile(goalCell[0] - startCell[0], goalCell[1] - startCell[1]) });
    this.startCell = startCell;
  }

  /**
   * Run until `probeBudget` fresh cell probes are spent (cached lookups are free) or finished.
   * @param {number} probeBudget
   */
  step(probeBudget = 6) {
    if (this.status !== 'searching') return this.status;
    const nav = this.nav;
    const spend = { left: probeBudget };
    let guard = 0;
    while (this.open.size > 0 && guard++ < 4000) {
      const cur = this.open.pop();
      const ck = `${cur.ix},${cur.iz}`;
      if (this.closed.has(ck)) continue;
      if (cur.ix === this.goal[0] && cur.iz === this.goal[1]) {
        this._finish(cur);
        return this.status;
      }
      let needMore = false;
      const cg = this.g.get(ck);
      for (const [dx, dz, cost] of NEIGHBOURS) {
        const nx = cur.ix + dx;
        const nz = cur.iz + dz;
        const ok = nav.walkable(nx, nz, spend);
        if (ok === undefined) { needMore = true; break; }
        if (!ok) continue;
        if (dx !== 0 && dz !== 0) {
          // no corner cutting
          const a = nav.walkable(cur.ix + dx, cur.iz, spend);
          const b = nav.walkable(cur.ix, cur.iz + dz, spend);
          if (a === undefined || b === undefined) { needMore = true; break; }
          if (!a || !b) continue;
        }
        const nk = `${nx},${nz}`;
        if (this.closed.has(nk)) continue;
        const ng = cg + cost;
        const og = this.g.get(nk);
        if (og === undefined || ng < og) {
          this.g.set(nk, ng);
          this.from.set(nk, ck);
          this.open.push({ ix: nx, iz: nz, f: ng + octile(this.goal[0] - nx, this.goal[1] - nz) });
        }
      }
      if (needMore) {
        // budget ran out mid-expansion: put the node back and resume next frame
        this.open.push(cur);
        return this.status;
      }
      this.closed.add(ck);
      this.expanded++;
      if (this.expanded > nav.maxNodes) { this.status = 'failed'; return this.status; }
    }
    if (this.open.size === 0 && this.status === 'searching') this.status = 'failed';
    return this.status;
  }

  _finish(goalNode) {
    const nav = this.nav;
    const cells = [];
    let k = `${goalNode.ix},${goalNode.iz}`;
    while (k !== undefined) {
      const [ix, iz] = k.split(',').map(Number);
      cells.push([ix, iz]);
      k = this.from.get(k);
    }
    cells.reverse();
    let pts = cells.map(([ix, iz]) => { const [x, z] = nav.center(ix, iz); return { x, z }; });
    pts = this._smooth(pts);
    // exact goal as final point when it is inside the goal cell's neighbourhood
    const last = pts[pts.length - 1];
    if (last && Math.hypot(this.raw.gx - last.x, this.raw.gz - last.z) < nav.cell * 1.6) {
      pts[pts.length - 1] = { x: this.raw.gx, z: this.raw.gz };
    }
    this.path = pts;
    this.status = 'found';
  }

  /** String-pulling using cached cell data only (cells on the path are always cached). */
  _smooth(pts) {
    if (pts.length <= 2) return pts;
    const nav = this.nav;
    const out = [pts[0]];
    let anchor = 0;
    for (let i = 2; i < pts.length; i++) {
      if (!lineClear(nav, pts[anchor], pts[i])) {
        out.push(pts[i - 1]);
        anchor = i - 1;
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
}

/** Supercover-ish line test over cached cells; unknown cells count as blocked (conservative). */
export function lineClear(nav, a, b) {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(dist / (nav.cell * 0.5)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [ix, iz] = nav.toCell(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    const v = nav.cache.get(`${ix},${iz}`);
    if (v !== true) return false;
  }
  return true;
}
