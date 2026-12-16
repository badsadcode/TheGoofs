// The Goof Builder: params -> rig (bones + skinned parts).
// Built in "base units" (a typical goof is ~1 unit tall), then uniformly scaled by params.height.
//
// Conventions (glTF friendly):  +Y up, character faces +Z, character's LEFT is +X.
// Every bone has identity rest rotation (see rig.js).
import * as THREE from 'three';
import { Rig } from './rig.js';
import { ShapeKit, v3, orient, placeOnSurface, bend, lumpify, tubeChain, UP } from './shapes.js';
import { makeRng, hashString, lumpNoise } from './rng.js';
import { sanitize } from './schema.js';
import { ellipsoid, roundCone, roundBox, roundCan, lathe } from './sdf.js';
import { makeMaterials } from './materials.js';

const PI = Math.PI;
const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1);

export function buildCharacter(input) {
  const p = sanitize(input);
  const K = new ShapeKit(p.style, p.detail);
  const rig = new Rig();
  const c = makeContext(p, K, rig);

  buildSkeletonCore(c);
  buildTorso(c);
  buildHead(c);
  buildFace(c);
  buildHeadgear(c);
  buildEyewear(c);
  buildArms(c);
  buildLocomotion(c);
  buildTail(c);
  buildWings(c);
  buildBackAndNeck(c);
  buildSpikes(c);
  buildItems(c);

  const materials = makeMaterials(p);
  const built = rig.build(materials, p.height, {
    flat: p.style === 'lowpoly',
    // melty style: flesh is a blended distance field, meshed here
    sdf: { cell: c.sdfCell, goo: p.goo, lump: p.lumpiness, noise: c.noise, maxPoints: p.governor ? 6e5 : 0 },
  });
  built.group.name = `Goof_${p.archetype}_${p.seed}`;
  rig.meta.scale = p.height;
  rig.meta.energy = p.animEnergy;
  rig.meta.jiggle = p.jiggle;
  return { ...built, rig, params: p, materials };
}

// ---------------------------------------------------------------------------
// Context: shared measurements + helpers
function makeContext(p, K, rig) {
  const cnt = (v) => {
    let n = Math.max(0, Math.round(Number(v) || 0));
    if (p.governor) n = Math.min(n, 40);
    return n;
  };
  // Stable per-feature asymmetry: same seed + key => same wonkiness while you tweak other things.
  const asym = (key) => 1 + p.asymmetry * ((hashString(`${p.seed}:${key}`) / 4294967296) * 2 - 1) * 0.6;

  const upright = p.bodyPlan !== 'horizontal';
  const hasTorso = p.torsoShape !== 'none' && p.torsoLength !== 0;
  const L = hasTorso ? p.torsoLength : 0;
  const W = p.torsoWidth, D = p.torsoDepth;

  const loco = p.locomotion;
  const legPairs = loco === 'legs' ? cnt(p.legPairs) : 0;
  const splay = Math.max(0, p.legSplay);
  const fs = p.footSize;
  const ankleY = p.footStyle === 'none' ? Math.abs(p.legThickness) : Math.abs(fs) * 0.5;
  const wr = p.wheelSize;
  const tentacles = loco === 'tentacles' ? cnt(p.tentacleCount) : 0;

  // How high the body's attach point sits.
  let lift;
  if (legPairs > 0) lift = ankleY + p.legLength * (1 - 0.6 * Math.min(1, splay));
  else if (loco === 'wheel') lift = 2 * wr * 0.95 + 0.04;
  else if (loco === 'hover') lift = 0.28;
  else if (tentacles > 0) lift = p.tentacleLength * 0.45 + Math.abs(p.legThickness);
  else lift = 0;

  const head = {
    rx: p.headSize * p.headWidth, ry: p.headSize * p.headHeight, rz: p.headSize * p.headDepth,
    shape: p.headShape,
  };

  const c = {
    p, K, rig, cnt, asym, upright, hasTorso, L, W, D, legPairs, splay, ankleY, lift, head, tentacles,
    rng: makeRng(p.seed),
    // Face features are sized relative to a 0.2-unit head, so big heads get big googly eyes.
    faceScale: Math.abs(p.headSize) / 0.2,
    melty: p.style === 'melty',
    // SDF grid cell size (base units). Parts thinner than ~a cell can't be resolved by the mesher.
    sdfCell: 0.024 / Math.max(0.05, Math.abs(p.detail)),
    noise: (x, y, z) => lumpNoise(x, y, z, p.seed),
  };

  // Torso frame: local Y = spine axis (bottom->top), local Z = belly side, local X = character left.
  if (upright) {
    // Standing on something: hips sit at `lift`. Sitting on the ground: torso bottom at y=0.
    c.frameOrigin = v3(0, lift > 0 ? lift - 0.1 * L : 0, 0);
    c.frameQuat = new THREE.Quaternion();
  } else {
    const axisY = hasTorso ? (lift > 0 ? lift + D * 0.25 : Math.abs(D) * 0.5) : lift;
    c.frameOrigin = v3(0, axisY, -L / 2);
    c.frameQuat = new THREE.Quaternion().setFromAxisAngle(X, PI / 2); // local Y->world Z, local Z->world -Y
  }
  c.toWorld = (local) => local.clone().applyQuaternion(c.frameQuat).add(c.frameOrigin);
  c.dirToWorld = (local) => local.clone().applyQuaternion(c.frameQuat);
  c.axis = c.dirToWorld(Y);
  c.matrix = new THREE.Matrix4().compose(c.frameOrigin, c.frameQuat, v3(1, 1, 1));

  c.profile = torsoProfile(p);
  // Point + normal on the torso surface. v in [0,1] bottom->top, ang 0 = belly, PI/2 = left side.
  c.tSurf = (v, ang) => {
    const r = c.profile(THREE.MathUtils.clamp(v, 0, 1));
    const local = v3(Math.sin(ang) * r * W / 2, v * L, Math.cos(ang) * r * D / 2);
    const n = v3(Math.sin(ang) / Math.max(1e-4, Math.abs(W)), 0, Math.cos(ang) / Math.max(1e-4, Math.abs(D))).normalize();
    return { p: c.toWorld(local), n: c.dirToWorld(n) };
  };
  return c;
}

function torsoProfile(p) {
  const env = (v) => Math.pow(Math.max(0, Math.sin(PI * v)), 0.55);
  const width = (v) => THREE.MathUtils.lerp(p.hips, p.shoulders, v) + p.belly * Math.exp(-(((v - 0.38) / 0.22) ** 2));
  switch (p.torsoShape) {
    case 'barrel': return (v) => width(v) * Math.pow(Math.min(1, v * 10, (1 - v) * 10), 0.25);
    case 'box': return (v) => width(v);
    case 'stack': return (v) => width(v) * 0.9;
    default: return (v) => env(v) * width(v);
  }
}

// ---------------------------------------------------------------------------
function buildSkeletonCore(c) {
  const { rig, L, upright } = c;
  const m = rig.meta;
  m.bodyPlan = c.p.bodyPlan;
  m.locomotion = c.p.locomotion;
  m.root = rig.bone('Root', null, v3(0, 0, 0));
  const at = (v) => c.toWorld(v3(0, v * L, 0));
  m.hips = rig.bone('Hips', m.root, at(0.1));
  m.spine = rig.bone('Spine', m.hips, at(0.45));
  m.chest = rig.bone('Chest', m.spine, at(0.8));

  const neckBase = upright ? at(1) : at(0.97).add(v3(0, c.D * 0.15, 0));
  const nDir = upright || !c.hasTorso ? Y.clone() : v3(0, 0.8, 0.6).normalize();
  const neckTop = neckBase.clone().addScaledVector(nDir, c.p.neckLength);
  m.neck = rig.bone('Neck', m.chest, neckBase);
  m.head = rig.bone('Head', m.neck, neckTop);
  c.neckBase = neckBase; c.neckTop = neckTop; c.nDir = nDir;

  const lift = c.hasTorso ? 0.85 : 1.0;
  c.headCenter = neckTop.clone().addScaledVector(nDir, Math.abs(c.head.ry) * lift);
  c.boneAt = (v) => (v < 0.3 ? m.hips : v < 0.65 ? m.spine : m.chest);

  // neck geometry
  if (c.p.neckLength > 0 && c.p.neckThickness !== 0) {
    const pts = [neckBase.clone().addScaledVector(nDir, -0.02), neckTop.clone().addScaledVector(nDir, Math.abs(c.head.ry) * 0.3)];
    if (c.melty && Math.abs(c.p.neckThickness) * 0.9 >= c.sdfCell * 0.6) {
      rig.addSdf(roundCone(pts[0], pts[1], c.p.neckThickness, c.p.neckThickness * 0.9, (t) => [[m.neck, 1 - t], [m.head, t]]));
      return;
    }
    const g = c.K.between(pts[0], pts[1], c.p.neckThickness, c.p.neckThickness * 0.9);
    rig.addAlong(g, 'skin', neckBase, nDir, [{ bone: m.neck, at: 0 }, { bone: m.head, at: c.p.neckLength }]);
  }
}

