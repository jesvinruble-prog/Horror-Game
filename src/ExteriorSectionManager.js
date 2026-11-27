import * as THREE from 'three';

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _n0 = new THREE.Vector3();
const _n1 = new THREE.Vector3();
const _n2 = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _triBox = new THREE.Box3();
const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3();
const _worldBox = new THREE.Box3();
const _sizeVec = new THREE.Vector3();
const _paddedBox = new THREE.Box3();
const _prevViewport = new THREE.Vector4();
const _prevScissor = new THREE.Vector4();

/**
 * Clips a convex polygon against an axis-aligned half-space plane.
 * Keeps vertices where coord >= limit (keepGreater=true) or coord <= limit (keepGreater=false).
 * Each vertex is { px, py, pz, nx, ny, nz, u, v }.
 *
 * @param {Array<Object>} poly
 * @param {'x'|'y'|'z'} axis
 * @param {number} limit
 * @param {boolean} keepGreater
 * @returns {Array<Object>}
 */
export function clipPolygonAgainstAxisPlane(poly, axis, limit, keepGreater) {
  if (!poly || poly.length === 0) return [];

  const out = [];
  const count = poly.length;
  const eps = 1e-6;

  const getCoord = (v) => (axis === 'x' ? v.px : axis === 'y' ? v.py : v.pz);
  const isInside = (c) => (keepGreater ? c >= limit - eps : c <= limit + eps);

  const intersect = (a, b) => {
    const ca = getCoord(a);
    const cb = getCoord(b);
    const denom = cb - ca;
    const t = Math.abs(denom) < 1e-9 ? 0.5 : THREE.MathUtils.clamp((limit - ca) / denom, 0, 1);

    // Lerp position & snap exact plane coordinate to prevent seam cracks
    const px = axis === 'x' ? limit : a.px + (b.px - a.px) * t;
    const py = axis === 'y' ? limit : a.py + (b.py - a.py) * t;
    const pz = axis === 'z' ? limit : a.pz + (b.pz - a.pz) * t;

    // Lerp & re-normalize vertex normal
    let nx = a.nx + (b.nx - a.nx) * t;
    let ny = a.ny + (b.ny - a.ny) * t;
    let nz = a.nz + (b.nz - a.nz) * t;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-6) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }

    return {
      px,
      py,
      pz,
      nx,
      ny,
      nz,
      u: a.u + (b.u - a.u) * t,
      v: a.v + (b.v - a.v) * t
    };
  };

  for (let i = 0; i < count; i++) {
    const curr = poly[i];
    const prev = poly[(i + count - 1) % count];
    const currIn = isInside(getCoord(curr));
    const prevIn = isInside(getCoord(prev));

    if (currIn) {
      if (!prevIn) {
        out.push(intersect(prev, curr));
      }
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
  }

  return out;
}

/**
 * Splits a single 3D triangle across uniform (cellSize x cellHeight x cellSize) grid planes
 * so every sub-triangle fits strictly inside its spatial grid cell with zero seams.
 *
 * @param {Object} v0 - { px, py, pz, nx, ny, nz, u, v }
 * @param {Object} v1
 * @param {Object} v2
 * @param {number} cellSize
 * @param {number} cellHeight
 * @returns {Array<{ gx: number, gy: number, gz: number, v0: Object, v1: Object, v2: Object }>}
 */
