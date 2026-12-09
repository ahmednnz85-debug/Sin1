/* The rowing boat runtime: Sîn's boat on any kingdom's water (Irkalla's Hubur, the Abzu lake).
   The rowing controller, the pose layer and the transfers stay in irkalla-boat.js; this is the live boat of a
   stage: the hull and oar built from assets/irkalla/boat.glb, the board / exit transfers between a mooring deck
   and the bench, docking at the nearest berth, the buoyancy on the drawn water and the paddle rings.
   Each stage creates its own runtime (independent boat, mooring and pose state) and supplies its frame:
     env = { limits {length, beam, speed, reverse}, scale, oarScale, yaw0 (stage local → stage yaw),
             home: mooring id of the boat at rest, homeAlong(m)?: berth offset along that deck,
             moorings(): [{ id, b: OBB { cx, cz, hx, hz, yaw, c, s }, yaw }], clear(x, z, yaw): hull afloat and clear,
             berth(m, side, along): hull centre beside a deck, toStage(x, y, z), toLocal(x, z), origin(): stage origin,
             oy(): local y offset, parent(): the group that holds the boat, water(): the water surface (heightAt,
             addRing) or null, alive(): the stage is ready, testStick()?: test driver, motion?: animation url }
   Deck tops are .5 m above the water in every kingdom (the transfers are authored for it). Classic script. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  function toBox(b, x, z) { const dx = x - b.cx, dz = z - b.cz; return [dx * b.c - dz * b.s, dx * b.s + dz * b.c]; }
  const rot = (yaw, u, v) => [u * Math.cos(yaw) + v * Math.sin(yaw), -u * Math.sin(yaw) + v * Math.cos(yaw)];
  function inBox(b, x, z, pad = 0) { const [u, v] = toBox(b, x, z); return Math.abs(u) <= b.hx + pad && Math.abs(v) <= b.hz + pad; }

  // Hull from BoatHull's scaled geometry at the transfer lane: floor .55m;
  // the fitted gunwale is no higher than .94m and tapers into the sides.
  function bootHullSupport(x, z, beam, standZ, railSide, step) {
    if (Math.abs(z - standZ) > .92) return 0;
    const u = x * railSide / (beam * .5);
    const rail = step((u - .44) / .20) * (1 - step((u - .99) / .16));
    const floor = 1 - step((Math.abs(u) - .91) / .18);
    return .55 * floor + .39 * rail;
  }

  function deckTransferAnchor(m, boatX, boatZ, boatYaw, standZ) {
    // Follow the standing point against the walkable rail even with a reversed bow.
    const [u, v] = toBox(m.b, boatX + Math.sin(boatYaw) * standZ, boatZ + Math.cos(boatYaw) * standZ);
    const clear = Math.max(0, m.b.hz - 1.5), inset = Math.max(0, m.b.hx - .35);
    const [x, z] = rot(m.yaw, (u < 0 ? -1 : 1) * inset, clamp(v, -clear, clear));
    return [m.b.cx + x, m.b.cz + z];
  }

  function hullTransferPulse(age) {
    if (age <= 0 || age >= 1.65) return 0;
    const tail = Math.min(1, (1.65 - age) / .22);
    return 1.98 * Math.exp(-4.9 * age) * Math.sin(10.8 * age) * tail * tail;
  }
  function create(T, env) {
    const Boat = root.SinIrkallaBoat || (typeof module === 'object' && require('./irkalla-boat.js'));
    const BOAT = env.limits, BOAT_SCALE = env.scale, OAR_SCALE = env.oarScale, yaw0 = env.yaw0 || 0;
    const moorings = env.moorings, clearAt = env.clear, berthPosition = env.berth, home = () => env.home;
    const toStage = env.toStage, toLocal = env.toLocal, O = env.origin, oy = env.oy || (() => 0);
    const waterOf = () => env.water ? env.water() : null;
    const boat = { x: 0, z: 0, yaw: 0, speed: 0, sailing: false, node: null, oar: null, distance: 0, maxSpeed: 0, docked: env.home };
    let boatMaterial = null;
    const driveBoat = Boat.controller(boat, BOAT, (x, z, yaw) => clearAt(x, z, yaw));
    const oarRest = new T.Vector3(), oarRestRotation = new T.Quaternion();
    // Centre of the rear bench (its top is at .84 m after scaling BoatHull).
    const seat = new T.Vector3(0, 1.015, -1.22);
    const STAND_Z = seat.z + .52;
    const seatWorld = new T.Vector3(), standWorld = new T.Vector3(), cameraFocus = new T.Vector3();
    const from = new T.Vector3(), shore = new T.Vector3(), footTarget = new T.Vector3();
    const transitionDirection = new T.Vector3(), vesselForward = new T.Vector3(), viewDirection = new T.Vector3();
    const bootLocal = new T.Vector3(), bootSurface = new T.Vector3();
    const dryContact = new T.Vector3(), hullContact = new T.Vector3(), contactHeading = new T.Vector3();
    const pins = {
      l: { point: new T.Vector3(), heading: new T.Vector3(), weight: 0, sole: false },
      r: { point: new T.Vector3(), heading: new T.Vector3(), weight: 0, sole: false }
    };
    let fromYaw = 0, boardYaw = 0, routeTransition = null, railSide = 1, pose = null, motion = null, motionRequest = null, motionRetryAt = 0, pendingBoard = false;
    let transferMooring = null;
    let mooring = null, berth = null, dockRequest = false, dockOffer = false, dockCheck = 0, exitPreference = null;
    const DROPS = 22;
    let droplets, splashAge = 1, splashEnergy = 0, bladeIn = false, dragClock = 0;
    const splashTravel = new T.Vector3();
    const float = { pitch: 0, roll: 0, heave: 0, free: 0 };
    const reaction = { age: 9, kind: null, side: 1, heave: 0, roll: 0, pitch: 0, drift: 0, rings: 0, fired: false, state: null };
    const reactionSpray = new T.Vector3();
    const bladeAnchors = Array.from({ length: 4 }, () => new T.Vector3());
    const bladeTip = new T.Vector3(), bladeHeel = new T.Vector3(), bladeEdge = new T.Vector3();
    const bladeLocal = new T.Vector3(), waterPoint = new T.Vector3();
    let previousBladeZ = 0;
    const contact = { wet: false, load: 0 };
    let bladeTracked = false;

    function buildBoat(model) {
      const g = new T.Group();
      g.name = 'IRK_Boat';
      const hull = model.getObjectByName('BoatHull'), oar = model.getObjectByName('BoatOar');
      if (!hull?.isMesh || !oar?.isMesh) throw Error('Irkalla boat is missing the hull or the oar');
      boatMaterial = hull.material;
      const bounds = new T.Box3().setFromObject(hull), size = bounds.getSize(new T.Vector3()), centre = bounds.getCenter(new T.Vector3());
      hull.geometry.translate(-centre.x, .075, -centre.z);
      hull.scale.set(BOAT.length / size.x, 5.9 * BOAT_SCALE, BOAT.beam / size.z);
      hull.rotation.y = -Math.PI / 2;
      hull.position.y = .55;
      hull.castShadow = hull.receiveShadow = true;
      g.add(hull);
      const oarBounds = new T.Box3().setFromObject(oar), pivot = oarBounds.getCenter(new T.Vector3());
      oar.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
      const rest = new T.Group();
      rest.name = 'IRK_BoatOarRest';
      rest.position.set(.69 * BOAT_SCALE, 0, .47);
      rest.scale.set(.64, .64, OAR_SCALE);
      rest.rotation.y = -.12;
      oar.quaternion.setFromUnitVectors(new T.Vector3(.592, -.806, .0036).normalize(), new T.Vector3(0, 0, 1));
      oar.scale.setScalar(5.2);
      // Record the end, heel and edges from the rendered blade in handle coordinates.
      // The imported blade centreline is slightly offset from the shaft.
      const positions = oar.geometry.attributes.position, point = new T.Vector3();
      const [tip, heel, left, right] = bladeAnchors;
      tip.z = -Infinity; heel.z = Infinity; left.x = Infinity; right.x = -Infinity;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyQuaternion(oar.quaternion).multiplyScalar(oar.scale.x);
        if (point.z < Boat.BLADE_HEEL) continue;
        if (point.z > tip.z) tip.copy(point);
        if (point.z < heel.z) heel.copy(point);
        if (point.x < left.x) left.copy(point);
        if (point.x > right.x) right.copy(point);
      }
      rest.position.y = .84 - oarBounds.setFromObject(oar, true).min.y * rest.scale.y;
      oar.castShadow = oar.receiveShadow = true;
      rest.add(oar);
      g.add(rest);
      boat.oar = oar;
      boat.handle = rest;
      oarRest.copy(rest.position);
      oarRestRotation.copy(rest.quaternion);
      // The opaque floor is over half a metre above the mean waterline, well outside the
      // swell's range. The hull itself handles occlusion. A raised depth cap projects onto
      // the river past the gunwale as the camera moves and leaves a dark cutout.
      boat.node = g;
      env.parent().add(g);
      // paddle rings and froth are drawn by the water surface (irkalla-water.js); the droplets stay particles
      const splashGeo = new T.BufferGeometry();
      splashGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(DROPS * 3), 3));
      droplets = new T.Points(splashGeo, new T.PointsMaterial({ color: 0xd8e2dc, size: .075, transparent: true, depthWrite: false }));
      droplets.visible = droplets.frustumCulled = false;
      droplets.renderOrder = 3;
      env.parent().add(droplets);
      resetBoatAtStart();
    }
    function resetBoatAtStart() {
      Object.assign(reaction, { age: 9, kind: null, heave: 0, roll: 0, pitch: 0, drift: 0, rings: 0, fired: false, state: null });
      splashAge = 1;
      const m = moorings().find(q => q.id === home());
      Object.assign(boat, berthPosition(m, 1, env.homeAlong ? env.homeAlong(m) : m.b.hz - 4.5), { yaw: m.yaw });
      boat.node.position.set(boat.x, -.10, boat.z);
      boat.node.rotation.set(0, boat.yaw, 0);
      boat.handle.position.copy(oarRest);
      boat.handle.quaternion.copy(oarRestRotation);
      boat.docked = m.id;
    }


    // ---------------------------------------------------------------- boat control
    let boardHandle = null;
    function nearestDeck(x, z) {
      let best = null, bd = Infinity;
      for (const m of moorings()) {
        const [u, v] = toBox(m.b, x, z), du = Math.max(0, Math.abs(u) - m.b.hx), dv = Math.max(0, Math.abs(v) - m.b.hz);
        const d = Math.hypot(du, dv);
        if (d < bd) { bd = d; best = m; }
      }
      return { m: best, d: bd };
    }
    function preloadBoat() {
      if (motionRequest || performance.now() < motionRetryAt) return;
      const name = env.motion || 'assets/irkalla/boat-motion.glb';
      motionRequest = new T.GLTFLoader().loadAsync(root.__sinAsset ? root.__sinAsset(name) : name)
        .then(gltf => { if (env.alive()) motion = gltf; })
        .catch(err => { console.warn('[Hubur boat animation]', err); motionRequest = null; motionRetryAt = performance.now() + 5000; });
    }

    function deckPoint(m, boatX, boatZ, out) {
      const [ax, az] = deckTransferAnchor(m, boatX, boatZ, boat.yaw, STAND_Z);
      const [x, y, z] = toStage(ax, .5, az);
      return out.set(O().x + x, O().y + y, O().z + z);
    }

    function boardable(hero) {
      if (!boat.docked || driveBoat.active || !motion) return false;
      const m = moorings().find(q => q.id === boat.docked);
      const [x, z] = toLocal(hero.x - O().x, hero.z - O().z);
      if (!m || !inBox(m.b, x, z) || Math.abs(hero.y - (O().y + oy() + .5)) > .35) return false;
      return hero.distanceTo(deckPoint(m, boat.x, boat.z, footTarget)) < 1.25;
    }

    function board(ctx) {
      const { fighter, hero } = ctx;
      if (!fighter || !boardable(hero.position)) return false;
      if (fighter.weapon.state() !== 'Holstered') {
        if (fighter.weapon.state() === 'Equipped') fighter.weapon.unequip();
        pendingBoard = true;
        return false;
      }
      pendingBoard = false;
      pose ||= Boat.poseLayer(T, fighter, motion);
      pose.captureBoard();
      from.copy(hero.position);
      fromYaw = hero.rotation.y;
      boat.node.localToWorld(standWorld.set(0, .55, STAND_Z));
      const dock = moorings().find(m => m.id === boat.docked);
      deckPoint(dock, boat.x, boat.z, shore);
      transferMooring = dock;
      boardYaw = Math.atan2(standWorld.x - shore.x, standWorld.z - shore.z);
      routeTransition = pose.transition('board', Boat.transferDirection(fromYaw, boardYaw), env.adaptTransfers !== false);
      setRailSide();
      boat.docked = null;
      driveBoat.enter('board');
      return true;
    }

    function setRailSide() {
      const p = boat.node.worldToLocal(footTarget.copy(shore));
      railSide = p.x < 0 ? -1 : 1;
    }
    function directionalContacts(t, exit, targetYaw, hop) {
      // World-stationary while planted: do not drag an ankle around with torso yaw.
      const heading = contactHeading.set(Math.sin(targetYaw), 0, Math.cos(targetYaw));
      // Grounded ends of the passage are real rail/deck contacts, not animated
      // translations baked into a borrowed straight clip. Give each foot its
      // own short swing arc; the lead takes weight before the trailing foot.
      const dir = transitionDirection;
      for (const [s, pin] of Object.entries(pins)) {
        const lead = s === routeTransition.lead, side = s === 'l' ? 1 : -1;
        const { travel: f, lift } = Boat.hopFoot(t, hop, lead, exit);
        const wing = .13 * side, inboard = exit ? .14 : -.14;
        dryContact.copy(shore).addScaledVector(dir, inboard);
        dryContact.x += heading.z * wing; dryContact.z -= heading.x * wing;
        dryContact.y += .145;
        boat.node.localToWorld(hullContact.set(.14 * side + railSide * .07, .695, STAND_Z + .10));
        pin.point.copy(exit ? hullContact : dryContact).lerp(exit ? dryContact : hullContact, f);
        pin.point.y += lift;
        pin.heading.copy(heading);
        // Enough curve weight to guide the real lift without straightening the
        // knee at maximum reach. Let the mixer own the first/last grounded pose.
        pin.weight = .97 * Boat.ease((t - .10) / .18) * (1 - Boat.ease((t - .91) / .09));
        pin.sole = 1 - Boat.smoothStep((f - .02) / .12) + Boat.smoothStep((f - .85) / .12);
      }
    }
    function transferSurface(x, z, y) {
      let floor = -Infinity;
      if (transferMooring) {
        const [lx, lz] = toLocal(x - O().x, z - O().z);
        if (inBox(transferMooring.b, lx, lz)) floor = shore.y;
      }
      boat.node.worldToLocal(bootLocal.set(x, y, z));
      const localY = bootHullSupport(bootLocal.x, bootLocal.z, BOAT.beam, STAND_Z, railSide, Boat.smoothStep);
      if (localY > 0) {
        boat.node.localToWorld(bootSurface.set(bootLocal.x, localY, bootLocal.z));
        floor = Math.max(floor, bootSurface.y);
      }
      return floor;
    }
    function chooseExit(facing, away) {
      transferMooring = mooring;
      setRailSide();
      routeTransition = pose.transition('exit', Boat.transferDirection(exitPreference ?? facing, away), env.adaptTransfers !== false);
      return away - routeTransition.facingOffset;
    }

    function findBerth() {
      if (driveBoat.state !== 'idle' || Math.abs(boat.speed) > 2.1) return null;
      const { m, d } = nearestDeck(boat.x, boat.z);
      if (!m || d > 5.8) return null;
      const [u, v] = toBox(m.b, boat.x, boat.z);
      const bowClearance = BOAT.length / 2 + .6;
      const { x, z } = berthPosition(m, u >= 0 ? 1 : -1, clamp(v, -m.b.hz + bowClearance, m.b.hz - bowClearance));
      const yaw = m.yaw + (Math.abs(Boat.angle(m.yaw - boat.yaw)) > Math.PI / 2 ? Math.PI : 0);
      if (!clearAt(x, z, yaw) || Math.hypot(x - boat.x, z - boat.z) > 6.9) return null;
      return { x, z, yaw, m };
    }

    function dock(dt) {
      const dx = berth.x - boat.x, dz = berth.z - boat.z;
      const step = Math.min(Boat.blend(dt, 3.3), 2.1 * dt / (Math.hypot(dx, dz) || 1));
      const nx = boat.x + dx * step, nz = boat.z + dz * step;
      const nyaw = boat.yaw + clamp(Boat.angle(berth.yaw - boat.yaw) * Boat.blend(dt, 3), -.8 * dt, .8 * dt);
      if (clearAt(nx, nz, nyaw)) Object.assign(boat, { x: nx, z: nz, yaw: nyaw });
      else {
        // Resolve a tight approach a component at a time while keeping the tested hull afloat.
        if (clearAt(nx, nz, boat.yaw)) Object.assign(boat, { x: nx, z: nz });
        if (clearAt(boat.x, boat.z, nyaw)) boat.yaw = nyaw;
      }
      if (driveBoat.time > 1.1 && Math.hypot(berth.x - boat.x, berth.z - boat.z) < .02 &&
          Math.abs(Boat.angle(berth.yaw - boat.yaw)) < .01) {
        Object.assign(boat, { x: berth.x, z: berth.z, yaw: berth.yaw });
        mooring = berth.m;
        deckPoint(mooring, boat.x, boat.z, shore);
        routeTransition = null; // resolve exit relative to the finished berth, not the approach
        driveBoat.enter('stow');
      } else if (driveBoat.time > 6.5) driveBoat.enter('idle');
    }

    const waterY = (x, z) => { const w = waterOf(); return w ? w.heightAt(x, z) : 0; };
    function transferSpray(fx, fz, strength) {
      const water = waterOf();
      if (!water || !droplets) return;
      // The rail beside the quay displaces water out the free side, not onto stone.
      const side = -reaction.side;
      reactionSpray.set(BOAT.beam * .56 * side, 0, STAND_Z).applyMatrix4(boat.node.matrix);
      const { x, z } = reactionSpray;
      if (moorings().some(m => inBox(m.b, x, z, .13))) return;
      water.addRing(x, z, .88 * strength);
      reaction.rings++;
      const x2 = x + fx * .48, z2 = z + fz * .48;
      if (!moorings().some(m => inBox(m.b, x2, z2, .13))) {
        water.addRing(x2, z2, .38 * strength);
        reaction.rings++;
      }
      splashAge = 0;
      splashEnergy = .73 * strength;
      splashTravel.set(fz * side * 1.25, 0, -fx * side * 1.25);
      droplets.position.set(x, waterY(x, z) + .018, z);
    }
    function ripplesAt(dt, rowing, reverse) {
      contact.load = 0;
      contact.wet = false;
      if (rowing) {
        const handle = boat.handle;
        bladeLocal.copy(bladeAnchors[0]).applyMatrix4(handle.matrix);
        bladeTip.copy(bladeLocal).applyMatrix4(boat.node.matrix);
        bladeHeel.copy(bladeAnchors[1]).applyMatrix4(handle.matrix).applyMatrix4(boat.node.matrix);
        let tipDepth = waterY(bladeTip.x, bladeTip.z) - bladeTip.y;
        const heelDepth = waterY(bladeHeel.x, bladeHeel.z) - bladeHeel.y;
        for (let i = 2; i < bladeAnchors.length; i++) {
          bladeEdge.copy(bladeAnchors[i]).applyMatrix4(handle.matrix).applyMatrix4(boat.node.matrix);
          const edgeDepth = waterY(bladeEdge.x, bladeEdge.z) - bladeEdge.y;
          if (edgeDepth > tipDepth) { tipDepth = edgeDepth; bladeTip.copy(bladeEdge); }
        }
        const depth = Math.max(tipDepth, heelDepth);
        const wet = depth > (bladeIn ? -.012 : .006) && Math.abs(bladeLocal.x) > BOAT.beam / 2;
        const sweep = bladeTracked ? (previousBladeZ - bladeLocal.z) / dt : 0;
        previousBladeZ = bladeLocal.z;
        bladeTracked = true;
        contact.wet = wet;
        const load = clamp(depth / .11, 0, 1) * clamp(sweep * reverse / .65, 0, 1);
        if (wet || bladeIn) {
          waterPoint.copy(bladeTip).lerp(bladeHeel, clamp(tipDepth / (tipDepth - heelDepth || 1), 0, 1));
          if (wet !== bladeIn) {
            const energy = clamp(.45 + Math.abs(sweep) * .36, .45, 1);
            waterOf()?.addRing(waterPoint.x, waterPoint.z, wet ? 1.1 + energy * .35 : .65 + energy * .22);
            dragClock = 0;
            splashAge = 0;
            splashEnergy = energy * (wet ? 1 : .58);
            splashTravel.set(-Math.sin(boat.yaw) * sweep, 0, -Math.cos(boat.yaw) * sweep).clampLength(0, 2.8);
            droplets.position.set(waterPoint.x, waterY(waterPoint.x, waterPoint.z) + .018, waterPoint.z);
          } else if ((dragClock += dt) > .145 && load > .12) {
            dragClock = 0;
            waterOf()?.addRing(waterPoint.x, waterPoint.z, .36 + .62 * load);
          }
        }
        bladeIn = wet;
        if (wet) contact.load = load;
      } else bladeIn = bladeTracked = false;
      splashAge += dt;
      droplets.visible = splashAge < .36;
      if (droplets.visible) {
        const at = droplets.geometry.attributes.position, k = splashAge;
        for (let i = 0; i < at.count; i++) {
          const a = i * 2.39996, r = (.5 + .45 * ((i * 7) % 5) / 4) * k * splashEnergy;
          const y = Math.max(0, k * (1.2 + .14 * (i % 6)) * splashEnergy - 4.9 * k * k);
          at.setXYZ(i, Math.cos(a) * r * 1.5 + splashTravel.x * k * .48, y, Math.sin(a) * r + splashTravel.z * k * .48);
        }
        at.needsUpdate = true;
        droplets.material.opacity = .85 * splashEnergy * (1 - k / .36);
      }
    }

    function tickBoat(dt, ctx) {
      const { hero } = ctx;
      if (!driveBoat.active && pendingBoard) board(ctx);
      if (!driveBoat.active && pendingBoard && !boardable(hero.position)) pendingBoard = false;
      const stick = env.testStick?.() ? env.testStick()(boat) : ctx.boatStick;
      const manual = Math.hypot(stick?.st || 0, stick?.fw || 0) > .29;
      if (driveBoat.state === 'dock' && manual) driveBoat.enter('idle');
      if (driveBoat.steering && dockRequest && !manual) {
        berth = findBerth();
        if (berth) {
          // Orbit before requesting the berth chooses Sîn's exit stance. It does
          // not affect the hull, crossing direction, or the safe deck anchor.
          ctx.camera?.getWorldDirection?.(viewDirection);
          exitPreference = ctx.camera && Math.hypot(viewDirection.x, viewDirection.z) > .32
            ? Math.atan2(viewDirection.x, viewDirection.z) : null;
          driveBoat.enter('dock');
        }
      }
      dockRequest = false;
      driveBoat.tick(dt, stick);
      driveBoat.propel(dt, contact);
      if (driveBoat.state === 'dock') dock(dt);
      dockCheck -= dt;
      if (!driveBoat.steering) { dockOffer = false; dockCheck = 0; }
      else if (dockCheck <= 0) { dockOffer = !!findBerth(); dockCheck = .16; }
      const view = driveBoat.view(), state = driveBoat.state, time = driveBoat.time;
      const wave = performance.now() * .001;
      // buoyancy: the hull rides the drawn surface (the water's own swell, same clock): heave from the mean
      // of four hull points, pitch from bow and stern, roll from the two sides; a light breathing on top
      const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw), hl = BOAT.length * .4, hb = BOAT.beam * .45;
      const yBow = waterY(boat.x + fx * hl, boat.z + fz * hl), yStern = waterY(boat.x - fx * hl, boat.z - fz * hl);
      const yRight = waterY(boat.x + fz * hb, boat.z - fx * hb), yLeft = waterY(boat.x - fz * hb, boat.z + fx * hb);
      const k = Boat.blend(dt, 8);
      const underway = state === 'idle' || state === 'row';
      float.free += ((underway ? 1 : .16) - float.free) * k;
      float.heave += ((yBow + yStern + yRight + yLeft) / 4 - float.heave) * k;
      const strokeLoad = state === 'row' ? contact.load : 0;
      float.pitch += (-Math.atan2(yBow - yStern, 2 * hl) - .014 * strokeLoad * view.reverse - float.pitch) * k;
      float.roll += (Math.atan2(yRight - yLeft, 2 * hb) - .024 * strokeLoad * view.side - float.roll) * k;
      if (reaction.state !== state) { reaction.state = state; reaction.fired = false; }
      const boarding = state === 'board', leaving = state === 'exit';
      const contactHop = boarding || leaving ? Boat.transfer(time / (boarding ? Boat.BOARD_SECONDS : Boat.EXIT_SECONDS), boarding) : null;
      // The lead's actual heel catch triggers the hull; the exit push occurs while the trailing toe is still supporting.
      const at = contactHop ? (boarding ? Boat.hopFoot(0, contactHop, true, false).end * Boat.BOARD_SECONDS
        : contactHop.push * Boat.EXIT_SECONDS) : Infinity;
      const impact = !reaction.fired && time >= at;
      if (impact) {
        reaction.fired = true; reaction.side = railSide;
        reaction.age = time - at; reaction.kind = boarding ? 'board-catch' : 'exit-push';
      } else reaction.age = Math.min(9, reaction.age + dt);
      const power = reaction.kind === 'board-catch' ? 1 : .79;
      const pulse = hullTransferPulse(reaction.age) * power;
      const pre = leaving ? (contactHop.preload ?? 0) : 0;
      reaction.heave = -.155 * pulse - .025 * pre;
      reaction.roll = -.146 * reaction.side * pulse - .025 * railSide * pre;
      reaction.pitch = -.052 * pulse;
      // Leave the simulation berth and wake coordinates alone; move the drawn hull
      // and its real attachments only outward, and only if its footprint fits.
      let drift = -.185 * reaction.side * Math.max(0, pulse) ** 2;
      const dx = fz * drift, dz = -fx * drift;
      if (Math.abs(drift) > 1e-5 && !clearAt(boat.x + dx, boat.z + dz, boat.yaw)) drift = 0;
      reaction.drift = drift;
      boat.node.position.set(boat.x + fz * drift,
        -.10 + (float.heave + Math.sin(wave * 1.6) * .012) * float.free + reaction.heave,
        boat.z - fx * drift);
      boat.node.rotation.set((float.pitch + Math.sin(wave * 1.3) * .008) * float.free + reaction.pitch, boat.yaw,
        (float.roll + Math.sin(wave * 1.75) * .016) * float.free - view.turn * .048 + reaction.roll, 'YXZ');
      boat.node.updateWorldMatrix(true, false);
      if (impact) transferSpray(fx, fz, power);
      if (!driveBoat.active) { ripplesAt(dt, false); return; }

      const handleTime = state === 'pickup' ? time : state === 'stow' ? Boat.HANDLE_SECONDS - time
        : state === 'idle' || state === 'row' || state === 'dock' ? Boat.HANDLE_SECONDS : 0;
      const carry = Boat.ease((handleTime - .1) / (Boat.HANDLE_SECONDS - .1));
      const hold = Boat.ease(handleTime / .20);
      const seated = state === 'sit' ? Boat.ease(time / Boat.SIT_SECONDS)
        : state === 'stand' ? 1 - Boat.ease(time / Boat.STAND_SECONDS)
        : state === 'board' || state === 'exit' ? 0 : 1;
      boat.node.localToWorld(seatWorld.set(0, .55, seat.z));
      boat.node.localToWorld(standWorld.set(0, .55, STAND_Z));
      const facing = boat.yaw + yaw0;
      let bodyYaw = facing;
      cameraFocus.copy(seatWorld);
      pins.l.weight = pins.r.weight = 0; pins.l.sole = pins.r.sole = false;
      if (state === 'board') {
        const t = time / Boat.BOARD_SECONDS;
        const hop = Boat.transfer(t, true);
        const { cross, lift } = hop;
        hero.position.copy(from).lerp(shore, Boat.smoothStep(t / .25)).lerp(standWorld, cross);
        hero.position.y += lift;
        const targetYaw = boardYaw - routeTransition.facingOffset;
        bodyYaw = fromYaw + Boat.angle(targetYaw - fromYaw) * Boat.smoothStep(t / .32);
        bodyYaw += Boat.angle(facing - targetYaw) * Boat.smoothStep((t - .69) / .31);
        transitionDirection.set(Math.sin(boardYaw), 0, Math.cos(boardYaw));
        directionalContacts(t, false, targetYaw, hop);
        cameraFocus.lerp(hero.position, 1 - Boat.smoothStep(t));
      } else if (state === 'exit') {
        const t = clamp(time / Boat.EXIT_SECONDS, 0, 1);
        const hop = Boat.transfer(t, false);
        const { cross, lift } = hop;
        hero.position.copy(standWorld).lerp(shore, cross);
        hero.position.y += lift;
        const away = Math.atan2(shore.x - standWorld.x, shore.z - standWorld.z);
        const targetYaw = routeTransition ? away - routeTransition.facingOffset : chooseExit(facing, away);
        bodyYaw = targetYaw + Boat.angle(away - targetYaw) * Boat.smoothStep((t - .77) / .23);
        transitionDirection.set(Math.sin(away), 0, Math.cos(away));
        directionalContacts(t, true, targetYaw, hop);
        cameraFocus.lerp(hero.position, Boat.smoothStep(t));
        if (t >= 1) {
          boat.docked = mooring.id;
          ripplesAt(dt, false);
          ctx.setBoatFacing?.(bodyYaw, facing);
          routeTransition = null; exitPreference = null; transferMooring = null;
          driveBoat.reset();
          return;
        }
      } else {
        hero.position.copy(standWorld).lerp(seatWorld, seated);
        if (state === 'stand') {
          const away = Math.atan2(shore.x - standWorld.x, shore.z - standWorld.z);
          const targetYaw = routeTransition ? away - routeTransition.facingOffset : chooseExit(facing, away);
          bodyYaw = facing + Boat.angle(targetYaw - facing) * Boat.smoothStep((time / Boat.STAND_SECONDS - .26) / .74);
        }
        if (state === 'sit' || state === 'stand') {
          boat.node.getWorldDirection(vesselForward);
          for (const [side, sign] of [['l', 1], ['r', -1]]) {
            const pin = pins[side];
            boat.node.localToWorld(pin.point.set(.22 * sign, .68, seat.z + .44));
            pin.heading.copy(vesselForward);
            pin.weight = 1 - seated;
          }
        }
      }

      (ctx.setBoatFacing || ctx.setFacing)(bodyYaw, facing);
      hero.rotation.set(0, bodyYaw, 0);
      hero.updateWorldMatrix(true, true);
      pose?.apply({ state, time, vessel: boat.node, oar: boat.handle, rest: oarRest, restRotation: oarRestRotation,
        view, seated, pins, carry, hold, seat, transition: routeTransition, transferSurface: state === 'board' || state === 'exit' ? transferSurface : null, bladeSurface: waterY(boat.x + fx * seat.z, boat.z + fz * seat.z) - boat.node.position.y });
      ripplesAt(dt, state === 'row', view.reverse);
    }
    function interact(fighter) {
      if (boardHandle || !fighter?.interact) return;
      boardHandle = fighter.interact.register({ kind: 'boat', available: boardable, activate: () => { pendingBoard = true; } });
    }
    return {
      boat, drive: driveBoat, cameraFocus,
      build: buildBoat, reset: resetBoatAtStart, preload: preloadBoat, boardable, tick: tickBoat, interact,
      dockOffer: () => dockOffer, requestDock() { dockRequest = true; },
      motionRequested: () => !!motionRequest, motionReady: () => !!motion,
      reaction: () => ({ ...reaction, spray: droplets?.visible ?? false, particles: droplets?.visible ? droplets.geometry.attributes.position.count : 0,
        sprayAt: droplets?.position.toArray() }),
      mooring: () => mooring, pending: () => pendingBoard,
      transition: () => routeTransition && { ...routeTransition, rail: railSide < 0 ? 'port' : 'starboard',
        shore: shore.toArray(), stand: standWorld.toArray(), contacts: Object.fromEntries(Object.entries(pins)
          .map(([s, pin]) => [s, { point: pin.point.toArray(), weight: pin.weight }])) },
      restorePose() { pose?.restore(); },
      // a teleport (developer entry, tests): the boat returns to its berth, Sîn stays ashore
      abort() {
        if (driveBoat.active) { pose?.restore(); resetBoatAtStart(); driveBoat.reset(); }
        pendingBoard = false; routeTransition = null; exitPreference = null; transferMooring = null;
      },
      // the stage releases its water and boat: interaction, pose and the built nodes
      release() {
        boardHandle?.(); boardHandle = null;
        pose?.restore(); pose = null; motion = null; motionRequest = null;
        boat.node = boat.handle = droplets = null;
        boatMaterial = null;
      }
    };
  }

  const api = { create, toBox, rot, inBox, deckTransferAnchor, bootHullSupport, hullTransferPulse };
  root.SinBoatRuntime = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
