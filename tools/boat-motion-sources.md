# Boat boarding and exit motion

The original five clips come from the project's approved `assets/SIN_Boat_Animations.zip` (Adobe Mixamo; [game-use FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html)). This change leaves all five clips' metadata, times, rotations and rig untouched. Only the two genuinely captured forward variants are appended. The other directions use the game's adapted transition solver, not separate downloadable performances.

The forward variants are from the [Carnegie Mellon University Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/), subject 111, trial 31, *Stepping up / stepping down* (120 Hz). The database permits inclusion in commercial products but prohibits resale of the raw or converted data separately. The capture was a step on land, not on a moving boat. Only its retargeted bone rotations are included in the game pack; it does not override Sîn's root path, hull-relative contacts, or weapon. Raw source files are not checked in.

Rebuild with the original hero extracted via `tools/prepare-hero.py`, Blender on the command path, and an original five-clip `boat-motion.glb` as the base. Download `111.asf` and `111_31.amc` from the [CMU trial directory](http://mocap.cs.cmu.edu/subjects/111/) (this legacy file host uses HTTP), then verify their SHA-256 against these values.

- `111.asf`: `8fe67a2163f1f70ed985e34abe0e3ff4af7f5da76f2f3c178d59759cb18bba16`
- `111_31.amc`: `4511f714ca813128730ece3207023ae9c78711a68e3dad94a719d7dc2f947265`

```sh
python tools/build-boat-motion.py \
  --base /path/to/original-five-clip/boat-motion.glb \
  --cmu-asf /path/to/111.asf --cmu-amc /path/to/111_31.amc
node --test tests/boat-motion-asset.test.cjs
```

Omit `--base` only to rebuild the original Mixamo tracks too. To try an alternate bake without replacing the runtime asset, pass `--output /path/to/candidate.glb`.
