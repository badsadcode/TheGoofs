// Headless smoke test: builds lots of random goofs, bakes clips, exports GLB and
// (optionally) runs the Khronos glTF validator.  Usage:  node tools/smoke.mjs [count]
// Needs `npm i three gltf-validator` (dev only; the web app itself uses /vendor).
import { buildCharacter } from '../src/builder.js';
import { makeClips } from '../src/animations.js';
import { randomize } from '../src/archetypes.js';
import { ARCHETYPES } from '../src/schema.js';
import { exportGLB } from '../src/exporter.js';

// Minimal FileReader polyfill for GLTFExporter under Node.
globalThis.FileReader ??= class {
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); }); }
};

let validator = null;
try { validator = (await import('gltf-validator')).default ?? await import('gltf-validator'); } catch { /* optional */ }

const count = Number(process.argv[2] || 5);
const chaosLevels = [0, 0, 1, 3];
let failures = 0, n = 0;
for (const arch of ARCHETYPES) {
  for (let i = 0; i < count; i++) {
    const seed = 1000 + i * 7919;
    const chaos = chaosLevels[i % chaosLevels.length];
    const params = randomize({ archetype: arch, seed, chaos });
    if (i % 2 === 1) params.style = 'melty'; // always cover the SDF path too
    try {
      const t0 = performance.now();
      const built = buildCharacter(params);
      const t1 = performance.now();
      const clips = makeClips(built);
      const t2 = performance.now();
      const pos = built.mesh.geometry.attributes.position.array;
      for (let k = 0; k < pos.length; k++) if (!Number.isFinite(pos[k])) throw new Error('NaN vertex');
      const glb = await (await exportGLB(params)).blob.arrayBuffer();
      const buf = Buffer.from(glb);
      const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
      if ((gltf.animations?.length ?? 0) !== clips.length) throw new Error(`GLB has ${gltf.animations?.length ?? 0} animations, expected ${clips.length}`);
      if (gltf.skins?.length !== 1) throw new Error('GLB should have exactly one skin');
      let issues = '';
      if (validator && i < 2) {
        const rep = await validator.validateBytes(new Uint8Array(glb));
        issues = ` [${gltf.animations.length} anims, validator: ${rep.issues.numErrors} errors, ${rep.issues.numWarnings} warnings]`;
        if (rep.issues.numWarnings) issues += ' ' + [...new Set(rep.issues.messages.filter((m) => m.severity === 1).map((m) => m.code))].join(',');
        if (rep.issues.numErrors) issues = ` VALIDATOR ERRORS ${rep.issues.numErrors}: ` + rep.issues.messages.filter((m) => m.severity === 0).slice(0, 3).map((m) => m.code + ' ' + m.message).join(' | ');
      }
      n++;
      const tris = built.mesh.geometry.index ? built.mesh.geometry.index.count / 3 : pos.length / 9;
      console.log(`${arch.padEnd(9)} seed ${seed} chaos ${chaos} ${params.style.padEnd(7)}: ${Math.round(tris)} tris, ${built.bones.length} bones, build ${(t1 - t0).toFixed(0)}ms clips ${(t2 - t1).toFixed(0)}ms, glb ${(glb.byteLength / 1024).toFixed(0)}KB${issues}`);
      if (/VALIDATOR ERRORS/.test(issues)) failures++;
    } catch (e) {
      failures++;
      console.error(`FAIL ${arch} seed ${seed} chaos ${chaos}:`, e.stack);
    }
  }
}
console.log(`\n${n} goofs built, ${failures} failures`);
process.exit(failures ? 1 : 0);
