// Procedural animation clips. Each clip is a function (pose, t, ctx) that poses bones by role
// (legs, arms, tails...). We sample it at FPS and bake standard keyframe tracks, so the GLB
// carries plain glTF animations that any engine can play.
import * as THREE from 'three';

const FPS = 24;
const TAU = Math.PI * 2;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// name: [duration seconds, loop?]
export const CLIP_INFO = {
  Idle: [4, true], Walk: [1, true], Run: [0.6, true], Jump: [1.2, false], Wave: [2, true],
  Dance: [2, true], Talk: [3, true], Hit: [0.6, false], Die: [1.5, false], Panic: [0.8, true],
};

class Pose {
  constructor() { this.q = new Map(); this.p = new Map(); this.s = new Map(); }
  rot(b, x = 0, y = 0, z = 0) {
    if (!b || (!x && !y && !z)) return;
    this._mul(b, new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ')));
  }
  axis(b, axis, angle) {
    if (!b || !angle) return;
    this._mul(b, new THREE.Quaternion().setFromAxisAngle(axis, angle));
  }
  _mul(b, q) { const cur = this.q.get(b); this.q.set(b, cur ? cur.multiply(q) : q); }
  move(b, x = 0, y = 0, z = 0) {
    if (!b) return;
    const cur = this.p.get(b) || new THREE.Vector3();
    this.p.set(b, cur.add(new THREE.Vector3(x, y, z)));
  }
  scale(b, x = 1, y = 1, z = 1) {
    if (!b) return;
    const cur = this.s.get(b) || new THREE.Vector3(1, 1, 1);
    this.s.set(b, cur.multiply(new THREE.Vector3(x, y, z)));
  }
}

// Piecewise smoothstep curve through [u, value] keys.
function curve(u, keys) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [u0, v0] = keys[i], [u1, v1] = keys[i + 1];
    if (u <= u1) {
      const t = (u - u0) / Math.max(1e-6, u1 - u0);
      return v0 + (v1 - v0) * t * t * (3 - 2 * t);
    }
  }
  return keys[keys.length - 1][1];
}

function chainAxes(dir) {
  const d = dir.clone().normalize();
  let a = new THREE.Vector3().crossVectors(d, Y);
  if (a.lengthSq() < 1e-4) a = X.clone();
  a.normalize();
  const b = new THREE.Vector3().crossVectors(d, a).normalize();
  return [a, b];
}

// ---------------------------------------------------------------------------
// Shared motion helpers
function wobbleChains(P, m, t, dur, amp, cycles = 1, filter) {
  for (const ch of m.chains) {
    if (filter && !filter(ch)) continue;
    const [a, b] = chainAxes(ch.dir);
    const k = ch.kind === 'tail' ? 1.4 : 1;
    ch.bones.forEach((bone, i) => {
      const ph = TAU * cycles * (t / dur) - i * 0.8;
      P.axis(bone, a, amp * k * 0.5 * Math.sin(ph + 1.3));
      P.axis(bone, b, amp * k * Math.sin(ph));
    });
  }
}

function waveTentacles(P, m, t, dur, amp, cycles = 1) {
  for (const tc of m.tentacles) {
    const [a] = chainAxes(tc.dir);
    tc.bones.forEach((bone, i) => {
      P.axis(bone, a, amp * Math.sin(TAU * (cycles * t / dur + tc.phase) - i * 0.9));
      P.axis(bone, Y, amp * 0.4 * Math.cos(TAU * (cycles * t / dur + tc.phase) - i * 0.6));
    });
  }
}

function spin(P, m, t, dur, mult = 1) {
  for (const s of m.spinners) {
    const revs = Math.max(1, Math.round(s.speed * mult * dur / 2));
    const ang = TAU * revs * (t / dur);
    if (s.axis === 'y') P.rot(s.bone, 0, ang, 0); else P.rot(s.bone, ang, 0, 0);
  }
}

function blink(P, m, t, dur, at = [0.3, 0.75]) {
  let s = 1;
  for (const u of at) {
    const d = Math.abs(t / dur - u) * dur; // seconds from blink centre
    if (d < 0.08) s = Math.min(s, 0.1 + 0.9 * (d / 0.08));
  }
  if (s < 1) for (const e of m.eyes) P.scale(e.bone, 1, s, 1);
}

