/* Sîn VFX — combat adapter for the real game (Guardian of the Covenant encounter, U1-03).
   Same interface as SinCombatVFX (guardian-encounter.js calls impact / weapon / shockwave / beam / update …),
   backed by the Sîn Advanced VFX Engine in embedded mode: effects live in a group of the game scene, the
   game keeps its own renderer.render(scene, camera); no extra passes, no extra lights.

   Until the engine has loaded and compiled (async, a fraction of a second after mount), every call goes to
   the original SinCombatVFX, which also stays for geometry queries (lowest / surface) and the gate beam.
   Presentation only: contacts, damage and timing stay in the encounter. */
(function (root) {
  'use strict';
  const V = (T, a) => (a && a.isVector3 ? a.clone() : new T.Vector3());

  function create(T, space, tier = () => 'high', opts = {}) {
    const legacy = root.SinCombatVFX.create(T, space, tier);
    let vfx = null, ready = false, failed = null, enabled = true, starting = false, camera = opts.camera || null;
    const binds = [], scheduled = [], tmp = new T.Vector3(), tmpN = new T.Vector3(), tmpV = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const trails = { axe: null, axeHeavy: false, blade: null, crown: null };
    let clock = 0, guardian = null, aura = null, charge = null, prep = [];
    // round 2: Sîn's frost set and its rage twin (*_RAGE ids); the rage aura burns on Sîn's own bones
    let rageOn = false, rageAura = null, sinBody = null;
    const RAGE_ROW = 1 - (7 + 0.5) / 16, FROST_ROW = 1 - (6 + 0.5) / 16;
    const metrics = { engineImpacts: 0, engineTrails: 0, critical: 0, perfectDodge: 0, charged: 0 };

    function sceneOf(o) { while (o && o.parent) o = o.parent; return o && o.isScene ? o : null; }
    function start() {
      if (starting || !root.SinVFX || !opts.renderer) return;
      const scene = sceneOf(space);
      if (!scene) return;                                   // not attached yet: retry on the next frame
      starting = true;
      const q = String(tier() || 'high');
      root.SinVFX.create({ THREE: T, renderer: opts.renderer, scene, camera: camera || new T.PerspectiveCamera(),
        embedded: true, quality: q === 'low' ? 'low' : q === 'medium' ? 'medium' : 'high', forceTier: true, lights: 0, base: opts.base || '' })
        .then(async engine => {
          vfx = engine;
          vfx.settings.shake = 0;                          // the encounter owns camera shake (impulse on the real blow)
          vfx.muted.add('type:glow');                       // the encounter owns the Guardian's emissive materials
          vfx.muted.add('type:light');
          for (const b of binds) bindEngine(b.weapon, b.names);
          if (guardian) bindGuardianRig();
          if (camera) vfx.setCamera(camera);
          try { await vfx.prewarm(); } catch (e) { console.warn('[SinVFXCombat] prewarm', e); }
          ready = true;
          legacy.clear();
        })
        .catch(e => { failed = String(e && e.message || e); console.warn('[SinVFXCombat] engine unavailable, original effects kept:', e); });
    }
    function bindEngine(weapon, names) {
      if (!vfx || !weapon || !root.SinVFXWeapons) return;
      if (names.includes('axe') && !vfx.weapons.has('axe')) { if (!vfx.rigs.has('sin')) vfx.registerRig('sin', { sockets: {}, rails: {}, bones: [] }); root.SinVFXWeapons.axe(vfx, weapon, 'sin'); }
      if ((names.includes('blade') || names.includes('crown')) && !vfx.weapons.has('staff')) { ensureGuardianRig(); root.SinVFXWeapons.staff(vfx, weapon, 'guardian'); }
    }
    function ensureGuardianRig() { if (!vfx.rigs.has('guardian')) vfx.registerRig('guardian', { sockets: {}, rails: {}, bones: [], materials: {} }); return vfx.rigs.get('guardian'); }
    function bindGuardianRig() {
      const rig = ensureGuardianRig(), n = guardian.nodes;
      for (const k of ['chest_seal', 'claw_r', 'claw_l', 'staff_crown', 'staff_blade', 'staff_tip', 'head_hit', 'body_hit', 'ground_impact']) if (n.get(k)) rig.sockets[k] = n.get(k);
      rig.sockets.root = guardian.actor;
      rig.bones = ['Spine_02', 'Chest', 'Head', 'UpperArm_R', 'UpperArm_L', 'Forearm_R', 'Forearm_L', 'Hand_R', 'Hand_L', 'Thigh_R', 'Thigh_L',
        'Shin_R', 'Shin_L', 'Pauldron_R', 'Pauldron_L', 'Coat_Back_02', 'Tabard_02'].map(k => n.get(k)).filter(Boolean);
    }
    const world = p => space.localToWorld(tmp.copy(p));
    const worldDir = (d, out) => d ? out.copy(d).transformDirection(space.matrixWorld) : null;
    function floorY(local) { return local == null ? undefined : space.localToWorld(tmpV.set(0, local, 0)).y; }
    function scaleOfSpace() { const s = new T.Vector3(); space.getWorldScale(s); return Math.abs(s.y) || 1; }
    function play(id, o) {
      if (!ready || !enabled) return null;
      if (rageOn && /^SIN_/.test(id) && vfx.effects.has(id + '_RAGE')) id += '_RAGE';
      const h = vfx.play(id, Object.assign({ seed: (Math.random() * 1e9) | 0 }, o)); if (h) metrics.engineImpacts++; return h;
    }
    function sinRig() {
      if (!vfx.rigs.has('sin')) vfx.registerRig('sin', { sockets: {}, rails: {}, bones: [] });
      const rig = vfx.rigs.get('sin');
      if (sinBody && !rig.bones.length) {
        rig.sockets.root = sinBody.root;
        rig.bones = ['pelvis', 'spine_02', 'spine_03', 'neck_01', 'head', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r']
          .map(n => sinBody.model.getObjectByName(n)).filter(Boolean);
      }
      return rig;
    }
    // Sîn's moves: the whirlwind ring (#94) and the leaping cleave's take-off; the landing plays SIN_AXE_FINISHER from the real floor contact
    function heroMove(kind, phaseName, worldPos) {
      if (!ready || !enabled || !worldPos) return;
      const p = worldPos.clone();
      if (kind === 'spin' && phaseName === 'impact') { play('SIN_SPIN_WHIRL', { position: p, normal: up, groundY: p.y }); metrics.spin = (metrics.spin || 0) + 1; }
      if (kind === 'leap' && phaseName === 'start') play('SIN_LEAP_TAKEOFF', { position: p, normal: up, groundY: p.y });
    }
    // Spartan-rage skin: an ember emissive on Sîn's own materials (not the axe), pulsed in update(); restored exactly on exit
    let rageSkin = null;
    function skin(on) {
      if (on && !rageSkin && sinBody && sinBody.model) {
        rageSkin = [];
        sinBody.model.traverse(o => { if (!o.isMesh || !o.material) return; for (let q = o; q && q !== sinBody.model; q = q.parent) if (/axe|weapon|blade/i.test(q.name || '')) return; for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m.emissive && !rageSkin.some(r => r.m === m)) { rageSkin.push({ m, c: m.emissive.clone(), i: m.emissiveIntensity, map: m.emissiveMap }); if (m.map && !m.emissiveMap) { m.emissiveMap = m.map; m.needsUpdate = true; } } });
      } else if (!on && rageSkin) { for (const r of rageSkin) { r.m.emissive.copy(r.c); r.m.emissiveIntensity = r.i; if (r.m.emissiveMap !== r.map) { r.m.emissiveMap = r.map; r.m.needsUpdate = true; } } rageSkin = null; }
    }
    function rage(on, body) {
      if (body) sinBody = body;
      skin(!!on);
      if (!ready) { rageOn = !!on; return; }
      const w = vfx.weapons.get('axe');
      if (on && !rageOn) {
        rageOn = true; metrics.rage = (metrics.rage || 0) + 1;
        const rig = sinRig(), p = sinBody ? sinBody.root.getWorldPosition(new T.Vector3()) : null;
        if (p) play('SIN_RAGE_ACTIVATE', { position: p, normal: up, groundY: p.y });
        if (rageAura) rageAura.stop();
        rageAura = rig.bones.length ? vfx.play('SIN_RAGE_AURA', { rig: 'sin', socket: 'root', loop: true, seed: 7 }) : null;
        if (w) w.uni.uRampRow.value = RAGE_ROW;
      } else if (!on && rageOn) {
        rageOn = false;
        if (rageAura) { rageAura.stop(); rageAura = null; }
        if (w) w.uni.uRampRow.value = FROST_ROW;
      }
    }

    // ---- surface impacts (real contact points from the encounter)
    function impact(point, o = {}) {
      if (!ready) return legacy.impact(point, o);
      if (!enabled) return;
      const pos = V(T, world(point)), vel = o.velocity ? V(T, worldDir(o.velocity, tmpV)).multiplyScalar(o.velocity.length()) : null;
      const nrm = worldDir(o.normal || up, tmpN) || up;
      const s = o.strength || 1, gy = o.floor != null ? floorY(o.floor) : pos.y;
      const base = { position: pos, normal: nrm.clone(), velocity: vel, strength: s, groundY: gy, rig: o.moon ? 'sin' : 'guardian', weapon: o.moon ? 'axe' : 'staff', part: o.part };
      const air = Object.assign({}, base, { surface: 'armor' });
      if (o.kind === 'critical') { play('SIN_AXE_LUNAR_BURST', Object.assign({}, base, { scale: 0.7, normal: up })); metrics.critical++; }
      if (o.moon) {                                         // Sîn's axe
        if (o.surface === 'stone') return play(o.clip === 'Finisher_Jump' || s > 1.3 ? 'SIN_AXE_FINISHER' : 'SIN_AXE_GROUND_IMPACT', Object.assign({}, base, { surface: 'stone', normal: up, position: pos.setY(gy) }));
        if (o.surface === 'metal') return play('IMPACT_WEAPON_CLASH', air);                          // blocked by the staff
        if (o.surface === 'spirit') return play('IMPACT_SPIRIT_HIT', air);                            // the chest seal
        return play('SIN_AXE_METAL_IMPACT', Object.assign({}, air, { strength: o.surface === 'flesh' ? s * 0.7 : s }));
      }
      // the Guardian's blows / waves
      if (o.surface === 'parry') return play('SIN_AXE_PARRY', Object.assign({}, air, { rig: 'sin', weapon: 'axe' }));
      if (o.surface === 'metal') return play('IMPACT_WEAPON_CLASH', air);
      if (o.surface === 'stone') return null;              // ground strikes are played by attack() from the staff's real contact
      if (o.surface === 'spirit') {
        // seal release / phase pulses at the chest; the expanding ring itself is the damage front drawn by shockwave()
        if (s >= 1.3) return play('GUARDIAN_SPIRITUAL_BURST', Object.assign({}, base, { normal: up, position: pos, scale: s >= 1.6 ? 0.6 : 0.5, skip: ['ring'], offsetUp: 0 }));
        return play('IMPACT_SPIRIT_HIT', air);
      }
      return play(o.part === 'crown' || o.surface === 'armor' ? 'GUARDIAN_STAFF_CROWN_IMPACT' : 'GUARDIAN_STAFF_BLADE_IMPACT', air);
    }
    // ---- multi-phase strikes: the preparation starts with the move, the impact plays at the staff's real floor contact
    function attack(move, phaseNumber) {
      cancelMove();
      if (!ready || !enabled || !move) return;
      for (const hit of move.hits || []) {
        const map = { Special_Ground_Slam: 'GUARDIAN_STAFF_GROUND_SLAM', Special_Leap_Slam: 'GUARDIAN_STAFF_LEAP_SLAM' };
        const id = hit.socket === 'ground_impact' ? map[move.name] || 'GUARDIAN_STAFF_GROUND_SLAM' : hit.socket === 'chest_seal' ? 'GUARDIAN_CHEST_SEAL_CHARGE' : null;
        if (!id) continue;
        const def = vfx.effects.get(id), lead = def.impactAt || (id === 'GUARDIAN_CHEST_SEAL_CHARGE' ? 2.45 : 0);
        const at = Math.max(0, hit.from - lead);
        if (id === 'GUARDIAN_CHEST_SEAL_CHARGE') scheduled.push({ at: clock + 0.02, run: () => prep.push(play(id, { rig: 'guardian', socket: 'chest_seal', duration: Math.max(0.5, hit.from / 2.45), timeLocked: false, until: 2.45 })) });
        else scheduled.push({ at: clock + at, run: () => prep.push(play(id, { rig: 'guardian', weapon: 'staff', part: 'blade', position: guardian ? guardian.actor.getWorldPosition(new T.Vector3()) : new T.Vector3(), until: def.impactAt, timeLocked: true })) });
        if (move.name === 'Special_Leap_Slam' && move.advance) scheduled.push({ at: clock + move.advance[0], run: () => { const p = guardian && guardian.actor.getWorldPosition(new T.Vector3()); if (p) play('GUARDIAN_LEAP_TAKEOFF', { position: p, normal: up, groundY: p.y }); } });
      }
      void phaseNumber;
    }
    function groundStrike(localPoint, o = {}) {           // the staff reached the floor (wave start): impact part of the strike
      if (!ready) return legacy.impact(localPoint, Object.assign({ surface: 'stone', fracture: true }, o));
      const p = V(T, world(localPoint)), gy = o.floor != null ? floorY(o.floor) : p.y;
      p.y = gy;
      const id = o.leap ? 'GUARDIAN_STAFF_LEAP_SLAM' : 'GUARDIAN_STAFF_GROUND_SLAM', def = vfx.effects.get(id);
      // the expanding ring and wall are drawn by shockwave() from the damage front itself, so they are skipped here
      play(id, { position: p, normal: up, groundY: gy, rig: 'guardian', weapon: 'staff', part: 'blade', from: def.impactAt, strength: o.strength || 1, skip: ['ring', 'ring-2', 'wall'],
        waveRadius: o.waveRadius ? o.waveRadius * scaleOfSpace() : undefined, direction: guardian ? new T.Vector3(0, 0, 1).applyQuaternion(guardian.actor.getWorldQuaternion(new T.Quaternion())) : undefined });
    }
    function cancelMove() { scheduled.length = 0; prep.forEach(h => h && h.stop()); prep = []; }
    function phase(duration) {
      if (!ready || !enabled) return;
      cancelMove();
      prep.push(play('GUARDIAN_CHEST_SEAL_CHARGE', { rig: 'guardian', socket: 'chest_seal', duration: Math.max(0.6, (duration || 2.8) / 2.8) }));
      scheduled.push({ at: clock + (duration || 2.8) * 0.7, run: () => { if (aura) aura.stop(); aura = play('GUARDIAN_ENRAGED_AURA', { rig: 'guardian', weapon: 'staff', loop: true, position: guardian ? guardian.actor.getWorldPosition(new T.Vector3()) : undefined }); } });
    }
    // ---- weapon energy (levels come from the encounter's attack windows)
    function weapon(name, level, dt) {
      if (!ready) return legacy.weapon(name, level, dt);
      legacy.weapon(name, 0, dt);
      const w = vfx.weapons.get(name === 'axe' ? 'axe' : 'staff');
      if (!w || !enabled) return;
      const lv = Math.max(0, level || 0);
      if (name === 'axe') w.base.x = Math.max(lv * 0.7, charge ? charge.level * 1.1 : 0, rageOn ? 0.38 : 0);   // in rage the axe burns
      else if (name === 'blade') w.base.y = lv * 0.8;
      else if (name === 'crown') { w.base.x = lv * 0.65; w.base.w = Math.max(lv * 0.8, aura ? 0.35 : 0); }
      w.sigilBase = Math.max(w.base.x, w.base.y) > 0.05 || aura ? (aura ? 1.1 : 0.7) : 0;
      // trails run while the weapon is in its strike window; the ribbon itself only shows above the weapon's minSpeed
      const key = name, on = lv > 0.13;
      if (name === 'axe') {
        const heavy = lv > 1;
        if (on && (!trails.axe || trails.axeHeavy !== heavy)) { if (trails.axe) trails.axe.stop(); trails.axe = play(heavy ? 'SIN_AXE_HEAVY_TRAIL' : 'SIN_AXE_COMBO_TRAIL', { rig: 'sin', weapon: 'axe', loop: true }); trails.axeHeavy = heavy; metrics.engineTrails++; }
        if (!on && trails.axe) { trails.axe.stop(); trails.axe = null; }
      } else {
        if (on && !trails[key]) { trails[key] = play(lv > 1.05 ? 'GUARDIAN_STAFF_HEAVY_TRAIL' : 'GUARDIAN_STAFF_LIGHT_TRAIL', { rig: 'guardian', weapon: 'staff', part: key, loop: true }); metrics.engineTrails++; }
        if (!on && trails[key]) { trails[key].stop(); trails[key] = null; }
      }
    }
    function heroCharge(level, charging) {               // Sîn holding a charged heavy
      if (!ready || !enabled) return;
      if (charging && !charge) { charge = { level, h: play('SIN_AXE_CHARGE', { rig: 'sin', weapon: 'axe', loop: true }) }; metrics.charged++; }
      if (charge) charge.level = level;
      if (!charging && charge) { charge.h && charge.h.stop(); charge = null; }
    }
    function perfectDodge(point) {
      if (!ready || !enabled) return;
      metrics.perfectDodge++;
      play('SIN_AXE_LUNAR_BURST', { position: point.clone(), normal: up, scale: 0.4, strength: 0.6 });
    }
    function shockwave(position, radius, maximum, variant) {
      if (!ready) return legacy.shockwave(position, radius, maximum, variant);
      legacy.shockwave(null);
      if (!enabled || !position) { vfx.driveWave('wave', null); return; }
      const k = scaleOfSpace();
      vfx.driveWave('wave', V(T, world(position)), radius * k, maximum * k, variant === 'ground' ? 'gold' : 'spirit');
    }
    function update(dt, frameDt = dt) {
      if (!ready) { start(); return legacy.update(dt, frameDt); }
      legacy.update(dt, frameDt);                          // beam and any effect still in flight from before the switch
      clock += dt;
      for (let i = scheduled.length - 1; i >= 0; i--) if (clock >= scheduled[i].at) { const s = scheduled[i]; scheduled.splice(i, 1); s.run(); }
      if (aura && guardian) { /* the aura follows the Guardian's bones */ }
      if (rageOn && !rageAura && sinBody && enabled) { const rig = sinRig(); if (rig.bones.length) rageAura = vfx.play('SIN_RAGE_AURA', { rig: 'sin', socket: 'root', loop: true, seed: 7 }); }
      if (rageSkin) { const k = 0.5 + 0.18 * Math.sin(clock * 7.5) + 0.06 * Math.sin(clock * 17.3); for (const r of rageSkin) { if (r.m.emissiveMap) r.m.emissive.setRGB(1.0, 0.32, 0.1); else r.m.emissive.setRGB(0.22, 0.05, 0.015); r.m.emissiveIntensity = k; } }
      vfx.update(dt);
    }
    function clear() {
      legacy.clear();
      cancelMove();
      if (!vfx) return;
      for (const k of ['axe', 'blade', 'crown']) if (trails[k]) { trails[k].stop(); trails[k] = null; }
      if (aura) { aura.stop(); aura = null; }
      if (rageAura) { rageAura.stop(); rageAura = null; }               // rage itself stays: update() re-lights the aura
      if (charge) { charge.h && charge.h.stop(); charge = null; }
      vfx.clearAll();
      vfx.driveWave('wave', null);
      vfx.weapons.forEach(w => { w.base.set(0, 0, 0, 0); w.sigilBase = 0; });
    }
    return {
      prepare: legacy.prepare,
      bindWeapon(weapon, names) { legacy.bindWeapon(weapon, names); binds.push({ weapon, names }); if (vfx) bindEngine(weapon, names); },
      guardian(actor, nodes) { guardian = { actor, nodes }; if (vfx) bindGuardianRig(); },
      camera(c) { camera = c; if (vfx) vfx.setCamera(c); },
      weapon, impact, groundStrike, attack, cancelMove, phase, heroCharge, perfectDodge, update, shockwave, heroMove, rage, raging: () => rageOn,
      frame: legacy.frame, beam: legacy.beam, clear,
      preview(name) { legacy.preview(name); if (ready) { const w = vfx.weapons.get(name === 'axe' ? 'axe' : 'staff'); if (w) { w.base.set(0, 0, 0, 0); if (name === 'axe') w.base.x = 0.8; if (name === 'blade') w.base.y = 0.8; if (name === 'crown') { w.base.x = 0.7; w.base.w = 0.8; } } } },
      enable(on) { enabled = !!on; legacy.enable(on); if (!enabled) clear(); },
      setTier(value) { legacy.setTier(value); if (vfx) vfx.settings.density = value === 'low' ? 0.45 : value === 'medium' ? 0.7 : 1; },
      lowest: legacy.lowest, surface: legacy.surface,
      stats() { return Object.assign(legacy.stats(), { engine: ready ? 'sin-vfx' : failed ? 'failed: ' + failed : 'loading', engineStats: ready ? vfx.stats() : null, ...metrics, scheduled: scheduled.length, prep: prep.filter(h => h && h.alive).length, clock: +clock.toFixed(3) }); },
      engine: () => vfx,
      ready: () => ready,
      dispose() { skin(false); clear(); legacy.dispose(); if (vfx) vfx.dispose(); }
    };
  }
  root.SinVFXCombat = { create };
})(globalThis);