export function splitTriangleIntoGridCells(v0, v1, v2, cellSize = 12, cellHeight = 14) {
  const minX = Math.min(v0.px, v1.px, v2.px);
  const maxX = Math.max(v0.px, v1.px, v2.px);
  const minY = Math.min(v0.py, v1.py, v2.py);
  const maxY = Math.max(v0.py, v1.py, v2.py);
  const minZ = Math.min(v0.pz, v1.pz, v2.pz);
  const maxZ = Math.max(v0.pz, v1.pz, v2.pz);

  const gx0 = Math.floor((minX + 1e-5) / cellSize);
  const gx1 = Math.floor((maxX - 1e-5) / cellSize);
  const gy0 = Math.floor((minY + 1e-5) / cellHeight);
  const gy1 = Math.floor((maxY - 1e-5) / cellHeight);
  const gz0 = Math.floor((minZ + 1e-5) / cellSize);
  const gz1 = Math.floor((maxZ - 1e-5) / cellSize);

  const safeGx1 = Math.max(gx0, gx1);
  const safeGy1 = Math.max(gy0, gy1);
  const safeGz1 = Math.max(gz0, gz1);

  // Fast path: entire triangle already fits inside one grid cell
  if (gx0 === safeGx1 && gy0 === safeGy1 && gz0 === safeGz1) {
    return [{ gx: gx0, gy: gy0, gz: gz0, v0, v1, v2 }];
  }

  const results = [];
  const basePoly = [v0, v1, v2];

  // 1. Split along X planes
  const xStrips = [];
  if (gx0 === safeGx1) {
    xStrips.push({ gx: gx0, poly: basePoly });
  } else {
    let rem = basePoly;
    for (let gx = gx0; gx < safeGx1; gx++) {
      const splitX = (gx + 1) * cellSize;
      const left = clipPolygonAgainstAxisPlane(rem, 'x', splitX, false);
      if (left.length >= 3) xStrips.push({ gx, poly: left });
      rem = clipPolygonAgainstAxisPlane(rem, 'x', splitX, true);
      if (rem.length < 3) break;
    }
    if (rem.length >= 3) {
      xStrips.push({ gx: safeGx1, poly: rem });
    }
  }

  // 2. Split each X strip along Z planes
  const xzCells = [];
  for (let s = 0; s < xStrips.length; s++) {
    const strip = xStrips[s];
    if (gz0 === safeGz1) {
      xzCells.push({ gx: strip.gx, gz: gz0, poly: strip.poly });
    } else {
      let rem = strip.poly;
      for (let gz = gz0; gz < safeGz1; gz++) {
        const splitZ = (gz + 1) * cellSize;
        const back = clipPolygonAgainstAxisPlane(rem, 'z', splitZ, false);
        if (back.length >= 3) xzCells.push({ gx: strip.gx, gz, poly: back });
        rem = clipPolygonAgainstAxisPlane(rem, 'z', splitZ, true);
        if (rem.length < 3) break;
      }
      if (rem.length >= 3) {
        xzCells.push({ gx: strip.gx, gz: safeGz1, poly: rem });
      }
    }
  }

  // 3. Split along Y planes only if spanning vertically across cellHeight boundaries
  const xyzCells = [];
  for (let c = 0; c < xzCells.length; c++) {
    const cell = xzCells[c];
    if (gy0 === safeGy1) {
      xyzCells.push({ gx: cell.gx, gy: gy0, gz: cell.gz, poly: cell.poly });
    } else {
      let rem = cell.poly;
      for (let gy = gy0; gy < safeGy1; gy++) {
        const splitY = (gy + 1) * cellHeight;
        const lower = clipPolygonAgainstAxisPlane(rem, 'y', splitY, false);
        if (lower.length >= 3) xyzCells.push({ gx: cell.gx, gy, gz: cell.gz, poly: lower });
        rem = clipPolygonAgainstAxisPlane(rem, 'y', splitY, true);
        if (rem.length < 3) break;
      }
      if (rem.length >= 3) {
        xyzCells.push({ gx: cell.gx, gy: safeGy1, gz: cell.gz, poly: rem });
      }
    }
  }

  // 4. Fan-triangulate each convex sub-polygon
  for (let i = 0; i < xyzCells.length; i++) {
    const { gx, gy, gz, poly } = xyzCells[i];
    const p0 = poly[0];
    for (let k = 1; k < poly.length - 1; k++) {
      const p1 = poly[k];
      const p2 = poly[k + 1];
      // Skip degenerate zero-area sliver triangles
      const ax = p1.px - p0.px;
      const ay = p1.py - p0.py;
      const az = p1.pz - p0.pz;
      const bx = p2.px - p0.px;
      const by = p2.py - p0.py;
      const bz = p2.pz - p0.pz;
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      if (cx * cx + cy * cy + cz * cz > 1e-12) {
        results.push({ gx, gy, gz, v0: p0, v1: p1, v2: p2 });
      }
    }
  }

  return results;
}

/**
 * Spatial Grid Partitioner & Frustum Culling Manager for the Exterior Facility Map.
 * Subdivides large exterior meshes across small 3D spatial cells, batches static geometry per
 * (cell, material), partitions InstancedMeshes (fences), and provides zero-allocation per-frame culling.
 */
