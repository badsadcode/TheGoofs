// Archetype "recipes": how to roll a random goof of a given kind.
// Each recipe returns a partial param set; anything it doesn't set gets rolled generically
// within the schema's soft ranges. `chaos` (0..1+) pushes values beyond the soft ranges.
import { ALL_PARAMS, defaultParams, ARCHETYPES } from './schema.js';
import { makeRng } from './rng.js';
import { randomPalette } from './materials.js';

const R = {
  humanoid(r) {
    const tone = r.chance(0.45);
    return {
      bodyPlan: 'upright', torsoShape: r.weighted({ round: 5, barrel: 2, box: 1, stack: 0.5 }),
      torsoLength: r.range(0.3, 0.55), torsoWidth: r.range(0.25, 0.45), torsoDepth: r.range(0.2, 0.32),
      shoulders: r.range(0.6, 1.3), hips: r.range(0.7, 1.4), belly: r.range(-0.1, 0.6),
      headShape: r.weighted({ sphere: 4, egg: 3, pear: 2, box: 1, can: 1, cone: 0.5 }),
      headSize: r.range(0.14, 0.3), neckLength: r.range(0, 0.12),
      eyeStyle: r.weighted({ googly: 5, dot: 3, sleepy: 2 }), eyeCount: r.weighted({ 2: 10, 1: 1, 3: 1 }) * 1,
      mouthStyle: r.weighted({ smile: 3, grin: 3, buck: 2, tongue: 1, O: 1, frown: 1, fangs: 0.5 }),
      noseStyle: r.weighted({ ball: 3, long: 1, button: 2, none: 1, snout: 0.3 }),
      earStyle: r.weighted({ round: 4, pointy: 2, none: 1, elephant: 0.5 }),
      browStyle: r.weighted({ none: 2, angry: 1, worried: 1, unibrow: 1, bushy: 1 }),
      facialHair: r.weighted({ none: 5, mustache: 1, handlebar: 1, beard: 1, goatee: 0.6 }),
      armPairs: r.weighted({ 1: 12, 2: 1 }) * 1, legPairs: 1, locomotion: 'legs',
      limbStyle: r.weighted({ hose: 5, segmented: 1, stick: 1 }),
      handStyle: r.weighted({ mitten: 6, claw: 1, hook: 0.5 }),
      footStyle: r.weighted({ shoe: 6, paw: 1, flipper: 1, none: 0.5 }),
      tailLength: r.chance(0.12) ? r.range(0.2, 0.6) : 0,
      skinTone: tone,
    };
  },
  robot(r) {
    return {
      bodyPlan: 'upright', torsoShape: r.weighted({ box: 5, barrel: 3, round: 1 }),
      finish: r.weighted({ metallic: 4, plastic: 2, glossy: 1 }),
      torsoLength: r.range(0.3, 0.6), torsoWidth: r.range(0.3, 0.55), torsoDepth: r.range(0.22, 0.4),
      shoulders: r.range(0.9, 1.4), hips: r.range(0.7, 1.1), belly: 0, bellyPatch: r.chance(0.5) ? r.range(0.3, 0.7) : 0,
      headShape: r.weighted({ box: 5, can: 3, sphere: 1, cone: 0.5 }), headSize: r.range(0.13, 0.26),
      neckLength: r.range(0.02, 0.15), neckThickness: r.range(0.03, 0.06),
      eyeStyle: r.weighted({ screen: 5, dot: 1, googly: 1 }), eyeCount: r.weighted({ 2: 6, 1: 3, 3: 1 }) * 1,
      mouthStyle: r.weighted({ grille: 5, none: 1, smile: 1 }), noseStyle: 'none', earStyle: 'none',
      antennaCount: r.int(0, 2), antennaLength: r.range(0.08, 0.25),
      limbStyle: 'segmented', handStyle: r.weighted({ pincer: 4, claw: 1, hook: 1, mitten: 1 }),
      locomotion: r.weighted({ legs: 4, wheel: 3, hover: 2 }), legPairs: 1, footStyle: 'peg',
      armPairs: r.weighted({ 1: 6, 2: 1 }) * 1, wheelSize: r.range(0.1, 0.22),
      eyewear: r.weighted({ none: 6, visor: 1 }),
    };
  },
  creature(r) {
    return {
      style: r.weighted({ melty: 3, smooth: 3, lowpoly: 1 }),
      bodyPlan: 'horizontal', torsoShape: r.weighted({ round: 6, barrel: 1, stack: 1 }),
      torsoLength: r.range(0.45, 0.9), torsoWidth: r.range(0.25, 0.45), torsoDepth: r.range(0.25, 0.42),
      shoulders: r.range(0.8, 1.3), hips: r.range(0.8, 1.3), belly: r.range(0, 0.4),
      headShape: r.weighted({ sphere: 3, egg: 2, pear: 2, box: 0.5 }), headSize: r.range(0.15, 0.28),
      neckLength: r.range(0.03, 0.2), neckThickness: r.range(0.05, 0.1),
      eyeStyle: r.weighted({ googly: 4, dot: 3, sleepy: 1 }), eyeCount: r.weighted({ 2: 8, 1: 1, 3: 1, 4: 1 }) * 1,
      mouthStyle: r.weighted({ smile: 2, grin: 2, fangs: 2, tongue: 2, buck: 1 }),
      noseStyle: r.weighted({ snout: 3, ball: 2, button: 2 }), earStyle: r.weighted({ cat: 3, pointy: 2, round: 2, bunny: 1, elephant: 1 }),
      armPairs: 0, legPairs: r.weighted({ 2: 8, 3: 1 }) * 1, locomotion: 'legs', limbStyle: r.weighted({ hose: 5, segmented: 1 }),
      legLength: r.range(0.2, 0.45), footStyle: r.weighted({ paw: 6, peg: 1, bird: 1, shoe: 1 }),
      tailLength: r.range(0.2, 0.8), tailCurl: r.range(-0.5, 2), tailTip: r.weighted({ none: 2, fluff: 2, ball: 1, spade: 1 }),
      hornCount: r.chance(0.3) ? r.int(1, 3) : 0, spikes: r.chance(0.25) ? r.int(3, 8) : 0,
      wingSpan: r.chance(0.15) ? r.range(0.6, 1.5) : 0, wingStyle: r.pick(['bat', 'feathered']),
    };
  },
  bug(r) {
    return {
      bodyPlan: 'horizontal', torsoShape: r.weighted({ stack: 5, round: 3 }), stackCount: r.int(2, 4),
      torsoLength: r.range(0.4, 0.8), torsoWidth: r.range(0.2, 0.4), torsoDepth: r.range(0.18, 0.32), belly: r.range(0, 0.3),
      headShape: r.weighted({ sphere: 3, egg: 2, box: 1 }), headSize: r.range(0.1, 0.2), neckLength: 0.02,
      eyeStyle: r.weighted({ dot: 4, googly: 3, stalk: 1 }), eyeCount: r.weighted({ 2: 4, 4: 2, 6: 1, 8: 1 }) * 1,
      eyeSpacing: r.range(0.3, 0.7), mouthStyle: r.weighted({ fangs: 3, smile: 2, buck: 2, none: 1 }), noseStyle: 'none', earStyle: 'none',
      antennaCount: r.weighted({ 2: 5, 0: 1, 1: 1 }) * 1, antennaLength: r.range(0.1, 0.3),
      armPairs: 0, legPairs: r.weighted({ 3: 6, 4: 2, 2: 1 }) * 1, legSplay: r.range(0.6, 1), legLength: r.range(0.3, 0.5),
      legThickness: r.range(0.015, 0.03), limbStyle: r.weighted({ segmented: 3, stick: 2, hose: 2 }), footStyle: r.weighted({ none: 3, peg: 1 }),
      wingSpan: r.chance(0.35) ? r.range(0.4, 1.0) : 0, wingStyle: 'bug', finish: r.weighted({ glossy: 3, plastic: 2 }),
    };
  },
  bird(r) {
    return {
      bodyPlan: 'upright', torsoShape: 'round', torsoLength: r.range(0.35, 0.55), torsoWidth: r.range(0.3, 0.45), torsoDepth: r.range(0.3, 0.42),
      shoulders: r.range(0.5, 0.8), hips: r.range(1.0, 1.4), belly: r.range(0.2, 0.6), bellyPatch: r.range(0.6, 1),
      headShape: r.weighted({ sphere: 4, egg: 2 }), headSize: r.range(0.13, 0.22), neckLength: r.range(0, 0.1),
      eyeStyle: r.weighted({ googly: 4, dot: 3, sleepy: 1 }), eyeCount: 2, eyeSpacing: r.range(0.5, 0.9),
      mouthStyle: 'beak', mouthWidth: r.range(0.4, 0.9), mouthHeight: r.range(-0.2, 0), noseStyle: 'none', earStyle: 'none',
      armPairs: 0, wingSpan: r.range(0.6, 1.4), wingStyle: 'feathered', legPairs: 1, legLength: r.range(0.2, 0.45), legThickness: r.range(0.015, 0.03),
      limbStyle: r.weighted({ stick: 3, hose: 2 }), footStyle: 'bird', footSize: r.range(0.06, 0.12),
      tailLength: r.range(0.1, 0.3), tailCurl: r.range(0.5, 1.5), tailTip: 'fluff',
      browStyle: r.weighted({ none: 3, angry: 1 }),
    };
  },
  blob(r) {
    return {
      style: r.weighted({ melty: 3, smooth: 3, lowpoly: 1 }),
      bodyPlan: 'upright', torsoShape: 'none', headShape: r.weighted({ sphere: 3, egg: 3, pear: 3, cone: 1, can: 0.5 }),
      headSize: r.range(0.3, 0.5), headWidth: r.range(0.9, 1.3), headHeight: r.range(0.8, 1.3), headDepth: r.range(0.8, 1.2),
      lumpiness: r.chance(0.6) ? r.range(0.005, 0.03) : 0,
      eyeStyle: r.weighted({ googly: 5, dot: 2, stalk: 1, sleepy: 1 }), eyeCount: r.weighted({ 2: 6, 1: 2, 3: 2, 5: 1 }) * 1,
      eyeSize: r.range(0.05, 0.085), eyeHeight: r.range(0.1, 0.45), mouthHeight: r.range(-0.3, 0),
      mouthStyle: r.weighted({ grin: 3, smile: 2, O: 1, tongue: 2, fangs: 1 }), mouthWidth: r.range(0.4, 0.9),
      noseStyle: r.weighted({ none: 3, button: 1 }), earStyle: r.weighted({ none: 3, bunny: 1, round: 1, cat: 1 }),
      armPairs: r.weighted({ 0: 2, 1: 3 }) * 1, armLength: r.range(0.12, 0.25), armThickness: r.range(0.02, 0.04),
      locomotion: r.weighted({ none: 4, legs: 2 }), legPairs: 1, legLength: r.range(0.08, 0.2), footStyle: r.weighted({ shoe: 2, paw: 2 }),
      limbStyle: 'hose', antennaCount: r.chance(0.2) ? r.int(1, 2) : 0, hornCount: r.chance(0.15) ? r.int(1, 2) : 0,
      finish: r.weighted({ glossy: 3, plastic: 2, clay: 1 }),
    };
  },
  octopod(r) {
    return {
      style: r.weighted({ melty: 3, smooth: 3, lowpoly: 1 }),
      bodyPlan: 'upright', torsoShape: 'none', headShape: r.weighted({ egg: 4, sphere: 2, pear: 1, cone: 1 }),
      headSize: r.range(0.22, 0.38), headHeight: r.range(1.0, 1.5), eyeStyle: r.weighted({ googly: 3, dot: 2, sleepy: 2 }),
      eyeCount: r.weighted({ 2: 5, 1: 1, 3: 1 }) * 1, eyeHeight: r.range(-0.2, 0.1), mouthHeight: r.range(-0.6, -0.35),
      mouthStyle: r.weighted({ O: 3, smile: 2, grin: 1 }), noseStyle: 'none', earStyle: 'none',
      armPairs: 0, locomotion: 'tentacles', tentacleCount: r.int(4, 10), tentacleLength: r.range(0.3, 0.7),
      legThickness: r.range(0.03, 0.07), lumpiness: r.chance(0.3) ? r.range(0.005, 0.015) : 0,
      finish: r.weighted({ glossy: 3, plastic: 2 }), spikes: 0,
    };
  },
  stacky(r) {
    return {
      bodyPlan: 'upright', torsoShape: 'stack', stackCount: r.int(2, 4), torsoLength: r.range(0.45, 0.8),
      torsoWidth: r.range(0.35, 0.55), torsoDepth: r.range(0.35, 0.5), shoulders: r.range(0.5, 0.8), hips: r.range(1, 1.3),
      headShape: r.weighted({ sphere: 5, box: 1 }), headSize: r.range(0.12, 0.2), neckLength: 0,
      eyeStyle: r.weighted({ dot: 5, googly: 2 }), mouthStyle: r.weighted({ smile: 3, O: 1, grin: 1 }),
      noseStyle: r.weighted({ long: 5, button: 1 }), noseSize: r.range(0.025, 0.045), earStyle: 'none',
      armPairs: 1, limbStyle: 'stick', armThickness: r.range(0.015, 0.03), handStyle: 'claw',
      locomotion: r.weighted({ none: 3, legs: 1 }), legPairs: 1, footStyle: 'shoe',
      hat: r.weighted({ tophat: 4, beanie: 2, party: 1, crown: 0.5 }), neckwear: r.weighted({ scarf: 3, none: 1, bowtie: 1 }),
      finish: 'matte',
    };
  },
};