function look(P, m, yaw, pitch = 0) {
  for (const e of m.eyes) P.rot(e.pupil, pitch, yaw, 0);
}

function wheels(P, m, t, dur, revs) {
  for (const w of m.wheels) P.rot(w.bone, TAU * revs * (t / dur), 0, 0);
}

function hasGround(m) { return m.legs.length > 0 || m.locomotion === 'wheel' || m.locomotion === 'hover' || m.tentacles.length > 0; }

// Walk / run / panic gait
function locomote(P, m, t, dur, o) {
  const E = m.energy;
  const phi = TAU * o.cycles * (t / dur);
  for (const leg of m.legs) {
    const ph = phi + TAU * leg.phase;
    const [u, l, f] = leg.bones;
    const swing = o.stride * E * Math.sin(ph);
    const lift = o.knee * E * Math.max(0, Math.cos(ph));
    if (leg.splayed) {
      P.rot(u, 0, -leg.side * swing * 0.7, leg.side * lift * 0.5);
      P.rot(l, 0, 0, -leg.side * lift * 0.3);
    } else {
      P.rot(u, -swing, 0, 0);
      P.rot(l, lift, 0, 0);
      P.rot(f, swing - lift * 0.8, 0, 0);
    }
  }
  const biped = m.legs.length <= 2;
  if (m.legs.length) {
    P.move(m.hips, 0, -o.bob * E * Math.cos(phi * (biped ? 2 : 2)), 0);
    P.rot(m.hips, 0, 0.08 * E * Math.sin(phi) * (biped ? 1 : 0.3), 0.04 * E * Math.sin(phi));
    P.rot(m.chest, 0, -0.1 * E * Math.sin(phi) * (biped ? 1 : 0.3), 0);
  } else if (m.locomotion === 'wheel') {
    wheels(P, m, t, dur, o.wheelRevs);
    P.move(m.hips, 0, 0.005 * Math.sin(phi * 4), 0);
  } else if (m.locomotion === 'hover') {
    P.move(m.hips, 0, 0.03 * E * Math.sin(phi), 0);
  } else if (m.tentacles.length) {
    waveTentacles(P, m, t, dur, 0.35 * E, o.cycles);
    P.move(m.hips, 0, 0.03 * E * Math.sin(phi * 2), 0);
  } else {
    // no legs at all: hop like a happy bean
    const h = Math.abs(Math.sin(phi));
    P.move(m.hips, 0, o.hop * E * h, 0);
    const sq = 1 - 0.18 * E * Math.pow(1 - h, 6);
    P.scale(m.hips, 1 + (1 - sq) * 0.8, sq, 1 + (1 - sq) * 0.8);
  }
  P.rot(m.spine, o.lean * E, 0, 0);
  if (m.bodyPlan !== 'horizontal') P.rot(m.head, -o.lean * 0.6 * E + 0.05 * Math.sin(phi * 2), 0, 0);
  for (const arm of m.arms) {
    const ph = phi + (arm.side > 0 ? 0 : Math.PI) + arm.pair * 0.6;
    if (o.flail) {
      P.rot(arm.bones[0], 0.6 * Math.sin(ph * 2), 0, arm.side * (2.3 + 0.5 * Math.sin(ph * 3)));
      P.rot(arm.bones[1], -0.9 * Math.abs(Math.sin(ph * 2)), 0, arm.side * 0.4 * Math.sin(ph * 4));
    } else {
      P.rot(arm.bones[0], o.arm * E * Math.sin(ph), 0, arm.side * 0.12);
      P.rot(arm.bones[1], -o.elbow, 0, 0);
    }
  }
  for (const w of m.wings) P.rot(w.bone, 0, 0, w.side * o.flap * Math.sin(phi * 2));
  wobbleChains(P, m, t, dur, o.jiggle * m.jiggle, o.cycles);
  spin(P, m, t, dur, o.spin);
}