// ---------------------------------------------------------------------------
function buildTorso(c) {
  const { p, K, rig, L, W, D } = c;
  if (!c.hasTorso) return;
  if (c.melty) { buildTorsoSdf(c); return; }
  let g;
  if (p.torsoShape === 'stack') {
    const n = c.cnt(p.stackCount) || 1;
    const sizes = Array.from({ length: n }, (_, i) => 1 - (i / Math.max(1, n)) * 0.45);
    const total = sizes.reduce((s, x) => s + x, 0);
    const parts = [];
    let y = 0;
    sizes.forEach((s) => {
      const h = (s / total) * L;
      const v = (y + h / 2) / L;
      const w = THREE.MathUtils.lerp(p.hips, p.shoulders, v) * s;
      const sg = K.sphere(w * W / 2, h * 0.62, w * D / 2);
      sg.translate(0, y + h / 2, 0);
      parts.push(sg);
      y += h;
    });
    parts.forEach((sg) => {
      lumpify(sg, p.lumpiness, c.noise);
      sg.applyMatrix4(c.matrix);
      addTorsoPart(c, sg, 'skin');
    });
    return;
  }
  if (p.torsoShape === 'box') {
    g = new THREE.BoxGeometry(1, L, 1, 2, Math.max(2, Math.round(K.seg / 4)), 2);
    g.translate(0, L / 2, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const v = THREE.MathUtils.clamp(pos.getY(i) / (L || 1), 0, 1);
      const w = c.profile(v);
      pos.setX(i, pos.getX(i) * W * w);
      pos.setZ(i, pos.getZ(i) * D * (1 + 0.5 * (w - 1)));
    }
    g.computeVertexNormals();
  } else {
    g = K.lathe(c.profile, L, Math.max(8, K.seg));
    g.scale(W / 2, 1, D / 2);
  }
  lumpify(g, p.lumpiness, c.noise);
  g.applyMatrix4(c.matrix);
  addTorsoPart(c, g, 'skin');

  // belly patch
  if (p.bellyPatch > 0 && p.torsoShape !== 'box') {
    const s = c.tSurf(0.42, 0);
    const r = c.profile(0.42);
    const bp = K.sphere(W * 0.45 * r * p.bellyPatch, L * 0.32 * p.bellyPatch, D * 0.1);
    placeOnSurface(bp, s.p.clone().addScaledVector(s.n, -D * 0.06), s.n);
    addTorsoPart(c, bp, 'belly');
  }
}

// Melty torso: overlapping ellipsoids (or rounded boxes) following the same profile.
function buildTorsoSdf(c) {
  const { p, rig, L, W, D } = c;
  const m = rig.meta;
  const weights = alongWeights(c.frameOrigin, c.axis, [
    { bone: m.hips, at: 0.1 * L }, { bone: m.spine, at: 0.45 * L }, { bone: m.chest, at: 0.8 * L },
  ]);
  const toWorldRadii = (r) => { const w = r.clone().applyQuaternion(c.frameQuat); return v3(Math.abs(w.x), Math.abs(w.y), Math.abs(w.z)); };
  if (p.torsoShape === 'stack') {
    const n = c.cnt(p.stackCount) || 1;
    const sizes = Array.from({ length: n }, (_, i) => 1 - (i / Math.max(1, n)) * 0.45);
    const total = sizes.reduce((s, x) => s + x, 0);
    let y = 0;
    for (const s of sizes) {
      const h = (s / total) * L, v = (y + h / 2) / L;
      const w = THREE.MathUtils.lerp(p.hips, p.shoulders, v) * s;
      rig.addSdf(ellipsoid(c.toWorld(v3(0, y + h / 2, 0)), toWorldRadii(v3(w * W / 2, h * 0.62, w * D / 2)), weights));
      y += h;
    }
  } else if (p.torsoShape === 'box') {
    // rounded-square cross-section, flat-ish ends, same taper profile
    const boxProf = (v) => c.profile(v) * Math.pow(Math.min(1, v * 8, (1 - v) * 8), 0.3);
    rig.addSdf(lathe(c.frameOrigin, c.frameQuat, L, W / 2, D / 2, boxProf, weights, 6));
  } else {
    rig.addSdf(lathe(c.frameOrigin, c.frameQuat, L, W / 2, D / 2, c.profile, weights));
  }
  if (p.bellyPatch > 0 && p.torsoShape !== 'box') {
    const s = c.tSurf(0.42, 0), r = c.profile(0.42);
    const bp = c.K.sphere(W * 0.45 * r * p.bellyPatch, L * 0.32 * p.bellyPatch, D * 0.1);
    placeOnSurface(bp, s.p.clone().addScaledVector(s.n, -D * 0.03), s.n);
    addTorsoPart(c, bp, 'belly');
  }
}

// Bone weights blended along an axis (SDF counterpart of rig.addAlong).
function alongWeights(origin, axis, stops) {
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  return (x, y, z) => {
    const s = (x - origin.x) * axis.x + (y - origin.y) * axis.y + (z - origin.z) * axis.z;
    if (s <= sorted[0].at) return [[sorted[0].bone, 1]];
    for (let j = 0; j < sorted.length - 1; j++) {
      const a = sorted[j], b = sorted[j + 1];
      if (s <= b.at) {
        let t = (s - a.at) / Math.max(1e-6, b.at - a.at);
        t = t * t * (3 - 2 * t);
        return [[a.bone, 1 - t], [b.bone, t]];
      }
    }
    return [[sorted[sorted.length - 1].bone, 1]];
  };
}

function addTorsoPart(c, g, mat) {
  const m = c.rig.meta, L = c.L || 1;
  c.rig.addAlong(g, mat, c.frameOrigin, c.axis, [
    { bone: m.hips, at: 0.1 * L }, { bone: m.spine, at: 0.45 * L }, { bone: m.chest, at: 0.8 * L },
  ]);
}

// ---------------------------------------------------------------------------
// Head: shape + implicit surface used to place every facial feature.
function headProfile(shape) {
  switch (shape) {
    case 'egg': return (u) => Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.18 * u);
    case 'pear': return (u) => Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.32 * u);
    case 'cone': return (u) => Math.pow(Math.max(0, 1 - u ** 4), 0.5) * Math.min(1, (1 - u) * 0.65);
    default: return (u) => Math.sqrt(Math.max(0, 1 - u * u));
  }
}

function buildHead(c) {
  const { p, K, rig, head } = c;
  const hc = c.headCenter;
  const rx = Math.abs(head.rx) || 1e-4, ry = Math.abs(head.ry) || 1e-4, rz = Math.abs(head.rz) || 1e-4;
  const prof = headProfile(head.shape);
  // signed field: <0 inside
  let field;
  if (head.shape === 'box') field = (q) => Math.max(Math.abs(q.x) / rx, Math.abs(q.y) / ry, Math.abs(q.z) / rz) - 1;
  else if (head.shape === 'can') field = (q) => Math.max(Math.hypot(q.x / rx, q.z / rz) - 1, Math.abs(q.y) / ry - 1);
  else field = (q) => {
    const u = q.y / ry;
    if (Math.abs(u) >= 1) return Math.abs(u) - 1 + Math.hypot(q.x / rx, q.z / rz);
    return Math.hypot(q.x / rx, q.z / rz) - prof(u);
  };
  const maxR = Math.max(rx, ry, rz) * 2.5;
  const eps = maxR * 1e-3;
  // surf(yaw, pitch) -> { p (world), n (world normal), local }
  c.hSurf = (yaw, pitch) => {
    const d = v3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    let lo = 0, hi = maxR;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (field(d.clone().multiplyScalar(mid)) < 0) lo = mid; else hi = mid;
    }
    const q = d.clone().multiplyScalar(lo);
    const n = v3(
      field(v3(q.x + eps, q.y, q.z)) - field(v3(q.x - eps, q.y, q.z)),
      field(v3(q.x, q.y + eps, q.z)) - field(v3(q.x, q.y - eps, q.z)),
      field(v3(q.x, q.y, q.z + eps)) - field(v3(q.x, q.y, q.z - eps)),
    );
    if (n.lengthSq() < 1e-12) n.copy(d);
    n.normalize();
    return { p: q.add(hc), n, local: q.clone().sub(hc) };
  };
  // Wrap a feature (built facing +Z around the origin) onto the head surface.
  c.wrap = (g, yaw0, pitch0, lift = 0) => {
    const pos = g.attributes.position;
    const r0 = c.hSurf(yaw0, pitch0).p.distanceTo(hc) || 1e-3;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const s = c.hSurf(yaw0 + x / (r0 * Math.max(0.2, Math.cos(pitch0))), pitch0 + y / r0);
      pos.setXYZ(i, s.p.x + s.n.x * (z + lift), s.p.y + s.n.y * (z + lift), s.p.z + s.n.z * (z + lift));
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  };

  if (c.melty) {
    const hb = [[rig.meta.head, 1]];
    if (head.shape === 'box') rig.addSdf(roundBox(hc, v3(rx, ry, rz), Math.min(rx, ry, rz) * 0.25, hb));
    else if (head.shape === 'can') rig.addSdf(roundCan(hc, rx, ry, rz, Math.min(rx, ry, rz) * 0.2, hb));
    else if (head.shape === 'sphere') rig.addSdf(ellipsoid(hc, v3(rx, ry, rz), hb));
    else rig.addSdf(lathe(v3(hc.x, hc.y - ry, hc.z), new THREE.Quaternion(), 2 * ry, rx, rz, (v) => prof(v * 2 - 1), hb));
    return;
  }
  let g;
  if (head.shape === 'box') g = K.box(2 * head.rx, 2 * head.ry, 2 * head.rz);
  else if (head.shape === 'can') {
    g = K.cyl(head.rx, head.rx, 2 * head.ry, K.seg);
    g.scale(1, 1, head.rz / (head.rx || 1e-4));
  }
  else {
    g = K.lathe((v) => prof(v * 2 - 1), 2 * head.ry, Math.max(8, K.seg));
    g.translate(0, -head.ry, 0);
    g.scale(head.rx, 1, head.rz);
  }
  lumpify(g, p.lumpiness * 0.6, c.noise);
  g.translate(hc.x, hc.y, hc.z);
  rig.add(g, rig.meta.head, 'skin');
}

