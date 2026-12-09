/* Original source and licensing: see the shoreline credits shipped with this scene.
 * Each leaf vertex is fitted to the real cliff face rather than projecting a painted green wall.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SinAbzuShoreFoliage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const FILE = 'assets/abzu/m1/m1-shore-foliage.glb';
  const SHRUBS = ['ShoreHosta', 'ShoreFernA', 'ShoreFernB'];
  const CELL = 88;
  const PI2 = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const num = (v, otherwise) => Number.isFinite(v) ? v : otherwise;
  const hash = (x, z) => {
    const n = Math.sin(x * 17.51 + z * 41.29 + 24.9) * 43173.28;
    return n - Math.floor(n);
  };
  function plan({ patches = [], surface, blocked = () => false, waterY = 0 } = {}) {
    const planted = [];
    for (const patch of patches) {
      if (planted.length >= 108) break;
      if (!patch || !Number.isFinite(patch.x) || !Number.isFinite(patch.z)) continue;
      const { x, z } = patch;
      const h = hash(x, z);
      const isIvy = patch.kind === 'ivy';
      const yaw = num(patch.yaw, h * PI2);
      const width = clamp(num(patch.width, isIvy ? 2.8 : 1.4), 0.4, isIvy ? 8.5 : 4.4);
      if (planted.some(p => p.kind === (isIvy ? 'ivy' : 'shrub') && Math.hypot(x - p.x, z - p.z) < .76 &&
          (!isIvy || Math.abs(p.y - patch.y) < 1.1))) continue;
      if (isIvy) {
        if (typeof patch.project !== 'function' || !Number.isFinite(patch.y) || patch.y < waterY + .3 ||
          blocked(x, z, patch.y)) continue;
        planted.push({ x, y: patch.y, z, yaw, width, kind: 'ivy', blocked, waterY,
          height: clamp(num(patch.height, width * .69), .45, 7.7), strand: !!patch.strand || h > .60,
          project: patch.project });
      } else if ((typeof patch.surface === 'function' || typeof surface === 'function')) {
        const floor = patch.surface || surface;
        const y = floor(x, z), r = clamp(width * .10, .16, .30);
        if (!Number.isFinite(y) || y < waterY + .08 || blocked(x, z, y)) continue;
        const samples = [[-r, 0], [r, 0], [0, -r], [0, r]].map(([a, b]) => floor(x + a, z + b));
        if (samples.some(s => !Number.isFinite(s) || s < waterY || Math.abs(y - s) > .58)) continue;
        const variant = Math.round(num(patch.variant, Math.floor(h * 3)));
        planted.push({ x, y, z, yaw, width, kind: 'shrub', variant: ((variant % 3) + 3) % 3 });
      }
    }
    return planted;
  }

  function extract(gltf) {
    const nodes = {};
    const materials = new Set();
    const textures = new Set();
    const geometries = new Set();
    gltf.scene.traverse(obj => {
      if (!obj.isMesh || !obj.geometry) return;
      geometries.add(obj.geometry);
      for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (!material) continue;
        materials.add(material);
        if (material.map) textures.add(material.map);
      }
      if (!obj.geometry.attributes.position || !obj.geometry.attributes.uv) return;
      obj.geometry.computeBoundingBox();
      nodes[obj.name] = obj.geometry;
    });
    return { nodes, map: textures.values().next().value, dispose() {
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const texture of textures) texture.dispose();
    } };
  }

  function appendGeo(geo, mapVertex, batch) {
    if (!geo) return 0;
    const { position, uv } = geo.attributes;
    const mapped = new Array(position.count);
    const remap = new Int32Array(position.count).fill(-1);
    const initial = batch.indices.length;
    const idx = geo.index;
    const add = i => {
      if (remap[i] !== -1) return remap[i];
      remap[i] = batch.positions.length / 3;
      batch.positions.push(...mapped[i]);
      batch.uvs.push(uv.getX(i), uv.getY(i));
      return remap[i];
    };
    const iAt = i => idx ? idx.getX(i) : i;
    const edgeValid = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= 2.9;
    for (let i = 0, count = idx ? idx.count : position.count; i + 2 < count; i += 3) {
      const a = iAt(i), b = iAt(i + 1), c = iAt(i + 2);
      for (const j of [a, b, c]) if (mapped[j] === undefined) {
        mapped[j] = mapVertex(position.getX(j), position.getY(j), position.getZ(j), geo.boundingBox) || null;
      }
      if (mapped[a] && mapped[b] && mapped[c] && edgeValid(mapped[a], mapped[b]) &&
          edgeValid(mapped[a], mapped[c]) && edgeValid(mapped[b], mapped[c])) {
        batch.indices.push(add(a), add(b), add(c));
      }
    }
    return (batch.indices.length - initial) / 3;
  }

  function build(T, lib, planting, { mobile = false } = {}) {
    const group = new T.Group();
    group.name = 'AbzuShoreFoliage';
    const stats = { shrubs: 0, ivy: 0, triangles: 0, batches: 0, visible: 0 };
    const cells = new Map();
    let budget = mobile ? 30000 : 42000;
    const drawLimit = mobile ? 210 : 300;
    const mat = new T.MeshLambertMaterial({ map: lib.map, color: 0xf0efd7,
      emissive: 0x407337, emissiveMap: lib.map, emissiveIntensity: .63, side: T.DoubleSide, alphaTest: .40, transparent: false });
    for (const p of planting) {
      if (budget < 12) break;
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL), cell = cx + ':' + cz;
      const batch = cells.get(cell) || { cx, cz, positions: [], uvs: [], indices: [] };
      const co = Math.cos(p.yaw), si = Math.sin(p.yaw);
      let placed = 0;
      if (p.kind === 'ivy') {
        const models = p.strand ? (budget >= 2106 && hash(p.x,p.z)>.78 ? ['ShoreIvyStrand', 'ShoreIvyBranch'] :
          budget >= 290 ? ['ShoreIvyStrand'] : []) : !lib.nodes.ShoreIvyStrand && budget >= 1026 ? ['ShoreIvyMat'] : budget >= 2106 ? ['ShoreIvyStrand', 'ShoreIvyBranch'] : budget >= 290 ? ['ShoreIvyStrand'] : [];
        const cache = new Map();
        for (const name of models) placed += appendGeo(lib.nodes[name], (x, y, z, bb) => {
          const strand = name !== 'ShoreIvyMat';
          const lateral = strand ? x / 3.8 * p.width : (x - (bb.min.x + bb.max.x) / 2) /
            Math.max(.001, bb.max.x - bb.min.x) * p.width;
          const drop = strand ? (.59 - y) / 1.66 * p.height : (bb.max.y - y) /
            Math.max(.001, bb.max.y - bb.min.y) * p.height;
          const bx = p.x + co * lateral, bz = p.z - si * lateral, by = p.y - drop;
          const key = Math.round(bx * 40) + ':' + Math.round(by * 40) + ':' + Math.round(bz * 40);
          if (!cache.has(key)) cache.set(key, p.project(bx, by, bz));
          const hit = cache.get(key);
          if (!hit) return null;
          const hx = hit.x ?? hit[0], hy = hit.y ?? hit[1], hz = hit.z ?? hit[2];
          if (![hx, hy, hz].every(Number.isFinite) || Math.abs(hy - by) > .8 ||
              Math.hypot(hx - bx, hz - bz) > 8 || hy <= p.waterY + .05 || p.blocked(hx, hz, hy)) return null;
          const lift = clamp(.10 + z * 1.15, .045, .46);
          return [hx + si * lift, hy, hz + co * lift];
        }, batch);
        if (placed > 0) stats.ivy++;
      } else {
        placed = appendGeo(lib.nodes[SHRUBS[p.variant]], (x, y, z, bb) => {
          const scale = p.width / Math.max(.05, bb.max.x - bb.min.x, bb.max.z - bb.min.z);
          return [p.x + (x * co + z * si) * scale, p.y + y * scale - .021, p.z + (z * co - x * si) * scale];
        }, batch);
        if (placed > 0) stats.shrubs++;
      }
      stats.triangles += placed;
      // Keep a conservative reserve for new ledges and prevent a pathological art packet from spamming draws.
      budget -= placed;
      if (placed) cells.set(cell, batch);
    }

    const meshes = [];
    for (const { cx, cz, positions, uvs, indices } of cells.values()) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new T.Mesh(geo, mat);
      mesh.name = 'AbzuShoreLeafCluster_' + cx + '_' + cz;
      group.add(mesh);
      meshes.push(mesh);
    }
    stats.batches = stats.visible = meshes.length;
    const update = (x, z) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      stats.visible = 0;
      for (const m of meshes) {
        const b = m.geometry.boundingSphere;
        m.visible = Math.hypot(x - b.center.x, z - b.center.z) <= drawLimit + b.radius + (m.visible ? 13 : 0);
        if (m.visible) stats.visible++;
      }
    };
    return { group, stats, update, dispose() {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) m.geometry.dispose();
      group.clear();
      mat.dispose();
    } };
  }

  async function mount(T, { asset, planting = [], mobile = false, gltf } = {}) {
    if (!planting.length) return null;
    if (!gltf && (typeof asset !== 'function' || !T.GLTFLoader)) return null;
    const lib = extract(gltf || await new T.GLTFLoader().loadAsync(asset(FILE)));
    if (!lib.map) { lib.dispose(); return null; }
    try {
      const out = build(T, lib, planting, { mobile });
      const dispose = out.dispose;
      let disposed = false;
      out.dispose = () => {
        if (disposed) return;
        disposed = true;
        dispose();
        lib.dispose();
      };
      return out;
    } catch (err) {
      lib.dispose();
      throw err;
    }
  }
  return { FILE, plan, mount };
});
