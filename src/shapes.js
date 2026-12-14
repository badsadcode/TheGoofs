// Geometry helpers. Everything returns a BufferGeometry positioned in world (rest-pose) space.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export { v3 };

// Segment counts honour the style: lowpoly gets chunky facets.
export class ShapeKit {
  constructor(style, detail = 1) {
    this.style = style;
    const d = Math.max(0.05, Number(detail) || 1);
    this.seg = style === 'lowpoly' ? Math.max(3, Math.round(7 * d)) : Math.max(4, Math.round(18 * d));
    this.ring = style === 'lowpoly' ? Math.max(3, Math.round(5 * d)) : Math.max(4, Math.round(10 * d));
  }

  // Small parts don't need as many segments as a big belly.
  segFor(size, base = this.seg) {
    const f = Math.min(1, Math.sqrt(Math.abs(size) / 0.15));
    return Math.max(this.style === 'lowpoly' ? 3 : 6, Math.round(base * f));
  }

  sphere(rx, ry = rx, rz = rx, seg) {
    if (this.style === 'blocky') return new THREE.BoxGeometry(2 * rx, 2 * ry, 2 * rz);
    seg ??= this.segFor(Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rz)));
    const g = new THREE.SphereGeometry(1, seg, Math.max(3, Math.round(seg * 0.7)));
    g.scale(rx, ry, rz);
    return g;
  }

  // Partial sphere (e.g. lower half for mouths, upper half for hats/lids)
  dome(rx, ry, rz, thetaStart = 0, thetaLen = Math.PI / 2, seg) {
    seg ??= this.segFor(Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rz)));
    const g = new THREE.SphereGeometry(1, seg, Math.max(2, Math.round(seg * 0.35)), 0, Math.PI * 2, thetaStart, thetaLen);
    g.scale(rx, ry, rz);
    return g;
  }

  box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

  cyl(rTop, rBot, h, seg, open = false) {
    if (this.style === 'blocky') return new THREE.BoxGeometry(2 * Math.max(rTop, rBot), h, 2 * Math.max(rTop, rBot));
    seg ??= this.segFor(Math.max(Math.abs(rTop), Math.abs(rBot)), this.seg);
    return new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  }

  cone(r, h, seg) {
    if (this.style === 'blocky') return pyramid(r, h);
    seg ??= this.segFor(Math.max(Math.abs(r), Math.abs(h) * 0.3), this.ring);
    return new THREE.ConeGeometry(r, h, seg);
  }

  torus(r, tube, arc = Math.PI * 2) {
    const radial = Math.max(3, Math.round(this.ring * 0.6));
    const tubular = this.segFor(Math.abs(r) * (arc / Math.PI), this.seg * 1.5);
    return new THREE.TorusGeometry(r, tube, radial, tubular, arc);
  }

  // Lathe around Y from a radius profile r(v), v in [0,1] mapped to y in [0,h].
  lathe(profile, h, steps = this.seg) {
    if (this.style === 'blocky') {
      // Blocky approximation: stack of boxes following the profile
      const n = Math.max(2, Math.round(steps / 5));
      const parts = [];
      for (let i = 0; i < n; i++) {
        const v = (i + 0.5) / n;
        const r = Math.max(0.0001, Math.abs(profile(v)));
        const b = new THREE.BoxGeometry(2 * r, h / n, 2 * r);
        b.translate(0, v * h, 0);
        parts.push(b);
      }
      return mergeSimple(parts);
    }
    const pts = [];
    const n = Math.max(4, steps);
    for (let i = 0; i <= n; i++) {
      const v = i / n;
      pts.push(new THREE.Vector2(i === 0 || i === n ? 0 : profile(v), v * h));
    }
    return new THREE.LatheGeometry(pts, this.seg);
  }

  // Cylinder/box stretched between two points.
  between(a, b, ra, rb = ra) {
    const dir = v3().subVectors(b, a);
    const len = dir.length() || 1e-4;
    const g = this.cyl(rb, ra, len);
    orient(g, UP, dir.normalize());
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return g;
  }
}

export function pyramid(r, h) {
  const g = new THREE.ConeGeometry(r, h, 4);
  g.rotateY(Math.PI / 4);
  return g;
}

// Rotate geometry so that `from` direction maps onto `to`.
export function orient(g, from, to) {
  const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  g.applyQuaternion(q);
  return g;
}