export class ExteriorSectionManager {
  /**
   * @param {Object} [options]
   * @param {number} [options.cellSize=12] - Width/depth of each exterior spatial section (meters)
   * @param {number} [options.cellHeight=14] - Height of each exterior spatial section (meters)
   */
  constructor(options = {}) {
    this.cellSize = options.cellSize ?? 12;
    this.cellHeight = options.cellHeight ?? 14;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'ExteriorSpatialSections';

    this.sections = new Map();
    this.sectionList = [];
    this.dynamicEntries = [];
    this.version = 0;

    this.lastStats = {
      totalSections: 0,
      visibleSections: 0,
      culledSections: 0,
      visibleMeshes: 0,
      totalMeshes: 0,
      visibleDynamic: 0,
      totalDynamic: 0
    };
  }

  markDirty() {
    this.version += 1;
  }

  _getCellCoords(x, y, z) {
    return {
      gx: Math.floor(x / this.cellSize),
      gy: Math.floor(y / this.cellHeight),
      gz: Math.floor(z / this.cellSize)
    };
  }

  _makeKey(gx, gy, gz) {
    return `${gx},${gy},${gz}`;
  }

  _getOrCreateSection(gx, gy, gz) {
    const key = this._makeKey(gx, gy, gz);
    let sec = this.sections.get(key);
    if (!sec) {
      const group = new THREE.Group();
      group.name = `ExtSection_${gx}_${gy}_${gz}`;
      sec = {
        key,
        gx,
        gy,
        gz,
        group,
        box: new THREE.Box3(),
        meshCount: 0,
        triCount: 0
      };
      this.sections.set(key, sec);
      this.sectionList.push(sec);
      this.rootGroup.add(group);
    }
    return sec;
  }

