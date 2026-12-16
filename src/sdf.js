// Signed distance field ("melty" style).
// Flesh parts are registered as SDF primitives, blended with a smooth-min kernel ("goo"),
// then meshed with naive surface nets. Each vertex is skinned by blending the bone weights
// of the primitives it is closest to, so goo between an arm and a torso bends sensibly.
//
// Distances are in builder base units (before the overall height scale).
import * as THREE from 'three';

// Polynomial smooth minimum (the blending "kernel"). k = blend radius.
export function smin(a, b, k) {
  if (!(k > 1e-6)) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const pos = (v) => Math.max(1e-4, Math.abs(v));
const constWeights = (w) => () => w;

// ---------------------------------------------------------------------------
// Primitives: { dist(x,y,z), min:[x,y,z], max:[x,y,z], weights(x,y,z) -> [[bone, w], ...] }
// Bones are referenced by name; polygonize() resolves them.

export function ellipsoid(c, r, weights) {
  const rx = pos(r.x), ry = pos(r.y), rz = pos(r.z), m = Math.min(rx, ry, rz);
  return {
    dist(x, y, z) {
      const px = x - c.x, py = y - c.y, pz = z - c.z;
      const k0 = Math.hypot(px / rx, py / ry, pz / rz);
      const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
      return k1 < 1e-12 ? -m : (k0 * (k0 - 1)) / k1;
    },
    min: [c.x - rx, c.y - ry, c.z - rz], max: [c.x + rx, c.y + ry, c.z + rz],
    weights: typeof weights === 'function' ? weights : constWeights(weights),
  };
}

// Capsule with different radii at each end (Inigo Quilez's exact round cone).
// weightsAt(t) gets t in [0,1] along a->b so chains can blend bones like the hose tubes.
export function roundCone(a, b, r1, r2, weightsAt) {
  r1 = pos(r1); r2 = pos(r2);
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / Math.max(l2, 1e-12);
  const degenerate = l2 < 1e-10 || a2 <= 1e-10; // one sphere swallows the other
  const R = Math.max(r1, r2);
  return {
    dist(x, y, z) {
      const pax = x - a.x, pay = y - a.y, paz = z - a.z;
      if (degenerate) {
        return Math.min(Math.hypot(pax, pay, paz) - r1, Math.hypot(x - b.x, y - b.y, z - b.z) - r2);
      }
      const yy = pax * bax + pay * bay + paz * baz;
      const zz = yy - l2;
      const xvx = pax * l2 - bax * yy, xvy = pay * l2 - bay * yy, xvz = paz * l2 - baz * yy;
      const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
      const y2 = yy * yy * l2, z2 = zz * zz * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
    },
    min: [Math.min(a.x, b.x) - R, Math.min(a.y, b.y) - R, Math.min(a.z, b.z) - R],
    max: [Math.max(a.x, b.x) + R, Math.max(a.y, b.y) + R, Math.max(a.z, b.z) + R],
    weights(x, y, z) {
      const t = l2 < 1e-12 ? 0 : THREE.MathUtils.clamp(((x - a.x) * bax + (y - a.y) * bay + (z - a.z) * baz) * il2, 0, 1);
      return weightsAt(t);
    },
  };
}

// Solid of revolution: profile(v) (v in [0,1] along local +Y, length len) gives the radius
// multiplier; halfW/halfD scale the cross-section. Distance is measured in the meridian
// plane to the profile polyline, so it is smooth (no ribbing) and close to metric.
// origin + quat map local -> world (the torso frame, or identity for heads).
// squareness: 2 = round cross-section, higher = rounded square (box torsos).
export function lathe(origin, quat, len, halfW, halfD, profile, weights, squareness = 2, steps = 32) {
  len = pos(len); halfW = pos(halfW); halfD = pos(halfD);
  const m = Math.min(halfW, halfD);
  const inv = quat.clone().invert();
  // meridian polyline from the bottom pole, up the profile, to the top pole
  const pts = [[0, 0]];
  let maxR = 0;
  for (let i = 0; i <= steps; i++) {
    const v = i / steps, r = Math.max(0, Math.abs(profile(v)));
    maxR = Math.max(maxR, r);
    pts.push([r * m, v * len]);
  }
  pts.push([0, len]);
  const rAt = (y) => {
    const f = THREE.MathUtils.clamp(y / len, 0, 1) * steps, i = Math.min(steps - 1, Math.floor(f)), t = f - i;
    return pts[i + 1][0] * (1 - t) + pts[i + 2][0] * t;
  };
  const tmp = new THREE.Vector3();
  const local = (x, y, z) => tmp.set(x - origin.x, y - origin.y, z - origin.z).applyQuaternion(inv);
  // world bounds from the 8 corners of the local box
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const cx of [-1, 1]) for (const cy of [0, 1]) for (const cz of [-1, 1]) {
    const w = new THREE.Vector3(cx * halfW * maxR, cy * len, cz * halfD * maxR).applyQuaternion(quat).add(origin);
    [w.x, w.y, w.z].forEach((val, a) => { min[a] = Math.min(min[a], val); max[a] = Math.max(max[a], val); });
  }
  return {
    dist(x, y, z) {
      const q = local(x, y, z);
      const ex = Math.abs(q.x / halfW), ez = Math.abs(q.z / halfD);
      const rho = (squareness === 2 ? Math.hypot(ex, ez) : Math.pow(ex ** squareness + ez ** squareness, 1 / squareness)) * m;
      const yy = q.y;
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0] - ax, by = pts[i + 1][1] - ay;
        const t = THREE.MathUtils.clamp(((rho - ax) * bx + (yy - ay) * by) / Math.max(1e-12, bx * bx + by * by), 0, 1);
        const dx = rho - ax - bx * t, dy = yy - ay - by * t;
        const d2 = dx * dx + dy * dy;
        if (d2 < best) best = d2;
      }
      const inside = yy > 0 && yy < len && rho < rAt(yy);
      return inside ? -Math.sqrt(best) : Math.sqrt(best);
    },
    min, max,
    weights: typeof weights === 'function' ? weights : constWeights(weights),
  };
}

