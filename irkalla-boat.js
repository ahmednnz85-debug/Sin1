// Hubur rowing. Input is boat-relative (screen right is positive); distance is in metres.
(function (root) {
  'use strict';
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const blend = (dt, rate) => 1 - Math.exp(-dt * rate);
  const angle = x => Math.atan2(Math.sin(x), Math.cos(x));
  const ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const smoothStep = x => { x = clamp(x, 0, 1); return x * x * x * (10 + x * (-15 + 6 * x)); };
  // Build weight on the support, spring across the gap, then absorb the catch.
  function transfer(t, boarding) {
    const push = boarding ? .30 : .22, catchAt = boarding ? .74 : .68;
    const flight = clamp((t - push) / (catchAt - push), 0, 1);
    const cross = ease(flight);
    const preload = smoothStep((t - (boarding ? .12 : .04)) / .10) * (1 - smoothStep((t - (push - .08)) / .08));
    const settle = smoothStep((t - catchAt) / .066) * (1 - smoothStep((t - catchAt - .066) / .144));
    const arc = 4 * flight * (1 - flight);
    return { cross, lift: (boarding ? .405 : .36) * arc - .075 * preload - .105 * settle,
      push, catchAt, flight, airborne: t > push && t < catchAt, preload, settle };
  }
  // The lead clears the edge early, reaches and opens for the catch. The support foot remains on
  // the origin through push-off, folds under the pelvis later, then follows onto the new support.
  // Each curve is phase/role based, so mirrored rails and back/side routes retain a real leg sequence.
  function hopFoot(t, hop, lead, exiting) {
    const start = hop.push + (lead ? -.063 : .036), end = hop.catchAt + (lead ? -.038 : .064);
    const phase = clamp((t - start) / (end - start), 0, 1);
    const reach = ease(Math.pow(phase, lead ? .91 : 1.05));
    const liftPhase = Math.pow(phase, lead ? .76 : 1.59);
    const liftBell = 4 * liftPhase * (1 - liftPhase);
    // Give the rear shoe enough clearance soon after toe-off while keeping its main tuck late.
    const earlyClearance = lead ? 0 : .20 * 4 * phase * (1 - phase)
      * smoothStep(phase / .18) * (1 - smoothStep((phase - .36) / .34));
    const lift = liftBell * liftBell * (lead ? exiting ? .435 : .48 : exiting ? .445 : .49) + earlyClearance;
    const release = smoothStep((t - start + .08) / .08) * (1 - smoothStep(phase / .23));
    const fold = smoothStep((phase - .14) / .31) * (1 - smoothStep((phase - .62) / .38));
    const extend = smoothStep((phase - .27) / .40) * (1 - smoothStep((phase - .78) / .22));
    return {
      phase, start, end, travel: reach, lift,
      // Positive pitch rolls onto the toe; negative pitch raises it for a heel-led landing.
      pitch: lead ? .24 * release - .24 * extend : .50 * release + .49 * fold,
      knee: lead ? .14 * (1 - smoothStep((phase - .46) / .44)) * smoothStep(phase / .28) : .10 * fold,
      toePlant: (1 - smoothStep(phase / .17)) * release
    };
  }
  const BOARD_SECONDS = 1.38, EXIT_SECONDS = 1.28, HANDLE_SECONDS = .56;
  // A direction describes translation relative to Sîn's heading, not the side of the hull.
  const DIR_YAW = Object.freeze({ Forward: 0, Left: Math.PI / 2, Backward: Math.PI, Right: -Math.PI / 2 });
  function transferDirection(bodyYaw, movementYaw) {
    const d = angle(movementYaw - bodyYaw), a = Math.abs(d);
    return a <= Math.PI / 4 ? 'Forward' : a >= 3 * Math.PI / 4 ? 'Backward' : d > 0 ? 'Left' : 'Right';
  }
  function transitionClip(names, state, requested, allowAdapted = false, profiles) {
    const base = state === 'board' ? 'BoatBoard' : 'BoatExit';
    const direction = Object.hasOwn(DIR_YAW, requested) ? requested : 'Forward';
    const authored = names.has(base + direction);
    // Keep the measured step as the source motion. On a requested non-forward
    // direction without an authored take, the transfer layer can adapt the foot
    // contacts to the berth instead of reflecting or relabeling animation data.
    const adapted = !authored && direction !== 'Forward' && allowAdapted;
    const selected = authored || adapted ? direction : 'Forward';
    const clip = authored ? base + direction : !adapted && names.has(base + 'Forward') ? base + 'Forward' : base;
    const profile = profiles?.get(clip);
    const oldExit = clip === 'BoatExit';
    const start = Number.isFinite(profile?.start) ? clamp(profile.start, 0, .9) : oldExit ? .07 : 0;
    const end = Number.isFinite(profile?.end) ? clamp(profile.end, start + .05, 1) : oldExit ? .70 : 1;
    const lead = !adapted && (profile?.lead === 'l' || profile?.lead === 'r') ? profile.lead
      : selected === 'Left' ? 'l' : selected === 'Right' ? 'r' : selected === 'Backward' ? 'r' : 'l';
    return { direction: selected, name: clip, start, end, source: adapted ? 'contact-adapted' : authored ? 'authored' : 'base',
      adapted, lead, trail: lead === 'l' ? 'r' : 'l', facingOffset: DIR_YAW[selected] };
  }
  const SIT_SECONDS = .52, STAND_SECONDS = .52;
  // One complete stroke from the retargeted Mixamo recording: lift, catch, draw and recovery.
  const ROW_START = 1.2, ROW_END = 4.8, ROW_SECONDS = ROW_END - ROW_START, REST_TIME = 3.75;
  const LOWER_GRIP = -1.00, TOP_GRIP = -1.38, BLADE_TIP = 1.64, BLADE_HEEL = .50;
  const lerp = (a, b, w) => a + (b - a) * w;

  function controller(boat, limits, clear) {
    let state = 'shore', time = 0, phase = 0, side = 1, reverse = 1, yawSpeed = 0;
    let power = 0, stroke = 0, wasWet = false, fromSide = 1, fromReverse = 1, fromPhase = 0, change = 1;
    let request = 0, throttle = 0, steering = 0, fromRest = 1, settling = 1;

    function enter(next) {
      if (next === 'dock' && side < 0) {
        startStroke(1, 1, phase);
        fromRest = 1;
      }
      state = next; time = 0; boat.sailing = state !== 'shore';
    }

    function startStroke(nextSide, nextReverse, previousPhase) {
      fromSide = side; fromReverse = reverse; fromPhase = previousPhase;
      fromRest = state === 'idle' ? ease(settling) : 0;
      side = nextSide; reverse = nextReverse; phase = 0; change = 0;
    }

    function tick(dt, input) {
      time += dt;
      if (state !== 'row') settling = Math.min(1, settling + dt / .44);
      if (state === 'board' && time >= BOARD_SECONDS) enter('sit');
      if (state === 'sit' && time >= SIT_SECONDS) enter('pickup');
      if (state === 'pickup' && time >= HANDLE_SECONDS) enter('idle');
      if (state === 'stow' && time >= HANDLE_SECONDS) enter('stand');
      if (state === 'stand' && time >= STAND_SECONDS) enter('exit');

      if (state !== 'idle' && state !== 'row') {
        if (state === 'dock') change = Math.min(1, change + dt / .62);
        request = throttle = steering = 0;
        power *= Math.exp(-dt * 6);
        yawSpeed *= Math.exp(-dt * 5);
        boat.speed = state === 'dock' ? boat.speed * Math.exp(-dt * 4) : 0;
        return;
      }
      const right = input?.st || 0, ahead = input?.fw || 0;
      const mag = Math.min(1, Math.hypot(right, ahead));
      const trim = mag > .12 ? (mag - .12) / (.88 * mag) : 0;
      throttle = ahead * trim;
      steering = right * trim;
      request = Math.max(Math.abs(throttle), Math.abs(steering) * .78);
      const approach = blend(dt, 6);
      const averagePower = request + (power - request) * approach / (6 * dt);
      power += (request - power) * approach;
      const nextSide = Math.abs(steering) > .13 ? Math.sign(steering) * (throttle > .15 ? -1 : 1) : 0;
      const nextReverse = throttle < -.04 ? -1 : 1;
      if (request > .01 && state === 'idle') {
        startStroke(nextSide || side, nextReverse, phase);
        enter('row');
      }
      if (state === 'row') {
        change = Math.min(1, change + dt / (fromSide === side ? .36 : .62));
        // Finish the recovery on a released stick, so the blade lifts out before settling.
        phase += dt * lerp(1.10, 1.85, averagePower) / ROW_SECONDS;
        if (request <= .01 && (phase < .23 || phase > .76)) {
          phase = Math.min(1, phase);
          enter('idle'); settling = 0; change = 1;
        } else if (phase >= 1) {
          const remainder = phase - 1;
          startStroke(nextSide || -side, nextReverse, 1);
          phase = remainder;
        }
      }
    }

    function propel(dt, contact) {
      const wet = !!contact?.wet;
      if (wet && !wasWet && state === 'row') stroke++;
      wasWet = wet;
      if (state !== 'row' && state !== 'idle') return;
      // Load is supplied by the moving blade's measured depth and longitudinal sweep.
      const impulse = request > .01 ? contact?.load || 0 : 0;
      const accel = (throttle > 0 ? 14.4 : 7.5) * throttle * (Math.sign(throttle) === reverse ? impulse : 0);
      const drag = request > .01 ? .23 : .87 + .044 * Math.abs(boat.speed);
      const speed = clamp(boat.speed + (accel - boat.speed * drag) * dt, -limits.reverse, limits.speed);
      const speedNext = request <= .01 && Math.abs(speed) < .025 ? 0 : speed;
      yawSpeed += (-steering * impulse * (2.7 / (1 + .032 * Math.abs(boat.speed))) - yawSpeed) * blend(dt, 4);
      // Sweep the same hull test along a fast step, including the pivot of the bow.
      const steps = Math.max(1, Math.ceil((Math.abs(speedNext) + Math.abs(yawSpeed) * limits.length / 2) * dt / .36));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) {
        if (!advance(step, speedNext)) break;
      }
      boat.maxSpeed = Math.max(boat.maxSpeed, Math.abs(boat.speed));
    }

    function advance(dt, speedNext) {
      const yaw = angle(boat.yaw + yawSpeed * dt);
      const x = boat.x + Math.sin(yaw) * speedNext * dt, z = boat.z + Math.cos(yaw) * speedNext * dt;
      if (clear(x, z, yaw)) {
        boat.distance += Math.hypot(x - boat.x, z - boat.z);
        Object.assign(boat, { x, z, yaw, speed: speedNext });
      } else {
        const straightX = boat.x + Math.sin(boat.yaw) * speedNext * dt;
        const straightZ = boat.z + Math.cos(boat.yaw) * speedNext * dt;
        if (speedNext && clear(straightX, straightZ, boat.yaw)) {
          Object.assign(boat, { x: straightX, z: straightZ, speed: speedNext });
          boat.distance += Math.abs(speedNext * dt);
        } else {
          if (clear(boat.x, boat.z, yaw)) boat.yaw = yaw;
          boat.speed = speedNext * Math.exp(-dt * 22);
          return false;
        }
      }
      return true;
    }

    function reset() {
      phase = fromPhase = yawSpeed = power = request = throttle = steering = 0;
      side = fromSide = reverse = fromReverse = change = settling = 1;
      fromRest = 1;
      wasWet = false;
      enter('shore');
      boat.speed = 0;
    }
    return {
      enter, tick, propel, reset, get state() { return state; }, get time() { return time; }, get stroke() { return stroke; },
      view: () => ({ phase, side, reverse, fromSide, fromReverse, fromPhase, fromRest, change,
        resting: state === 'row' ? 0 : ease(settling), turn: yawSpeed }),
      get active() { return state !== 'shore'; }, get steering() { return state === 'idle' || state === 'row'; }
    };
  }

  function poseLayer(T, fighter, motion) {
    const { model, root: hero } = fighter;
    const bones = new Map();
    model.traverse(bone => { if (bone.isBone) bones.set(bone.name, bone); });
    const v = () => new T.Vector3(), q = () => new T.Quaternion();
    const idle = fighter.lib?.idle;
    const idleKeys = new Map((idle?.tracks || []).map(track => [track.name, track.createInterpolant()]));
    const saved = [...bones.values()].map(bone => {
      const key = idleKeys.get(bone.name + '.quaternion');
      return { bone, ground: q(), entry: q(), idle: key && q().fromArray(key.evaluate(0)) };
    });
    const tracks = new Map(motion.animations.map(clip => [clip.name, new Map(
      clip.tracks.filter(track => track.name.endsWith('.quaternion'))
        .map(track => [track.name.slice(0, -11), track.createInterpolant()])
    )]));
    const row = tracks.get('BoatRow');
    const durations = new Map(motion.animations.map(clip => [clip.name, clip.duration]));
    const profiles = new Map(motion.animations.map(clip => [clip.name, clip.userData?.boatTransition]));
    const pelvis = bones.get('pelvis'), pelvisBase = v(), pelvisEntry = v(), rootBase = new T.Euler();
    const idleHips = idleKeys.get('pelvis.position');
    const pelvisIdle = idleHips && v().fromArray(idleHips.evaluate(0));
    const sample = q(), oldSample = q(), restSample = q(), mirrored = q();
    const reference = new Map();
    motion.scene.updateMatrixWorld(true);
    for (const [name] of bones) {
      const bone = motion.scene.getObjectByName(name);
      if (bone) reference.set(name, { local: bone.quaternion, parent: bone.parent.getWorldQuaternion(q()) });
    }
    const channels = [...row].flatMap(([name, track]) => {
      const bone = bones.get(name), target = reference.get(name);
      const counterpart = name.replace(/_([lr])$/, (_, side) => side === 'l' ? '_r' : '_l');
      const sourceName = row.has(counterpart) ? counterpart : name;
      const source = reference.get(sourceName);
      if (!bone || !source || !target) return [];
      return [{
        bone, track, source: row.get(sourceName),
        toModel: source.parent, inverseRest: source.local.clone().invert().multiply(source.parent.clone().invert()),
        fromModel: target.parent.clone().invert(), toRest: target.parent.clone().multiply(target.local)
      }];
    });
    function rowAt(channel, side, t, out) {
      if (side > 0) return out.fromArray(channel.track.evaluate(t));
      mirrored.fromArray(channel.source.evaluate(t)).premultiply(channel.toModel).multiply(channel.inverseRest);
      mirrored.set(mirrored.x, -mirrored.y, -mirrored.z, mirrored.w);
      return out.copy(mirrored).premultiply(channel.fromModel).multiply(channel.toRest).normalize();
    }
    const rowTime = (phase, reverse) => lerp(ROW_START, ROW_END, reverse > 0 ? phase : 1 - phase);

    let dirty = false;
    function restore() {
      if (!dirty) return;
      for (const { bone, ground } of saved) bone.quaternion.copy(ground);
      pelvis.position.copy(pelvisBase);
      hero.rotation.copy(rootBase);
      dirty = false;
    }
    function captureBoard() {
      for (const { bone, entry } of saved) entry.copy(bone.quaternion);
      pelvisEntry.copy(pelvis.position);
    }
    function play(name, time, weight) {
      for (const [boneName, track] of tracks.get(name) || []) {
        // During transfer the axe stays holstered; do not remap its socket or right digits.
        if (/^weapon_r(?:$|[_.])/.test(boneName) || /^(?:thumb|index|middle|ring|pinky|little).*_r$/.test(boneName)) continue;
        bones.get(boneName)?.quaternion.slerp(sample.fromArray(track.evaluate(time)), weight);
      }
    }

    const a = v(), b = v(), c = v(), axis = v(), pole = v(), joint = v(), end = v(), target = v();
    const first = q(), second = q(), handGoal = q(), turnHand = q(), gripRoll = q(), vesselRotation = q();
    function aim(bone, child, point) {
      bone.getWorldPosition(a);
      child.getWorldPosition(b).sub(a).normalize();
      c.copy(point).sub(a).normalize();
      first.setFromUnitVectors(b, c);
      bone.getWorldQuaternion(second).premultiply(first);
      bone.parent.getWorldQuaternion(first).invert();
      bone.quaternion.copy(first.multiply(second));
    }
    function chain(one, two, three, point, weight, orientation, guide, bendReserve = 0) {
      one.getWorldPosition(a);
      two.getWorldPosition(b);
      three.getWorldPosition(c);
      end.copy(c).lerp(point, weight);
      axis.subVectors(end, a);
      const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
      const distance = clamp(axis.length(), Math.abs(l1 - l2) + .002, (l1 + l2) * (1 - bendReserve) - .003);
      if (axis.lengthSq() < 1e-8) return;
      axis.normalize();
      pole.copy(guide || b).sub(a);
      pole.addScaledVector(axis, -pole.dot(axis));
      if (pole.lengthSq() < 1e-8) return;
      pole.normalize();
      const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance);
      end.copy(a).addScaledVector(axis, distance);
      joint.copy(a).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      aim(one, two, joint);
      aim(two, three, end);
      if (orientation) {
        three.parent.getWorldQuaternion(first).invert();
        three.quaternion.slerp(first.multiply(orientation), weight);
      }
    }
    const sides = ['l', 'r'].map((side, index) => ({
      side, sign: index === 0 ? 1 : -1,
      thigh: bones.get('thigh_' + side), knee: bones.get('calf_' + side), foot: bones.get('foot_' + side),
      flat: bones.get('foot_' + side).getWorldQuaternion(q()).premultiply(hero.getWorldQuaternion(q()).invert()),
      upper: bones.get('upperarm_' + side), elbow: bones.get('lowerarm_' + side), hand: bones.get('hand_' + side),
      index: bones.get('index_01_' + side), pinky: bones.get('pinky_01_' + side), middle: bones.get('middle_01_' + side), middleTip: bones.get('middle_03_' + side),
      palm: v()
    }));
    const authoredGrip = new Map();
    const grip = fighter.lib?.sweep;
    for (const track of grip?.tracks || []) {
      if (/^(index|middle|ring|pinky|thumb).*\.quaternion$/.test(track.name)) {
        authoredGrip.set(bones.get(track.name.slice(0, -11)), q().fromArray(track.createInterpolant().evaluate(grip.duration * .34)));
      }
    }

    const placement = v(), kneeGuide = v(), footRotation = q();
    const ankle = v(), soleProbe = v(), bootYaw = q(), inverseBindFlat = q();
    const hopTarget = v(), hopDirection = v(), hopFootAxis = v(), hopToeBase = v(), hopToeRaised = v();
    const pitchRotation = q(), facingRotation = q();
    const localFootX = v().set(1, 0, 0), localToe = v().set(0, -.112, .205);
    const soleSamples = [[0, -.133, -.095], [.053, -.133, .072], [-.053, -.133, .072], [0, -.112, .205]];
    const palmBase = v(), finger = v(), wrist = v(), gripWidth = v(), shaftWorld = v();
    const lower = v(), upper = v(), shaft = v(), gripOffset = v(), carryRotation = q();
    const forward = v().set(0, 0, 1), up = v().set(0, 1, 0), elbowGuide = v();
    function drawOar(vessel, oar, rest, restRotation, view, carry, hold, seat, bladeSurface) {
      for (const arm of sides) vessel.worldToLocal(arm.middle.getWorldPosition(arm.palm));
      const low = view.side > 0 ? sides[0] : sides[1];
      const high = view.side > 0 ? sides[1] : sides[0];
      const switching = view.fromSide !== view.side && view.change < 1;
      const transfer = switching ? ease(view.change) : 1;
      lower.copy(high.palm).lerp(low.palm, transfer);
      upper.copy(low.palm).lerp(high.palm, transfer);
      const t = rowTime(view.phase, view.reverse);
      // Feather above the gunwale during recovery. During the draw, fit the shaft to the
      // measured palm sweep and the water's current height while clearing the gunwale.
      const dip = (1 - view.resting) * ease((t - 1.85) / .45)
        * (1 - ease((t - 3.4) / .52)) * ease(view.change);
      const paddleSide = lerp(view.fromSide, view.side, transfer);
      const crossing = 1 - Math.abs(paddleSide);
      const foreAngle = Math.asin(clamp((lower.z - upper.z) * 2.1, -.55, .55));
      const heading = paddleSide * (Math.PI / 2 - foreAngle);
      lower.x = paddleSide * Math.max(lerp(.30, .61, dip), Math.abs(lower.x));
      lower.y = Math.max(lower.y, lerp(1.25, 1.35, dip)) + .10 * crossing;
      lower.z = clamp(lower.z, seat.z - .31, seat.z + .53) + .28 * crossing;
      // The recorded recovery passes close to the torso. Clearance for Sîn's armour
      // and shoulder is added as the blade feathers, after the loaded stroke.
      const recovery = ease((t - 3.36) / .26) * (1 - ease((t - 4.04) / .36));
      lower.z = lerp(lower.z, Math.max(lower.z, seat.z + .19), recovery);
      lower.y += .08 * recovery;
      const tipLength = (BLADE_TIP - LOWER_GRIP) * oar.scale.z;
      const down = clamp((lower.y - bladeSurface + .16) / tipLength, 0, .78);
      const tilt = lerp(-.12, -down, dip);
      const horizontal = Math.sqrt(1 - tilt * tilt);
      shaft.set(Math.sin(heading) * horizontal, tilt, Math.cos(heading) * horizontal);
      const across = Math.abs(shaft.x);
      if (across > .1 && shaft.y < 0) {
        const railDistance = Math.max(0, .93 - Math.abs(lower.x)) / across;
        lower.y = Math.max(lower.y, .98 - railDistance * shaft.y);
      }
      carryRotation.setFromUnitVectors(forward, shaft);
      // Swing around the draw hand during pickup and stow, keeping the butt off Sîn's lap.
      gripOffset.set(0, 0, LOWER_GRIP * oar.scale.z);
      oar.quaternion.copy(restRotation).slerp(carryRotation, carry);
      oar.position.copy(gripOffset).applyQuaternion(restRotation).add(rest).lerp(lower, carry);
      oar.position.sub(gripOffset.applyQuaternion(oar.quaternion));
      const lift = 4 * carry * (1 - carry);
      oar.position.y += .24 * lift;
      oar.position.x += .08 * lift;
      oar.updateWorldMatrix(true, false);
      oar.getWorldDirection(shaftWorld);

      for (const [bone, rotation] of authoredGrip) if (bone) bone.quaternion.slerp(rotation, hold);
      for (const arm of sides) {
        let contact = hold * (arm === low ? 1 : ease((carry - .20) / .55));
        let gripPoint = arm === low ? LOWER_GRIP : TOP_GRIP;
        if (switching) {
          // The previous draw hand supports the shaft as the other hand changes ends.
          if (arm === high) gripPoint = lerp(LOWER_GRIP, TOP_GRIP, ease((view.change - .20) / .55));
          else {
            const release = 1 - ease((view.change - .10) / .24);
            const regrip = ease((view.change - .55) / .40);
            contact *= release + regrip;
            if (release > 0) gripPoint = TOP_GRIP;
          }
        }
        if (contact <= 0) continue;
        oar.localToWorld(target.set(.015, .018, gripPoint));
        arm.hand.getWorldPosition(wrist);
        arm.middle.getWorldPosition(palmBase).lerp(arm.middleTip.getWorldPosition(finger), .35).sub(wrist);
        arm.index.getWorldPosition(gripWidth).sub(arm.pinky.getWorldPosition(placement)).normalize();
        axis.copy(shaftWorld);
        if (axis.dot(gripWidth) < 0) axis.negate();
        turnHand.setFromUnitVectors(gripWidth, axis);
        // Roll the wrist around the shaft as it swings onto or off its rest.
        turnHand.premultiply(gripRoll.setFromAxisAngle(shaftWorld, -arm.sign * .95 * lift));
        arm.hand.getWorldQuaternion(handGoal).premultiply(turnHand);
        target.sub(palmBase.applyQuaternion(turnHand));
        // Guide the support elbow away from the butt of the shaft as the wrist rolls at the catch.
        const clearance = arm === high ? ease((t - 1.70) / .15) * (1 - ease((t - 2.06) / .18)) : 0;
        arm.elbow.getWorldPosition(elbowGuide);
        placement.set(arm.sign * .22, -.14, -.09).applyQuaternion(vesselRotation);
        elbowGuide.addScaledVector(placement, clearance);
        placement.set(arm.sign * .18, -.24, -.08).applyQuaternion(vesselRotation);
        elbowGuide.addScaledVector(placement, lift);
        chain(arm.upper, arm.elbow, arm.hand, target, contact, handGoal, elbowGuide);
      }
    }
    function apply({ state, time, vessel, oar, rest, restRotation, view, seated, pins, carry, hold, seat, bladeSurface, transition, transferSurface }) {
      const boarding = state === 'board', exiting = state === 'exit';
      const exitBlend = exiting ? smoothStep((time / EXIT_SECONDS - .79) / .21) : 0;
      const entryBlend = boarding ? smoothStep(time / .30) : 1;
      // The boat owns the base stance during a transfer. The live ground animation
      // is restored before the main mixer runs, and blended back at the dock.
      for (const { bone, ground, entry, idle } of saved) {
        ground.copy(bone.quaternion);
        bone.quaternion.copy(entry).slerp(idle || entry, entryBlend).slerp(ground, exitBlend);
      }
      pelvisBase.copy(pelvis.position); rootBase.copy(hero.rotation);
      pelvis.position.copy(pelvisEntry).lerp(pelvisIdle || pelvisEntry, entryBlend).lerp(pelvisBase, exitBlend);
      dirty = true;
      if (boarding) {
        const name = transition?.name || 'BoatBoard';
        const fraction = clamp(time / BOARD_SECONDS, 0, 1);
        play(name, lerp(transition?.start ?? 0, transition?.end ?? 1, fraction) * (durations.get(name) || 0), smoothStep(time / .22) * smoothStep((BOARD_SECONDS - time) / .27));
      } else if (exiting) {
        const fraction = clamp(time / EXIT_SECONDS, 0, 1);
        const name = transition?.name || 'BoatExit';
        const clipFraction = lerp(transition?.start ?? .07, transition?.end ?? .70, fraction);
        play(name, clipFraction * (durations.get(name) || 0), smoothStep(time / .21) * (1 - exitBlend));
      }

      vessel.getWorldQuaternion(vesselRotation);
      if (seated > 0) hero.quaternion.slerp(vesselRotation, seated);
      if (seated > 0) {
        for (const channel of channels) {
          rowAt(channel, view.side, rowTime(view.phase, view.reverse), sample);
          if (view.resting > 0) sample.slerp(rowAt(channel, view.side, REST_TIME, oldSample), view.resting);
          if (view.change < 1) {
            rowAt(channel, view.fromSide, rowTime(view.fromPhase, view.fromReverse), oldSample);
            if (view.fromRest > 0) oldSample.slerp(rowAt(channel, view.fromSide, REST_TIME, restSample), view.fromRest);
            sample.copy(oldSample.slerp(sample, ease(view.change)));
          }
          channel.bone.quaternion.slerp(sample, seated);
        }
        pelvis.getWorldPosition(placement);
        placement.lerp(vessel.localToWorld(target.copy(seat)), seated);
        pelvis.position.copy(pelvis.parent.worldToLocal(placement));
        for (const leg of sides) {
          target.set(leg.sign * .22, .68, seat.z + .44);
          kneeGuide.set(leg.sign * .22, seat.y, seat.z + .52);
          footRotation.copy(vesselRotation).multiply(leg.flat);
          chain(leg.thigh, leg.knee, leg.foot, vessel.localToWorld(target), seated, footRotation, vessel.localToWorld(kneeGuide));
        }
      }
      const hopT = boarding ? time / BOARD_SECONDS : time / EXIT_SECONDS;
      const hop = (boarding || exiting) && transition ? transfer(hopT, boarding) : null;
      for (const leg of sides) {
        const pin = pins?.[leg.side];
        if (!pin || pin.weight <= 0) continue;
        kneeGuide.copy(pin.point).addScaledVector(up, .52).addScaledVector(pin.heading, .38);
        let flat = null, footTarget = pin.point, bendReserve = 0;
        if (hop) {
          const lead = leg.side === transition.lead;
          const foot = hopFoot(hopT, hop, lead, exiting);
          const yaw = Math.atan2(pin.heading.x, pin.heading.z);
          facingRotation.setFromAxisAngle(up, yaw);
          hopFootAxis.set(pin.heading.z, 0, -pin.heading.x);
          // A knee always flexes toward the front of the thigh even if Sîn moves backward.
          // A small travel bias opens the forward-facing knee on side hops without pointing it back.
          const travelYaw = yaw + transition.facingOffset;
          hopDirection.set(Math.sin(travelYaw), 0, Math.cos(travelYaw));
          const lateral = hopDirection.dot(hopFootAxis);
          kneeGuide.addScaledVector(pin.heading, foot.knee).addScaledVector(hopFootAxis, foot.knee * (.28 * leg.sign + .42 * lateral));
          hopTarget.copy(pin.point);
          pitchRotation.setFromAxisAngle(localFootX, foot.pitch);
          if (foot.toePlant > 0) {
            // Rotate the anchored boot around its toe while it pushes against its support.
            hopToeBase.copy(localToe).applyQuaternion(facingRotation);
            hopToeRaised.copy(localToe).applyQuaternion(pitchRotation).applyQuaternion(facingRotation);
            hopTarget.addScaledVector(hopToeBase.sub(hopToeRaised), foot.toePlant);
          }
          // Limit remaining reach only while that foot is airborne. Planted heels and the pushing
          // toe retain the normal contact solve; no limb scale or hip teleport is introduced.
          bendReserve = .059 * smoothStep(foot.phase / .21) * (1 - smoothStep((foot.phase - .78) / .17));
          footTarget = hopTarget;
          footRotation.copy(facingRotation).multiply(pitchRotation).multiply(leg.flat);
          flat = footRotation;
        } else if (pin.sole > 0) {
          footRotation.setFromAxisAngle(up, Math.atan2(pin.heading.x, pin.heading.z)).multiply(leg.flat);
          flat = leg.foot.getWorldQuaternion(oldSample).slerp(footRotation, pin.sole);
        }
        chain(leg.thigh, leg.knee, leg.foot, footTarget, pin.weight, flat, kneeGuide, bendReserve);
      }
      // Correct the authored/retargeted footwear against the two real support
      // surfaces, after contact blending. No root or limb-length change.
      if (transferSurface) for (const leg of sides) {
        leg.foot.getWorldPosition(ankle);
        leg.foot.getWorldQuaternion(bootYaw).multiply(inverseBindFlat.copy(leg.flat).invert());
        let lift = 0;
        for (const [x, y, z] of soleSamples) {
          soleProbe.set(x, y, z).applyQuaternion(bootYaw).add(ankle);
          lift = Math.max(lift, transferSurface(soleProbe.x, soleProbe.z, soleProbe.y) + .012 - soleProbe.y);
        }
        if (lift > .001) {
          ankle.y += lift;
          leg.foot.getWorldQuaternion(bootYaw);
          leg.knee.getWorldPosition(kneeGuide);
          chain(leg.thigh, leg.knee, leg.foot, ankle, 1, bootYaw, kneeGuide);
        }
      }
      if (hold > 0) drawOar(vessel, oar, rest, restRotation, view, carry, hold, seat, bladeSurface);
      else {
        oar.position.copy(rest);
        oar.quaternion.copy(restRotation);
      }
    }
    return { restore, captureBoard, apply, transition: (state, direction, adapt) => transitionClip(tracks, state, direction, adapt, profiles) };
  }

  const api = { controller, poseLayer, clamp, blend, ease, smoothStep, transfer, hopFoot, transferDirection, transitionClip, angle, BOARD_SECONDS, EXIT_SECONDS, HANDLE_SECONDS,
    SIT_SECONDS, STAND_SECONDS, BLADE_TIP, BLADE_HEEL };
  root.SinIrkallaBoat = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
