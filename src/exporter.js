// GLB export. We build a *fresh* goof (clean rest pose, no preview mixer attached)
// so whatever is mid-animation in the viewport never leaks into the file.
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter } from './builder.js';
import { makeClips } from './animations.js';

export async function exportGLB(params) {
  const built = buildCharacter(params);
  const clips = makeClips(built);
  built.mesh.name = built.group.name;
  built.mesh.userData = { generator: 'TheGoofs', params: built.params }; // lands in glTF "extras"
  // Export the bone hierarchy and the skinned mesh as scene roots (glTF prefers skinned meshes at root).
  const rootBone = built.bones[0];
  const exporter = new GLTFExporter();
  // With multiple inputs GLTFExporter wants one animation list per input object.
  const glb = await exporter.parseAsync([rootBone, built.mesh], { binary: true, animations: [clips, []], onlyVisible: true });
  return { blob: new Blob([glb], { type: 'model/gltf-binary' }), built, clips };
}

export function fileNameFor(params) {
  return `goof_${params.archetype}_${params.seed}.glb`;
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