// Axis-aligned rounded box. h = half extents.
export function roundBox(c, h, round, weights) {
  const hx = pos(h.x), hy = pos(h.y), hz = pos(h.z);
  const rd = Math.min(Math.abs(round), hx, hy, hz);
  return {
    dist(x, y, z) {
      const qx = Math.abs(x - c.x) - hx + rd, qy = Math.abs(y - c.y) - hy + rd, qz = Math.abs(z - c.z) - hz + rd;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rd;
    },
    min: [c.x - hx, c.y - hy, c.z - hz], max: [c.x + hx, c.y + hy, c.z + hz],
    weights: typeof weights === 'function' ? weights : constWeights(weights),
  };
}

// Vertical elliptic cylinder with rounded rims (can-shaped heads).
export function roundCan(c, rx, ry, rz, round, weights) {
  rx = pos(rx); ry = pos(ry); rz = pos(rz);
  const m = Math.min(rx, rz), rd = Math.min(Math.abs(round), m, ry);
  return {
    dist(x, y, z) {
      const dxz = (Math.hypot((x - c.x) / rx, (z - c.z) / rz) - 1) * m + rd;
      const dy = Math.abs(y - c.y) - ry + rd;
      return Math.hypot(Math.max(dxz, 0), Math.max(dy, 0)) + Math.min(Math.max(dxz, dy), 0) - rd;
    },
    min: [c.x - rx, c.y - ry, c.z - rz], max: [c.x + rx, c.y + ry, c.z + rz],
    weights: typeof weights === 'function' ? weights : constWeights(weights),
  };
}

