// Hubur rowing. Input is boat-relative (screen right is positive); distance is in metres.
(function (root) {
  'use strict';
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const blend = (dt, rate) => 1 - Math.exp(-dt * rate);
  const angle = x => Math.atan2(Math.sin(x), Math.cos(x));
  const ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const BOARD_SECONDS = 1.38, EXIT_SECONDS = 1.28, HANDLE_SECONDS = .56;
  const GRIP = -.64;

  function controller(boat, limits, clear, splash) {
    let state = 'shore', time = 0, clock = 0, phase = 0, side = 1, yawSpeed = 0;
    let power = 0, sweep = 0, reverse = 1, turn = 0, throttle = 0, balance = 0, recovery = 0;
    let wasWet = false, inputTurn = 0, stroke = 0, reach = 1;
    function enter(next) { state = next; time = 0; boat.sailing = state !== 'shore'; }
    function drive(dt, input) {
      const right = input?.st || 0, ahead = input?.fw || 0;
      const mag = Math.min(1, Math.hypot(right, ahead));
      const scaled = mag > .12 ? (mag - .12) / (.88 * mag) : 0;
      inputTurn = right * scaled;
      throttle = ahead * scaled;
      const request = Math.max(Math.abs(throttle), Math.abs(inputTurn) * .78);
      if (request > .01 && state === 'idle') enter('row');
      if (request <= .01 && state === 'row') enter('idle');
      power += (request - power) * blend(dt, request > power ? 6 : 5);
      const active = power > .015;
      if (!active) { phase = 0; sweep = 0; wasWet = false; }
      const steeringSide = Math.abs(inputTurn) > .13 ? Math.sign(inputTurn) * (throttle > .15 ? -1 : 1) : 0;
      const requestedReverse = throttle < -.04 ? -1 : 1;
      if (phase === 0) side = steeringSide || side;
      if (phase < .13 || phase > .68) reverse = requestedReverse;
      if (active) phase += dt * (.84 + power * .49);
      if (phase >= 1) {
        phase %= 1;
        side = steeringSide || -side;
        reverse = requestedReverse;
      }
      reach += (side - reach) * blend(dt, 12);
      const wet = phase >= .19 && phase < .63;
      if (wet && !wasWet && request > .01) { stroke++; splash(side); }
      wasWet = wet;
      const draw = ease((phase - .19) / .44);
      sweep = (.66 - 1.32 * (phase < .63 ? draw : 1 - ease((phase - .63) / .37))) * reverse;
      const impulse = wet && request > .01 ? Math.sin(Math.PI * draw) : 0;
      const speedMax = boat.speed < 0 ? limits.reverse : limits.speed;
      const accel = (throttle * (reverse === requestedReverse ? 5.9 : 0) * impulse) - boat.speed * (request > .01 ? .52 : .87);
      let speed = clamp(boat.speed + accel * dt, -speedMax, speedMax);
      if (request <= .01 && Math.abs(speed) < .025) speed = 0;
      yawSpeed += (-inputTurn * (.42 + .94 * impulse) - yawSpeed) * blend(dt, 3);
      turn = yawSpeed;
      const yaw = angle(boat.yaw + yawSpeed * dt);
      const x = boat.x + Math.sin(yaw) * speed * dt, z = boat.z + Math.cos(yaw) * speed * dt;
      if (clear(x, z, yaw)) {
        boat.distance += Math.hypot(x - boat.x, z - boat.z);
        Object.assign(boat, { x, z, yaw, speed });
      } else if (speed && clear(boat.x + Math.sin(boat.yaw) * speed * dt, boat.z + Math.cos(boat.yaw) * speed * dt, boat.yaw)) {
        boat.x += Math.sin(boat.yaw) * speed * dt;
        boat.z += Math.cos(boat.yaw) * speed * dt;
        boat.speed = speed;
        boat.distance += Math.abs(speed * dt);
      } else {
        if (Math.abs(speed) > .8 && recovery <= 0) recovery = 1;
        if (clear(boat.x, boat.z, yaw)) boat.yaw = yaw;
        boat.speed *= Math.exp(-dt * 22);
      }
      balance += (clamp(Math.abs(yawSpeed) * .68 + Math.abs(accel) * .06, 0, 1) - balance) * blend(dt, 4);
      boat.maxSpeed = Math.max(boat.maxSpeed, Math.abs(boat.speed));
    }
    function tick(dt, input) {
      time += dt;
      clock += dt;
      recovery = Math.max(0, recovery - dt * .63);
      if (state === 'board' && time >= BOARD_SECONDS) enter('pickup');
      if (state === 'pickup' && time >= HANDLE_SECONDS) enter('idle');
      if (state === 'stow' && time >= HANDLE_SECONDS) enter('exit');
      if (state === 'idle' || state === 'row') drive(dt, input);
      else if (state === 'dock') { power *= Math.exp(-dt * 7); boat.speed *= Math.exp(-dt * 4); turn *= Math.exp(-dt * 4); }
      else { boat.speed = 0; power = 0; turn = 0; }
    }
    function reset() {
      clock = phase = yawSpeed = power = sweep = turn = throttle = balance = recovery = inputTurn = 0;
      side = reverse = reach = 1;
      wasWet = false;
      enter('shore');
      boat.speed = 0;
    }
    return {
      enter, tick, reset, get state() { return state; }, get time() { return time; }, get stroke() { return stroke; },
      view: () => ({ phase, side, reach, power, sweep, reverse, turn, balance, recovery, clock }),
      get active() { return state !== 'shore'; }, get steering() { return state === 'idle' || state === 'row'; }
    };
  }

  function poseLayer(T, fighter, clips) {
    const model = fighter.model;
    const bones = new Map();
    model.traverse(b => { if (b.isBone) bones.set(b.name, b); });
    const q = () => new T.Quaternion(), v = () => new T.Vector3();
    const saved = new Map([...bones.values()].map(b => [b, b.quaternion.clone()]));
    const tracks = new Map(clips.map(clip => [clip.name, {
      duration: clip.duration,
      channels: clip.tracks.filter(t => t.name.endsWith('.quaternion')).flatMap(t => {
        const name = t.name.slice(0, -11), b = bones.get(name);
        return b ? [{ name, b, sample: t.createInterpolant() }] : [];
      })
    }]));
    const scratch = q(), first = q(), second = q();
    const torso = /^(spine|clavicle|head|neck)/;
    const grip = new Map();
    // Sample both finger curls from Sîn's authored two-handed sweep.
    const gripClip = fighter.lib?.sweep;
    for (const t of gripClip?.tracks || []) {
      const name = t.name.slice(0, -11);
      if (/^(index|middle|ring|pinky|thumb)/.test(name) && t.name.endsWith('.quaternion')) {
        grip.set(name, q().fromArray(t.createInterpolant().evaluate(gripClip.duration * .34)));
      }
    }

    const hips = bones.get('pelvis'), hipsBase = v(), hipsWorld = v();
    let dirty = false;
    function restore() {
      if (!dirty) return;
      for (const [b, quat] of saved) b.quaternion.copy(quat);
      hips?.position.copy(hipsBase);
      dirty = false;
    }
    function clip(name, fraction, weight, mask, mirror = false) {
      const c = tracks.get(name);
      if (!c || weight <= 0) return;
      const t = clamp(fraction, 0, 1) * c.duration;
      for (const ch of c.channels) {
        if (mask && !mask.test(ch.name)) continue;
        scratch.fromArray(ch.sample.evaluate(t));
        // A slight opposite torso bias is applied after sampling for the other gunwale.
        ch.b.quaternion.slerp(scratch, mirror ? weight * .65 : weight);
      }
    }
    const a = v(), b = v(), c = v(), dir = v(), pole = v(), elbow = v(), end = v(), delta = v();
    function aim(bone, child, target) {
      bone.getWorldPosition(a);
      dir.copy(target).sub(a).normalize();
      child.getWorldPosition(b).sub(a).normalize();
      if (dir.lengthSq() < .5 || b.lengthSq() < .5) return;
      first.setFromUnitVectors(b, dir);
      bone.getWorldQuaternion(second).premultiply(first);
      bone.parent.getWorldQuaternion(first).invert();
      bone.quaternion.copy(first.multiply(second));
    }
    function chain(one, two, three, target, hint, weight, orientation) {
      if (!one || !two || !three || weight <= 0) return;
      three.getWorldPosition(end).lerp(target, weight);
      one.getWorldPosition(a); two.getWorldPosition(b); three.getWorldPosition(c);
      const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
      const distance = clamp(dir.copy(end).sub(a).length(), .06, l1 + l2 - .004);
      if (!Number.isFinite(distance) || distance <= 0) return;
      dir.normalize();
      end.copy(a).addScaledVector(dir, distance);
      pole.copy(hint).sub(a).addScaledVector(dir, -delta.copy(hint).sub(a).dot(dir)).normalize();
      const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance);
      elbow.copy(a).addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
      aim(one, two, elbow); aim(two, three, end);
      if (orientation) {
        three.parent.getWorldQuaternion(first).invert();
        three.quaternion.slerp(first.multiply(orientation), weight);
      }
    }
    const target = v(), hint = v(), shaftAxis = v(), oarAxis = v(), palmAxis = v(), handGoal = q();
    const palm = v(), palmOffset = v(), handOrigin = v();
    const deckFrames = {};
    for (const s of ['l', 'r']) deckFrames[s] = {
      foot: bones.get('foot_' + s), orientation: q(), locked: false
    };
    function apply({ state, time, vessel, oar, view, hands, feet, pins, carry, reach }) {
      for (const [b, quat] of saved) quat.copy(b.quaternion);
      if (hips) {
        hipsBase.copy(hips.position);
        hips.getWorldPosition(hipsWorld);
        hipsWorld.y -= feet * (.064 + view.power * .022 + .17 * reach);
        vessel.getWorldDirection(pole);
        hipsWorld.x -= pole.z * view.reach * .12 * feet;
        hipsWorld.z += pole.x * view.reach * .12 * feet;
        hips.position.copy(hips.parent.worldToLocal(hipsWorld));
      }
      dirty = true;
      const peak = (t, duration) => ease(t / .18) * (1 - ease((t - (duration - .25)) / .25));
      if (state === 'board') clip('BoatBoard', time / BOARD_SECONDS, peak(time, BOARD_SECONDS));
      else if (state === 'exit') {
        // The supplied hop contains a long airborne recovery. Retain the step and touchdown.
        clip('BoatExit', .07 + clamp(time / EXIT_SECONDS, 0, 1) * .63, peak(time, EXIT_SECONDS));
      } else {
        clip('BoatBalance', .035 + .145 * (.5 + .5 * Math.sin(view.clock * 1.1)), .13 + .36 * view.balance);
        if (view.recovery > 0) clip('BoatRecovery', 1 - view.recovery, view.recovery * .54);
        const rowingTime = .16 + (view.reverse > 0 ? view.phase : 1 - view.phase) * .23;
        clip('BoatRow', rowingTime, view.power * .52, torso, view.side < 0);
        const spine = bones.get('spine_02');
        if (spine) {
          spine.parent.getWorldQuaternion(first).invert();
          vessel.getWorldQuaternion(second);
          pole.set(1, 0, 0).applyQuaternion(second).applyQuaternion(first);
          spine.quaternion.premultiply(scratch.setFromAxisAngle(pole, .27 * reach));
          pole.set(0, 0, 1).applyQuaternion(second).applyQuaternion(first);
          spine.quaternion.premultiply(scratch.setFromAxisAngle(pole, view.reach * .15));
          pole.set(0, 1, 0).applyQuaternion(second).applyQuaternion(first);
          spine.quaternion.premultiply(scratch.setFromAxisAngle(pole, view.side * view.sweep * view.power * .18));
        }
      }

      for (const s of ['l', 'r']) {
        const sign = s === 'l' ? 1 : -1;
        const { foot } = deckFrames[s];
        const pin = deckFrames[s];
        if (foot && feet > 0) {
          vessel.getWorldQuaternion(handGoal);
          if (!pin.locked || feet < .9) {
            foot.getWorldQuaternion(pin.orientation).premultiply(scratch.copy(handGoal).invert());
            pin.locked = true;
          }
          handGoal.multiply(pin.orientation);
          target.set(sign * .255, .55 + .14, sign * .12);
          hint.set(sign * .37, .95, .9);
          chain(bones.get('thigh_' + s), bones.get('calf_' + s), foot, vessel.localToWorld(target), vessel.localToWorld(hint), feet, handGoal);
        } else pin.locked = false;
        if (foot && pins?.[s]) {
          vessel.getWorldDirection(hint).multiplyScalar(.5).add(pins[s]);
          hint.y += .52;
          chain(bones.get('thigh_' + s), bones.get('calf_' + s), foot, pins[s], hint, pins.weight);
        }
        if (!oar || hands <= 0) continue;
        const hand = bones.get('hand_' + s), middle = bones.get('middle_01_' + s);
        const upperArm = bones.get('upperarm_' + s), lowerArm = bones.get('lowerarm_' + s);
        if (!hand || !middle || !upperArm || !lowerArm) continue;
        const contact = hands * (s === 'l' ? ease((carry - .16) / .65) : 1);
        if (contact <= 0) continue;
        target.set(0, 0, GRIP - sign * .17 * view.side);
        oar.localToWorld(target);
        hint.set(sign * .58, .91, .33);
        vessel.localToWorld(hint);
        // Align the palm's finger line along the shaft before compensating wrist-to-palm distance.
        oar.getWorldDirection(shaftAxis);
        oarAxis.copy(shaftAxis);
        hand.getWorldPosition(handOrigin);
        middle.getWorldPosition(palm);
        palmOffset.copy(palm).sub(handOrigin);
        palmAxis.copy(palmOffset).normalize();
        if (palmAxis.dot(oarAxis) < 0) oarAxis.negate();
        hand.getWorldQuaternion(handGoal);
        const palmTurn = scratch.setFromUnitVectors(palmAxis, oarAxis);
        handGoal.premultiply(palmTurn);
        target.sub(palmOffset.applyQuaternion(palmTurn).multiplyScalar(.84));
        // The support hand can slide up the grip during the far-side catch. Keep the wrist target on the
        // shaft's line even when the nominal grip is outside this arm's reach.
        if (sign * view.side > 0) {
          upperArm.getWorldPosition(a);
          lowerArm.getWorldPosition(b);
          const armReach = a.distanceTo(b) + b.distanceTo(handOrigin) - .025;
          const along = delta.copy(target).sub(a).dot(shaftAxis);
          const crossSq = Math.max(0, delta.lengthSq() - along * along);
          const reachable = Math.sqrt(Math.max(0, armReach * armReach - crossSq));
          target.addScaledVector(shaftAxis, -clamp(along - reachable, 0, .22));
        }
        chain(upperArm, lowerArm, hand, target, hint, contact, handGoal);
        for (const [name, quat] of grip) if (name.endsWith('_' + s)) bones.get(name)?.quaternion.slerp(quat, contact);
      }
    }
    return { restore, apply };
  }

  const api = { controller, poseLayer, ease, blend, angle, BOARD_SECONDS, EXIT_SECONDS, HANDLE_SECONDS };
  root.SinIrkallaBoat = api;
  if (typeof module === 'object') module.exports = api;
})(globalThis);
