# 🤪 The Goofs

**Procedural, animated, funny game characters with GLB export.**
A Bad Ideas Works production: *where bad ideas receive suspiciously serious engineering.*

**▶ [Play it live: badsadcode.github.io/TheGoofs](https://badsadcode.github.io/TheGoofs/)**

Roll a goof, tweak every body part, and export a rigged, animated `.glb` that works in Unity, Godot, Unreal, Blender, three.js, Babylon, or anything else that speaks glTF.

It's a static web page. No build step, no server, no install: open it and go.

---

## Running it

**On GitHub Pages (no Actions needed):**
1. Merge this branch into `main`.
2. Repo **Settings → Pages → Build and deployment → Source: "Deploy from a branch"**, then pick `main` and `/ (root)`. Save.
3. After a minute or so it's live at `https://<user>.github.io/<repo>/`.

Three.js is vendored in `/vendor`, so there's nothing to build or fetch. (`.nojekyll` tells Pages to serve the files as they are.)

**Locally:** ES modules won't load over `file://`, so serve the folder:
```bash
python3 -m http.server 8080
```
Then open http://localhost:8080.

---

## What it makes

| Archetype | Typical goof |
|---|---|
| `humanoid` | Rubber-hose limbs, googly eyes, questionable fashion |
| `robot` | Box/can bodies, screen eyes, grilles, legs **or a unicycle wheel or a hover jet** |
| `creature` | Four-legged (or more), tails, snouts, horns, sometimes wings |
| `bug` | Segmented bodies, splayed legs, antennae, many eyes |
| `bird` | Egg body, beak, feathered wings, chicken feet |
| `blob` | A head with ambitions. Hops when it walks. Squash and stretch included |
| `octopod` | Tentacles. So many tentacles |
| `stacky` | Stacked balls, stick arms, carrot nose. Totally original |

Pick **🎰 any** to roll a random archetype.

### Styles
`smooth`, `lowpoly` and `blocky` build characters from separate primitive parts. **`melty`** is different: the flesh (torso, head, neck, limbs, tails, tentacles, hands, paws) is a **signed distance field**. Each part is a distance function, and they're blended with a smooth-min kernel, so arms *melt* into bodies like soft clay. The **Goo** slider sets the blend radius: 0 is crisp, about 0.06 is softly fused, 0.3 is marshmallow. Eyes, mouths, hats and items stay crisp meshes on top. The field is meshed with surface nets, and every vertex is skinned by blending the bones of the parts that shape it, so animations and GLB export work the same as in the other styles.

Melty goofs are heavier: typically 7–17k triangles and 40–150 ms to build (lower **Mesh detail** for fewer triangles). Limbs thinner than the grid fall back to normal tubes. Very high goo can swallow facial features.

Every archetype is just a starting recipe. All parameters work on all bodies, so a bird with tentacles and a jetpack is two clicks away.

### Controls
- **🎲 Roll** (`R`): new goof. **🧬 Mutate** (`M`): small random nudges. **🖼️ Lineup** (`L`): 12 goofs at once; click one to adopt it.
- **Chaos**: 0 keeps things sensible. 1 gets weird. 3 is abstract art.
- **🔒 Lock**: click a parameter's *name* to keep it fixed while rolling.
- **🎲 per group**: re-roll only that section (just the face, just the attachments…).
- **No hard limits.** Sliders have *suggested* ranges, but you can type any number into the box, including negative ones, and the slider stretches to fit. Values outside the suggested range turn yellow. Hold Shift and scroll over a focused number box to change it in steps of 10.
- **Safety governor** (General group): caps counts (eyes, legs, tentacles…) at 40 so a typo can't freeze the tab. Untick it if you want 400 eyes.
- `1`–`0` switch animations, `Space` pauses, `F` re-frames the camera, `E` exports.
- **⋯ menu**: save or load presets (`.json`), copy a share link (the whole goof is encoded in the URL), take a PNG screenshot, show the skeleton, toggle wireframe.

---

## The exported GLB

Every export contains:
- **One skinned mesh** with a single skeleton. Each part is weighted to at most 2 bones, normalised to 4 influences.
- **Named bones** such as `Root`, `Hips`, `Spine`, `Chest`, `Neck`, `Head`, `Arm_L_Upper/Lower/Hand`, `Leg_R_Foot`, `Tail_1..6`, `Tentacle3_2`, `Eye0`, `Pupil0`, `Mouth`, `Wheel`, `Propeller`… All bones use identity rest rotation.
- **10 animation clips**: `Idle`, `Walk`, `Run`, `Jump`, `Wave`, `Dance`, `Talk`, `Hit`, `Die`, `Panic`. All are in place (no root motion) and sampled at 24 fps, with redundant keys stripped. `Jump`, `Hit` and `Die` are meant to play once; the rest loop seamlessly. Every clip keys the same set of bones, so switching clips always resets the pose fully.
- **Named PBR materials** (`Skin`, `Belly`, `Accent`, `Cloth`, `EyeWhite`, `Pupil`, `Metal`, `Gold`, `Glow`…), so you can swap in your own shaders by name.
- **Conventions:** +Y up, faces +Z, origin between the feet on the ground, units in metres (`Overall scale` = roughly the height in metres).
- The generator parameters are stored in the mesh's glTF `extras`. If you lose the preset, you can recover it from the file.

Typical size: 1–8k triangles and 150–900 KB including all animations. The smoke test runs the exports through the Khronos glTF validator; they currently come back with 0 errors and 0 warnings.

**Engine notes**
- *Unity:* import the `.glb` with glTFast or UnityGLTF; the clips import as animation clips. Use a *Generic* rig (these aren't humans, Mecanim Humanoid would be offended).
- *Godot 4:* drag the `.glb` in. You get an `AnimationPlayer` with all clips. Set `Jump/Hit/Die` loop mode to *none*.
- *Unreal:* import via the glTF importer (or round-trip through Blender to FBX).
- *Blender:* File → Import → glTF 2.0. Every clip shows up as an Action.

---

## How it works (for whichever AI inherits this mess)

```
index.html / style.css     UI shell (import map points "three" at /vendor)
src/schema.js              every parameter: type, default, SOFT slider range
src/archetypes.js          random "recipes" per archetype + chaos + mutate
src/builder.js             params -> bones + skinned parts  (the big one)
src/shapes.js              primitive helpers, rubber-hose tube skinned across bones
src/sdf.js                 melty style: SDF primitives, smooth-min blend, surface nets, skinning
src/rig.js                 bone registry, merges parts into ONE SkinnedMesh, cleans skin data
src/materials.js           named PBR materials + palettes
src/animations.js          procedural clips by bone *role*, baked to keyframes
src/exporter.js            GLB export (fresh build, rest pose, all clips)
src/main.js / src/ui.js    viewport, state, panel
tools/smoke.mjs            headless test: builds all archetypes, exports, validates
tools/roundtrip.html       dev check: re-import exported GLBs with stock GLTFLoader
vendor/three               three.js r187 (MIT), only the files we need
```

Key ideas:
- **Base units, then scale.** Everything is built for a goof about 1 unit tall, then the whole rig is scaled by `height`.
- **Identity rest rotations.** Bones only carry offsets, so an animation's rotation is simply "how far from rest". That keeps procedural animation simple and export-friendly.
- **Animations by role, not by body.** The builder records *what each bone is* (legs with gait phase, arms, chains like tails, antennae and ears, tentacles, wings, wheels, spinners, eyes, mouth). Each clip poses roles, so a 6-legged bug, a unicycle robot and a blob all get a sensible `Walk`. Legless goofs hop, wheels roll, hover-bots bob, tentacles undulate.
- **Faces are placed on an implicit surface.** Each head shape has a signed field. Features are ray-cast onto it, and flat features (mouths, brows, moustaches) are *wrapped* onto the curvature, so faces work on spheres, cans, cones and boxes alike.
- **Stable wonkiness.** Asymmetry is hashed from `seed + feature`, so tweaking other sliders doesn't re-randomise which ear is bigger.

### Dev
```bash
npm install                  # three + gltf-validator (dev only; the site uses /vendor)
npm run smoke                # builds 32 random goofs, exports GLB, validates each
npm run serve                # then open /tools/roundtrip.html for the re-import check
```

To add a hat, mouth, item etc.: add the option to `schema.js`, then a `case` in the matching `build*` function in `builder.js`. To add an animation: add an entry to `CLIP_INFO` and a function to `CLIPS` in `animations.js`.

Three.js is © the three.js authors, MIT licensed (`vendor/three/LICENSE`).