// ---------------------------------------------------------------------------
const CLIPS = {
  Idle(P, m, t, dur) {
    const E = m.energy, u = t / dur, w = TAU * u;
    P.move(m.hips, 0, 0.008 * E * Math.sin(w * 2), 0);
    P.rot(m.spine, 0.02 * E * Math.sin(w * 2), 0, 0);
    P.rot(m.head, 0.04 * E * Math.sin(w * 2 + 1), 0.25 * E * Math.sin(w), 0.05 * E * Math.sin(w * 3));
    for (const a of m.arms) {
      P.rot(a.bones[0], 0.05 * E * Math.sin(w + a.side), 0, a.side * (0.08 + 0.05 * E * Math.sin(w * 2)));
      P.rot(a.bones[1], -0.15 - 0.08 * Math.sin(w * 2), 0, 0);
    }
    for (const wg of m.wings) P.rot(wg.bone, 0, 0, wg.side * (-0.25 + 0.1 * Math.sin(w * 2)));
    if (!hasGround(m)) {
      const s = 0.03 * E * Math.sin(w * 2);
      P.scale(m.hips, 1 + s * 0.6, 1 - s, 1 + s * 0.6);
    }
    if (m.locomotion === 'hover') P.move(m.hips, 0, 0.03 * Math.sin(w * 2), 0);
    if (m.locomotion === 'wheel') P.rot(m.hips, 0.04 * Math.sin(w * 2), 0, 0);
    waveTentacles(P, m, t, dur, 0.18 * E, 1);
    wobbleChains(P, m, t, dur, 0.12 * m.jiggle, 2);
    spin(P, m, t, dur);
    blink(P, m, t, dur);
    look(P, m, curve(u, [[0, 0], [0.18, 0], [0.23, 0.35], [0.45, 0.35], [0.5, -0.35], [0.7, -0.35], [0.75, 0], [1, 0]]), 0);
  },

  Walk(P, m, t, dur) {
    locomote(P, m, t, dur, { cycles: 1, stride: 0.45, knee: 0.9, bob: 0.015, arm: 0.45, elbow: 0.3, lean: 0.05, hop: 0.08, flap: 0.3, jiggle: 0.25, wheelRevs: 1, spin: 1 });
    blink(P, m, t, dur, [0.5]);
  },

  Run(P, m, t, dur) {
    locomote(P, m, t, dur, { cycles: 1, stride: 0.75, knee: 1.5, bob: 0.03, arm: 0.9, elbow: 1.2, lean: 0.2, hop: 0.15, flap: 0.6, jiggle: 0.4, wheelRevs: 2, spin: 2 });
  },

  Panic(P, m, t, dur) {
    locomote(P, m, t, dur, { cycles: 2, stride: 0.8, knee: 1.6, bob: 0.03, arm: 1, elbow: 1, lean: -0.05, hop: 0.2, flap: 1.0, jiggle: 0.7, wheelRevs: 4, spin: 4, flail: true });
    P.rot(m.head, 0, 0.45 * Math.sin(TAU * 4 * t / dur), 0);
    for (const e of m.eyes) P.scale(e.bone, 1.35, 1.35, 1.35);
    look(P, m, 0.4 * Math.sin(TAU * 8 * t / dur), 0.2 * Math.cos(TAU * 6 * t / dur));
    P.scale(m.mouth, 1.2, 1.8, 1);
  },

  Jump(P, m, t, dur) {
    const E = m.energy, u = t / dur;
    const crouch = curve(u, [[0, 0], [0.2, 1], [0.3, 0], [0.78, 0], [0.86, 0.8], [1, 0]]);
    const air = curve(u, [[0, 0], [0.26, 0], [0.36, 1], [0.62, 1], [0.78, 0], [1, 0]]);
    const x = THREE.MathUtils.clamp((u - 0.28) / 0.5, 0, 1);
    const h = 4 * x * (1 - x);
    const up = 0.45 * E * h - 0.1 * crouch;
    P.move(m.hips, 0, up, 0);
    for (const w of m.wheels) P.move(w.bone, 0, Math.max(0, up), 0);
    for (const leg of m.legs) {
      const [a, b, f] = leg.bones;
      if (leg.splayed) P.rot(a, 0, 0, leg.side * (0.35 * crouch - 0.4 * air));
      else { P.rot(a, -0.7 * crouch - 0.5 * air, 0, 0); P.rot(b, 1.4 * crouch + 0.9 * air, 0, 0); P.rot(f, -0.7 * crouch - 0.4 * air, 0, 0); }
    }
    for (const arm of m.arms) {
      P.rot(arm.bones[0], 0.6 * crouch - 0.3 * air, 0, arm.side * (0.1 + 2.5 * air));
      P.rot(arm.bones[1], -0.3 * crouch, 0, arm.side * 0.3 * air);
    }
    for (const w of m.wings) P.rot(w.bone, 0, 0, w.side * (0.9 * Math.sin(TAU * 6 * u) * air - 0.3 * crouch));
    P.rot(m.spine, 0.25 * crouch - 0.1 * air, 0, 0);
    P.rot(m.head, 0.2 * crouch - 0.2 * air, 0, 0);
    if (!hasGround(m)) P.scale(m.hips, 1 + 0.25 * crouch - 0.1 * air, 1 - 0.3 * crouch + 0.18 * air, 1 + 0.25 * crouch - 0.1 * air);
    waveTentacles(P, m, t, dur, 0.5 * air + 0.1, 2);
    for (const e of m.eyes) P.scale(e.bone, 1 + 0.25 * air, 1 + 0.25 * air - 0.5 * crouch, 1);
    P.scale(m.mouth, 1, 1 + air, 1);
    wobbleChains(P, m, t, dur, 0.3 * (air + crouch) * m.jiggle, 2);
    spin(P, m, t, dur, 3);
  },

  Wave(P, m, t, dur) {
    const E = m.energy, u = t / dur;
    const r = curve(u, [[0, 0], [0.15, 1], [0.85, 1], [1, 0]]);
    const wag = Math.sin(TAU * 4 * u) * r;
    const arm = m.arms.find((a) => a.side < 0 && a.pair === 0) || m.arms[0];
    if (arm) {
      P.rot(arm.bones[0], -0.2 * r, 0, arm.side * 2.6 * r);
      P.rot(arm.bones[1], 0, 0, arm.side * 0.5 * wag * E);
      P.rot(arm.bones[2], 0, 0, arm.side * 0.3 * wag * E);
      for (const other of m.arms) if (other !== arm) P.rot(other.bones[0], 0.05, 0, other.side * (0.1 + 0.05 * Math.sin(TAU * u)));
    } else {
      const leg = m.legs.find((l) => l.pair === 0 && l.side < 0);
      if (leg) {
        if (leg.splayed) P.rot(leg.bones[0], 0, 0, leg.side * 1.0 * r);
        else P.rot(leg.bones[0], -1.3 * r, 0, leg.side * 0.2 * r);
        P.rot(leg.bones[1], 0.4 * wag, 0, 0);
      } else if (m.tentacles.length) {
        const tc = m.tentacles[0];
        tc.bones.forEach((b, i) => P.rot(b, -0.5 * r, 0, 0.4 * wag * (i + 1) / tc.bones.length));
      }
    }
    for (const w of m.wings) if (w.side < 0) P.rot(w.bone, 0, 0, w.side * (0.8 * r + 0.4 * wag));
    P.rot(m.head, 0, -0.15 * r, -0.15 * r);
    P.move(m.hips, 0, 0.01 * Math.sin(TAU * 2 * u), 0);
    wobbleChains(P, m, t, dur, 0.15 * m.jiggle, 2);
    waveTentacles(P, m, t, dur, 0.15, 1);
    spin(P, m, t, dur);
    blink(P, m, t, dur, [0.5]);
    P.scale(m.mouth, 1.1, 1.3 * r + (1 - r), 1);
  },

  Dance(P, m, t, dur) {
    const E = m.energy, u = t / dur;
    const beat = TAU * 4 * u, sway = Math.sin(TAU * 2 * u);
    P.move(m.hips, 0.05 * E * sway, -0.03 * E * (1 - Math.cos(beat)) / 2, 0);
    P.rot(m.hips, 0, 0.15 * E * sway, -0.1 * E * sway);
    P.rot(m.chest, 0, -0.2 * E * sway, 0.12 * E * sway);
    P.rot(m.head, 0.15 * E * Math.sin(beat), 0, 0.2 * E * sway);
    for (const leg of m.legs) {
      const k = 0.35 * E * (1 - Math.cos(beat + (leg.side > 0 ? 0 : Math.PI))) / 2;
      if (leg.splayed) P.rot(leg.bones[0], 0, 0, leg.side * k * 0.6);
      else { P.rot(leg.bones[0], -k * 0.6, 0, 0); P.rot(leg.bones[1], k, 0, 0); P.rot(leg.bones[2], -k * 0.4, 0, 0); }
    }
    for (const arm of m.arms) {
      P.rot(arm.bones[0], -0.3, 0, arm.side * (1.6 + 0.8 * E * Math.sin(TAU * 2 * u + arm.side * Math.PI / 2 + arm.pair)));
      P.rot(arm.bones[1], 0, 0, arm.side * 0.6 * Math.sin(beat));
    }
    for (const w of m.wings) P.rot(w.bone, 0, 0, w.side * 0.5 * Math.sin(beat));
    for (const w of m.wheels) P.rot(w.bone, 0.6 * sway, 0, 0);
    if (!hasGround(m)) {
      const s = 0.12 * E * Math.sin(beat);
      P.scale(m.hips, 1 + s * 0.6, 1 - s, 1 + s * 0.6);
    }
    waveTentacles(P, m, t, dur, 0.4 * E, 4);
    wobbleChains(P, m, t, dur, 0.35 * m.jiggle, 4);
    spin(P, m, t, dur, 2);
    look(P, m, 0.3 * Math.cos(TAU * 2 * u), 0.3 * Math.sin(TAU * 2 * u));
    P.scale(m.mouth, 1.1, 1.4, 1);
  },

  Talk(P, m, t, dur) {
    const E = m.energy, u = t / dur;
    const env = 0.6 + 0.4 * Math.sin(TAU * 2 * u);
    const o = Math.abs(Math.sin(TAU * 9 * u)) * env;
    P.scale(m.mouth, 1 + 0.15 * o, 1 + 1.1 * o * E, 1);
    P.rot(m.head, 0.06 * E * Math.sin(TAU * 6 * u), 0.15 * E * Math.sin(TAU * u), 0.05 * Math.sin(TAU * 2 * u));
    const g = (Math.sin(TAU * 2 * u) + 1) / 2;
    m.arms.forEach((arm, i) => {
      const k = i % 2 ? 1 - g : g;
      P.rot(arm.bones[0], -0.5 * k * E, 0, arm.side * (0.15 + 0.2 * k));
      P.rot(arm.bones[1], -0.9 * k * E, 0, 0);
    });
    P.move(m.hips, 0, 0.006 * Math.sin(TAU * 3 * u), 0);
    wobbleChains(P, m, t, dur, 0.12 * m.jiggle, 3);
    waveTentacles(P, m, t, dur, 0.15, 1);
    spin(P, m, t, dur);
    blink(P, m, t, dur, [0.45]);
  },

  Hit(P, m, t, dur) {
    const u = t / dur;
    const k = curve(u, [[0, 0], [0.12, 1], [1, 0]]);
    P.rot(m.spine, -0.35 * k, 0, 0.1 * k);
    P.rot(m.head, -0.5 * k, 0.2 * k, 0);
    P.move(m.hips, 0, -0.02 * k, -0.05 * k);
    for (const arm of m.arms) P.rot(arm.bones[0], -0.4 * k, 0, arm.side * 1.0 * k);
    for (const e of m.eyes) P.scale(e.bone, 1 + 0.3 * k, 1 - 0.75 * k, 1);
    if (!hasGround(m)) P.scale(m.hips, 1 + 0.2 * k, 1 - 0.25 * k, 1 + 0.2 * k);
    P.scale(m.mouth, 1 - 0.3 * k, 1 + 1.2 * k, 1);
    wobbleChains(P, m, t, dur, 0.5 * (1 - u) * m.jiggle, 3);
  },

  Die(P, m, t, dur) {
    const u = t / dur;
    const f = curve(u, [[0, 0], [0.15, -0.08], [0.6, 1], [0.7, 0.93], [0.8, 1], [1, 1]]);
    const limp = curve(u, [[0, 0], [0.5, 1], [1, 1]]);
    if (m.bodyPlan === 'horizontal') P.rot(m.root, 0, 0, Math.PI / 2 * f);
    else P.rot(m.root, -Math.PI / 2 * f, 0, 0);
    for (const arm of m.arms) {
      P.rot(arm.bones[0], -0.4 * limp, 0, arm.side * 1.3 * limp);
      P.rot(arm.bones[1], 0, 0, arm.side * 0.4 * limp);
    }
    for (const leg of m.legs) P.rot(leg.bones[0], -0.3 * limp * (leg.side > 0 ? 1 : 0.4), 0, 0);
    for (const w of m.wings) P.rot(w.bone, 0, 0, -w.side * 0.6 * limp);
    for (const e of m.eyes) P.scale(e.bone, 1, 1 - 0.9 * limp, 1);
    P.rot(m.head, 0, 0.4 * limp, 0);
    P.scale(m.mouth, 1, 1 + 0.8 * limp, 1);
    waveTentacles(P, m, t, dur, 0.4 * (1 - limp), 2);
    for (const tc of m.tentacles) tc.bones.forEach((b) => P.rot(b, 0.15 * limp, 0, 0));
    wobbleChains(P, m, t, dur, 0.2 * (1 - limp) * m.jiggle, 3);
  },
};