// Place a feature built facing +Z at a surface point with normal n.
export function placeOnSurface(g, p, n, spin = 0) {
  if (spin) g.rotateZ(spin);
  // Keep "up" roughly up: first yaw/pitch toward the normal, avoiding roll.
  const yaw = Math.atan2(n.x, n.z);
  const pitch = -Math.asin(THREE.MathUtils.clamp(n.y, -1, 1));
  g.rotateX(pitch);
  g.rotateY(yaw);
  g.translate(p.x, p.y, p.z);
  return g;
}

// Bend geometry along X as it rises in Y (horns, tentacle-ish props).
export function bend(g, amount, height) {
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + height / 2) / height;
    pos.setX(i, pos.getX(i) + amount * t * t * height);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

// Displace vertices along normals with a noise function (lumpy organic look).
export function lumpify(g, amount, noise) {
  if (!amount) return g;
  const pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = amount * noise(x, y, z);
    pos.setXYZ(i, x + nor.getX(i) * d, y + nor.getY(i) * d, z + nor.getZ(i) * d);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

// Merge plain geometries (position/normal/uv only) — used inside shape builders.
export function mergeSimple(list) {
  let vCount = 0, iCount = 0;
  const norm = list.map((g) => {
    const geo = g.index ? g : withIndex(g);
    vCount += geo.attributes.position.count;
    iCount += geo.index.count;
    return geo;
  });
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of norm) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (vo + i) * 3);
      if (n) nor.set([n.getX(i), n.getY(i), n.getZ(i)], (vo + i) * 3);
      if (u) uv.set([u.getX(i), u.getY(i)], (vo + i) * 2);
    }
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.getX(i) + vo;
    vo += p.count; io += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function withIndex(g) {
  if (g.index) return g;
  const n = g.attributes.position.count;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// Smooth bendy tube through a chain of points, skinned across bones.
// points[i] is driven by bones[i]; rings blend between neighbours => rubber-hose joints.
export function tubeChain(points, radii, bones, radialSegs = 10, ringsPerSeg = 6) {
  const nSeg = points.length - 1;
  const positions = [], normals = [], uvs = [], skinIdx = [], skinW = [], index = [];
  const rings = [];
  for (let k = 0; k < nSeg; k++) {
    const last = k === nSeg - 1;
    const steps = ringsPerSeg + (last ? 1 : 0);
    for (let s = 0; s < steps; s++) {
      const t = s / ringsPerSeg;
      const c = v3().lerpVectors(points[k], points[k + 1], t);
      const r = THREE.MathUtils.lerp(radii[k], radii[k + 1], t);
      // weights: blend with previous bone near start, next bone past the middle
      let w;
      if (t < 0.5 && k > 0) w = [[bones[k], 0.5 + t], [bones[k - 1], 0.5 - t]];
      else if (t >= 0.5) w = [[bones[k], 1.5 - t], [bones[k + 1], t - 0.5]];
      else w = [[bones[k], 1], [bones[k], 0]];
      rings.push({ c, r, w, k, t });
    }
  }
  // parallel-transport frames
  let prevN = null;
  rings.forEach((ring, i) => {
    const a = rings[Math.max(0, i - 1)].c, b = rings[Math.min(rings.length - 1, i + 1)].c;
    const T = v3().subVectors(b, a);
    if (T.lengthSq() < 1e-12) T.set(0, -1, 0);
    T.normalize();
    let N;
    if (!prevN) {
      N = Math.abs(T.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
      N.sub(T.clone().multiplyScalar(N.dot(T))).normalize();
    } else {
      N = prevN.clone().sub(T.clone().multiplyScalar(prevN.dot(T)));
      if (N.lengthSq() < 1e-8) N = v3(1, 0, 0);
      N.normalize();
    }
    prevN = N;
    const B = v3().crossVectors(T, N);
    for (let j = 0; j <= radialSegs; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      const dir = N.clone().multiplyScalar(Math.cos(ang)).addScaledVector(B, Math.sin(ang));
      positions.push(ring.c.x + dir.x * ring.r, ring.c.y + dir.y * ring.r, ring.c.z + dir.z * ring.r);
      normals.push(dir.x, dir.y, dir.z);
      uvs.push(j / radialSegs, i / (rings.length - 1));
      skinIdx.push(ring.w[0][0], ring.w[1][0], 0, 0);
      skinW.push(ring.w[0][1], ring.w[1][1], 0, 0);
    }
  });
  const stride = radialSegs + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j, b = a + stride, c = b + 1, d = a + 1;
      index.push(a, b, d, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  g.setIndex(index);
  return g;
}

export { UP, FWD };
