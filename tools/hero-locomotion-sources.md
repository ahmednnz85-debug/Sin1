# Sîn motion-capture pack: locomotion review

The asset is an animation-only GLB retargeted specifically to Sîn's existing 70-bone hero. It does not distribute the model, meshes, original recordings, weapon socket or finger animation. For in-game publication, include both source credits below (also embedded per animation) in the game's credits or accompanying asset notices.

- **The 100STYLE Dataset – Ian Mason, Sebastian Starke and Taku Komura** ([creator's dataset](https://www.ianxmason.com/100style/), [archive](https://zenodo.org/records/8127870)). The 60 Hz 100STYLE recordings are licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **HOLD – Humanoid Omniskill Loco-manipulation Dataset, The Robotics and AI Institute** ([source revision](https://github.com/rai-opensource/hold/tree/f80b04d384d4ec8922c88deada878c88597a3cf9), [license](https://github.com/rai-opensource/hold/blob/f80b04d384d4ec8922c88deada878c88597a3cf9/LICENSE)). The 120 Hz HOLD captures are licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The sampled cycles were trimmed, rotated into the hero's body-relative coordinate axes, adapted to the proportions of the target rig by two-bone foot IK and stripped of world translation. The exported pelvis track carries only vertical bob. The sprint's torso has a bounded forward adjustment, with its captured legs and timing otherwise unchanged. No Sony or Santa Monica Studio animation data is used.

| Runtime clip | Source file | Raw inclusive frames, zero-based | Exported cycle | Measured source travel pace | Dominant Sîn planted-foot pace at native rate |
|---|---|---:|---:|---:|---:|
| `SinGait_Walk_F` | [Heavyset_FW.bvh](https://drive.google.com/uc?id=1rMtfECrAp2EMV9hqq5LY81E-CS09lB3I&export=download) | 783–861 | 1.300 s | ~0.99 m/s | +Z 0.877 m/s |
| `SinGait_Walk_B` | [Proud_BW.bvh](https://drive.google.com/uc?id=16bAx-e9ljBmZ_LmV411OK6EFyhZTDtsR&export=download) | 715–788 | 1.200 s | ~0.71 m/s | −Z 0.605 m/s |
| `SinGait_Walk_L` | [HOLD fast_sidestep.bvh](https://github.com/rai-opensource/hold/blob/f80b04d384d4ec8922c88deada878c88597a3cf9/data/bvh/100_percent_scale/fast_sidestep.bvh) | 864–944 | 0.667 s | 0.820 m/s | +X 0.808 m/s |
| `SinGait_Walk_R` | Same HOLD file, a separate recorded pass (not mirrored) | 2096–2176 | 0.667 s | 0.770 m/s | −X 0.865 m/s |
| `SinGait_Run_F` | [HOLD sprint_full_room_000.bvh](https://github.com/rai-opensource/hold/blob/f80b04d384d4ec8922c88deada878c88597a3cf9/data/bvh/100_percent_scale/sprint_full_room_000.bvh) | 47–115 | 0.567 s | 5.585 m/s | +Z 5.145 m/s |

Measured Sîn pace is the median opposite velocity of low supporting ball samples (240 Hz, 1.85× hero). The game's final cadence and directional blend can give different measured speeds. The sprint is naturally slower than the legacy Quaternius 8.85 m/s game speed; do not silently force the new pose to that pace.

**Selection**: inspected 100STYLE Neutral, Angry, Proud, Heavyset and BentForward forward/backward/side/run recordings, plus HOLD normal/fast/slow sidesteps and several sprint captures. The heavy forward gait retains a deliberate step without the exaggerated forward stoop; the Proud backward is more controlled than Angry. HOLD gave independently performed faster sideways passes and a genuine sprint where the inspected 100STYLE forward runs were short jogs. The next faster segment from the same HOLD take (115–169) was rejected for the weaker pose seam.

**Extract/rebuild**: the creator's `Frame_Cuts.csv` excludes source calibration/T-poses. Compute world-space BVH joint rotations/translations with the archive's native Euler channel order and correct axes, choose nearly straight matching cycles, and make displacement exactly body-relative (+Z forward, +X left). Use `tools/mixamo/retarget.py`'s target-rig bone direction alignment and foot IK via an adapted BVH source reader. Strip horizontal root/pelvis channels, align endpoint values to the same orientation and position, copy sparse animation data only, and embed the per-take attribution. World foot timing is measured again on Sîn after baking.

**Raw source SHA-256**
- Heavyset_FW: `852619771cc9155891c6b42abc1c289a6d866dbbe363674e151ff70bd5fe72af`
- Proud_BW: `f5d3762db6a5785330bebd39d798cf18ae88d9ba05991fb33b6a13a7bdf2fca1`
- HOLD fast_sidestep: `779fe2e16e2e2e59dbb9257f0703892d0a55e42db8dc02bea7de36512e22fa11`
- HOLD sprint_full_room_000: `ddf950d904dd3a2fda167cd41cf28bde14e7508924e644d227d28653049827e7`

**Animation pack v3 SHA-256:** `4aa155db0811ed91c5b4f607204f2b0f7268948c042cb5f6a0d31363e4667c97` (308,488 bytes). V2 was `44d90dcaf4921a734bba3c193406ff4c90f0735c42b12bef29ec7f8200faf442`.

## Pose and cycle revision

The runtime sample in the old sprint did not snap in value, but did snap in velocity: the generic retarget loop blended the last four samples toward a **static** first pose and the packer copied that pose again at the endpoint. That nearly parked the runner's joints immediately before restarting; the motor kept advancing. V3 leaves the raw sampling and in-place extraction intact but opts the five licensed gaits out of that generic tail fade. It corrects both sides of the source boundary and resamples a velocity-continuous periodic curve at 120 Hz. The controller treats each licensed recording as a single authored cycle; compatibility paths keep their legacy stride detector.

Reference review: [GameSpot's continuous PS5 gameplay capture](https://www.gamespot.com/videos/god-of-war-ragnarok-first-30-minutes-of-ps5-gameplay/2300-6459939/) at 9:16–9:20 (relaxed walk with lower hands and smaller, slightly asymmetric arm swing), 17:21–17:26 (sustained run, soft forward lean and alternating bent elbows) and 25:25.7–25:28 (guarded side/spacing steps). The [PlayStation combat guide](https://www.playstation.com/en-us/games/god-of-war-ragnarok/god-of-war-combat-refresher-course/) distinguishes guarded sidesteps from dodges and rolls. Those shots don't expose 3D joint angles, exact foot-contact timing, or a clean unguarded backward cycle; there is no measured similarity percentage or claim of an exact recreation. The implementation compares posture and continuity instead of copying the game’s animation or matching only speed. Sîn’s arm shaping is in torso-local coordinates and preserves each take’s timing/asymmetry, plus armor clearance; the five play roles use separately tuned envelopes. Neither weapon sockets nor fingers are keyed in the pack.

## Reproduce the shipped pack

With Python 3, NumPy, SciPy and Blender 4.3 (other versions may not produce byte-identical glTF export), put the four source BVHs in a separate directory. Do not ship raw captures. Verify their SHA-256 above and work outside the game tree:

```sh
repo=/path/to/Sin1
mkdir -p /tmp/sin-gait-rebuild
cd /tmp/sin-gait-rebuild
python "$repo/tools/licensed-gait/prepare.py" /path/to/the/four/raw-bvh-files
blender -b -t 2 -P "$repo/tools/licensed-gait/blender-adapter.py" -- "$repo/assets/Sin_Final_Enhanced.glb" "$PWD/bake-spec.json" "$PWD/gait-eval.glb"
python "$repo/tools/licensed-gait/pack.py" gait-eval.glb unsealed-sparse.glb --unsealed
python "$repo/tools/licensed-gait/polish.py" unsealed-sparse.glb Sin_Locomotion_Anims.glb
python "$repo/tools/licensed-gait/validate.py" Sin_Locomotion_Anims.glb
sha256sum Sin_Locomotion_Anims.glb
```

The loader validates pelvis bob in model-space up (local Z on this rig), uses one stride per captured walk, and retains the original motion as a fallback if its replacement is invalid. The motor and clip clock share cadence, bounded to 0.95–1.22× for new captures. The sprint target remains about 6.10 m/s, intentionally below the earlier 8.85 m/s and closer to the real take; this is a Sîn tuning value, not a published Kratos speed.

## Subsequent stages (research only)

- **Jump from a stand:** CMU 16_02, previously sampled; from walking compare CMU 16_05 with ACCAD Male2 B17 (a flatter walk-to-hop), and for running compare CMU 127_22 with ACCAD Male2 C19 (a running jump). Commercial game use is permitted under [CMU's terms](https://mocap.cs.cmu.edu/faqs.php); [ACCAD is CC BY 3.0](https://accad.osu.edu/research/motion-lab/mocap-system-and-data).
- **Short sidestep:** ACCAD Male2 C24/C25, actual moving sidesteps rather than in-place boxing slips.
- **Roll:** [Quaternius Universal Animation Library](https://quaternius.itch.io/universal-animation-library), Standard CC0 Roll; actual inversion around 0.65 s of source, and candidate slice 0.42–1.19 s excludes the long entry pop. Match to the live collision/root and recovery before selecting.

None of these later stages' takes is bundled or bound to Sîn in this change.
