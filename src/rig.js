// Rig: collects bones (in world rest space) and skinned parts, then bakes a single
// SkinnedMesh (one geometry, one material group per material) + Skeleton.
// All bones have identity rest rotation, which keeps procedural animation simple:
// a bone's animated quaternion is just "how much it's rotated from rest".
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { withIndex } from './shapes.js';
import { polygonize } from './sdf.js';

export class Rig {
  constructor() {
    this.bones = [];              // { name, parent, world: Vector3 }
    this.index = new Map();       // name -> index
    this.parts = [];              // { geo, mat }
    this.sdf = [];                // SDF primitives (melty style), meshed at build time
    this.meta = {
      root: null, hips: null, spine: null, chest: null, neck: null, head: null,
      legs: [], arms: [], chains: [], wings: [], wheels: [], eyes: [], mouth: null,
      spinners: [], tentacles: [], tails: [], bodyPlan: 'upright', locomotion: 'legs',
      height: 1, scale: 1,
    };
  }

  bone(name, parent, world) {
    let n = name, i = 2;
    while (this.index.has(n)) n = `${name}_${i++}`;
    this.index.set(n, this.bones.length);
    this.bones.push({ name: n, parent, world: world.clone() });
    return n;
  }

  world(name) { return this.bones[this.index.get(name)].world.clone(); }
  idx(name) { return this.index.get(name); }

  // Rigid part: every vertex follows one bone.
  add(geo, boneName, mat) {
    if (!geo) return;
    const g = clean(geo);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const b = this.idx(boneName) ?? 0;
    for (let i = 0; i < n; i++) { si[i * 4] = b; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    this.parts.push({ geo: g, mat });
  }

  // Part that already carries skinIndex/skinWeight (tube chains).
  addSkinned(geo, mat) {
    const si = geo.getAttribute('skinIndex'), sw = geo.getAttribute('skinWeight');
    const g = clean(geo);
    g.setAttribute('skinIndex', si);
    g.setAttribute('skinWeight', sw);
    this.parts.push({ geo: g, mat });
  }

  // Part weighted smoothly along an axis between several bones (torsos).
  // stops: [{ bone, at }] where `at` is the distance along `axis` from `origin`.
  addAlong(geo, mat, origin, axis, stops) {
    const g = clean(geo);
    const pos = g.attributes.position, n = pos.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const p = new THREE.Vector3();
    const sorted = [...stops].sort((a, b) => a.at - b.at);
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i).sub(origin);
      const s = p.dot(axis);
      let a = sorted[0], b = sorted[0], t = 0;
      if (s >= sorted[sorted.length - 1].at) { a = b = sorted[sorted.length - 1]; }
      else if (s > sorted[0].at) {
        for (let j = 0; j < sorted.length - 1; j++) {
          if (s >= sorted[j].at && s <= sorted[j + 1].at) {
            a = sorted[j]; b = sorted[j + 1];
            t = (s - a.at) / Math.max(1e-6, b.at - a.at);
            break;
          }
        }
      }
      t = t * t * (3 - 2 * t); // smoothstep => softer bends
      si[i * 4] = this.idx(a.bone); sw[i * 4] = 1 - t;
      si[i * 4 + 1] = this.idx(b.bone); sw[i * 4 + 1] = t;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    this.parts.push({ geo: g, mat });
  }

  // Bake everything. `materials` is { key: Material }. Returns { group, mesh, skeleton }.
  // Melty style: register a distance-field primitive (see sdf.js).
  addSdf(prim) { if (prim) this.sdf.push(prim); }

