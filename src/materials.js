// Material set. Kept to a small, fixed list of named PBR materials so exported GLBs
// stay tidy (one primitive per material) and engines can remap them by name.
import * as THREE from 'three';

const FINISH = {
  matte: { roughness: 0.9, metalness: 0 },
  plastic: { roughness: 0.45, metalness: 0 },
  glossy: { roughness: 0.15, metalness: 0 },
  metallic: { roughness: 0.3, metalness: 0.85 },
  clay: { roughness: 1, metalness: 0 },
};

export function makeMaterials(p) {
  const fin = FINISH[p.finish] || FINISH.plastic;
  const flat = p.style === 'lowpoly' || p.style === 'blocky';
  const std = (name, color, extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, flatShading: flat, ...fin, ...extra });
    m.name = name;
    return m;
  };
  const glow = Math.max(0, Number(p.glow) || 0);
  return {
    skin: std('Skin', p.skinColor),
    belly: std('Belly', p.bellyColor),
    accent: std('Accent', p.accentColor),
    cloth: std('Cloth', p.clothColor, { roughness: 0.85, metalness: 0 }),
    white: std('EyeWhite', '#f7f7f2', { roughness: 0.2, metalness: 0 }),
    pupil: std('Pupil', p.eyeColor, { roughness: 0.1, metalness: 0 }),
    dark: std('MouthDark', '#2a0d12', { roughness: 0.8, metalness: 0 }),
    tongue: std('Tongue', '#ff7a8f', { roughness: 0.6, metalness: 0 }),
    metal: std('Metal', '#9aa3ad', { roughness: 0.3, metalness: 0.9 }),
    gold: std('Gold', '#f4c430', { roughness: 0.25, metalness: 1 }),
    wood: std('Wood', '#c98c4a', { roughness: 0.8, metalness: 0 }),
    glow: std('Glow', p.accentColor, { emissive: new THREE.Color(p.accentColor), emissiveIntensity: glow, roughness: 0.3, metalness: 0 }),
    eyeGlow: std('EyeGlow', p.eyeColor, { emissive: new THREE.Color(p.eyeColor), emissiveIntensity: glow * 1.5, roughness: 0.3, metalness: 0 }),
    wing: std('Wing', p.bellyColor, { transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 0.2, metalness: 0 }),
    flame: std('Flame', '#ffb02e', { emissive: new THREE.Color('#ff7b00'), emissiveIntensity: 2 * Math.max(0.3, glow), roughness: 1, metalness: 0 }),
    membrane: std('Membrane', p.accentColor, { side: THREE.DoubleSide }),
  };
}

// Fun palettes for randomisation. [skin, belly, accent, cloth, eye]
export const PALETTES = [
  ['#6cc551', '#e8f0a0', '#ff5a5f', '#3a6ea5', '#151515'],
  ['#b07cf0', '#f1defc', '#ffd23f', '#2b2d42', '#151515'],
  ['#ff9f43', '#ffe6c7', '#1dd1a1', '#5f27cd', '#151515'],
  ['#48dbfb', '#e0fbff', '#ff6b6b', '#222f3e', '#151515'],
  ['#ff6b9d', '#ffe3ef', '#7bed9f', '#3c40c6', '#151515'],
  ['#f6d365', '#fff7d6', '#e84118', '#273c75', '#151515'],
  ['#a3cb38', '#f5ffd9', '#9c88ff', '#5e3023', '#151515'],
  ['#e17055', '#ffeaa7', '#00cec9', '#2d3436', '#151515'],
  ['#8395a7', '#dfe6e9', '#ff9f1a', '#222f3e', '#00e5ff'],
  ['#c8d6e5', '#ffffff', '#ee5253', '#576574', '#ff3838'],
  ['#ffcd94', '#fff1e0', '#e84393', '#0984e3', '#151515'],
  ['#8d5524', '#e0ac69', '#fdcb6e', '#6c5ce7', '#151515'],
  ['#c68642', '#f1c27d', '#00b894', '#d63031', '#151515'],
  ['#2ed573', '#7bed9f', '#ffa502', '#2f3542', '#eccc68'],
  ['#3d3d3d', '#7a7a7a', '#ff4757', '#ffa502', '#ff4757'],
];

export function randomPalette(rng) {
  const base = rng.pick(PALETTES).slice();
  // sometimes nudge hue for variety
  if (rng.chance(0.5)) {
    const c = new THREE.Color(base[0]);
    const hsl = {}; c.getHSL(hsl);
    c.setHSL((hsl.h + rng.range(-0.08, 0.08) + 1) % 1, hsl.s, hsl.l);
    base[0] = '#' + c.getHexString();
  }
  return base;
}
