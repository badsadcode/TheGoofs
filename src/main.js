// App shell: viewport, state, wiring. The interesting stuff lives in builder.js / animations.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCharacter } from './builder.js';
import { makeClips, CLIP_INFO } from './animations.js';
import { randomize, mutate } from './archetypes.js';
import { ARCHETYPES, defaultParams, sanitize, PARAM_MAP } from './schema.js';
import { ParamPanel } from './ui.js';
import { exportGLB, fileNameFor, download } from './exporter.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// State
const state = {
  params: defaultParams(),
  rollArchetype: 'humanoid',
  chaos: 0,
  clip: 'Idle',
  playing: true,
  speed: 1,
  lineup: null,         // array of { built, mixer, params } when in lineup mode
  showSkeleton: false,
  wireframe: false,
};
let current = null;      // { built, clips, mixer, action, helper }

// ---------------------------------------------------------------------------
// Renderer / scene
const canvas = $('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
// Soft studio reflections so metallic / glossy finishes don't render as black holes.
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 500);
camera.position.set(1.6, 1.2, 3);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.5, 0);

scene.add(new THREE.HemisphereLight(0xfff4ff, 0x3a3150, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(2.5, 5, 3.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0xb27cff, 1.2);
rim.position.set(-3, 2, -3);
scene.add(rim);

const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.ShadowMaterial({ opacity: 0.28 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(20, 40, 0x6b5a99, 0x3b3157);
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement);
resize();

// ---------------------------------------------------------------------------
// Building / swapping the current goof
function disposeBuilt(built) {
  if (!built) return;
  built.group.removeFromParent();
  built.mesh.geometry.dispose();
  Object.values(built.materials).forEach((m) => m.dispose());
}

function rebuild({ frame = false } = {}) {
  const t0 = performance.now();
  let built, clips;
  try {
    built = buildCharacter(state.params);
    clips = makeClips(built);
  } catch (e) {
    console.error(e);
    toast('That one broke physics 😅 (see console)');
    return;
  }
  const prevTime = current?.action?.time ?? 0;
  if (current) {
    current.helper?.removeFromParent();
    disposeBuilt(current.built);
  }
  const mixer = new THREE.AnimationMixer(built.group);
  current = { built, clips, mixer, action: null, helper: null };
  scene.add(built.group);
  setWireframe(state.wireframe);
  if (state.showSkeleton) addSkeletonHelper();
  playClip(state.clip, prevTime);
  updateStats(performance.now() - t0);
  fitShadow(built);
  if (frame) frameCamera();
  saveHash();
}

let pending = false;
function scheduleRebuild(opts) {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; rebuild(opts); });
}

function playClip(name, time = 0) {
  if (!current) return;
  state.clip = name;
  const clip = current.clips.find((c) => c.name === name) || current.clips[0];
  current.mixer.stopAllAction();
  const action = current.mixer.clipAction(clip);
  const loop = CLIP_INFO[clip.name][1];
  action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  action.clampWhenFinished = !loop;
  action.play();
  action.time = Math.min(time % clip.duration, clip.duration);
  current.action = action;
  document.querySelectorAll('#clips button').forEach((b) => b.classList.toggle('on', b.dataset.clip === clip.name));
}

function bbox(built) {
  const box = built.mesh.geometry.boundingBox.clone();
  return box.applyMatrix4(built.group.matrixWorld);
}

function frameCamera() {
  if (!current) return;
  const box = bbox(current.built);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(0.1, size.length() / 2);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.25;
  const dir = new THREE.Vector3(0.55, 0.3, 1).normalize();
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.near = dist / 100; camera.far = dist * 50;
  camera.updateProjectionMatrix();
}

function fitShadow(built) {
  const box = bbox(built);
  const r = Math.max(1, box.getSize(new THREE.Vector3()).length());
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -r; cam.right = cam.top = r;
  cam.near = 0.1; cam.far = r * 10;
  sun.position.set(r * 1.2, r * 2.5, r * 1.6);
  cam.updateProjectionMatrix();
}

function updateStats(ms) {
  const { built, clips } = current;
  const g = built.mesh.geometry;
  const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  const size = bbox(built).getSize(new THREE.Vector3());
  $('stats').innerHTML =
    `<b>${state.params.archetype}</b> · seed ${state.params.seed}<br>` +
    `${Math.round(tris).toLocaleString()} tris · ${g.attributes.position.count.toLocaleString()} verts<br>` +
    `${built.bones.length} bones · ${built.mesh.material.length} materials · ${clips.length} clips<br>` +
    `${size.y.toFixed(2)} m tall · built in ${ms.toFixed(0)} ms`;
}

function addSkeletonHelper() {
  if (!current) return;
  current.helper = new THREE.SkeletonHelper(current.built.group);
  scene.add(current.helper);
}

function setWireframe(on) {
  if (!current) return;
  Object.values(current.built.materials).forEach((m) => { m.wireframe = on; });
}

// ---------------------------------------------------------------------------
// Rolling
function newSeed() { return Math.floor(Math.random() * 100000); }

function roll(seed = newSeed(), onlyGroup = null) {
  const archetype = onlyGroup ? state.params.archetype : state.rollArchetype;
  const fresh = randomize({ archetype, seed: onlyGroup ? newSeed() : seed, chaos: state.chaos, locked: panel.locked, current: state.params, onlyGroup });
  if (onlyGroup) { fresh.seed = state.params.seed; fresh.archetype = state.params.archetype; }
  setParams(fresh, { frame: !onlyGroup });
}

function setParams(params, { frame = false } = {}) {
  state.params = sanitize(params);
  panel.setValues(state.params);
  $('arch').value = state.rollArchetype;
  rebuild({ frame });
}

// ---------------------------------------------------------------------------
// Lineup mode: 12 goofs, click to adopt
function enterLineup() {
  exitLineup(true);
  state.lineup = [];
  const n = 12, cols = 4;
  const goofs = [];
  for (let i = 0; i < n; i++) {
    const params = randomize({ archetype: state.rollArchetype, seed: newSeed(), chaos: state.chaos, locked: panel.locked, current: state.params });
    goofs.push({ params, built: buildCharacter(params) });
  }
  const spacing = Math.max(...goofs.map((g) => { const s = bbox(g.built).getSize(new THREE.Vector3()); return Math.max(s.x, s.z); })) * 1.25 + 0.2;
  goofs.forEach((g, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    g.built.group.position.set((col - (cols - 1) / 2) * spacing, 0, -row * spacing);
    scene.add(g.built.group);
    g.built.group.updateMatrixWorld(true);
    const clips = makeClips(g.built, ['Idle', 'Dance', 'Wave', 'Walk']);
    g.mixer = new THREE.AnimationMixer(g.built.group);
    const a = g.mixer.clipAction(clips[(i * 7) % clips.length]);
    a.play(); a.time = Math.random() * a.getClip().duration;
    state.lineup.push(g);
  });
  if (current) current.built.group.visible = false;
  if (current?.helper) current.helper.visible = false;
  const all = new THREE.Box3();
  state.lineup.forEach((g) => all.union(bbox(g.built)));
  const c = all.getCenter(new THREE.Vector3());
  const r = all.getSize(new THREE.Vector3()).length() / 2;
  controls.target.copy(c);
  camera.position.copy(c).add(new THREE.Vector3(0, r * 0.55, r * 1.9));
  camera.far = r * 30; camera.updateProjectionMatrix();
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.2; sc.right = sc.top = r * 1.2; sc.far = r * 10; sc.updateProjectionMatrix();
  sun.position.set(r, r * 2, r * 1.5);
  $('lineupBar').hidden = false;
  $('anim').hidden = true;
}

function exitLineup(keepBar = false) {
  if (!state.lineup) return;
  state.lineup.forEach((g) => disposeBuilt(g.built));
  state.lineup = null;
  if (current) {
    current.built.group.visible = true;
    if (current.helper) current.helper.visible = true;
    fitShadow(current.built);
  }
  if (!keepBar) { $('lineupBar').hidden = true; $('anim').hidden = false; frameCamera(); }
}

function pickFromLineup(ev) {
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  let best = null, bestD = Infinity;
  for (const g of state.lineup) {
    const hit = ray.ray.intersectBox(bbox(g.built), new THREE.Vector3());
    if (hit) { const d = hit.distanceTo(camera.position); if (d < bestD) { bestD = d; best = g; } }
  }
  if (!best) return;
  const params = best.params;
  exitLineup();
  setParams(params, { frame: true });
  toast(`Adopted a ${params.archetype}! 🎉`);
}

// ---------------------------------------------------------------------------
// Persistence: URL hash + JSON presets
function encodeParams(p) {
  const d = defaultParams();
  const diff = Object.fromEntries(Object.entries(p).filter(([k, v]) => d[k] !== v));
  return btoa(unescape(encodeURIComponent(JSON.stringify(diff)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeParams(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return { ...defaultParams(), ...JSON.parse(decodeURIComponent(escape(atob(b)))) };
}
let hashTimer = 0;
function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => history.replaceState(null, '', '#g=' + encodeParams(state.params)), 300);
}

// ---------------------------------------------------------------------------
// UI wiring
const panel = new ParamPanel($('groups'), {
  onChange(key, value) {
    if (key === 'seed') { roll(Math.max(0, Math.round(value))); return; }
    state.params[key] = PARAM_MAP[key].type === 'number' ? Number(value) : value;
    scheduleRebuild();
  },
  onRollGroup(groupId) { roll(undefined, groupId); },
});

const archSel = $('arch');
for (const a of ['any', ...ARCHETYPES]) { const o = document.createElement('option'); o.value = a; o.textContent = a === 'any' ? '🎰 any (surprise me)' : a; archSel.appendChild(o); }
archSel.addEventListener('change', () => { state.rollArchetype = archSel.value; roll(); });

$('chaos').addEventListener('input', (e) => { state.chaos = Number(e.target.value); $('chaosOut').textContent = state.chaos.toFixed(2); });
$('btnRoll').addEventListener('click', () => roll());
$('btnMutate').addEventListener('click', () => setParams(mutate(state.params, newSeed(), 0.15 + state.chaos * 0.3, panel.locked)));
$('btnLineup').addEventListener('click', enterLineup);
$('btnLineupMore').addEventListener('click', enterLineup);
$('btnLineupExit').addEventListener('click', () => exitLineup());

let down = null;
canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (state.lineup && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) pickFromLineup(e);
  down = null;
});

// animation bar
const clipBox = $('clips');
Object.keys(CLIP_INFO).forEach((name, i) => {
  const b = document.createElement('button');
  b.textContent = name; b.dataset.clip = name; b.title = `${name} (${i + 1 < 10 ? i + 1 : 0})`;
  b.addEventListener('click', () => playClip(name));
  clipBox.appendChild(b);
});
$('btnPlay').addEventListener('click', togglePlay);
function togglePlay() { state.playing = !state.playing; $('btnPlay').textContent = state.playing ? '⏸' : '▶'; }
$('speed').addEventListener('input', (e) => { state.speed = Number(e.target.value); });

// export & menu
$('btnExport').addEventListener('click', doExport);
async function doExport() {
  try {
    toast('Baking GLB… 🍞');
    const { blob, clips } = await exportGLB(state.params);
    download(blob, fileNameFor(state.params));
    toast(`Exported ${(blob.size / 1024).toFixed(0)} KB · ${clips.length} animations`);
  } catch (e) {
    console.error(e);
    toast('Export failed — see console');
  }
}
const menu = $('btnMore').parentElement;
$('btnMore').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
document.addEventListener('click', () => menu.classList.remove('open'));
$('btnSavePreset').addEventListener('click', () => {
  const json = JSON.stringify({ generator: 'TheGoofs', version: 1, params: state.params }, null, 2);
  download(new Blob([json], { type: 'application/json' }), `goof_${state.params.archetype}_${state.params.seed}.json`);
});
$('btnLoadPreset').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    setParams(data.params || data, { frame: true });
    toast('Preset loaded');
  } catch { toast('Not a goof preset 🤔'); }
  e.target.value = '';
});
$('btnLink').addEventListener('click', async () => {
  const url = location.href.split('#')[0] + '#g=' + encodeParams(state.params);
  try { await navigator.clipboard.writeText(url); toast('Share link copied 🔗'); } catch { prompt('Copy this link:', url); }
});
$('btnShot').addEventListener('click', () => {
  renderer.render(scene, camera);
  canvas.toBlob((b) => download(b, `goof_${state.params.archetype}_${state.params.seed}.png`));
});
$('btnFrame').addEventListener('click', frameCamera);
$('btnSkel').addEventListener('click', () => {
  state.showSkeleton = !state.showSkeleton;
  if (state.showSkeleton) addSkeletonHelper(); else { current?.helper?.removeFromParent(); if (current) current.helper = null; }
});
$('btnWire').addEventListener('click', () => { state.wireframe = !state.wireframe; setWireframe(state.wireframe); });
$('btnReset').addEventListener('click', () => { panel.locked.clear(); document.querySelectorAll('.param.locked').forEach((e) => e.classList.remove('locked')); setParams(defaultParams(), { frame: true }); });

// keyboard
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'r') roll();
  else if (k === 'm') $('btnMutate').click();
  else if (k === 'l') enterLineup();
  else if (k === 'e') doExport();
  else if (k === 'f') frameCamera();
  else if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'escape') exitLineup();
  else if (/^[0-9]$/.test(k)) { const names = Object.keys(CLIP_INFO); const i = k === '0' ? 9 : Number(k) - 1; if (names[i]) playClip(names[i]); }
});

let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------------------------------------------------------------------------
// Boot
const timer = new THREE.Timer();
function loop() {
  timer.update();
  const dt = timer.getDelta() * (state.playing ? state.speed : 0);
  if (state.lineup) state.lineup.forEach((g) => g.mixer.update(dt));
  else current?.mixer.update(dt);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

const m = location.hash.match(/#g=([\w-]+)/);
let start = null;
if (m) { try { start = decodeParams(m[1]); } catch { start = null; } }
if (start) { state.rollArchetype = ARCHETYPES.includes(start.archetype) ? start.archetype : 'humanoid'; setParams(start, { frame: true }); }
else roll(Math.floor(Math.random() * 100000));
loop();

// handy for console tinkering
window.goofs = { state, rebuild, roll, setParams, camera, controls, get current() { return current; } };