// ---------------------------------------------------------------------------
// Field + surface nets
//
// opts: { cell, goo, lump, noise(x,y,z), maxPoints, boneIndex(name) }
export function polygonize(prims, opts) {
  if (!prims.length) return null;
  const k = Math.max(0, Number(opts.goo) || 0);
  const lump = Number(opts.lump) || 0;
  const noise = opts.noise;
  const margin = k + Math.abs(lump) * 2;

  // Expanded bounds per primitive (anything outside can't touch the blend).
  const boxes = prims.map((p) => ({
    min: p.min.map((v) => v - margin), max: p.max.map((v) => v + margin),
  }));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b.min[a]); hi[a] = Math.max(hi[a], b.max[a]); }
  if (!lo.every(Number.isFinite) || !hi.every(Number.isFinite)) return null;

  let cell = Math.max(1e-4, Number(opts.cell) || 0.02);
  const dims = () => [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / cell) + 3);
  let [nx, ny, nz] = dims();
  if (opts.maxPoints) while (nx * ny * nz > opts.maxPoints) { cell *= 1.15; [nx, ny, nz] = dims(); }
  const ox = lo[0] - cell, oy = lo[1] - cell, oz = lo[2] - cell;
  const BIG = 1e9;

  // --- sample the field, one primitive at a time over its own bounds
  const F = new Float32Array(nx * ny * nz).fill(BIG);
  prims.forEach((prim, pi) => {
    const b = boxes[pi];
    const i0 = Math.max(0, Math.floor((b.min[0] - ox) / cell)), i1 = Math.min(nx - 1, Math.ceil((b.max[0] - ox) / cell));
    const j0 = Math.max(0, Math.floor((b.min[1] - oy) / cell)), j1 = Math.min(ny - 1, Math.ceil((b.max[1] - oy) / cell));
    const k0 = Math.max(0, Math.floor((b.min[2] - oz) / cell)), k1 = Math.min(nz - 1, Math.ceil((b.max[2] - oz) / cell));
    for (let kk = k0; kk <= k1; kk++) {
      const z = oz + kk * cell;
      for (let j = j0; j <= j1; j++) {
        const y = oy + j * cell, row = nx * (j + ny * kk);
        for (let i = i0; i <= i1; i++) {
          const d = prim.dist(ox + i * cell, y, z);
          F[row + i] = smin(F[row + i], d, k);
        }
      }
    }
  });
  if (lump && noise) {
    for (let kk = 0; kk < nz; kk++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const idx = i + nx * (j + ny * kk);
      if (F[idx] < margin + cell * 2) F[idx] += lump * noise(ox + i * cell, oy + j * cell, oz + kk * cell);
    }
  }

  // Exact field at any point (same primitive order and culling as the grid fill).
  const field = (x, y, z) => {
    let d = BIG;
    for (let pi = 0; pi < prims.length; pi++) {
      const b = boxes[pi];
      if (x < b.min[0] || y < b.min[1] || z < b.min[2] || x > b.max[0] || y > b.max[1] || z > b.max[2]) continue;
      d = smin(d, prims[pi].dist(x, y, z), k);
    }
    if (lump && noise && d < margin + cell * 2) d += lump * noise(x, y, z);
    return d;
  };

  // --- surface nets: one vertex per cell that straddles the surface
  const cnx = nx - 1, cny = ny - 1, cnz = nz - 1;
  const cellVert = new Int32Array(cnx * cny * cnz).fill(-1);
  const P = [];
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const g = (i, j, kk) => F[i + nx * (j + ny * kk)];
  const cv = new Float32Array(8);
  for (let kk = 0; kk < cnz; kk++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      cv[c] = g(i + CORNERS[c][0], j + CORNERS[c][1], kk + CORNERS[c][2]);
      if (cv[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const da = cv[a], db = cv[b];
      if ((da < 0) === (db < 0)) continue;
      const t = da / (da - db);
      sx += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * t;
      sy += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * t;
      sz += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * t;
      n++;
    }
    cellVert[i + cnx * (j + cny * kk)] = P.length / 3;
    P.push(ox + (i + sx / n) * cell, oy + (j + sy / n) * cell, oz + (kk + sz / n) * cell);
  }
  const vCount = P.length / 3;
  if (!vCount) return null;

  // --- faces: one quad per grid edge that crosses the surface
  const idx = [];
  const C = (i, j, kk) => cellVert[i + cnx * (j + cny * kk)];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, d, c, a, c, b); else idx.push(a, b, c, a, c, d);
  };
  for (let kk = 1; kk < cnz; kk++) for (let j = 1; j < cny; j++) for (let i = 0; i < cnx; i++) { // x edges
    const f0 = g(i, j, kk), f1 = g(i + 1, j, kk);
    if ((f0 < 0) === (f1 < 0)) continue;
    quad(C(i, j - 1, kk - 1), C(i, j, kk - 1), C(i, j, kk), C(i, j - 1, kk), !(f0 < 0));
  }
  for (let kk = 1; kk < cnz; kk++) for (let j = 0; j < cny; j++) for (let i = 1; i < cnx; i++) { // y edges
    const f0 = g(i, j, kk), f1 = g(i, j + 1, kk);
    if ((f0 < 0) === (f1 < 0)) continue;
    quad(C(i - 1, j, kk - 1), C(i - 1, j, kk), C(i, j, kk), C(i, j, kk - 1), !(f0 < 0));
  }
  for (let kk = 0; kk < cnz; kk++) for (let j = 1; j < cny; j++) for (let i = 1; i < cnx; i++) { // z edges
    const f0 = g(i, j, kk), f1 = g(i, j, kk + 1);
    if ((f0 < 0) === (f1 < 0)) continue;
    quad(C(i - 1, j - 1, kk), C(i, j - 1, kk), C(i, j, kk), C(i - 1, j, kk), !(f0 < 0));
  }

  // --- snap vertices onto the true surface, normals from the field gradient
  const N = new Float32Array(vCount * 3);
  const e = cell * 0.25;
  const grad = (x, y, z) => [
    field(x + e, y, z) - field(x - e, y, z),
    field(x, y + e, z) - field(x, y - e, z),
    field(x, y, z + e) - field(x, y, z - e),
  ];
  for (let v = 0; v < vCount; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let it = 0; it < 2; it++) {
      const d = field(x, y, z);
      const [gx, gy, gz] = grad(x, y, z).map((c) => c / (2 * e));
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 < 1e-12) break;
      let s = d / g2;
      const step = Math.abs(s) * Math.sqrt(g2);
      if (step > cell) s *= cell / step; // never jump more than a cell
      x -= gx * s; y -= gy * s; z -= gz * s;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    const [gx, gy, gz] = grad(x, y, z);
    const l = Math.hypot(gx, gy, gz) || 1;
    N[v * 3] = gx / l; N[v * 3 + 1] = gy / l; N[v * 3 + 2] = gz / l;
  }

  // --- skin weights: softmin over nearby primitives, each contributing its own bones
  const SI = new Uint16Array(vCount * 4), SW = new Float32Array(vCount * 4);
  // A primitive only owns a vertex if it actually shapes the surface there: within the goo
  // blend reach of the closest primitive. Without the cutoff, an arm hanging next to the torso
  // would grab torso flesh and tear it when the arm moves.
  const soft = Math.max(k * 0.3, cell * 0.25);
  const reach = k + cell * 0.5;
  for (let v = 0; v < vCount; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const near = [];
    let dmin = Infinity;
    for (let pi = 0; pi < prims.length; pi++) {
      const b = boxes[pi];
      if (x < b.min[0] - soft || y < b.min[1] - soft || z < b.min[2] - soft || x > b.max[0] + soft || y > b.max[1] + soft || z > b.max[2] + soft) continue;
      const d = prims[pi].dist(x, y, z);
      near.push([pi, d]);
      if (d < dmin) dmin = d;
    }
    const acc = new Map();
    for (const [pi, d] of near) {
      if (d - dmin > reach) continue;
      const c = Math.exp(-(d - dmin) / soft);
      if (c < 0.02) continue;
      for (const [bone, w] of prims[pi].weights(x, y, z)) {
        if (!(w > 0)) continue;
        const bi = opts.boneIndex(bone) ?? 0;
        acc.set(bi, (acc.get(bi) || 0) + c * w);
      }
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, t) => s + t[1], 0) || 1;
    if (!top.length) top.push([0, 1]);
    top.forEach(([bi, w], q) => { SI[v * 4 + q] = bi; SW[v * 4 + q] = w / sum; });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geo.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
  geo.userData.sdf = { cell, dims: [nx, ny, nz], prims: prims.length };
  return geo;
}