// ---------------------------------------------------------------------------
// Bake every clip into THREE.AnimationClips. All clips carry tracks for the same bone set
// so switching clips in any engine fully resets the pose.
export function makeClips(built, names = Object.keys(CLIP_INFO)) {
  const m = built.rig.meta;
  const k = built.params.height;
  const boneByName = new Map(built.bones.map((b) => [b.name, b]));
  const rest = new Map(built.bones.map((b) => [b.name, b.position.clone()]));
  const sampled = names.map((name) => {
    const [dur] = CLIP_INFO[name];
    const frames = Math.max(2, Math.round(dur * FPS) + 1);
    const poses = [];
    for (let i = 0; i < frames; i++) {
      const t = (i / (frames - 1)) * dur;
      const P = new Pose();
      CLIPS[name](P, m, t, dur);
      poses.push(P);
    }
    return { name, dur, frames, poses };
  });
  const qSet = new Set(), pSet = new Set(), sSet = new Set();
  for (const s of sampled) for (const P of s.poses) {
    P.q.forEach((_, b) => qSet.add(b)); P.p.forEach((_, b) => pSet.add(b)); P.s.forEach((_, b) => sSet.add(b));
  }
  return sampled.map(({ name, dur, frames, poses }) => {
    const times = Array.from({ length: frames }, (_, i) => (i / (frames - 1)) * dur);
    const tracks = [];
    for (const b of qSet) {
      if (!boneByName.has(b)) continue;
      const vals = [];
      let prev = null;
      for (const P of poses) {
        const q = (P.q.get(b) || new THREE.Quaternion()).clone().normalize();
        if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // keep hemisphere continuity
        vals.push(q.x, q.y, q.z, q.w);
        prev = q;
      }
      tracks.push(compact(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, vals), 4));
    }
    for (const b of pSet) {
      if (!boneByName.has(b)) continue;
      const r = rest.get(b), vals = [];
      for (const P of poses) {
        const o = P.p.get(b) || new THREE.Vector3();
        vals.push(r.x + o.x * k, r.y + o.y * k, r.z + o.z * k);
      }
      tracks.push(compact(new THREE.VectorKeyframeTrack(`${b}.position`, times, vals), 3));
    }
    for (const b of sSet) {
      if (!boneByName.has(b)) continue;
      const vals = [];
      for (const P of poses) { const s = P.s.get(b) || new THREE.Vector3(1, 1, 1); vals.push(s.x, s.y, s.z); }
      tracks.push(compact(new THREE.VectorKeyframeTrack(`${b}.scale`, times, vals), 3));
    }
    const clip = new THREE.AnimationClip(name, dur, tracks);
    clip.userData = { loop: CLIP_INFO[name][1] };
    return clip;
  });
}

// Drop keys that linear interpolation reproduces anyway (keeps GLBs small).
// Constant tracks end up with just their first and last key.
function compact(track, size, eps = 1e-3) {
  const t = track.times, v = track.values, n = t.length;
  const keep = [0];
  let anchor = 0;
  for (let i = 1; i < n - 1; i++) {
    // can we skip from `anchor` to i+1 without exceeding eps for any key in between?
    let ok = true;
    for (let j = anchor + 1; j <= i && ok; j++) {
      const a = (t[j] - t[anchor]) / (t[i + 1] - t[anchor]);
      for (let c = 0; c < size; c++) {
        const lerp = v[anchor * size + c] + (v[(i + 1) * size + c] - v[anchor * size + c]) * a;
        if (Math.abs(lerp - v[j * size + c]) > eps) { ok = false; break; }
      }
    }
    if (!ok) { keep.push(i); anchor = i; }
  }
  keep.push(n - 1);
  if (keep.length === n) return track;
  const times = keep.map((i) => t[i]);
  const values = [];
  for (const i of keep) for (let c = 0; c < size; c++) values.push(v[i * size + c]);
  return new track.constructor(track.name, times, values);
}