// ---------------------------------------------------------------------------
function buildFace(c) {
  const { p, K, rig, head } = c;
  const m = rig.meta;
  const hr = Math.max(Math.abs(head.rx), Math.abs(head.ry), 1e-3);

  // ---- eyes
  const n = c.cnt(p.eyeCount);
  const eyes = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5;
    const span = p.eyeSpacing * (1 + Math.max(0, n - 2) * 0.22);
    const yaw = t * 2 * span;
    const pitch = p.eyeHeight + (n > 3 ? (i % 2 ? 0.22 : -0.05) : 0);
    const side = Math.abs(yaw) < 1e-6 ? 0 : Math.sign(yaw);
    const r = p.eyeSize * c.faceScale * c.asym(`eye${i}`) * (n > 2 ? 1 - Math.abs(t) * 0.3 : 1);
    eyes.push({ yaw, pitch, side, r, i });
  }
  for (const e of eyes) {
    const s = c.hSurf(e.yaw, e.pitch);
    let parent = m.head, center, normal = s.n.clone();
    if (p.eyeStyle === 'stalk') {
      const dir = s.n.clone().add(v3(0, 1.6, 0)).normalize();
      const len = p.stalkLength * c.faceScale * c.asym(`stalk${e.i}`);
      const pts = [0, 0.5, 1].map((k) => s.p.clone().addScaledVector(dir, len * k));
      const bones = chain(c, `EyeStalk${e.i}`, m.head, pts);
      addChainGeo(c, pts, bones, Math.max(0.004, e.r * 0.3), Math.max(0.003, e.r * 0.22), 'skin', 'hose');
      m.chains.push({ bones, dir, kind: 'stalk' });
      parent = bones[bones.length - 1];
      center = pts[2].clone().addScaledVector(dir, e.r * 0.8);
      normal = v3(0, 0.2, 1).normalize();
    } else {
      center = s.p.clone().addScaledVector(s.n, e.r * (p.eyeStyle === 'screen' ? 0 : 0.35));
    }
    const eyeBone = rig.bone(`Eye${e.i}`, parent, center);
    const pupilBone = rig.bone(`Pupil${e.i}`, eyeBone, center);
    m.eyes.push({ bone: eyeBone, pupil: pupilBone, side: e.side });

    // pupil direction (cross-eyed!)
    const pd = normal.clone().applyAxisAngle(Y, -p.crossEyed * e.side * 0.5).normalize();
    switch (p.eyeStyle) {
      case 'screen': {
        const g = K.box(e.r * 2, e.r * 1.4, e.r * 0.3);
        c.wrap(g, e.yaw, e.pitch, e.r * 0.05);
        rig.add(g, eyeBone, 'eyeGlow');
        break;
      }
      case 'dot': {
        rig.add(K.sphere(e.r * 0.7).translate(center.x, center.y, center.z), eyeBone, 'pupil');
        const hl = center.clone().addScaledVector(pd, e.r * 0.62).add(v3(e.r * 0.22, e.r * 0.25, 0));
        rig.add(K.sphere(e.r * 0.18).translate(hl.x, hl.y, hl.z), pupilBone, 'white');
        break;
      }
      default: {
        rig.add(K.sphere(e.r).translate(center.x, center.y, center.z), eyeBone, 'white');
        const pr = e.r * p.pupilSize;
        const pg = K.sphere(pr, pr, pr * 0.4);
        placeOnSurface(pg, center.clone().addScaledVector(pd, e.r * 0.92), pd);
        rig.add(pg, pupilBone, 'pupil');
        if (p.eyeStyle === 'sleepy') {
          const lid = K.dome(e.r * 1.1, e.r * 1.1, e.r * 1.1, 0, PI / 2);
          lid.rotateX(0.45);
          placeOnSurface(lid, center, normal);
          rig.add(lid, eyeBone, 'skin');
        }
      }
    }
    e.center = center; e.normal = normal; e.bone = eyeBone;
  }
  c.eyes = eyes;

  // ---- brows
  if (p.browStyle !== 'none' && eyes.length && p.eyeStyle !== 'stalk') {
    const bushy = p.browStyle === 'bushy';
    if (p.browStyle === 'unibrow') {
      const ys = eyes.map((e) => e.pitch + e.r / hr * 1.6);
      const width = Math.abs(eyes[0].yaw - eyes[eyes.length - 1].yaw) * hr + eyes[0].r * 2.5;
      const g = K.box(width, eyes[0].r * 0.45, eyes[0].r * 0.4);
      c.wrap(g, 0, Math.max(...ys), eyes[0].r * 0.1);
      rig.add(g, m.head, 'pupil');
    } else {
      for (const e of eyes) {
        const g = K.box(e.r * (bushy ? 2.2 : 1.7), e.r * (bushy ? 0.7 : 0.35), e.r * 0.4);
        const tilt = p.browStyle === 'angry' ? 0.45 : p.browStyle === 'worried' ? -0.45 : 0;
        g.rotateZ(tilt * (e.side || 1));
        c.wrap(g, e.yaw, e.pitch + (e.r / hr) * 1.6, e.r * 0.1);
        rig.add(g, m.head, bushy ? 'cloth' : 'pupil');
      }
    }
  }

  // ---- mouth
  const ms = c.hSurf(0, p.mouthHeight);
  m.mouth = rig.bone('Mouth', m.head, ms.p);
  const mw = Math.max(0.005, p.mouthWidth * Math.abs(head.rx) * 0.55);
  const mo = p.mouthOpen;
  const mouthParts = [];
  const add = (g, mat, wrap = true, lift = 0) => mouthParts.push({ g, mat, wrap, lift });
  const smile = (up) => {
    const g = K.torus(mw, mw * 0.13, PI);
    if (!up) g.rotateZ(PI);
    g.translate(0, up ? -mw * 0.5 : mw * 0.5, 0);
    return g;
  };
  switch (p.mouthStyle) {
    case 'smile': add(smile(false), 'dark'); break;
    case 'frown': add(smile(true), 'dark'); break;
    case 'grin':
    case 'tongue': {
      const g = K.dome(mw, mw * (0.35 + mo), mw * 0.25, PI / 2, PI / 2);
      g.translate(0, mw * 0.1, 0);
      add(g, 'dark');
      add(K.box(mw * 1.5, mw * 0.2, mw * 0.12).translate(0, 0, mw * 0.05), 'white');
      if (p.mouthStyle === 'tongue') add(K.sphere(mw * 0.38, mw * 0.5, mw * 0.14).translate(0, -mw * (0.35 + mo) * 0.85, mw * 0.18), 'tongue', true, mw * 0.08);
      break;
    }
    case 'O': add(K.sphere(mw * 0.5, mw * 0.5 * (0.4 + mo), mw * 0.18), 'dark'); break;
    case 'buck': {
      add(smile(false), 'dark');
      for (const sx of [-1, 1]) add(K.box(mw * 0.24, mw * 0.34, mw * 0.08).translate(sx * mw * 0.13, -mw * 0.62, mw * 0.06), 'white');
      break;
    }
    case 'fangs': {
      add(smile(false), 'dark');
      for (const sx of [-1, 1]) {
        const f = K.cone(mw * 0.1, mw * 0.4); f.rotateZ(PI); f.translate(sx * mw * 0.72, -mw * 0.25, mw * 0.08);
        add(f, 'white');
      }
      break;
    }
    case 'beak': {
      const up = K.cone(mw * 0.55, mw * 1.8); up.rotateX(PI / 2); up.translate(0, mw * 0.12, mw * 0.8);
      const lo = K.cone(mw * 0.4, mw * 1.1); lo.rotateX(PI / 2); lo.translate(0, -mw * 0.22, mw * 0.5);
      add(up, 'accent', false); add(lo, 'accent', false);
      break;
    }
    case 'grille': {
      add(K.box(mw * 1.6, mw * 0.55 * (0.6 + mo), mw * 0.1), 'dark');
      for (let i = 0; i < 4; i++) add(K.box(mw * 0.07, mw * 0.5 * (0.6 + mo), mw * 0.1).translate((i - 1.5) * mw * 0.36, 0, mw * 0.06), 'metal');
      break;
    }
    default: break;
  }
  for (const part of mouthParts) {
    if (part.wrap) c.wrap(part.g, 0, p.mouthHeight, part.lift);
    else placeOnSurface(part.g, ms.p, ms.n);
    rig.add(part.g, m.mouth, part.mat);
  }

  // ---- facial hair (lives on the mouth bone so it moves when talking)
  const fhPitch = p.mouthHeight + mw / Math.max(1e-3, Math.abs(head.ry)) * 0.55;
  if (p.facialHair === 'mustache' || p.facialHair === 'handlebar') {
    for (const sx of [-1, 1]) {
      const g = K.sphere(mw * 0.55, mw * 0.2, mw * 0.18);
      g.rotateZ(sx * 0.25);
      g.translate(sx * mw * 0.45, 0, 0);
      if (p.facialHair === 'handlebar') {
        const curl = K.torus(mw * 0.18, mw * 0.07, PI * 1.2);
        curl.rotateZ(sx > 0 ? -0.3 : PI + 0.3);
        curl.translate(sx * mw * 1.05, mw * 0.15, 0);
        c.wrap(curl, 0, fhPitch, mw * 0.08);
        rig.add(curl, m.mouth, 'cloth');
      }
      c.wrap(g, 0, fhPitch, mw * 0.08);
      rig.add(g, m.mouth, 'cloth');
    }
  } else if (p.facialHair === 'beard' || p.facialHair === 'goatee') {
    const big = p.facialHair === 'beard';
    const g = K.sphere(mw * (big ? 1.5 : 0.45), mw * (big ? 1.2 : 0.7), mw * 0.5);
    c.wrap(g, 0, p.mouthHeight - (mw / Math.max(1e-3, Math.abs(head.ry))) * (big ? 0.9 : 0.8), mw * 0.15);
    rig.add(g, m.mouth, 'cloth');
  }

  // ---- nose
  if (p.noseStyle !== 'none') {
    const pitch = (p.eyeHeight + p.mouthHeight) / 2;
    const s = c.hSurf(0, pitch);
    const ns = p.noseSize * c.faceScale;
    let g;
    if (p.noseStyle === 'ball') { g = K.sphere(ns); g.translate(0, 0, ns * 0.3); placeOnSurface(g, s.p, s.n); rig.add(g, m.head, 'skin'); }
    else if (p.noseStyle === 'button') { g = K.sphere(ns * 0.6); g.translate(0, 0, ns * 0.3); placeOnSurface(g, s.p, s.n); rig.add(g, m.head, 'accent'); }
    else if (p.noseStyle === 'long') { g = K.cone(ns * 0.7, ns * 5); g.rotateX(PI / 2); g.translate(0, 0, ns * 2.3); placeOnSurface(g, s.p, s.n); rig.add(g, m.head, 'accent'); }
    else if (p.noseStyle === 'snout') {
      g = K.cyl(ns * 1.5, ns * 1.6, ns * 1.8); g.rotateX(PI / 2); g.translate(0, 0, ns * 0.5); placeOnSurface(g, s.p, s.n); rig.add(g, m.head, 'belly');
      for (const sx of [-1, 1]) {
        const h = K.sphere(ns * 0.32, ns * 0.45, ns * 0.2); h.translate(sx * ns * 0.6, 0, ns * 1.45); placeOnSurface(h, s.p, s.n); rig.add(h, m.head, 'dark');
      }
    }
  }

  // ---- ears
  if (p.earStyle !== 'none') {
    for (const side of [1, -1]) {
      const es = p.earSize * c.faceScale * c.asym(`ear${side}`);
      const sideName = side > 0 ? 'L' : 'R';
      switch (p.earStyle) {
        case 'round':
        case 'elephant': {
          const big = p.earStyle === 'elephant';
          const s = c.hSurf(side * PI / 2 * 0.92, 0.12);
          const g = K.sphere(es * (big ? 2.2 : 1), es * (big ? 2.6 : 1), es * 0.3);
          g.translate(0, 0, es * 0.15);
          placeOnSurface(g, s.p, s.n);
          rig.add(g, m.head, 'skin');
          const inner = K.sphere(es * (big ? 1.6 : 0.65), es * (big ? 2 : 0.65), es * 0.2);
          inner.translate(0, 0, es * 0.3);
          placeOnSurface(inner, s.p, s.n);
          rig.add(inner, m.head, 'belly');
          break;
        }
        case 'pointy':
        case 'cat': {
          const cat = p.earStyle === 'cat';
          const s = cat ? c.hSurf(side * 0.6, 0.95) : c.hSurf(side * PI / 2 * 0.9, 0.2);
          const dir = cat ? s.n.clone().add(v3(0, 0.6, 0)).normalize() : s.n.clone().add(v3(0, 0.7, 0)).normalize();
          const g = K.cone(es * (cat ? 0.8 : 0.55), es * (cat ? 1.7 : 2.4));
          g.scale(1, 1, 0.45);
          orient(g, UP, dir);
          const at = s.p.clone().addScaledVector(dir, es * (cat ? 0.7 : 1.0));
          g.translate(at.x, at.y, at.z);
          rig.add(g, m.head, 'skin');
          break;
        }
        case 'bunny': {
          const s = c.hSurf(side * 0.35, 1.15);
          const dir = s.n.clone().multiplyScalar(0.35).add(Y).normalize();
          const pts = [0, 2.6, 5].map((k) => s.p.clone().addScaledVector(dir, es * k));
          const bones = chain(c, `Ear_${sideName}`, m.head, pts);
          addChainGeo(c, pts, bones, es * 0.55, es * 0.5, 'skin', 'hose', true);
          m.chains.push({ bones, dir, kind: 'ear' });
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
function buildHeadgear(c) {
  const { p, K, rig, head } = c;
  const m = rig.meta;
  // horns
  const hn = c.cnt(p.hornCount);
  for (let i = 0; i < hn; i++) {
    const t = hn === 1 ? 0 : i / (hn - 1) - 0.5;
    const yaw = t * 1.4;
    const s = c.hSurf(yaw, 0.95 - Math.abs(t) * 0.3);
    const hs = p.hornSize * c.faceScale * c.asym(`horn${i}`);
    const g = K.cone(hs * 0.35, hs * 2);
    bend(g, p.hornCurve * (Math.sign(yaw) || 0) * 0.5, hs * 2);
    const dir = s.n.clone().add(v3(0, 0.6, 0)).normalize();
    orient(g, UP, dir);
    const at = s.p.clone().addScaledVector(dir, hs * 0.8);
    g.translate(at.x, at.y, at.z);
    rig.add(g, m.head, 'belly');
  }
  // antennae
  const an = c.cnt(p.antennaCount);
  for (let i = 0; i < an; i++) {
    const t = an === 1 ? 0 : i / (an - 1) - 0.5;
    const s = c.hSurf(t * 1.2, 1.15);
    const dir = s.n.clone().multiplyScalar(0.5).add(Y).normalize();
    const len = p.antennaLength * c.faceScale * c.asym(`ant${i}`);
    const pts = [0, 0.5, 1].map((k) => s.p.clone().addScaledVector(dir, len * k));
    const bones = chain(c, `Antenna${i}`, m.head, pts);
    const th = 0.006 + Math.abs(head.rx) * 0.02;
    addChainGeo(c, pts, bones, th, th * 0.7, 'metal', 'hose');
    const tip = K.sphere(th * 2.6); tip.translate(pts[2].x, pts[2].y, pts[2].z);
    rig.add(tip, bones[2], 'glow');
    m.chains.push({ bones, dir, kind: 'antenna' });
  }

  // hats
  if (p.hat === 'none') return;
  const top = c.hSurf(0, PI / 2);
  const hr = Math.max(Math.abs(head.rx), Math.abs(head.rz)) * 0.8 * p.hatSize;
  const parts = [];
  const add = (g, mat, bone = m.head) => parts.push({ g, mat, bone });
  const sink = Math.abs(head.ry) * (head.shape === 'box' || head.shape === 'can' ? 0.02 : 0.22);
  switch (p.hat) {
    case 'tophat':
      add(K.cyl(hr * 1.35, hr * 1.35, hr * 0.08).translate(0, hr * 0.04, 0), 'cloth');
      add(K.cyl(hr * 0.75, hr * 0.8, hr * 1.4).translate(0, hr * 0.75, 0), 'cloth');
      add(K.cyl(hr * 0.82, hr * 0.82, hr * 0.25).translate(0, hr * 0.22, 0), 'accent');
      break;
    case 'party':
      add(K.cone(hr * 0.65, hr * 2.1).translate(0, hr * 1.05, 0), 'accent');
      add(K.sphere(hr * 0.2).translate(0, hr * 2.1, 0), 'belly');
      break;
    case 'beanie':
      add(K.dome(hr * 1.05, hr * 0.95, hr * 1.05).translate(0, -hr * 0.1, 0), 'cloth');
      add(K.torus(hr * 1.0, hr * 0.14).rotateX(PI / 2).translate(0, -hr * 0.05, 0), 'belly');
      add(K.sphere(hr * 0.25).translate(0, hr * 0.95, 0), 'accent');
      break;
    case 'propeller': {
      add(K.dome(hr * 1.02, hr * 0.8, hr * 1.02).translate(0, -hr * 0.1, 0), 'accent');
      add(K.box(hr * 1.2, hr * 0.05, hr * 0.8).translate(0, -hr * 0.05, hr * 1.1), 'cloth');
      add(K.cyl(hr * 0.04, hr * 0.04, hr * 0.35).translate(0, hr * 0.8, 0), 'metal');
      break;
    }
    case 'crown': {
      add(K.cyl(hr * 0.85, hr * 0.8, hr * 0.45, K.seg).translate(0, hr * 0.2, 0), 'gold');
      const spikes = 5;
      for (let i = 0; i < spikes; i++) {
        const a = (i / spikes) * PI * 2;
        add(K.cone(hr * 0.16, hr * 0.45).translate(Math.sin(a) * hr * 0.75, hr * 0.62, Math.cos(a) * hr * 0.75), 'gold');
        add(K.sphere(hr * 0.09).translate(Math.sin(a + PI / spikes) * hr * 0.86, hr * 0.22, Math.cos(a + PI / spikes) * hr * 0.86), 'accent');
      }
      break;
    }
    case 'viking': {
      add(K.dome(hr * 1.08, hr * 0.95, hr * 1.08).translate(0, -hr * 0.12, 0), 'metal');
      add(K.torus(hr * 1.05, hr * 0.09).rotateX(PI / 2).translate(0, -hr * 0.08, 0), 'gold');
      for (const sx of [-1, 1]) {
        const h = K.cone(hr * 0.22, hr * 1.1); bend(h, -sx * 0.5, hr * 1.1);
        h.rotateZ(-sx * 1.1); h.translate(sx * hr * 1.15, hr * 0.45, 0);
        add(h, 'belly');
      }
      break;
    }
    case 'chef':
      add(K.cyl(hr * 0.85, hr * 0.85, hr * 0.7).translate(0, hr * 0.3, 0), 'white');
      add(K.sphere(hr * 1.1, hr * 0.65, hr * 1.1).translate(0, hr * 0.95, 0), 'white');
      break;
    case 'halo':
      break;
  }
  const tilt = p.hatTilt;
  const base = top.p.clone().add(v3(0, -sink, 0));
  for (const part of parts) {
    part.g.rotateZ(-tilt);
    part.g.translate(base.x, base.y, base.z);
    rig.add(part.g, part.bone, part.mat);
  }
  if (p.hat === 'propeller') {
    const pivot = base.clone().add(v3(Math.sin(tilt) * hr * 0.97, Math.cos(tilt) * hr * 0.97, 0));
    const pb = rig.bone('Propeller', m.head, pivot);
    for (const a of [0, PI / 2]) {
      const blade = K.box(hr * 1.6, hr * 0.03, hr * 0.22).rotateY(a + 0.3).translate(pivot.x, pivot.y, pivot.z);
      rig.add(blade, pb, a ? 'accent' : 'cloth');
    }
    rig.add(K.sphere(hr * 0.12).translate(pivot.x, pivot.y, pivot.z), pb, 'gold');
    m.spinners.push({ bone: pb, axis: 'y', speed: 6 });
  }
  if (p.hat === 'halo') {
    const at = top.p.clone().add(v3(0, hr * 0.55, 0));
    const hb = rig.bone('Halo', m.head, at);
    rig.add(K.torus(hr * 0.75, hr * 0.07).rotateX(PI / 2).rotateZ(-tilt * 0.5).translate(at.x, at.y, at.z), hb, 'gold');
    m.spinners.push({ bone: hb, axis: 'y', speed: 1 });
  }
}

function buildEyewear(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  const eyes = (c.eyes || []).filter(Boolean);
  if (p.eyewear === 'none' || !eyes.length || p.eyeStyle === 'stalk') return;
  if (p.eyewear === 'visor') {
    const span = Math.abs(eyes[0].yaw - eyes[eyes.length - 1].yaw) * Math.abs(c.head.rx) + eyes[0].r * 3.5;
    const g = K.box(span, eyes[0].r * 2.6, eyes[0].r * 0.4);
    c.wrap(g, 0, eyes.reduce((s, e) => s + e.pitch, 0) / eyes.length, eyes[0].r * 0.9);
    rig.add(g, m.head, 'glow');
    return;
  }
  const list = p.eyewear === 'monocle' ? [eyes[0]] : eyes;
  const mat = p.eyewear === 'monocle' ? 'gold' : 'pupil';
  const rings = [];
  for (const e of list) {
    const at = e.center.clone().addScaledVector(e.normal, e.r * 0.85);
    const ring = K.torus(e.r * 1.35, e.r * 0.14);
    placeOnSurface(ring, at, e.normal);
    rig.add(ring, m.head, mat);
    if (p.eyewear === 'sunglasses') {
      const lens = K.sphere(e.r * 1.3, e.r * 1.3, e.r * 0.18);
      placeOnSurface(lens, at, e.normal);
      rig.add(lens, m.head, 'pupil');
    }
    rings.push({ at, e });
  }
  if (p.eyewear === 'monocle') return;
  rings.sort((a, b) => a.at.x - b.at.x);
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    const pa = a.at.clone().add(v3(a.e.r * 1.35, 0, 0)), pb = b.at.clone().add(v3(-b.e.r * 1.35, 0, 0));
    if (pb.x > pa.x) rig.add(K.between(pa, pb, a.e.r * 0.1), m.head, mat);
  }
  // temples back to the sides of the head
  for (const [ring, side] of [[rings[0], -1], [rings[rings.length - 1], 1]]) {
    const from = ring.at.clone().add(v3(side * ring.e.r * 1.35, 0, 0));
    const to = c.hSurf(side * PI / 2 * 0.95, ring.e.pitch).p;
    rig.add(K.between(from, to, ring.e.r * 0.09), m.head, mat);
  }
}

// ---------------------------------------------------------------------------
// Chains & limbs
function chain(c, prefix, parent, pts, names) {
  const bones = [];
  let par = parent;
  pts.forEach((pt, i) => {
    par = c.rig.bone(names ? `${prefix}_${names[i]}` : `${prefix}_${i + 1}`, par, pt);
    bones.push(par);
  });
  return bones;
}

function addChainGeo(c, pts, bones, r0, r1, mat, style = c.p.limbStyle, capEnd = true) {
  const { K, rig } = c;
  const n = pts.length;
  const radii = pts.map((_, i) => THREE.MathUtils.lerp(r0, r1, i / Math.max(1, n - 1)));
  if (c.p.style === 'blocky' && style === 'hose') style = 'segmented';
  if (style === 'stick') radii.forEach((r, i) => (radii[i] = r * 0.4));
  // Too thin for the SDF grid? Use a regular tube instead, or it would vanish.
  if (c.melty && mat === 'skin' && Math.min(...radii.map(Math.abs)) >= c.sdfCell * 0.6) {
    // same bone blending as the hose tubes: soft near the joints
    for (let k = 0; k < n - 1; k++) {
      rig.addSdf(roundCone(pts[k], pts[k + 1], radii[k], radii[k + 1], (t) => (t < 0.5
        ? (k > 0 ? [[bones[k - 1], 0.5 - t], [bones[k], 0.5 + t]] : [[bones[k], 1]])
        : [[bones[k], 1.5 - t], [bones[k + 1], t - 0.5]])));
    }
    return;
  }
  if (style === 'hose') {
    const idx = bones.map((b) => rig.idx(b));
    const g = tubeChain(pts, radii, idx, Math.max(3, K.ring), c.p.style === 'lowpoly' ? 2 : 5);
    rig.addSkinned(g, mat);
    rig.add(K.sphere(Math.abs(radii[0])).translate(pts[0].x, pts[0].y, pts[0].z), bones[0], mat);
    if (capEnd) rig.add(K.sphere(Math.abs(radii[n - 1])).translate(pts[n - 1].x, pts[n - 1].y, pts[n - 1].z), bones[n - 1], mat);
  } else {
    for (let i = 0; i < n - 1; i++) {
      rig.add(K.between(pts[i], pts[i + 1], radii[i], radii[i + 1]), bones[i], mat);
      rig.add(K.sphere(Math.abs(radii[i]) * (style === 'stick' ? 1.3 : 1.25)).translate(pts[i].x, pts[i].y, pts[i].z), bones[i], style === 'segmented' ? 'metal' : mat);
    }
    if (capEnd) rig.add(K.sphere(Math.abs(radii[n - 1]) * 1.1).translate(pts[n - 1].x, pts[n - 1].y, pts[n - 1].z), bones[n - 1], mat);
  }
}

function buildArms(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  const pairs = c.cnt(p.armPairs);
  for (let i = 0; i < pairs; i++) {
    for (const side of [1, -1]) {
      const sn = side > 0 ? 'L' : 'R';
      const v = 0.8 - i * 0.2;
      let shoulder, parent;
      if (c.hasTorso) {
        const s = c.tSurf(v, side * PI / 2);
        shoulder = s.p.addScaledVector(s.n, -Math.abs(p.armThickness) * 0.3);
        parent = c.boneAt(v);
      } else {
        const s = c.hSurf(side * PI / 2 * 0.95, -0.25 - i * 0.3);
        shoulder = s.p; parent = m.head;
      }
      const a = p.armLength * c.asym(`arm${i}${sn}`);
      const spread = p.armSpread;
      const step = v3(side * Math.sin(spread) * a / 2, -Math.cos(spread) * a / 2, 0.01);
      const elbow = shoulder.clone().add(step);
      const wrist = elbow.clone().add(step);
      const prefix = pairs > 1 ? `Arm${i}_${sn}` : `Arm_${sn}`;
      const bones = chain(c, prefix, parent, [shoulder, elbow, wrist], ['Upper', 'Lower', 'Hand']);
      const th = p.armThickness * c.asym(`armT${i}${sn}`);
      addChainGeo(c, [shoulder, elbow, wrist], bones, th, th * 0.85, 'skin', p.limbStyle, p.handStyle === 'none');
      const dir = step.clone().normalize();
      if (dir.lengthSq() < 0.5) dir.set(0, -1, 0);
      const grip = buildHand(c, wrist, dir, side, bones[2]);
      m.arms.push({ bones, side, pair: i, grip, dir });
    }
  }
}

function buildHand(c, wrist, dir, side, bone) {
  const { p, K, rig } = c;
  const hs = p.handSize * c.asym(`hand${side}`);
  const center = wrist.clone().addScaledVector(dir, hs * 0.8);
  switch (p.handStyle) {
    case 'mitten': {
      const t = center.clone().add(v3(-side * hs * 0.2, hs * 0.2, hs * 0.7));
      if (c.melty) {
        rig.addSdf(ellipsoid(center, v3(hs, hs * 1.15, hs * 0.75), [[bone, 1]]));
        rig.addSdf(ellipsoid(t, v3(hs * 0.35, hs * 0.35, hs * 0.35), [[bone, 1]]));
        break;
      }
      rig.add(K.sphere(hs, hs * 1.15, hs * 0.75).translate(center.x, center.y, center.z), bone, 'skin');
      rig.add(K.sphere(hs * 0.35).translate(t.x, t.y, t.z), bone, 'skin');
      break;
    }
    case 'claw': {
      if (c.melty) rig.addSdf(ellipsoid(center, v3(hs * 0.7, hs * 0.7, hs * 0.7), [[bone, 1]]));
      else rig.add(K.sphere(hs * 0.7).translate(center.x, center.y, center.z), bone, 'skin');
      for (let k = -1; k <= 1; k++) {
        const d = dir.clone().add(v3(k * 0.35, 0, 0.35)).normalize();
        const g = K.cone(hs * 0.22, hs * 1.1); orient(g, UP, d);
        const at = center.clone().addScaledVector(d, hs * 0.9);
        rig.add(g.translate(at.x, at.y, at.z), bone, 'belly');
      }
      break;
    }
    case 'pincer': {
      for (const k of [-1, 1]) {
        const g = K.cone(hs * 0.35, hs * 1.6); bend(g, k * 0.45, hs * 1.6);
        orient(g, UP, dir.clone().add(v3(0, 0, k * 0.4)).normalize());
        const at = center.clone().addScaledVector(dir, hs * 0.5).add(v3(0, 0, k * hs * 0.35));
        rig.add(g.translate(at.x, at.y, at.z), bone, 'accent');
      }
      rig.add(K.sphere(hs * 0.6).translate(center.x, center.y, center.z), bone, 'metal');
      break;
    }
    case 'hook': {
      const g = K.torus(hs * 0.6, hs * 0.14, PI * 1.3);
      g.rotateY(PI / 2); g.rotateX(-PI / 2);
      g.translate(center.x, center.y - hs * 0.5, center.z + hs * 0.3);
      rig.add(g, bone, 'metal');
      rig.add(K.cyl(hs * 0.4, hs * 0.5, hs * 0.5).translate(center.x, center.y + hs * 0.1, center.z), bone, 'cloth');
      break;
    }
    default: break;
  }
  return center.clone().addScaledVector(dir, hs * 0.4);
}

// ---------------------------------------------------------------------------
function buildLocomotion(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  const loco = p.locomotion;
  if (loco === 'legs' && c.legPairs > 0) buildLegs(c);
  else if (loco === 'wheel') {
    const wr = p.wheelSize;
    const spots = [];
    if (c.upright) spots.push({ at: v3(0, Math.abs(wr), 0), name: 'Wheel' });
    else {
      const n = Math.max(1, c.cnt(p.legPairs));
      for (let i = 0; i < n; i++) {
        const z = c.frameOrigin.z + c.L * (n === 1 ? 0.5 : 0.12 + 0.76 * (1 - i / (n - 1)));
        for (const s of [1, -1]) spots.push({ at: v3(s * (c.W * 0.5 + Math.abs(wr) * 0.35), Math.abs(wr), z), name: `Wheel${i}_${s > 0 ? 'L' : 'R'}` });
      }
    }
    for (const sp of spots) {
      const b = rig.bone(sp.name, m.root, sp.at);
      const tire = K.torus(wr * 0.78, wr * 0.22); tire.rotateY(PI / 2);
      rig.add(tire.translate(sp.at.x, sp.at.y, sp.at.z), b, 'pupil');
      const hub = K.cyl(wr * 0.3, wr * 0.3, wr * 0.35); hub.rotateZ(PI / 2);
      rig.add(hub.translate(sp.at.x, sp.at.y, sp.at.z), b, 'metal');
      for (const a of [0, PI / 3, (2 * PI) / 3]) {
        const spoke = K.box(wr * 0.08, wr * 1.5, wr * 0.08); spoke.rotateX(a);
        rig.add(spoke.translate(sp.at.x, sp.at.y, sp.at.z), b, 'accent');
      }
      m.wheels.push({ bone: b, radius: Math.abs(wr) });
      // strut from body to axle
      const top = c.upright ? rig.world(m.hips) : v3(sp.at.x * 0.6, c.frameOrigin.y, sp.at.z);
      rig.add(K.between(top, sp.at, Math.abs(wr) * 0.12 + 0.01), m.hips, 'metal');
    }
  } else if (loco === 'hover') {
    const hp = rig.world(m.hips);
    const at = c.upright ? hp.clone().add(v3(0, -0.1 * c.L - 0.03, 0)) : v3(0, c.frameOrigin.y - c.D * 0.45, 0);
    const r = Math.max(0.05, Math.abs(c.W) * 0.4);
    rig.add(K.cyl(r, r * 0.7, 0.05).translate(at.x, at.y, at.z), m.hips, 'metal');
    rig.add(K.torus(r * 0.75, 0.02).rotateX(PI / 2).translate(at.x, at.y - 0.03, at.z), m.hips, 'glow');
    const flame = K.cone(r * 0.5, 0.18); flame.rotateX(PI);
    rig.add(flame.translate(at.x, at.y - 0.13, at.z), m.hips, 'flame');
  } else if (loco === 'tentacles' && c.tentacles > 0) {
    const n = c.tentacles;
    const base = rig.world(m.hips);
    if (!c.upright) base.set(0, c.frameOrigin.y - c.D * 0.3, 0);
    const rb = c.hasTorso ? Math.abs(c.W) * 0.3 * Math.abs(p.hips) : Math.abs(c.head.rx) * 0.6;
    const tl = p.tentacleLength;
    const th = Math.max(0.008, Math.abs(p.legThickness) * 1.1);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * PI * 2 + PI / n;
      const d = v3(Math.sin(a), 0, Math.cos(a));
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const y = THREE.MathUtils.lerp(base.y, th, Math.min(1, t * 1.35));
        pts.push(base.clone().addScaledVector(d, rb + Math.abs(tl) * 0.8 * t).setY(y + (k === 4 ? th * 1.5 : 0)));
      }
      const bones = chain(c, `Tentacle${j}`, m.hips, pts);
      addChainGeo(c, pts, bones, th, th * 0.35, 'skin', 'hose');
      m.tentacles.push({ bones, dir: d, phase: j / n });
    }
  }
}

function buildLegs(c) {
  const { p, rig } = c;
  const m = rig.meta;
  const n = c.legPairs;
  const σ = c.splay;
  for (let i = 0; i < n; i++) {
    for (const side of [1, -1]) {
      const sn = side > 0 ? 'L' : 'R';
      let hip, parent;
      if (c.upright) {
        const z = n === 1 ? 0 : THREE.MathUtils.lerp(c.D * 0.3, -c.D * 0.3, i / (n - 1));
        const hw = c.hasTorso ? Math.abs(c.W) * 0.22 * Math.abs(p.hips) : Math.abs(c.head.rx) * 0.45;
        hip = v3(side * (hw + Math.abs(p.legThickness) * 0.4), c.lift, z);
        parent = m.hips;
      } else {
        const v = n === 1 ? 0.5 : 0.12 + 0.76 * (1 - i / (n - 1));
        const s = c.tSurf(v, side * PI / 2);
        hip = v3(side * Math.abs(c.W) * 0.32 * c.profile(v), c.lift, s.p.z);
        parent = c.boneAt(v);
      }
      const drop = hip.y - c.ankleY;
      const u = Math.abs(p.legLength) / 2;
      const knee = hip.clone().add(v3(side * u * σ * 1.1, -drop * 0.5 * (1 - σ) + u * 0.35 * σ, 0.015));
      const ankle = v3(knee.x + side * u * 0.3 * σ, c.ankleY, hip.z);
      const prefix = n > 1 ? `Leg${i}_${sn}` : `Leg_${sn}`;
      const bones = chain(c, prefix, parent, [hip, knee, ankle], ['Upper', 'Lower', 'Foot']);
      const th = p.legThickness * c.asym(`legT${i}${sn}`);
      addChainGeo(c, [hip, knee, ankle], bones, th, th * 0.8, 'skin', p.limbStyle, p.footStyle === 'none');
      buildFoot(c, ankle, side, bones[2], i);
      const phase = ((i % 2) * 0.5 + (side > 0 ? 0 : 0.5)) % 1;
      m.legs.push({ bones, side, pair: i, phase, splayed: σ > 0.35 });
    }
  }
}

function buildFoot(c, ankle, side, bone, i) {
  const { p, K, rig } = c;
  const fs = p.footSize * c.asym(`foot${i}${side}`);
  const a = Math.abs(fs);
  switch (p.footStyle) {
    case 'shoe':
      rig.add(K.sphere(fs * 0.7, fs * 0.5, fs * 1.3).translate(ankle.x, a * 0.5, ankle.z + fs * 0.5), bone, 'accent');
      break;
    case 'paw':
      if (c.melty) rig.addSdf(ellipsoid(v3(ankle.x, a * 0.5, ankle.z + fs * 0.3), v3(fs * 0.8, fs * 0.5, fs), [[bone, 1]]));
      else rig.add(K.sphere(fs * 0.8, fs * 0.5, fs).translate(ankle.x, a * 0.5, ankle.z + fs * 0.3), bone, 'skin');
      for (let k = -1; k <= 1; k++) rig.add(K.sphere(fs * 0.22).translate(ankle.x + k * fs * 0.4, a * 0.25, ankle.z + fs * 1.1), bone, 'belly');
      break;
    case 'peg':
      rig.add(K.cyl(fs * 0.55, fs * 0.75, fs).translate(ankle.x, a * 0.5, ankle.z), bone, 'metal');
      break;
    case 'flipper':
      rig.add(K.sphere(fs * 1.1, fs * 0.18, fs * 2).translate(ankle.x + side * fs * 0.2, a * 0.18, ankle.z + fs * 1.2), bone, 'skin');
      break;
    case 'bird':
      for (const k of [-0.6, 0, 0.6, PI]) {
        const d = v3(Math.sin(k), 0, Math.cos(k));
        const g = K.cone(fs * 0.12, fs * (k === PI ? 0.6 : 1.2)); orient(g, UP, d);
        const at = v3(ankle.x, a * 0.12, ankle.z).addScaledVector(d, fs * (k === PI ? 0.3 : 0.6));
        rig.add(g.translate(at.x, at.y, at.z), bone, 'gold');
      }
      break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
function buildTail(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  if (!p.tailLength) return;
  let start, dir;
  if (c.upright) {
    start = c.hasTorso ? c.tSurf(0.15, PI).p : rig.world(m.hips).add(v3(0, 0, -Math.abs(c.head.rz) * 0.8));
    dir = v3(0, -0.35, -1).normalize();
  } else {
    start = c.toWorld(v3(0, 0.04 * c.L, -c.D * 0.15));
    dir = v3(0, 0.25, -1).normalize();
  }
  const segs = 5;
  const step = p.tailLength / segs;
  const pts = [start.clone()];
  for (let i = 0; i < segs; i++) {
    dir.applyAxisAngle(X, p.tailCurl / segs);
    pts.push(pts[i].clone().addScaledVector(dir, step));
  }
  const bones = chain(c, 'Tail', m.hips, pts);
  const th = p.tailThickness;
  addChainGeo(c, pts, bones, th, th * 0.35, 'skin', c.p.limbStyle === 'segmented' ? 'segmented' : 'hose');
  m.tails.push({ bones });
  m.chains.push({ bones, dir: dir.clone(), kind: 'tail' });
  const tip = pts[pts.length - 1], tb = bones[bones.length - 1];
  const a = Math.max(Math.abs(th), 0.01);
  if (p.tailTip === 'ball') rig.add(K.sphere(a * 1.4).translate(tip.x, tip.y, tip.z), tb, 'accent');
  else if (p.tailTip === 'fluff') rig.add(lumpify(K.sphere(a * 2.4, a * 2.4, a * 3), 0.01, c.noise).translate(tip.x, tip.y, tip.z), tb, 'belly');
  else if (p.tailTip === 'spade') {
    const g = K.cone(a * 2, a * 3.5); g.scale(1, 1, 0.3); orient(g, UP, dir);
    const at = tip.clone().addScaledVector(dir, a * 1.4);
    rig.add(g.translate(at.x, at.y, at.z), tb, 'accent');
  }
}

function buildWings(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  if (!p.wingSpan) return;
  for (const side of [1, -1]) {
    const sn = side > 0 ? 'L' : 'R';
    let root;
    if (c.hasTorso) root = c.tSurf(0.75, PI - side * 0.6).p;
    else root = c.hSurf(PI - side * 0.9, 0.1).p;
    const bone = rig.bone(`Wing_${sn}`, c.hasTorso ? m.chest : m.head, root);
    const len = (p.wingSpan / 2) * c.asym(`wing${sn}`);
    const parts = [];
    if (p.wingStyle === 'bat') {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0);
      sh.lineTo(len, len * 0.15);
      sh.lineTo(len * 0.85, -len * 0.35);
      sh.quadraticCurveTo(len * 0.7, -len * 0.18, len * 0.55, -len * 0.28);
      sh.quadraticCurveTo(len * 0.42, -len * 0.12, len * 0.3, -len * 0.36);
      sh.quadraticCurveTo(len * 0.18, -len * 0.15, 0, -len * 0.18);
      const g = new THREE.ShapeGeometry(sh, 4);
      g.rotateX(PI / 2);
      parts.push({ g, mat: 'membrane' });
      const bonesG = K.between(v3(0, 0, 0), v3(len, 0, len * 0.15), Math.max(0.006, len * 0.025));
      parts.push({ g: bonesG, mat: 'skin' });
    } else if (p.wingStyle === 'bug') {
      const a = K.sphere(len * 0.5, 0.004, len * 0.16); a.rotateY(0.25); a.translate(len * 0.5, 0, -len * 0.05);
      const b = K.sphere(len * 0.4, 0.004, len * 0.13); b.rotateY(0.6); b.translate(len * 0.38, -0.01, -len * 0.18);
      parts.push({ g: a, mat: 'wing' }, { g: b, mat: 'wing' });
    } else {
      for (let k = 0; k < 3; k++) {
        const l = len * (1 - k * 0.2);
        const g = K.sphere(l * 0.5, 0.012 + len * 0.01, len * (0.17 - k * 0.02));
        g.rotateY(0.15 + k * 0.25);
        g.translate(l * 0.5, -k * 0.008, -k * len * 0.12);
        parts.push({ g, mat: k === 1 ? 'belly' : 'skin' });
      }
    }
    for (const part of parts) {
      const g = part.g;
      if (side < 0) mirrorX(g);
      g.rotateX(c.upright ? -0.9 : 0);
      g.rotateZ(side * 0.35);
      g.translate(root.x, root.y, root.z);
      rig.add(g, bone, part.mat);
    }
    m.wings.push({ bone, side });
  }
}

function mirrorX(g) {
  g.scale(-1, 1, 1);
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  }
}

// ---------------------------------------------------------------------------
function buildBackAndNeck(c) {
  const { p, K, rig } = c;
  const m = rig.meta;
  const W = Math.abs(c.W), D = Math.abs(c.D), L = Math.abs(c.L);
  const nt = Math.max(Math.abs(p.neckThickness), Math.abs(c.head.rx) * 0.35, 0.02);

  // neckwear
  if (p.neckwear !== 'none') {
    const fwd = c.upright ? Z.clone() : v3(0, -0.3, 1).normalize();
    let knot = c.neckBase.clone().addScaledVector(fwd, nt * 1.05).add(v3(0, c.upright ? 0.01 : 0, 0));
    let bs = Math.max(0.02, nt * 0.7);
    let style = p.neckwear;
    if (!c.hasTorso) {
      // No body to hang a tie on: a dapper bowtie under the chin instead.
      const chin = c.hSurf(0, -0.75);
      knot = chin.p.addScaledVector(chin.n, 0.01);
      bs = Math.max(0.02, Math.abs(c.head.rx) * 0.18);
      style = 'bowtie';
    }
    if (style === 'bowtie') {
      for (const s of [1, -1]) {
        const g = K.cone(bs * 0.8, bs * 1.6); g.rotateZ(s * PI / 2); g.scale(1, 1, 0.5);
        rig.add(g.translate(knot.x - s * bs * 0.75, knot.y, knot.z), m.chest, 'accent');
      }
      rig.add(K.sphere(bs * 0.35).translate(knot.x, knot.y, knot.z + bs * 0.1), m.chest, 'accent');
    } else if (style === 'tie') {
      rig.add(K.sphere(bs * 0.4, bs * 0.4, bs * 0.25).translate(knot.x, knot.y, knot.z), m.chest, 'accent');
      const bottom = c.hasTorso ? c.tSurf(0.4, 0).p.addScaledVector(fwd, 0.01) : knot.clone().add(v3(0, -0.15, 0.03));
      const g = K.cyl(bs * 0.5, bs * 0.25, knot.distanceTo(bottom), 4);
      g.scale(1, 1, 0.25);
      orient(g, UP, knot.clone().sub(bottom).normalize());
      const mid = knot.clone().add(bottom).multiplyScalar(0.5);
      rig.add(g.translate(mid.x, mid.y, mid.z), m.chest, 'accent');
    } else if (style === 'scarf') {
      const t = K.torus(nt * 1.25, nt * 0.45);
      orient(t, Z, c.nDir);
      rig.add(t.translate(c.neckBase.x, c.neckBase.y, c.neckBase.z), m.chest, 'accent');
      const endTop = c.neckBase.clone().addScaledVector(fwd, nt * 1.3).add(v3(nt * 0.7, 0, 0));
      const end = K.box(nt * 0.8, nt * 3, nt * 0.25);
      end.translate(endTop.x, endTop.y - nt * 1.5, endTop.z);
      rig.add(end, m.chest, 'accent');
    }
  }

  if (p.backItem === 'none') return;
  const anchor = c.hasTorso ? c.tSurf(0.6, PI) : (() => { const s = c.hSurf(PI, 0); return s; })();
  const bone = c.hasTorso ? m.chest : m.head;
  const n = anchor.n;
  const Wb = c.hasTorso ? W : Math.abs(c.head.rx) * 2;
  const Lb = c.hasTorso ? L : Math.abs(c.head.ry) * 2;
  const Db = c.hasTorso ? D : Math.abs(c.head.rz) * 2;
  switch (p.backItem) {
    case 'backpack': {
      const g = K.box(Wb * 0.7, Lb * 0.45, Db * 0.45);
      const ctr = anchor.p.clone().addScaledVector(n, Db * 0.18);
      placeOnSurface(g, ctr, n); rig.add(g, bone, 'cloth');
      const pk = K.box(Wb * 0.45, Lb * 0.2, Db * 0.15);
      placeOnSurface(pk, ctr.clone().addScaledVector(n, Db * 0.25).addScaledVector(c.axis, -Lb * 0.08), n); rig.add(pk, bone, 'accent');
      break;
    }
    case 'jetpack': {
      for (const s of [1, -1]) {
        const at = anchor.p.clone().addScaledVector(n, Db * 0.2).add(v3(s * Wb * 0.18, 0, 0));
        const tank = K.cyl(Wb * 0.12, Wb * 0.12, Lb * 0.5); orient(tank, UP, c.axis);
        rig.add(tank.translate(at.x, at.y, at.z), bone, 'metal');
        const nozzleAt = at.clone().addScaledVector(c.axis, -Lb * 0.3);
        const fl = K.cone(Wb * 0.1, Lb * 0.35); orient(fl, UP, c.axis.clone().negate());
        const flAt = nozzleAt.clone().addScaledVector(c.axis, -Lb * 0.15);
        rig.add(fl.translate(flAt.x, flAt.y, flAt.z), bone, 'flame');
      }
      break;
    }
    case 'shell': {
      const s = c.hasTorso ? c.tSurf(0.5, PI) : anchor;
      const g = K.dome(Wb * 0.62, Db * 0.65, Lb * 0.5);
      orient(g, UP, s.n);
      const at = s.p.clone().addScaledVector(s.n, -Db * 0.25);
      rig.add(g.translate(at.x, at.y, at.z), c.hasTorso ? m.spine : m.head, 'accent');
      const rim = K.torus(1, 0.06); rim.scale(Wb * 0.62, Lb * 0.5, 1); orient(rim, Z, s.n);
      rig.add(rim.translate(at.x, at.y, at.z), c.hasTorso ? m.spine : m.head, 'belly');
      break;
    }
    case 'cape': {
      const top = c.hasTorso ? c.tSurf(0.92, PI).p.addScaledVector(n, 0.02) : anchor.p;
      const len = c.upright ? Math.max(0.1, top.y - 0.08) : L * 0.8;
      const g = K.box(Wb * 0.95, len, 0.012);
      if (c.upright) {
        g.translate(0, -len / 2, 0);
        g.rotateX(0.12);
      } else {
        g.rotateX(PI / 2); g.translate(0, 0, -len / 2);
      }
      rig.add(g.translate(top.x, top.y, top.z), bone, 'accent');
      break;
    }
  }
}

function buildSpikes(c) {
  const { p, K, rig } = c;
  const n = c.cnt(p.spikes);
  for (let i = 0; i < n; i++) {
    const v = n === 1 ? 0.6 : 0.15 + 0.8 * (i / (n - 1));
    const size = p.spikeSize * (0.6 + 0.4 * Math.sin(Math.PI * (n === 1 ? 0.5 : i / (n - 1))));
    let s, bone;
    if (c.hasTorso) { s = c.tSurf(v, PI); bone = c.boneAt(v); }
    else { s = c.hSurf(PI, -0.6 + v * 2); bone = rig.meta.head; }
    const g = K.cone(size * 0.45, size * 1.6); orient(g, UP, s.n);
    const at = s.p.clone().addScaledVector(s.n, size * 0.6);
    rig.add(g.translate(at.x, at.y, at.z), bone, 'accent');
  }
}

// ---------------------------------------------------------------------------
// Held items (built with the grip at the origin, pointing +Z, up +Y)
function buildItems(c) {
  const { p, rig } = c;
  const m = rig.meta;
  for (const [key, side] of [['itemRight', -1], ['itemLeft', 1]]) {
    const item = p[key];
    if (item === 'none') continue;
    const arm = m.arms.find((a) => a.side === side && a.pair === 0);
    let at, bone;
    if (arm) { at = arm.grip; bone = arm.bones[2]; }
    else if (side === -1 && m.mouth) { at = rig.world(m.mouth).add(v3(0, 0, 0.02)); bone = m.mouth; } // no hands? hold it in your mouth.
    else continue;
    for (const part of makeItem(c, item, side)) {
      part.g.translate(at.x, at.y, at.z);
      rig.add(part.g, bone, part.mat);
    }
  }
}

function makeItem(c, item, side) {
  const { K } = c;
  const s = c.p.itemSize;
  const out = [];
  const add = (g, mat) => out.push({ g, mat });
  switch (item) {
    case 'sword':
      add(K.box(0.05 * s, 0.012 * s, 0.45 * s).translate(0, 0, 0.3 * s), 'metal');
      add(K.box(0.16 * s, 0.03 * s, 0.03 * s).translate(0, 0, 0.065 * s), 'gold');
      add(K.cyl(0.015 * s, 0.015 * s, 0.12 * s).rotateX(PI / 2).translate(0, 0, 0), 'wood');
      break;
    case 'balloon':
      add(K.cyl(0.003 * s, 0.003 * s, 0.5 * s, 4).translate(0, 0.25 * s, 0), 'white');
      add(K.sphere(0.12 * s, 0.15 * s, 0.12 * s).translate(0, 0.62 * s, 0), 'accent');
      add(K.cone(0.02 * s, 0.03 * s).translate(0, 0.475 * s, 0), 'accent');
      break;
    case 'fish': {
      add(K.sphere(0.04 * s, 0.14 * s, 0.035 * s).translate(0, -0.16 * s, 0), 'cloth');
      const tail = K.cone(0.05 * s, 0.06 * s); tail.scale(1, 1, 0.25);
      add(tail.translate(0, -0.01 * s, 0), 'cloth');
      for (const sx of [-1, 1]) {
        add(K.sphere(0.012 * s).translate(sx * 0.03 * s, -0.25 * s, 0.012 * s), 'white');
        add(K.sphere(0.006 * s).translate(sx * 0.038 * s, -0.25 * s, 0.018 * s), 'pupil');
      }
      break;
    }
    case 'baguette': {
      const g = K.sphere(0.035 * s, 0.035 * s, 0.3 * s); g.rotateX(-0.5); g.translate(0, 0.12 * s, 0.22 * s);
      add(g, 'wood');
      break;
    }
    case 'wrench':
      add(K.box(0.035 * s, 0.015 * s, 0.26 * s).translate(0, 0, 0.11 * s), 'metal');
      add(K.torus(0.04 * s, 0.015 * s, PI * 1.5).rotateX(PI / 2).rotateY(PI * 0.75).translate(0, 0, 0.27 * s), 'metal');
      break;
    case 'lollipop':
      add(K.cyl(0.006 * s, 0.006 * s, 0.25 * s, 6).translate(0, 0.12 * s, 0), 'white');
      add(K.cyl(0.09 * s, 0.09 * s, 0.025 * s).rotateX(PI / 2).translate(0, 0.3 * s, 0), 'accent');
      add(K.torus(0.05 * s, 0.012 * s).translate(0, 0.3 * s, 0.013 * s), 'white');
      break;
    case 'shield':
      add(K.cyl(0.18 * s, 0.18 * s, 0.03 * s).rotateZ(PI / 2).translate(side * 0.04 * s, 0, 0.02 * s), 'cloth');
      add(K.sphere(0.05 * s).translate(side * 0.06 * s, 0, 0.02 * s), 'gold');
      add(K.torus(0.17 * s, 0.015 * s).rotateY(PI / 2).translate(side * 0.055 * s, 0, 0.02 * s), 'gold');
      break;
  }
  return out;
}