  build(materials, scale = 1, { flat = false, sdf = null } = {}) {
    if (this.sdf.length) {
      const geo = polygonize(this.sdf, { ...sdf, boneIndex: (name) => this.idx(name) });
      if (geo) { this.sdfInfo = geo.userData.sdf; this.addSkinned(geo, 'skin'); }
    }
    const k = Number.isFinite(scale) ? scale : 1;
    const bones = this.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
    const group = new THREE.Group();
    this.bones.forEach((b, i) => {
      const local = b.world.clone();
      if (b.parent) local.sub(this.bones[this.idx(b.parent)].world);
      bones[i].position.copy(local.multiplyScalar(k));
      if (b.parent) bones[this.idx(b.parent)].add(bones[i]); else group.add(bones[i]);
    });

    // group parts by material, preserving a stable material order
    const keys = [...new Set(this.parts.map((p) => p.mat))].filter((m) => materials[m]);
    const perMat = keys.map((key) => {
      const list = this.parts.filter((p) => p.mat === key).map((p) => p.geo);
      return mergeGeometries(list, false);
    });
    let geo = mergeGeometries(perMat, true);
    if (!geo) geo = new THREE.BufferGeometry();
    geo.scale(k, k, k);
    if (k < 0) flipWinding(geo);
    normalizeNormals(geo);
    tidySkin(geo);
    geo.deleteAttribute('uv'); // no textures; UVs from mixed primitives would be meaningless
    if (flat) {
      geo = geo.toNonIndexed();
      geo.computeVertexNormals();
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new THREE.SkinnedMesh(geo, keys.map((key) => materials[key]));
    mesh.name = 'Goof_Mesh';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // animated bounds go wild with happy accidents
    group.add(mesh);
    group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    mesh.bind(skeleton);
    return { group, mesh, skeleton, bones };
  }
}

// Normalise attributes so every part merges cleanly: indexed, position/normal/uv only.
function clean(geo) {
  let g = geo.index ? geo : withIndex(geo);
  const out = new THREE.BufferGeometry();
  const pos = g.getAttribute('position');
  out.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(pos.array), 3));
  let nor = g.getAttribute('normal');
  if (!nor) { g.computeVertexNormals(); nor = g.getAttribute('normal'); }
  out.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from(nor.array), 3));
  const uv = g.getAttribute('uv');
  out.setAttribute('uv', uv ? new THREE.Float32BufferAttribute(Array.from(uv.array), 2)
    : new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
  out.setIndex(new THREE.Uint32BufferAttribute(Array.from(g.index.array), 1));
  return out;
}

function flipWinding(geo) {
  if (!geo.index) return;
  const a = geo.index.array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  geo.index.needsUpdate = true;
}

// Degenerate parts (zero-size sliders!) can leave zero/odd normals; glTF wants unit length.
function normalizeNormals(geo) {
  const n = geo.getAttribute('normal');
  if (!n) return;
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    const l = v.length();
    if (!Number.isFinite(l) || l < 1e-8) v.set(0, 1, 0); else v.divideScalar(l);
    n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
}

// glTF validators want unused joint slots to be 0, and each joint listed once per vertex.
function tidySkin(geo) {
  const j = geo.getAttribute('skinIndex'), w = geo.getAttribute('skinWeight');
  for (let i = 0; i < j.count; i++) {
    const js = [j.getX(i), j.getY(i), j.getZ(i), j.getW(i)];
    const ws = [w.getX(i), w.getY(i), w.getZ(i), w.getW(i)];
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
      if (ws[b] > 0 && js[a] === js[b]) { ws[a] += ws[b]; ws[b] = 0; }
    }
    // sort by weight so the dominant joint comes first
    const pairs = js.map((jj, k) => [ws[k] > 0 ? jj : 0, ws[k]]).sort((a, b) => b[1] - a[1]);
    const sum = pairs.reduce((s, p) => s + p[1], 0) || 1;
    j.setXYZW(i, pairs[0][0], pairs[1][0], pairs[2][0], pairs[3][0]);
    w.setXYZW(i, pairs[0][1] / sum, pairs[1][1] / sum, pairs[2][1] / sum, pairs[3][1] / sum);
  }
  j.needsUpdate = w.needsUpdate = true;
}
