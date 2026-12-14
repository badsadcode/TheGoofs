// Tiny seeded RNG (mulberry32) + helpers.
// Everything procedural flows through this so a seed always rebuilds the same goof.

export function makeRng(seed) {
  let a = (Math.floor(Number(seed) || 0) ^ 0x9e3779b9) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    // weighted pick: { option: weight, ... }
    weighted: (obj) => {
      const entries = Object.entries(obj);
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let r = next() * total;
      for (const [k, w] of entries) { if ((r -= w) <= 0) return k; }
      return entries[entries.length - 1][0];
    },
    gauss: () => {
      const u = Math.max(1e-9, next()), v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    fork: (salt) => makeRng((Math.floor(next() * 1e9) ^ hashString(String(salt))) >>> 0),
  };
  return rng;
}

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Cheap smooth-ish 3D noise for lumpy surfaces. Not Perlin, but goofs aren't picky.
export function lumpNoise(x, y, z, seed) {
  const s = seed * 0.001;
  return (
    Math.sin(x * 7.1 + s * 3.1) * Math.sin(y * 6.3 + s * 1.7) * Math.sin(z * 5.9 + s * 2.3) +
    0.5 * Math.sin(x * 13.7 + y * 11.3 + s) * Math.sin(z * 12.1 - y * 9.7 + s * 4.2)
  );
}