  /**
   * Partitions all static meshes under `staticRoot` into small (cellSize x cellHeight x cellSize)
   * spatial sections, splitting triangles across cell boundaries and merging per material inside each cell.
   *
   * Note: `staticRoot` itself is NOT modified structurally (its colliders remain 100% intact for raycasting);
   * instead `staticRoot.visible` is set to false so only the partitioned section meshes render.
   *
   * @param {THREE.Object3D} staticRoot
   * @param {Object} [options]
   * @param {Set<THREE.Object3D>} [options.excludeObjects]
   * @param {Function} [options.isShadowCasterFn] - (mesh, material) => boolean
   * @returns {number} Number of created/updated spatial sections
   */
  buildFromStaticRoot(staticRoot, options = {}) {
    if (!staticRoot) return 0;
    const excludeObjects = options.excludeObjects instanceof Set
      ? options.excludeObjects
      : new Set(options.excludeObjects || []);
    const isShadowCasterFn = options.isShadowCasterFn || ((mesh, mat) => {
      if (!mesh.castShadow) return false;
      const matName = (mat?.name || '').toLowerCase();
      const meshName = (mesh.name || '').toLowerCase();
      // Flat terrain/sand/earth/cables/wire don't need to cast expensive shadow-map geometry
      if (
        matName.includes('earth') ||
        matName.includes('sand') ||
        matName.includes('wire') ||
        matName.includes('cable') ||
        matName.includes('missif') ||
        meshName.includes('cube_earth') ||
        meshName.includes('cube.055_sand') ||
        meshName.includes('wire mesh')
      ) {
        return false;
      }
      return true;
    });

    staticRoot.updateMatrixWorld(true);

    // Map<sectionKey, Map<bucketKey, { material, castShadow, receiveShadow, positions[], normals[], uvs[], box }>>
    const cellBuckets = new Map();

    const getBucket = (gx, gy, gz, material, castShadow, receiveShadow) => {
      const cellKey = this._makeKey(gx, gy, gz);
      let matMap = cellBuckets.get(cellKey);
      if (!matMap) {
        matMap = { gx, gy, gz, buckets: new Map() };
        cellBuckets.set(cellKey, matMap);
      }
      const bucketKey = `${material.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
      let bucket = matMap.buckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          material,
          castShadow,
          receiveShadow,
          positions: [],
          normals: [],
          uvs: [],
          box: new THREE.Box3()
        };
        matMap.buckets.set(bucketKey, bucket);
      }
      return bucket;
    };

    staticRoot.traverse((child) => {
      if (!child.isMesh || excludeObjects.has(child)) return;
      if (child.material && child.material.visible === false) return;
      if (!child.geometry || !child.geometry.attributes.position) return;

      const geom = child.geometry;
      const posAttr = geom.attributes.position;
      const normAttr = geom.attributes.normal;
      const uvAttr = geom.attributes.uv;
      const indexAttr = geom.index;

      const worldMat = child.matrixWorld;
      const det = worldMat.determinant();
      const flipWinding = det < 0;
      _normalMatrix.getNormalMatrix(worldMat);

      const materials = Array.isArray(child.material) ? child.material : [child.material];
      const groups = (geom.groups && geom.groups.length > 0)
        ? geom.groups
        : [{ start: 0, count: indexAttr ? indexAttr.count : posAttr.count, materialIndex: 0 }];

      const readVertex = (vi) => {
        _v0.fromBufferAttribute(posAttr, vi).applyMatrix4(worldMat);
        if (normAttr) {
          _n0.fromBufferAttribute(normAttr, vi).applyMatrix3(_normalMatrix).normalize();
        } else {
          _n0.set(0, 1, 0);
        }
        const u = uvAttr ? uvAttr.getX(vi) : 0;
        const v = uvAttr ? uvAttr.getY(vi) : 0;
        return {
          px: _v0.x,
          py: _v0.y,
          pz: _v0.z,
          nx: _n0.x,
          ny: _n0.y,
          nz: _n0.z,
          u,
          v
        };
      };

      for (let g = 0; g < groups.length; g++) {
        const grp = groups[g];
        const mat = materials[grp.materialIndex] || materials[0];
        if (!mat || mat.visible === false) continue;

        const castShadow = isShadowCasterFn(child, mat);
        const receiveShadow = !!child.receiveShadow;

        const end = Math.min(grp.start + grp.count, indexAttr ? indexAttr.count : posAttr.count);
        for (let i = grp.start; i + 2 < end; i += 3) {
          const idx0 = indexAttr ? indexAttr.getX(i) : i;
          const idx1 = indexAttr ? indexAttr.getX(i + 1) : i + 1;
          const idx2 = indexAttr ? indexAttr.getX(i + 2) : i + 2;

          let a = readVertex(idx0);
          let b = readVertex(idx1);
          let c = readVertex(idx2);

          if (flipWinding) {
            const tmp = b;
            b = c;
            c = tmp;
          }

          // Compute geometric face normal if missing in source attribute
          if (!normAttr) {
            _v0.set(a.px, a.py, a.pz);
            _v1.set(b.px, b.py, b.pz);
            _v2.set(c.px, c.py, c.pz);
            _n1.subVectors(_v1, _v0);
            _n2.subVectors(_v2, _v0);
            _n0.crossVectors(_n1, _n2).normalize();
            a.nx = b.nx = c.nx = _n0.x;
            a.ny = b.ny = c.ny = _n0.y;
            a.nz = b.nz = c.nz = _n0.z;
          }

          const pieces = splitTriangleIntoGridCells(a, b, c, this.cellSize, this.cellHeight);
          for (let p = 0; p < pieces.length; p++) {
            const piece = pieces[p];
            const bucket = getBucket(piece.gx, piece.gy, piece.gz, mat, castShadow, receiveShadow);
            const verts = [piece.v0, piece.v1, piece.v2];
            for (let k = 0; k < 3; k++) {
              const vt = verts[k];
              bucket.positions.push(vt.px, vt.py, vt.pz);
              bucket.normals.push(vt.nx, vt.ny, vt.nz);
              bucket.uvs.push(vt.u, vt.v);
              _triBox.min.set(vt.px, vt.py, vt.pz);
              _triBox.max.set(vt.px, vt.py, vt.pz);
              bucket.box.union(_triBox);
            }
          }
        }
      }
    });

    // Materialize merged meshes inside each spatial section
    cellBuckets.forEach(({ gx, gy, gz, buckets }) => {
      const sec = this._getOrCreateSection(gx, gy, gz);
      buckets.forEach((bucket) => {
        if (bucket.positions.length === 0) return;

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
        geo.computeBoundingBox();
        geo.computeBoundingSphere();

        const mesh = new THREE.Mesh(geo, bucket.material);
        mesh.name = `ExtBatch_${gx}_${gy}_${gz}`;
        mesh.castShadow = bucket.castShadow;
        mesh.receiveShadow = bucket.receiveShadow;
        mesh.frustumCulled = true;

        sec.group.add(mesh);
        sec.meshCount += 1;
        sec.triCount += bucket.positions.length / 9;
        sec.box.union(bucket.box);
      });

      // Tiny 2cm padding prevents exact boundary epsilon popping
      if (!sec.box.isEmpty()) {
        sec.box.expandByScalar(0.02);
      }
    });

    // Keep original colliders functional while skipping double-rendering staticRoot
    staticRoot.visible = false;

    this._refreshStatsCounts();
    this.markDirty();
    return this.sectionList.length;
  }

  /**
   * Partitions InstancedMesh fence segments across spatial grid sections so looking at one corner
   * or straight down never draws the entire 254m perimeter fence.
   *
   * @param {Array<{ geometry: THREE.BufferGeometry, material: THREE.Material, castShadow?: boolean, receiveShadow?: boolean, name?: string }>} items
   * @param {THREE.Matrix4[]} matrices
   * @returns {THREE.InstancedMesh[]} Created instanced meshes (useful for later swapping placeholder -> GLB)
   */
  addInstancedItems(items, matrices) {
    if (!items || items.length === 0 || !matrices || matrices.length === 0) return [];

    // Group instance indices by cell based on instance translation
    const cellIndices = new Map();
    for (let i = 0; i < matrices.length; i++) {
      matrices[i].decompose(_instPos, _instQuat, _instScale);
      const { gx, gy, gz } = this._getCellCoords(_instPos.x, _instPos.y, _instPos.z);
      const key = this._makeKey(gx, gy, gz);
      let entry = cellIndices.get(key);
      if (!entry) {
        entry = { gx, gy, gz, indices: [] };
        cellIndices.set(key, entry);
      }
      entry.indices.push(i);
    }

    const created = [];

    cellIndices.forEach(({ gx, gy, gz, indices }) => {
      const sec = this._getOrCreateSection(gx, gy, gz);

      for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
        const item = items[itemIdx];
        if (!item.geometry || !item.material) continue;
        if (!item.geometry.boundingBox) item.geometry.computeBoundingBox();

        const inst = new THREE.InstancedMesh(item.geometry, item.material, indices.length);
        inst.name = item.name || `ExtInst_${gx}_${gy}_${gz}`;
        inst.castShadow = !!item.castShadow;
        inst.receiveShadow = item.receiveShadow !== false;
        inst.frustumCulled = true;

        for (let k = 0; k < indices.length; k++) {
          const mat = matrices[indices[k]];
          inst.setMatrixAt(k, mat);
          _worldBox.copy(item.geometry.boundingBox).applyMatrix4(mat);
          sec.box.union(_worldBox);
        }

        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();

        sec.group.add(inst);
        sec.meshCount += 1;
        created.push(inst);
      }

      if (!sec.box.isEmpty()) {
        sec.box.expandByScalar(0.05);
      }
    });

    this._refreshStatsCounts();
    this.markDirty();
    return created;
  }

  /**
   * Removes previously added temporary objects (e.g. procedural fence placeholders) from sections
   * and recalculates section bounding boxes.
   *
   * @param {THREE.Object3D[]} objects
   */
  removeSectionObjects(objects) {
    if (!objects || objects.length === 0) return;
    const toRemove = new Set(objects);

    for (let i = 0; i < this.sectionList.length; i++) {
      const sec = this.sectionList[i];
      let removedAny = false;
      for (let c = sec.group.children.length - 1; c >= 0; c--) {
        const child = sec.group.children[c];
        if (toRemove.has(child)) {
          sec.group.remove(child);
          sec.meshCount = Math.max(0, sec.meshCount - 1);
          removedAny = true;
        }
      }
      if (removedAny) {
        this._recomputeSectionBox(sec);
      }
    }

    this._refreshStatsCounts();
    this.markDirty();
  }

  _recomputeSectionBox(sec) {
    sec.box.makeEmpty();
    sec.group.updateMatrixWorld(true);
    for (let c = 0; c < sec.group.children.length; c++) {
      const child = sec.group.children[c];
      if (child.isInstancedMesh) {
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        const m = new THREE.Matrix4();
        for (let k = 0; k < child.count; k++) {
          child.getMatrixAt(k, m);
          _worldBox.copy(child.geometry.boundingBox).applyMatrix4(m);
          sec.box.union(_worldBox);
        }
      } else {
        _worldBox.setFromObject(child);
        if (!_worldBox.isEmpty()) sec.box.union(_worldBox);
      }
    }
    if (!sec.box.isEmpty()) {
      sec.box.expandByScalar(0.05);
    }
  }

  /**
   * Moves each child of a container group (such as individual blood splatter decals or corner fence posts)
   * into its matching spatial section so decals/props cull per small grid cell.
   *
   * @param {THREE.Object3D} containerGroup
   */
  partitionChildrenIntoSections(containerGroup) {
    if (!containerGroup) return;
    containerGroup.updateMatrixWorld(true);

    const children = [...containerGroup.children];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      // Skip invisible pure collider volumes (keep them on containerGroup so physics isn't affected)
      if (child.isMesh && child.material && child.material.visible === false) {
        continue;
      }

      _worldBox.setFromObject(child);
      if (_worldBox.isEmpty()) {
        child.getWorldPosition(_instPos);
        _worldBox.min.copy(_instPos).addScalar(-0.25);
        _worldBox.max.copy(_instPos).addScalar(0.25);
      }

      const center = _worldBox.getCenter(_instPos);
      const { gx, gy, gz } = this._getCellCoords(center.x, center.y, center.z);
      const sec = this._getOrCreateSection(gx, gy, gz);

      // Bake world transform into child local transform before reparenting to origin-aligned section group
      child.matrixWorld.decompose(child.position, child.quaternion, child.scale);
      sec.group.add(child);
      child.updateMatrixWorld(true);
      sec.meshCount += 1;
      sec.box.union(_worldBox);
      sec.box.expandByScalar(0.02);
    }

    this._refreshStatsCounts();
    this.markDirty();
  }

  /**
   * Registers an individual exterior assembly (e.g. DogCompanion, BreakerFusebox, exterior Door assemblies)
   * to be frustum-culled independently using a tight world Box3.
   *
   * @param {string} id
   * @param {THREE.Object3D} object
   * @param {Object} [options]
   * @param {boolean} [options.isDynamicPosition=false]
   * @param {number} [options.padding=0.35]
   * @param {THREE.Box3} [options.fixedBox]
   */
  registerDynamicObject(id, object, options = {}) {
    if (!object) return;
    const box = options.fixedBox ? options.fixedBox.clone() : new THREE.Box3();
    if (box.isEmpty()) {
      object.updateMatrixWorld(true);
      box.setFromObject(object);
      if (box.isEmpty()) {
        object.getWorldPosition(_instPos);
        box.setFromCenterAndSize(_instPos, new THREE.Vector3(2.2, 2.5, 2.2));
      } else {
        box.expandByScalar(options.padding ?? 0.35);
      }
    }

    this.dynamicEntries = this.dynamicEntries.filter((e) => e.id !== id);
    const entry = {
      id,
      object,
      box,
      isDynamicPosition: !!options.isDynamicPosition,
      padding: options.padding ?? 0.35,
      halfExtents: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
      hasLights: false,
      visualObjects: [],
      _cachedChildCount: -1
    };
    this._syncDynamicEntryNodes(entry);
    this.dynamicEntries.push(entry);
    this._refreshStatsCounts();
    this.markDirty();
  }

  _syncDynamicEntryNodes(entry) {
    if (!entry || !entry.object) return;
    let hasLights = false;
    const visuals = [];
    entry.object.traverse((child) => {
      if (child.isLight) {
        hasLights = true;
      } else if (child.isMesh || child.isSkinnedMesh || child.isSprite || child.isPoints || child.isLine) {
        if (child.material && child.material.visible === false) return;
        visuals.push(child);
      }
    });
    entry.hasLights = hasLights;
    entry.visualObjects = visuals;
    entry._cachedChildCount = entry.object.children.length;
  }

  /**
   * Refreshes the cached Box3 for a previously registered dynamic object (e.g. after async GLB load).
   * @param {string} id
   */
  refreshDynamicObjectBounds(id) {
    const entry = this.dynamicEntries.find((e) => e.id === id);
    if (!entry || !entry.object) return;
    entry.object.updateMatrixWorld(true);
    _worldBox.setFromObject(entry.object);
    if (!_worldBox.isEmpty()) {
      entry.box.copy(_worldBox).expandByScalar(entry.padding);
      entry.box.getSize(entry.halfExtents).multiplyScalar(0.5);
    }
    this._syncDynamicEntryNodes(entry);
    this.markDirty();
  }

  _refreshStatsCounts() {
    let totalMeshes = 0;
    for (let i = 0; i < this.sectionList.length; i++) {
      totalMeshes += this.sectionList[i].meshCount;
    }
    this.lastStats.totalSections = this.sectionList.length;
    this.lastStats.totalMeshes = totalMeshes;
    this.lastStats.totalDynamic = this.dynamicEntries.length;
  }

  /**
   * Pre-uploads all exterior section VBOs/VAOs and compiles every material shader program onto the GPU
   * in a single 1x1 offscreen scissor pass so rapid 180/360 mouse turns never hitch mid-frame.
   *
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   * @param {Object} [options]
   * @param {boolean} [options.isSoftwareGl=false]
   */
  warmUp(renderer, scene, camera, options = {}) {
    if (!renderer || !scene || !camera || this.sectionList.length === 0) return;

    const prevRootVisible = this.rootGroup.visible;
    const parentGroup = this.rootGroup.parent;
    const prevParentVisible = parentGroup ? parentGroup.visible : true;

    const prevSecVisible = new Array(this.sectionList.length);
    const modifiedCullMeshes = [];

    this.rootGroup.visible = true;
    if (parentGroup) parentGroup.visible = true;

    for (let i = 0; i < this.sectionList.length; i++) {
      const sec = this.sectionList[i];
      prevSecVisible[i] = sec.group.visible;
      sec.group.visible = true;
      for (let c = 0; c < sec.group.children.length; c++) {
        const child = sec.group.children[c];
        if (child.frustumCulled) {
          modifiedCullMeshes.push(child);
          child.frustumCulled = false;
        }
      }
    }

    const prevDynVisible = new Array(this.dynamicEntries.length);
    const prevDynVisualVisible = [];
    for (let i = 0; i < this.dynamicEntries.length; i++) {
      const entry = this.dynamicEntries[i];
      if (!entry.object) continue;
      if (entry.object.children.length !== entry._cachedChildCount) {
        this._syncDynamicEntryNodes(entry);
      }
      prevDynVisible[i] = entry.object.visible;
      entry.object.visible = true;
      for (let v = 0; v < entry.visualObjects.length; v++) {
        const node = entry.visualObjects[v];
        prevDynVisualVisible.push([node, node.visible, node.frustumCulled]);
        node.visible = true;
        node.frustumCulled = false;
      }
    }

    const prevTarget = renderer.getRenderTarget();
    renderer.getViewport(_prevViewport);
    renderer.getScissor(_prevScissor);
    const prevScissorTest = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;

    try {
      if (!options.isSoftwareGl && typeof renderer.compile === 'function') {
        renderer.compile(scene, camera);
      }

      // 1x1 pixel scissor render to default backbuffer compiles screen-target shaders & uploads all VBOs/VAOs
      renderer.setRenderTarget(null);
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.setViewport(0, 0, 1, 1);
      renderer.autoClear = true;
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = prevAutoClear;
      renderer.setViewport(_prevViewport);
      renderer.setScissor(_prevScissor);
      renderer.setScissorTest(prevScissorTest);
      renderer.setRenderTarget(prevTarget);

      for (let i = 0; i < modifiedCullMeshes.length; i++) {
        modifiedCullMeshes[i].frustumCulled = true;
      }
      for (let i = 0; i < prevDynVisualVisible.length; i++) {
        const [node, vis, fc] = prevDynVisualVisible[i];
        node.visible = vis;
        node.frustumCulled = fc;
      }
      for (let i = 0; i < this.dynamicEntries.length; i++) {
        const entry = this.dynamicEntries[i];
        if (entry.object) entry.object.visible = prevDynVisible[i];
      }
      for (let i = 0; i < this.sectionList.length; i++) {
        this.sectionList[i].group.visible = prevSecVisible[i];
      }
      this.rootGroup.visible = prevRootVisible;
      if (parentGroup) parentGroup.visible = prevParentVisible;
    }
  }

  /**
   * Performs per-frame spatial culling over every exterior section and dynamic exterior prop.
   * Keeps an immediate 360-degree turn-buffer ring around the player during horizontal look so fast
   * mouse flicks & running never stall or pop, while turning off everything outside frustum beyond
   * that ring (and strictly bypassing the ring when looking straight down so only feet-level cells show).
   *
   * @param {THREE.Frustum} frustum
   * @param {THREE.Vector3} cameraPos
   * @param {Object} [options]
   * @param {boolean} [options.isInsideAnyInterior=false]
   * @param {number} [options.maxDistance=240]
   * @param {number} [options.nearbyRadius=24]
   * @param {number} [options.frustumPadXZ=1.5]
   * @param {number} [options.cameraForwardY]
   */
  cull(frustum, cameraPos, options = {}) {
    const isInsideAnyInterior = !!options.isInsideAnyInterior;
    const maxDistance = options.maxDistance ?? 240;
    const isLookingDown = typeof options.cameraForwardY === 'number' && options.cameraForwardY <= -0.88;
    const nearbyRadius = isLookingDown ? 0 : (options.nearbyRadius ?? 24);
    const nearbyRadiusSq = nearbyRadius * nearbyRadius;
    const frustumPadXZ = isLookingDown ? 0 : (options.frustumPadXZ ?? 1.5);

    let visibleSections = 0;
    let culledSections = 0;
    let visibleMeshes = 0;

    for (let i = 0; i < this.sectionList.length; i++) {
      const sec = this.sectionList[i];
      if (isInsideAnyInterior || sec.box.isEmpty()) {
        sec.group.visible = false;
        culledSections++;
        continue;
      }

      const cx = cameraPos.x < sec.box.min.x ? sec.box.min.x : (cameraPos.x > sec.box.max.x ? sec.box.max.x : cameraPos.x);
      const cy = cameraPos.y < sec.box.min.y ? sec.box.min.y : (cameraPos.y > sec.box.max.y ? sec.box.max.y : cameraPos.y);
      const cz = cameraPos.z < sec.box.min.z ? sec.box.min.z : (cameraPos.z > sec.box.max.z ? sec.box.max.z : cameraPos.z);
      const dx = cx - cameraPos.x;
      const dy = cy - cameraPos.y;
      const dz = cz - cameraPos.z;
      const distSqXZ = dx * dx + dz * dz;
      const inNearRing = nearbyRadius > 0 && distSqXZ <= nearbyRadiusSq && Math.abs(dy) <= 18;

      let isVisible = false;
      if (inNearRing) {
        isVisible = true;
      } else if (distSqXZ + dy * dy <= maxDistance * maxDistance) {
        if (frustumPadXZ > 0) {
          _paddedBox.copy(sec.box);
          _paddedBox.min.x -= frustumPadXZ;
          _paddedBox.min.z -= frustumPadXZ;
          _paddedBox.max.x += frustumPadXZ;
          _paddedBox.max.z += frustumPadXZ;
          isVisible = frustum.intersectsBox(_paddedBox);
        } else {
          isVisible = frustum.intersectsBox(sec.box);
        }
      }

      sec.group.visible = isVisible;

      if (isVisible) {
        visibleSections++;
        visibleMeshes += sec.meshCount;
      } else {
        culledSections++;
      }
    }

    let visibleDynamic = 0;
    for (let i = 0; i < this.dynamicEntries.length; i++) {
      const entry = this.dynamicEntries[i];
      if (!entry.object) continue;

      if (entry.object.children.length !== entry._cachedChildCount) {
        this._syncDynamicEntryNodes(entry);
      }

      if (isInsideAnyInterior) {
        entry.object.visible = false;
        continue;
      }

      if (entry.isDynamicPosition) {
        entry.object.getWorldPosition(_instPos);
        _sizeVec.copy(entry.halfExtents).multiplyScalar(2);
        entry.box.setFromCenterAndSize(_instPos, _sizeVec);
      }

      const cx = cameraPos.x < entry.box.min.x ? entry.box.min.x : (cameraPos.x > entry.box.max.x ? entry.box.max.x : cameraPos.x);
      const cy = cameraPos.y < entry.box.min.y ? entry.box.min.y : (cameraPos.y > entry.box.max.y ? entry.box.max.y : cameraPos.y);
      const cz = cameraPos.z < entry.box.min.z ? entry.box.min.z : (cameraPos.z > entry.box.max.z ? entry.box.max.z : cameraPos.z);
      const dx = cx - cameraPos.x;
      const dy = cy - cameraPos.y;
      const dz = cz - cameraPos.z;
      const distSqXZ = dx * dx + dz * dz;
      const inNearRing = nearbyRadius > 0 && distSqXZ <= nearbyRadiusSq && Math.abs(dy) <= 18;
      const inView = inNearRing || ((distSqXZ + dy * dy <= maxDistance * maxDistance) && frustum.intersectsBox(entry.box));

      if (entry.hasLights) {
        // Keep parent group active outdoors so PointLight count stays constant (zero shader recompiles on turns),
        // while culling every visible mesh/sprite descendant outside FOV.
        entry.object.visible = true;
        for (let v = 0; v < entry.visualObjects.length; v++) {
          entry.visualObjects[v].visible = inView;
        }
      } else {
        entry.object.visible = inView;
      }
      if (inView) visibleDynamic++;
    }

    this.lastStats.totalSections = this.sectionList.length;
    this.lastStats.visibleSections = visibleSections;
    this.lastStats.culledSections = culledSections;
    this.lastStats.visibleMeshes = visibleMeshes;
    this.lastStats.visibleDynamic = visibleDynamic;
    this.lastStats.totalDynamic = this.dynamicEntries.length;

    return { ...this.lastStats };
  }
}
