// Parameter schema. Slider min/max are SOFT: they only set the slider's initial travel.
// Type any number into the box next to a slider and the slider stretches to fit.
// The builder never clamps values (except the optional Safety Governor on counts).

const num = (key, label, def, min, max, step = 0.01, extra = {}) =>
  ({ key, label, type: 'number', def, min, max, step, ...extra });
const sel = (key, label, def, opts, extra = {}) =>
  ({ key, label, type: 'select', def, opts, ...extra });
const col = (key, label, def) => ({ key, label, type: 'color', def });
const bool = (key, label, def, extra = {}) => ({ key, label, type: 'bool', def, ...extra });

export const ARCHETYPES = ['humanoid', 'robot', 'creature', 'bug', 'bird', 'blob', 'octopod', 'stacky'];

export const GROUPS = [
  {
    id: 'general', label: 'General', open: true, params: [
      sel('archetype', 'Archetype', 'humanoid', ARCHETYPES, { noRandom: true, hidden: true }),
      num('seed', 'Seed (re-rolls)', 1234, 0, 99999, 1, { noRandom: true }),
      sel('style', 'Style', 'smooth', ['smooth', 'lowpoly', 'blocky', 'melty']),
      num('goo', 'Goo (melty style)', 0.06, 0, 0.25, 0.005),
      sel('finish', 'Finish', 'plastic', ['matte', 'plastic', 'glossy', 'metallic', 'clay']),
      num('height', 'Overall scale (m)', 1.0, 0.2, 3),
      num('detail', 'Mesh detail', 1, 0.3, 2),
      bool('governor', 'Safety governor (caps counts at 40)', true, { noRandom: true }),
    ],
  },
  {
    id: 'body', label: 'Body', open: true, params: [
      sel('bodyPlan', 'Body plan', 'upright', ['upright', 'horizontal']),
      sel('torsoShape', 'Torso shape', 'round', ['round', 'box', 'barrel', 'stack', 'none']),
      num('torsoLength', 'Torso length', 0.42, 0, 1.5),
      num('torsoWidth', 'Torso width', 0.34, 0, 1.5),
      num('torsoDepth', 'Torso depth', 0.26, 0, 1.5),
      num('shoulders', 'Shoulder width', 0.9, 0, 2),
      num('hips', 'Hip width', 1.0, 0, 2),
      num('belly', 'Belly', 0.15, -0.5, 1),
      num('bellyPatch', 'Belly patch', 0.6, 0, 1.2),
      num('stackCount', 'Stack count', 3, 1, 8, 1),
      num('neckLength', 'Neck length', 0.05, 0, 0.8),
      num('neckThickness', 'Neck thickness', 0.06, 0, 0.3),
      num('lumpiness', 'Lumpiness', 0, 0, 0.08, 0.001),
      num('spikes', 'Back spikes', 0, 0, 12, 1),
      num('spikeSize', 'Spike size', 0.06, 0, 0.3),
    ],
  },
  {
    id: 'head', label: 'Head', params: [
      sel('headShape', 'Head shape', 'sphere', ['sphere', 'egg', 'pear', 'box', 'can', 'cone']),
      num('headSize', 'Head size', 0.2, 0, 1),
      num('headWidth', 'Head width ×', 1, 0.3, 2),
      num('headHeight', 'Head height ×', 1, 0.3, 2),
      num('headDepth', 'Head depth ×', 1, 0.3, 2),
    ],
  },
  {
    id: 'face', label: 'Face', params: [
      sel('eyeStyle', 'Eye style', 'googly', ['googly', 'dot', 'sleepy', 'screen', 'stalk']),
      num('eyeCount', 'Eye count', 2, 0, 8, 1),
      num('eyeSize', 'Eye size (× head)', 0.06, 0, 0.25, 0.001),
      num('eyeSpacing', 'Eye spacing', 0.45, 0, 1.5),
      num('eyeHeight', 'Eye height', 0.2, -0.8, 0.8),
      num('pupilSize', 'Pupil size', 0.5, 0, 1),
      num('crossEyed', 'Cross-eyed', 0, -1, 1),
      num('stalkLength', 'Stalk length', 0.15, 0, 0.6),
      sel('browStyle', 'Brows', 'none', ['none', 'angry', 'worried', 'unibrow', 'bushy']),
      sel('mouthStyle', 'Mouth', 'smile', ['smile', 'grin', 'frown', 'buck', 'fangs', 'O', 'tongue', 'beak', 'grille', 'none']),
      num('mouthWidth', 'Mouth width', 0.5, 0, 1.5),
      num('mouthHeight', 'Mouth height', -0.3, -0.9, 0.5),
      num('mouthOpen', 'Mouth open', 0.4, 0, 1),
      sel('noseStyle', 'Nose', 'ball', ['none', 'ball', 'long', 'snout', 'button']),
      num('noseSize', 'Nose size (× head)', 0.04, 0, 0.2, 0.001),
      sel('earStyle', 'Ears', 'round', ['none', 'round', 'pointy', 'bunny', 'elephant', 'cat']),
      num('earSize', 'Ear size (× head)', 0.06, 0, 0.3, 0.001),
      sel('facialHair', 'Facial hair', 'none', ['none', 'mustache', 'handlebar', 'beard', 'goatee']),
    ],
  },
  {
    id: 'arms', label: 'Arms', params: [
      num('armPairs', 'Arm pairs', 1, 0, 4, 1),
      num('armLength', 'Arm length', 0.38, 0, 1.5),
      num('armThickness', 'Arm thickness', 0.04, 0, 0.2, 0.001),
      num('armSpread', 'Arm spread', 0.2, -0.5, 1.5),
      sel('handStyle', 'Hands', 'mitten', ['mitten', 'claw', 'pincer', 'hook', 'none']),
      num('handSize', 'Hand size', 0.055, 0, 0.25, 0.001),
    ],
  },
  {
    id: 'legs', label: 'Legs & Locomotion', params: [
      sel('locomotion', 'Locomotion', 'legs', ['legs', 'wheel', 'hover', 'tentacles', 'none']),
      sel('limbStyle', 'Limb style', 'hose', ['hose', 'segmented', 'stick']),
      num('legPairs', 'Leg pairs', 1, 0, 6, 1),
      num('legLength', 'Leg length', 0.4, 0, 1.5),
      num('legThickness', 'Leg thickness', 0.05, 0, 0.25, 0.001),
      num('legSplay', 'Leg splay', 0, 0, 1),
      sel('footStyle', 'Feet', 'shoe', ['shoe', 'paw', 'peg', 'flipper', 'bird', 'none']),
      num('footSize', 'Foot size', 0.075, 0, 0.3, 0.001),
      num('tentacleCount', 'Tentacles', 6, 0, 16, 1),
      num('tentacleLength', 'Tentacle length', 0.4, 0, 1.5),
      num('wheelSize', 'Wheel size', 0.15, 0, 0.6),
    ],
  },
  {
    id: 'extras', label: 'Tails, Horns & Wings', params: [
      num('tailLength', 'Tail length', 0, 0, 1.5),
      num('tailThickness', 'Tail thickness', 0.04, 0, 0.25, 0.001),
      num('tailCurl', 'Tail curl', 0.6, -3, 3),
      sel('tailTip', 'Tail tip', 'none', ['none', 'ball', 'spade', 'fluff']),
      num('hornCount', 'Horns', 0, 0, 6, 1),
      num('hornSize', 'Horn size', 0.08, 0, 0.4, 0.001),
      num('hornCurve', 'Horn curve', 0.5, -2, 2),
      num('antennaCount', 'Antennae', 0, 0, 6, 1),
      num('antennaLength', 'Antenna length', 0.15, 0, 0.6),
      num('wingSpan', 'Wing span', 0, 0, 2),
      sel('wingStyle', 'Wing style', 'feathered', ['feathered', 'bat', 'bug']),
    ],
  },
  {
    id: 'attachments', label: 'Attachments', params: [
      sel('hat', 'Hat', 'none', ['none', 'tophat', 'party', 'beanie', 'propeller', 'crown', 'viking', 'chef', 'halo']),
      num('hatSize', 'Hat size ×', 1, 0, 3),
      num('hatTilt', 'Hat tilt', 0, -1, 1),
      sel('eyewear', 'Eyewear', 'none', ['none', 'glasses', 'sunglasses', 'monocle', 'visor']),
      sel('neckwear', 'Neckwear', 'none', ['none', 'bowtie', 'tie', 'scarf']),
      sel('backItem', 'Back item', 'none', ['none', 'backpack', 'jetpack', 'shell', 'cape']),
      sel('itemRight', 'Right hand', 'none', ['none', 'sword', 'balloon', 'fish', 'baguette', 'wrench', 'lollipop', 'shield']),
      sel('itemLeft', 'Left hand', 'none', ['none', 'sword', 'balloon', 'fish', 'baguette', 'wrench', 'lollipop', 'shield']),
      num('itemSize', 'Item size ×', 1, 0, 3),
    ],
  },
  {
    id: 'colors', label: 'Colors', params: [
      col('skinColor', 'Skin', '#6cc551'),
      col('bellyColor', 'Belly', '#e8f0a0'),
      col('accentColor', 'Accent', '#ff5a5f'),
      col('clothColor', 'Cloth', '#3a6ea5'),
      col('eyeColor', 'Pupils / glow', '#151515'),
      num('glow', 'Glow strength', 1, 0, 5),
    ],
  },
  {
    id: 'fun', label: 'Fun', params: [
      num('asymmetry', 'Asymmetry', 0, 0, 1),
      num('animEnergy', 'Animation energy', 1, 0, 3),
      num('jiggle', 'Jiggle', 1, 0, 3),
    ],
  },
];

export const ALL_PARAMS = GROUPS.flatMap((g) => g.params.map((p) => ({ ...p, group: g.id })));
export const PARAM_MAP = Object.fromEntries(ALL_PARAMS.map((p) => [p.key, p]));

export function defaultParams() {
  return Object.fromEntries(ALL_PARAMS.map((p) => [p.key, p.def]));
}

// Fill missing/invalid values from defaults (presets from older versions, hand-edited JSON...).
export function sanitize(params) {
  const out = defaultParams();
  for (const p of ALL_PARAMS) {
    const v = params?.[p.key];
    if (v === undefined || v === null) continue;
    if (p.type === 'number') { const n = Number(v); if (Number.isFinite(n)) out[p.key] = n; }
    else if (p.type === 'select') { if (p.opts.includes(v)) out[p.key] = v; }
    else if (p.type === 'bool') out[p.key] = !!v;
    else if (p.type === 'color') { if (/^#[0-9a-f]{6}$/i.test(v)) out[p.key] = v; }
  }
  return out;
}