const ATTACH_ODDS = {
  style: { smooth: 6, lowpoly: 2, blocky: 1, melty: 2 },
  finish: { plastic: 4, matte: 2, glossy: 2, clay: 1 },
  hat: { none: 10, tophat: 1.5, party: 1.5, beanie: 1.5, propeller: 1.5, crown: 1, viking: 1, chef: 0.7, halo: 0.6 },
  eyewear: { none: 12, glasses: 2, sunglasses: 2, monocle: 1 },
  neckwear: { none: 9, bowtie: 2, tie: 1.5, scarf: 1.5 },
  backItem: { none: 10, backpack: 1.5, jetpack: 1.5, shell: 1, cape: 1.5 },
  itemRight: { none: 9, sword: 1, balloon: 1, fish: 1, baguette: 1, wrench: 1, lollipop: 1 },
  itemLeft: { none: 14, shield: 1, balloon: 1, lollipop: 0.5 },
};

// Roll a fresh goof. locked: Set of keys to keep from `current`.
export function randomize({ archetype, seed, chaos = 0, locked = new Set(), current = defaultParams(), onlyGroup = null }) {
  const arch = archetype === 'any' || !ARCHETYPES.includes(archetype) ? makeRng(seed).pick(ARCHETYPES) : archetype;
  const r = makeRng(seed);
  const recipe = R[arch](r.fork('recipe'));
  const gen = r.fork('generic');
  const out = { ...current };
  const pal = randomPalette(r.fork('palette'));
  if (recipe.skinTone) {
    const tones = ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffcd94'];
    pal[0] = gen.pick(tones);
  }
  delete recipe.skinTone;
  const colorFor = { skinColor: pal[0], bellyColor: pal[1], accentColor: pal[2], clothColor: pal[3], eyeColor: pal[4] };

  for (const p of ALL_PARAMS) {
    if (p.noRandom || locked.has(p.key)) continue;
    if (onlyGroup && p.group !== onlyGroup) continue;
    let v;
    if (p.key in recipe) v = recipe[p.key];
    else if (p.key in ATTACH_ODDS) v = gen.weighted(ATTACH_ODDS[p.key]);
    else if (p.type === 'color') v = colorFor[p.key] ?? p.def;
    else if (p.type === 'number') v = rollNumber(p, gen);
    else if (p.type === 'select') v = p.def;
    else continue;
    if (p.type === 'number') v = applyChaos(p, Number(v), chaos, gen);
    out[p.key] = v;
  }
  out.archetype = arch;
  out.seed = seed;
  // keep stalk eyes and eyewear from fighting
  if (out.eyeStyle === 'stalk' && !locked.has('eyewear')) out.eyewear = 'none';
  return out;
}

