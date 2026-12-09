# Sîn — offline ground jump source screening
No ground jump has been replaced. These are research candidates, separate from the boat transfer and free-play gait pass.

The [CMU Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/) permits inclusion in commercial products; do not resell raw or converted motion data separately. Source captures below are 120 Hz. Raw ASF/AMC files are not checked into the repository.

| Use | Candidate | Source observation |
|---|---|---|
| Stationary | [16_02](https://mocap.cs.cmu.edu/search.php?subjectnumber=16) | Vertical jump with both feet; near-zero horizontal travel in flight. Inspect roughly frames 210–303, including compression and recovery. |
| Walking | [16_05](https://mocap.cs.cmu.edu/search.php?subjectnumber=16) | Short forward hop. Measured approach about 1.65 m/s after converting the source scale; uses less travel than the running option. Inspect roughly frames 120–216. |
| Running | [127_22](https://mocap.cs.cmu.edu/search.php?subjectnumber=127) | Run → jump → stop → run; measured approach about 2.88 m/s. Inspect roughly frames 64–163; trim before the source's later reacceleration when blending back into Sîn. |

Frame ranges are screening windows, not gameplay timing. The mocap feet and timing must be verified against Sîn wearing his existing equipment after retargeting. Keep current collision physics authoritative, align the contact to the real floor, and preserve the current jump until the replacement is reviewed. Use the stage order in `HERO_DEVELOPMENT_PROTOCOL.md`.