// Generic rolls stay near the default (tweaks, not anarchy) unless chaos says otherwise.
const KEEP_DEFAULT = new Set(['height', 'detail', 'glow', 'animEnergy', 'jiggle', 'asymmetry', 'crossEyed', 'hatTilt', 'hatSize', 'itemSize',
  'tailLength', 'hornCount', 'antennaCount', 'wingSpan', 'spikes', 'lumpiness', 'legSplay', 'stackCount', 'tentacleCount', 'armPairs', 'legPairs']);

function rollNumber(p, r) {
  if (KEEP_DEFAULT.has(p.key)) return p.def;
  const span = (p.max - p.min) * 0.18;
  const v = p.def + r.range(-span, span);
  return p.step >= 1 ? Math.round(v) : round3(v);
}

function applyChaos(p, v, chaos, r) {
  if (!chaos) return p.step >= 1 ? Math.round(v) : round3(v);
  if (p.key === 'height' || p.key === 'detail') return v;
  const span = (p.max - p.min) || 1;
  let out = v + r.gauss() * span * 0.16 * chaos;
  if (r.chance(0.15 * chaos)) out *= r.range(1.5, 1 + 2 * chaos); // occasional wild one
  if (p.step >= 1) out = Math.max(0, Math.round(out));
  return round3(out);
}

// Small random nudges around the current goof (genetic-ish).
export function mutate(current, seed, amount = 0.15, locked = new Set()) {
  const r = makeRng(seed);
  const out = { ...current };
  for (const p of ALL_PARAMS) {
    if (p.noRandom || locked.has(p.key) || p.key === 'height' || p.key === 'detail') continue;
    if (p.type === 'number') {
      if (!r.chance(0.5)) continue;
      const span = (p.max - p.min) || 1;
      let v = current[p.key] + r.gauss() * span * amount * 0.5;
      if (p.step >= 1) v = Math.max(0, Math.round(current[p.key] + (r.chance(amount) ? r.pick([-1, 1]) : 0)));
      out[p.key] = round3(v);
    } else if (p.type === 'select' && r.chance(amount * 0.3)) {
      out[p.key] = r.pick(p.opts);
    }
  }
  return out;
}

const round3 = (v) => Math.round(v * 1000) / 1000;
