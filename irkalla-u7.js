/* Ganzir stage architecture. Local +Z points from the original sill into the palace. */
(function (root) {
  'use strict';
  const HallKit = root.SinGanzirHall || (typeof module==='object' ? require('./irkalla-u7-hall.js') : null);
  const Transit = root.SinGanzirTransit || (typeof module==='object' ? require('./irkalla-u7-transit.js') : null);
  const Activation = root.SinGanzirActivation || (typeof module==='object' ? require('./irkalla-u8-transit-activation.js') : null);
  const SILL = 0, SILL_Y = .55, ENTRY_W = 7, ENTRY_H = 12, VEST = 8, HALL = 48, HALL_W = 32, HALL_H = 22;
  const PARTITION = VEST + HALL, TRANSIT_W = 16, TRANSIT_D = 14, TRANSIT_H = 14;
  const DAIS_W = 16, DAIS_D = 14, DAIS_H = 2.4, DAIS_FRONT = PARTITION - DAIS_D;
  const STEPS = 12, TREAD = .4, RISE = DAIS_H / STEPS, STAIR_W = 8, STAIR_FRONT = DAIS_FRONT - STEPS * TREAD;
  const THRONE_D = 2.2, THRONE_Z = PARTITION - .26 - 4 - THRONE_D / 2;
  const THRONE_DEPTH = 2.63;
  // The sculpt includes front steps, so its bounding-box centre is not the seat.
  const THRONE_KIT_Z = THRONE_Z + .17 - (.73-.5)*THRONE_DEPTH;
  const MACHINE_Z = PARTITION + 10.4;
  // Half-metre vertical probes of the shipped shell, in the same frame as
  // the hinge pivots. The toe and the top landing stay walkable between samples.
  const STAIR_TOE = -22.15, STAIR_SAMPLE_START = -22, STAIR_SAMPLE_SPACING = .5;
  const TREAD_Y = [-12.76,-12.76,-12.76,-12.76,-12.31,-12.31,-11.61,-11.16,
    -10.69,-9.93,-9.47,-9.03,-8.21,-7.75,-7.28,-6.30,-6.30,-6.30,-6.30,
    -6.30,-6.00,-5.33,-4.91,-4.49,-4.08,-3.33,-2.92,-2.52,-2.14,-2.13,
    -1.78,-1.40,-.71,-.08,.26,.58,.56,.55,.55,.55,.54,.55,.54,.54,SILL_Y];
  const RAISE = -TREAD_Y[0];
  const VESTIBULE_RAMP = 2.4, CROSSING_DEPTH = 4.45;
  const SAVE = 'sin:ganzir-sealed:v1';
  const SHOT_START = .93, WALL_DURATION = 3.2, SHOT_HOLD = .54, SHOT_RETURN = .94;
  const SHOT_EXIT = SHOT_START + WALL_DURATION + SHOT_HOLD;
  const SHOT_END = SHOT_EXIT + SHOT_RETURN;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const ease = t => t * t * (3 - 2 * t);
  const layout = Object.freeze({ SILL, SILL_Y, ENTRY_W, ENTRY_H, VEST, HALL, HALL_W, HALL_H, PARTITION,
    TRANSIT_W, TRANSIT_D, TRANSIT_H, DAIS_W, DAIS_D, DAIS_H, DAIS_FRONT, STEPS, TREAD, RISE, STAIR_W,
    STAIR_FRONT, THRONE_Z, THRONE_KIT_Z, THRONE_DEPTH, MACHINE_Z });

  function revealTrigger(x,y,z) {
    return Math.abs(x)<=3.45 && z>=STAIR_FRONT-2.30 && z<=STAIR_FRONT+.84 &&
      Math.abs(y-(localFloor(x,z)?.y ?? -20))<.22;
  }

  function entranceController(sealed, seal) {
    let progress = 0, crossed = false;
    return {
      get sealed() { return sealed; },
      get progress() { return progress; },
      get crossed() { return crossed; },
      update(dt, x, z, canSweep) {
        if (sealed) return;
        if (z >= CROSSING_DEPTH && Math.abs(x) < 4.5 && progress > 0) crossed = true;
        if (z < -.65) crossed = false;
        // Inward swing. Keep the full swept volume clear while a player
        // reverses across the sill, including during a partially closed pose.
        const inSweep = z > -.70 && z < 4.25 && Math.abs(x) < 4.2;
        const approach = z < 1 && z > -14 && Math.abs(x) < 6.25;
        const target = inSweep || (approach && !crossed) ? 1 : 0;
        const next = progress + clamp(target - progress, -dt / 2.1, dt / 2.7);
        if (next !== progress && canSweep(ease(next))) progress = next;
        if (crossed && z >= CROSSING_DEPTH && progress === 0) { sealed = true; seal(); }
      },
      reset() { sealed = crossed = false; progress = 0; }
    };
  }

  function stairProfile(z) {
    if (z < STAIR_TOE || z >= SILL) return null;
    const index = clamp((z - STAIR_SAMPLE_START) / STAIR_SAMPLE_SPACING,0,TREAD_Y.length-1);
    const i = Math.min(TREAD_Y.length-2,Math.floor(index));
    const y = TREAD_Y[i] + (TREAD_Y[i+1]-TREAD_Y[i])*(index-i);
    const upper = clamp((z+10)/5,0,1);
    const throat = clamp((z+4.5)/3.5,0,1);
    return { y,halfWidth:7.0 - 2.6*upper - .9*throat };
  }

  function localFloor(x, z) {
    const stair = stairProfile(z);
    if (stair && Math.abs(x) <= stair.halfWidth) return { y:stair.y,steps:true };
    if (z >= SILL && z < VESTIBULE_RAMP && Math.abs(x) <= 5) {
      return { y: SILL_Y*(1-z/VESTIBULE_RAMP), steps:true };
    }
    if (z >= PARTITION && z <= PARTITION + TRANSIT_D && Math.abs(x) <= TRANSIT_W / 2) {
      const step=Transit.localSupport(x,z-PARTITION);
      return step ? {y:DAIS_H+step,steps:true} : {y:DAIS_H};
    }
    if (Math.abs(x) <= DAIS_W / 2 && z >= DAIS_FRONT && z < PARTITION) return { y: DAIS_H };
    if (Math.abs(x) <= STAIR_W / 2 && z >= STAIR_FRONT && z < DAIS_FRONT) {
      return { y: (1 + Math.floor((z - STAIR_FRONT) / TREAD + 1e-7)) * RISE, steps: true };
    }
    if (z >= 0 && z < PARTITION && Math.abs(x) <= (z < VEST ? 5 : HALL_W / 2)) return { y: 0 };
    return null;
  }

  function shape(cx, cz, hx, hz, y0, y1, yaw = 0) {
    return { cx, cz, hx, hz, y0, y1, yaw };
  }

  function hit(b, x, y, z, radius, height = 1.9) {
    if (b.y1 <= y + .06 || b.y0 >= y + height) return false;
    const dx = x - b.cx, dz = z - b.cz, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const u = Math.max(0, Math.abs(dx * c - dz * s) - b.hx);
    const v = Math.max(0, Math.abs(dx * s + dz * c) - b.hz);
    return u * u + v * v < radius * radius;
  }

  function create(T, frame, options) {
    const node = new T.Group();
    node.name = 'U7_Ganzir';
    node.position.set(frame.x, frame.y, frame.z);
    node.rotation.y = frame.yaw;
    options.parent.add(node);
    const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
    const toLocal = (x, z) => [(x - frame.x) * c - (z - frame.z) * s, (x - frame.x) * s + (z - frame.z) * c];
    const toWorld = (x, y, z) => [frame.x + x * c + z * s, frame.y + y, frame.z - x * s + z * c];

    function group(parent, name, x = 0, y = 0, z = 0) {
      const item = new T.Group();
      item.name = 'U7_' + name; item.position.set(x, y, z); parent.add(item);
      return item;
    }
    const exterior = group(node, 'Ganzir_Exterior');
    const hall = group(node, 'ThroneHall');
    const walls = group(hall, 'Walls');
    const oldWallTrim=group(walls,'WallTrimBlockout');
    const vestibule = group(node, 'EntranceVestibule');
    const columns = group(hall, 'Columns');
    const posts = group(columns,'ColumnBlockout');
    const rails = group(hall,'RailingBlockout');
    const banners = group(hall, 'Banners');
    const lamassu = group(hall, 'Lamassu');
    const braziers = group(hall, 'Braziers');
    const platform = group(hall, 'ThronePlatform', 0, 0, DAIS_FRONT);
    const throne = group(platform, 'Throne', 0, DAIS_H, THRONE_Z - DAIS_FRONT);
    const chamber = group(node, 'TransitChamber', 0, DAIS_H, PARTITION);
    chamber.visible = false;
    let transit = null, transitPending = null, transitRetry = 0, activation = null;
    function readyTransit() {
      if (!options.loadTransit || disposed) return Promise.resolve();
      if (!transitPending) transitPending = options.loadTransit().then(asset=>{
        if (disposed) { asset.dispose(); return; }
        try { transit = Transit.mount(T,chamber,asset,secretLeaves); }
        catch (error) { asset.dispose(); throw error; }
        try {
          activation = Activation?.create(T,transit.anchors,{ active:!!options.transitActive,
            audio:()=>HallKit.audio?.(), enableClipping:()=>options.enablePortalClipping?.(),
            onActive:()=>options.onTransitActive?.(),
            onCrossed:()=>options.onTransitCrossed?.()===true }) || null;
        } catch (error) { console.warn('[Ganzir transit] activation unavailable',error); }
      }).catch(error=>{
        transitPending = null;
        transitRetry = performance.now()+4000;
        throw error;
      });
      return transitPending;
    }
    const palette = {
      stone: [0x413534, .86, .02], pier: [0x584544, .79, .03], floor: [0x554849, .58, .03],
      gold: [0xb38349, .44, .49], blue: [0x23364a, .62, .15], bronze: [0x916648, .5, .42],
      linen: [0x42233b, .91, 0], lilac: [0x8b66af, .53, .16, 0x362046, .48],
      inset: [0x211a2d, .84, .02], lightwell: [0xa492a3, .9, 0, 0x69556d, .29]
    };
    const materials = Object.fromEntries(Object.entries(palette).map(([name,[color,roughness,metalness,emissive,emissiveIntensity]]) =>
      [name, new T.MeshStandardMaterial({ name: 'Ganzir ' + name, color, roughness, metalness,
        emissive: emissive ?? 0x000000, emissiveIntensity: emissiveIntensity ?? 0 })]));
    materials.recess = new T.MeshBasicMaterial({ name:'Ganzir entrance recess',color:0x24170f });
    const box = new T.BoxGeometry();
    const shaft = new T.CylinderGeometry(.5, .5, 1, 12);
    const capital = new T.CylinderGeometry(.5, .35, 1, 12);
    const pinnacle = new T.ConeGeometry(.5, 1, 4);
    const starShape = new T.Shape();
    for (let i=0;i<16;i++) {
      const t=i*Math.PI/8, r=i%2===0?(i%4===0?.5:.41):.12;
      starShape[i?'lineTo':'moveTo'](Math.sin(t)*r,Math.cos(t)*r);
    }
    starShape.closePath();
    const starGem = new T.ShapeGeometry(starShape);
    const floorGem = starGem.clone().rotateX(-Math.PI/2);
    const geom = new Set([box, shaft, capital, pinnacle, starGem, floorGem]);
    const fills = new Map(), solid = [];
    function piece(parent, mat, x, y, z, w, h, d, geo = box, yaw = 0, roll = 0) {
      let batches = fills.get(parent);
      if (!batches) fills.set(parent, batches = new Map());
      const key = mat + geo.id;
      let batch = batches.get(key);
      if (!batch) batches.set(key, batch = { mat, geo, matrices: [] });
      const temp = new T.Object3D();
      temp.position.set(x,y,z); temp.scale.set(w,h,d); temp.rotation.set(0,yaw,roll); temp.updateMatrix();
      batch.matrices.push(temp.matrix);
    }
    function block(parent, mat, x, y, z, w, h, d) {
      piece(parent, mat, x, y + h / 2, z, w, h, d);
    }
    function wall(parent, mat, x, y, z, w, h, d, offsetY = 0, offsetZ = 0) {
      block(parent, mat, x, y, z, w, h, d);
      solid.push(shape(x, z + offsetZ, w / 2, d / 2, y + offsetY, y + h + offsetY));
    }
    function pillar(parent, x, z, y, height, radius, offsetZ = 0) {
      block(parent,'stone',x,y,z,radius*2.7,.45,radius*2.7);
      piece(parent,'bronze',x,y+.65,z,radius*2.45,.38,radius*2.45,shaft);
      piece(parent,'pier',x,y+height/2,z,radius*2,height-1.2,radius*2,shaft);
      for (const level of [1.15, height*.62, height-1.1]) piece(parent,'blue',x,y+level,z,radius*2.05,.32,radius*2.05,shaft);
      piece(parent,'gold',x,y+height-.54,z,radius*2.58,.72,radius*2.58,capital);
      solid.push(shape(x,z+offsetZ,radius,radius,y,y+height));
    }
    function star(parent, x, y, z, size, mat = 'gold') {
      piece(parent,mat,x,y,z,size,size,size,starGem,Math.PI);
    }

    let hallDressing = null, hallPending = null, hallRetry = 0, removeAudioUnlock = null;
    function readyHall() {
      if (!options.loadHall || disposed) return Promise.resolve();
      if (!hallPending) removeAudioUnlock ||= HallKit.armSound();
      if (!hallPending) hallPending=options.loadHall().then(kit=>{
        if(disposed) {kit.dispose();return;}
        try {hallDressing=HallKit.mount(T,hall,secretLeaves,kit,layout);}
        catch(error) {kit.dispose();throw error;}
        for (const item of [columns,rails,banners,lamassu,braziers,throne,oldWallTrim]) item.visible=false;
        for (const leaf of secretLeaves) leaf.getObjectByName('U7_SecretOldTrim').visible=false;
        hallDressing.clip(portalClipped?portalPlanes:null);
      }).catch(error=>{
        hallPending=null;hallRetry=performance.now()+3500;throw error;
      });
      return hallPending;
    }

    // Opaque vestibule and hall. The upper blue recesses are only placeholders for clerestory lighting.
    block(vestibule,'floor',0,-.42,VEST/2,10,.42,VEST);
    const sillRamp = new T.PlaneGeometry(10,Math.hypot(VESTIBULE_RAMP,SILL_Y));
    sillRamp.rotateX(-Math.PI/2+Math.atan2(SILL_Y,VESTIBULE_RAMP));
    geom.add(sillRamp);
    piece(vestibule,'floor',0,SILL_Y/2,VESTIBULE_RAMP/2,1,1,1,sillRamp);
    block(hall,'floor',0,-.42,(PARTITION+VEST)/2,HALL_W,.42,HALL);
    block(hall,'blue',0,-.045,(STAIR_FRONT+VEST)/2,8,.05,STAIR_FRONT-VEST);
    for (let v = VEST + 1; v < STAIR_FRONT; v += 2.4) {
      piece(hall,'bronze',0,.008,v,8,.012,.035);
      if ((Math.round((v-VEST)/2.4)%4) === 0) piece(hall,'gold',0,.010,v,.70,.70,.70,floorGem);
    }
    for (const sign of [-1,1]) {
      wall(vestibule,'stone',sign*5.27,0,VEST/2,.54,16,VEST);
      wall(vestibule,'stone',sign*10.6,0,VEST-.27,11.2,16,.54);
      wall(walls,'stone',sign*16.35,0,(VEST+PARTITION)/2,.7,HALL_H,HALL);
      for (const y of [.35,5.3,14.8,20.15]) piece(oldWallTrim,y===14.8?'blue':'bronze',sign*15.96,y,32,.2,.23,HALL);
      wall(vestibule,'pier',sign*(ENTRY_W/2+.7),0,.32,1.4,ENTRY_H,.64);
      solid.push(shape(sign*14.25,-.22,10.75,.38,-4,16));
      for (let i=0;i<6;i++) {
        const v = 12.2 + i*5.12;
        pillar(posts, sign*12.35, v, 0,20,1.14);
        block(walls,'lightwell',sign*15.87,17.2,v,.10,2,1.5);
        if (i < 4 && i%2===0) {
          block(banners,'linen',sign*9.6,9.9,v+.9,2.12,6.4,.10);
          piece(banners,'gold',sign*9.6,16.42,v+.85,2.75,.13,.18);
          piece(banners,'gold',sign*9.6,10.05,v+.83,2.12,.13,.14);
          star(banners,sign*9.6,14.5,v+.81,1.14);
        }
      }
      for(const [z,length] of HallKit.RAILS)
        wall(rails,'pier',sign*HallKit.RAIL_X,0,z,HallKit.RAIL_DEPTH,HallKit.RAIL_HEIGHT,length);
      block(columns,'pier',sign*12.35,20,28.5,2.2,.95,36);
      block(columns,'gold',sign*12.35,20.96,28.5,2.3,.21,36);
    }
    wall(vestibule,'stone',0,16,VEST/2,10.5,.5,VEST);
    wall(walls,'stone',0,HALL_H,(VEST+PARTITION)/2,HALL_W+.7,.55,HALL);
    wall(vestibule,'recess',0,SILL_Y+ENTRY_H,.68,10,4.35,.64);
    for (const v of [13,24,35,45]) {
      block(columns,'stone',0,20.6,v,26,1.3,1.5);
      piece(columns,'blue',0,21.15,v-.76,24.6,.67,.045);
      piece(columns,'gold',0,20.75,v-.79,25,.12,.07);
    }

    // Stair treads are individually modelled and use the same riser heights as floor queries.
    block(platform,'pier',0,0,DAIS_D/2,DAIS_W,DAIS_H,DAIS_D);
    for (let i=0;i<STEPS;i++) {
      const v = (i+.5)*TREAD - STEPS*TREAD;
      block(platform,'floor',0,0,v,STAIR_W,(i+1)*RISE,TREAD);
      piece(platform,'bronze',0,(i+1)*RISE-.033,v-TREAD*.5,STAIR_W,.035,.035);
    }
    block(throne,'blue',0,0,0,3,.56,THRONE_D);
    solid.push(shape(0,THRONE_KIT_Z,2.245,THRONE_DEPTH/2,DAIS_H,DAIS_H+3.65));
    block(throne,'bronze',0,.56,.65,2.91,3.94,.88);
    block(throne,'gold',0,.63,.17,2.1,.58,1.76);
    star(throne,0,3.23,.204,1.2);
    for (const sign of [-1,1]) {
      block(throne,'pier',sign*1.23,.56,-.31,.54,1.36,1.58);
      const x = sign*5.65, z = THRONE_Z-.75;
      wall(lamassu,'stone',x,DAIS_H,z,2.15,.4,2.9);
      block(lamassu,'bronze',x,DAIS_H+.4,z,1.48,1.65,2.25);
      block(lamassu,'bronze',x,DAIS_H+1.8,z-.8,.91,1.55,.93);
      piece(lamassu,'gold',x+sign*.64,DAIS_H+1.63,z+.05,.36,2.05,2.1,box,0,sign*.28);
      solid.push(shape(x,z,1.18,1.32,DAIS_H+.07,DAIS_H+5.25));
      for (const v of [14.2,25.6,37.0,45.3]) {
        const by = v > DAIS_FRONT ? DAIS_H : 0;
        const bx = sign*(v > DAIS_FRONT ? 5.49 : 5.57);
        block(braziers,'pier',bx,by,v,.83,1.15,.83);
        piece(braziers,'gold',bx,by+1.3,v,1.33,.34,1.33,capital);
        piece(braziers,'lilac',bx,by+1.58,v,.48,.32,.48,pinnacle,Math.PI/4);
        solid.push(shape(bx,v,.66,.66,by,by+2.24));
      }
    }

    // A double pocket partition. Both moving leaves are separate replacement anchors.
    for (const sign of [-1,1]) {
      // The 5.1 m travel fits behind the hall-facing wall panel, within a 0.66 m-deep pocket.
      block(walls,'stone',sign*10.55,0,PARTITION-.49,10.9,HALL_H,.30);
      wall(walls,'stone',sign*10.55,0,PARTITION+.49,10.9,HALL_H,.30);
      block(walls,'stone',sign*11.2,0,PARTITION,9.6,DAIS_H,.68);
      block(walls,'stone',sign*11.2,DAIS_H+12,PARTITION,9.6,HALL_H-DAIS_H-12,.68);
      piece(walls,'gold',sign*5.18,DAIS_H+6,PARTITION-.46,.34,12.45,.10);
    }
    wall(walls,'stone',0,DAIS_H+12,PARTITION,10.2,HALL_H-DAIS_H-12,.82);
    piece(walls,'gold',0,DAIS_H+12.19,PARTITION-.47,10.7,.32,.10);
    const secretLeaves = [-1,1].map(sign => {
      const leaf = group(hall, sign<0?'SecretWall_Left':'SecretWall_Right',sign*2.5,DAIS_H,PARTITION);
      block(leaf,'blue',0,0,0,5.01,12,.52);
      piece(leaf,'pier',0,5.96,-.27,4.76,11.58,.11);
      const trim=group(leaf,'SecretOldTrim');
      const flank = new T.Shape();
      flank.moveTo(0,.97);
      for (let i=1;i<=8;i++) {
        const theta=i*Math.PI/8, r=i%2===0?(i%4===0?.97:.78):.24;
        flank.lineTo(sign*Math.sin(theta)*r,Math.cos(theta)*r);
      }
      flank.closePath();
      const half = new T.ShapeGeometry(flank);
      geom.add(half);
      const badge = new T.Mesh(half,materials.gold);
      badge.position.set(-sign*2.5,7,-.35);
      badge.scale.x=-1;
      badge.rotation.y=Math.PI;
      trim.add(badge);
      piece(trim,'blue',0,9.45,-.34,4.7,.30,.08);
      return leaf;
    });

    // The separate room keeps its original walkable envelope and shares
    // the authored support and camera/hero obstacle volumes with its dress.
    for (const sign of [-1,1]) {
      solid.push(shape(sign*(TRANSIT_W/2+.26),PARTITION+TRANSIT_D/2,.26,TRANSIT_D/2,DAIS_H,DAIS_H+TRANSIT_H));
    }
    solid.push(shape(0,PARTITION+TRANSIT_D+.28,8.25,.28,DAIS_H,DAIS_H+TRANSIT_H));
    solid.push(...Transit.hitVolumes(shape,DAIS_H,PARTITION));
    // U8: the ring's opening follows the machine state.
    const solidSealed = solid.filter(b=>b.gate!=='open'), solidOpen = solid.filter(b=>b.gate!=='sealed');

    const violet = new T.PointLight(0xe4a3a0,11.5,17,1.75);
    violet.position.set(0,DAIS_H+2.2,49.6); hall.add(violet);
    const mural = new T.PointLight(0xffc091,30,23,1.90);
    mural.position.set(-.95,9.85,49.17); hall.add(mural);
    const railingWarmth = new T.PointLight(0xffbc7b,10.4,20,1.75);
    railingWarmth.position.set(0,4.1,33.8); hall.add(railingWarmth);
    const lintelLight = new T.PointLight(0xf7bf9c,12.5,23,1.75);
    lintelLight.position.set(-2.1,16.4,35.3); hall.add(lintelLight);
    const amber = new T.PointLight(0xffa865,9.5,24,1.65);
    amber.position.set(0,6.8,19); hall.add(amber);
    const vestibuleLight = new T.PointLight(0xffc186,5.5,13,1.55);
    vestibuleLight.position.set(0,4.9,4.8); vestibule.add(vestibuleLight);

    for (const [parent,batches] of fills) for (const { mat,geo,matrices } of batches.values()) {
      if (matrices.length === 1) {
        const m = new T.Mesh(geo,materials[mat]);
        m.applyMatrix4(matrices[0]); parent.add(m);
      } else {
        const m = new T.InstancedMesh(geo,materials[mat],matrices.length);
        matrices.forEach((matrix,i)=>m.setMatrixAt(i,matrix)); m.computeBoundingSphere(); parent.add(m);
      }
    }

    // Only the doorway cone renders the hall from outside. The facade and
    // moving leaves stay in the main depth buffer and occlude the view naturally.
    const portalPlanes = Array.from({length:4},()=>new T.Plane());
    const portalCorners = Array.from({length:4},()=> new T.Vector3());
    const apertureCorners = [[-ENTRY_W/2,SILL_Y,SILL],[ENTRY_W/2,SILL_Y,SILL],
      [ENTRY_W/2,SILL_Y+ENTRY_H,SILL],[-ENTRY_W/2,SILL_Y+ENTRY_H,SILL]];
    const portalInterior = new T.Vector3();
    const hallMaterials = new Map();
    hall.traverse(o => {
      if (!o.isMesh) return;
      const original = o.material;
      if (!hallMaterials.has(original)) hallMaterials.set(original,original.clone());
      o.material = hallMaterials.get(original);
    });
    let portalClipped = false;
    function clipHall(camera) {
      if (camera) {
        options.enablePortalClipping?.();
        node.updateWorldMatrix(true,false);
        apertureCorners.forEach(([x,y,z],i)=>portalCorners[i].set(x,y,z).applyMatrix4(node.matrixWorld));
        portalInterior.set(0,SILL_Y+ENTRY_H/2,.05).applyMatrix4(node.matrixWorld);
        portalPlanes.forEach((plane,i)=>{
          plane.setFromCoplanarPoints(camera,portalCorners[i],portalCorners[(i+1)%4]);
          if (plane.distanceToPoint(portalInterior)<0) plane.negate();
        });
      }
      const clipped = !!camera;
      if (clipped===portalClipped) return;
      portalClipped = clipped;
      hallMaterials.forEach(mat=>{mat.clippingPlanes=clipped ? portalPlanes : null;});
      hallDressing?.clip(clipped?portalPlanes:null);
    }

    let exteriorAsset = null, shell = null, doorLeaves = [], pending = null, disposed = false;
    let secretProgress = options.revealOpen ? 1 : 0;
    let secretTarget = !!options.revealOpen, revealOpen = !!options.revealOpen, revealTime = null;
    let dust = null, sound = null;
    const originalPosition = new T.Vector3(), originalRotation = new T.Quaternion();
    const shotPosition = new T.Vector3(), shotTarget = new T.Vector3(), shotRotation = new T.Quaternion();
    const pathEnd = new T.Vector3(), endRotation = new T.Quaternion();
    const ramp = n=>ease(clamp(n,0,1));
    function startReveal(ctx) {
      revealTime=0;
      originalPosition.copy(ctx.camera.position);
      originalRotation.copy(ctx.camera.quaternion);
      ctx.onEncounterInput?.();
    }
    function frameReveal(camera,safeFollow) {
      if(revealTime===null) return !!activation?.frame(camera,safeFollow);
      const advance=ramp((revealTime-SHOT_START)/(WALL_DURATION+.35));
      node.localToWorld(shotPosition.set(-1.10+.93*advance,4.68+1.27*advance,32.12+1.65*advance));
      node.localToWorld(shotTarget.set(0,7.10+.31*advance,PARTITION-1.7));
      const shake = Math.max(0,1-Math.abs(revealTime-SHOT_START-.2)/.86);
      camera.position.copy(shotPosition);
      camera.position.x += .066*Math.sin(revealTime*38)*shake;
      camera.position.y += .041*Math.cos(revealTime*49)*shake;
      camera.lookAt(shotTarget);
      shotRotation.copy(camera.quaternion);
      if(revealTime>=SHOT_EXIT) {
        safeFollow();
        pathEnd.copy(camera.position);endRotation.copy(camera.quaternion);
        const settle=ramp((revealTime-SHOT_EXIT)/SHOT_RETURN);
        camera.position.lerpVectors(shotPosition,pathEnd,settle);
        camera.quaternion.copy(shotRotation).slerp(endRotation,settle);
      } else {
        const enter=ramp(revealTime/SHOT_START);
        camera.position.lerpVectors(originalPosition,camera.position,enter);
        camera.quaternion.copy(originalRotation).slerp(shotRotation,enter);
      }
      return true;
    }
    const main = entranceController(options.sealed,options.onSeal);
    function doorBoxes(progress = ease(main.progress)) {
      const a = progress * Math.PI / 2;
      return [-1,1].map(sign => shape(sign*(ENTRY_W/2 - Math.cos(a)*ENTRY_W/4),
        SILL + Math.sin(a)*ENTRY_W/4,ENTRY_W/4,.22,SILL_Y-.06,SILL_Y+ENTRY_H,sign*a));
    }
    function secretBoxes(progress = ease(secretProgress)) {
      return [-1,1].map(sign => shape(sign*(2.5 + progress*5.1),PARTITION,2.505,.27,DAIS_H,DAIS_H+12));
    }
    function poseDoors() {
      const a = ease(main.progress) * Math.PI/2;
      doorLeaves.forEach((d,i)=>{d.rotation.y=(i===0?-1:1)*a;});
      secretLeaves.forEach((d,i)=>{d.position.x=(i===0?-1:1)*(2.5+5.1*ease(secretProgress));});
    }
    function addLeafBacking(leaf, sign) {
      const silhouette = new T.Shape();
      silhouette.moveTo(0,0);
      silhouette.lineTo(-sign*ENTRY_W/2,0);
      silhouette.lineTo(-sign*ENTRY_W/2,15.88);
      silhouette.quadraticCurveTo(-sign*1.05,15.92,0,12.8);
      silhouette.closePath();
      const back = new T.ShapeGeometry(silhouette,12);
      geom.add(back);
      const rear = new T.Mesh(back,materials.recess);
      rear.name='Ganzir leaf lining';
      rear.position.z=.34;
      const reverse = new T.Mesh(back,materials.pier);
      reverse.name='Ganzir reverse lining';
      reverse.scale.x=-1; reverse.rotation.y=Math.PI;
      reverse.position.z=.365;
      leaf.add(rear,reverse);
    }
    function ready() {
      if (!pending) pending = options.loadExterior().then(asset => {
        if (disposed) { options.releaseExterior(asset); return; }
        exteriorAsset = asset;
        exterior.add(asset.scene);
        shell = asset.scene.getObjectByName('U7_AuthoredShell');
        doorLeaves = ['Left','Right'].map(side => asset.scene.getObjectByName('U7_Entrance_Door_'+side));
        if (!shell || doorLeaves.some(d=>!d)) throw new Error('Ganzir entrance hinge mesh missing');
        doorLeaves.forEach((leaf,i)=>addLeafBacking(leaf,i===0?-1:1));
        poseDoors();
      }).catch(err => { pending = null; throw err; });
      return pending;
    }

    function nextFrame(dt,x,y,z, radius = .38, ctx = null) {
      const [u,v] = toLocal(x,z), h = y-frame.y;
      if (exteriorAsset && (main.crossed || (v >= STAIR_TOE && v < CROSSING_DEPTH+1))) {
        main.update(dt,u,v,p => !doorBoxes(p).some(b=>hit(b,u,h,v,radius)));
      }
      if (!hallPending && v>-18 && v<PARTITION+6 && Math.abs(u)<17 && performance.now()>=hallRetry)
        readyHall().catch(error=>console.warn('[Ganzir hall]',error));
      if (Math.abs(u)<17 && v>STAIR_FRONT-11 && !transitPending && performance.now()>=transitRetry)
        readyTransit().catch(error=>console.warn('[Ganzir transit]',error));

      if(revealTime===null && !revealOpen && !secretTarget && ctx?.camera && ctx.chapterCinematicAllowed!==false && (main.sealed||options.developer) &&
        (!options.loadTransit||transit) && revealTrigger(u,h,v)) startReveal(ctx);
      let destination = secretTarget ? 1 : 0;
      if(revealTime!==null){
        const played=revealTime>=SHOT_START;
        revealTime=Math.min(SHOT_END,revealTime+dt);
        destination=clamp((revealTime-SHOT_START)/WALL_DURATION,0,1);
        if(!played && revealTime>=SHOT_START){
          dust=HallKit.dust(T,hall,DAIS_H,PARTITION);
          try {sound=HallKit.stoneSound();} catch (error) {console.warn('[Ganzir sound]',error);}
        }
        dust?.update(revealTime-SHOT_START);
      }
      const next = revealTime===null ? secretProgress + clamp(destination-secretProgress,-dt/2.4,dt/2.4) : destination;
      if (next !== secretProgress && !secretBoxes(ease(next)).some(b=>hit(b,u,h,v,radius))) secretProgress = next;
      if(revealTime!==null && secretProgress===1 && !revealOpen){
        revealOpen=secretTarget=true;
        if(!options.developer) options.onReveal?.();
      }
      if(revealTime!==null && revealTime===SHOT_END){
        revealTime=null;
        dust?.dispose();dust=null;
        ctx?.onEncounterInput?.();
      }
      poseDoors();
      // Cull rooms at doorway turns, while doors/roof remain opaque in free camera.
      const entranceOpen = main.progress > 0;
      violet.visible = (entranceOpen || v > 6) && v < PARTITION+3;
      mural.visible=violet.visible;
      amber.visible = (entranceOpen || v > -1) && v < 40;
      railingWarmth.visible = (entranceOpen || v>VEST) && v<PARTITION+1;
      lintelLight.visible = railingWarmth.visible;
      if(hall.visible) hallDressing?.tick(dt);
      if (chamber.visible) transit?.tick(dt);
      if (activation && ctx?.hero) activation.update(dt,ctx,u,h-DAIS_H,v-PARTITION);
    }
    function floorAt(x,z) {
      const [u,v] = toLocal(x,z);
      const floor = localFloor(u,v);
      return floor && { ...floor,y:floor.y+frame.y };
    }
    function view(x,z,camera) {
      const [u,v] = toLocal(x,z);
      const inside = v >= SILL && v < PARTITION+TRANSIT_D+.7 && Math.abs(u)<HALL_W/2+.8;
      if (shell) shell.visible = !inside && !options.retired();
      const throughDoor = !!camera && !inside && v < SILL && v > -25 && Math.abs(u)<10 && main.progress>0;
      clipHall(throughDoor ? camera : null);
      hall.visible = inside || throughDoor;
      chamber.visible = inside && (secretProgress > .03 || v >= PARTITION);
      return { inside, occlude:inside && (v>VEST || main.sealed) };
    }
    function transitFraming(x,z,yaw) {
      if (!transit) return 0;
      const [u,v] = toLocal(x,z), depth=v-PARTITION;
      if (depth < 0 || depth > 11 || Math.abs(u) > TRANSIT_W/2) return 0;
      return ease(clamp(depth/1.8,0,1))*ease(clamp((11-depth)/4,0,1))*
        ease(clamp((Math.cos(yaw-frame.yaw)-.42)/.54,0,1));
    }
    function ceilingAt(x,z) {
      const [u,v] = toLocal(x,z);
      if (v < SILL || !localFloor(u,v)) return Infinity;
      return frame.y + (v >= PARTITION ? DAIS_H+TRANSIT_H : v<VEST ? 16 : HALL_H);
    }
    function boxes(x,z) {
      const [u,v] = toLocal(x,z);
      if (Math.abs(u)>38 || v < -25 || v > PARTITION+TRANSIT_D+20) return [];
      return [...(activation?.gateState()==='open'?solidOpen:solidSealed),...doorBoxes(),...secretBoxes()];
    }
    function worldBoxes(x,z) {
      return boxes(x,z).map(b => {
        const [cx,y0,cz] = toWorld(b.cx,b.y0,b.cz);
        return { ...b,cx,cz,y0,y1:b.y1+frame.y,yaw:b.yaw+frame.yaw,
          c:Math.cos(b.yaw+frame.yaw),s:Math.sin(b.yaw+frame.yaw) };
      });
    }
    function blocks(x,y,z,radius,previousY=y) {
      const [u,v] = toLocal(x,z);
      // Do not enter through the buried base or a side of the authored shell.
      if (!options.retired() && previousY < frame.y-.65 && v>=-.2 && v<30.4 && Math.abs(u)<29.6) return true;
      const stair = stairProfile(v);
      // The swept capsule meets the edge of the staircase at tread height.
      // A player below its flanks still collides with the full side of the rise.
      if (stair && Math.abs(u) >= stair.halfWidth-radius &&
          Math.abs(u) <= stair.halfWidth+radius+.42 && y-frame.y < stair.y+.95) return true;
      return (options.retired() && (v < .45 || !localFloor(u,v))) || boxes(x,z).some(b=>hit(b,u,y-frame.y,v,radius));
    }
    function releaseShell() {
      if (!shell) return;
      const geo = shell.geometry;
      geo.dispose();
      for (const name of Object.keys(geo.attributes)) geo.deleteAttribute(name);
      geo.setIndex(null);
      shell.material.dispose();
      shell.removeFromParent();
      shell=null;
    }
    function dispose() {
      disposed = true;
      activation?.dispose();
      transit?.dispose();
      hallDressing?.dispose();
      dust?.dispose();
      sound?.();
      removeAudioUnlock?.();
      if (exteriorAsset) options.releaseExterior(exteriorAsset);
      exteriorAsset = null;
      for (const b of Object.values(materials)) b.dispose();
      hallMaterials.forEach(mat=>mat.dispose());
      geom.forEach(g=>g.dispose());
      node.traverse(o=>{ if(o.isInstancedMesh) o.dispose(); });
      node.removeFromParent();
    }
    return { node, exterior, toLocal, toWorld, ready, readyHall, readyTransit, view, transitFraming, releaseShell, nextFrame, floorAt, ceilingAt, worldBoxes, blocks, dispose,
      revealActive:()=>revealTime!==null||!!activation?.active(),
      restorePose:()=>activation?.restorePose(),
      transitScene:()=>activation,
      frameReveal,
      toggleSecret() { if (options.developer && revealTime===null) secretTarget = !secretTarget; return secretTarget; },
      resetEntrance() { if (options.developer) { main.reset(); poseDoors(); } },
      state: () => ({ sealed: main.sealed, open: main.progress, secret: secretProgress, revealed: revealOpen, hallReady: !!hallDressing, exteriorReady: !!exteriorAsset }) };
  }
  root.SinGanzir = Object.freeze({ layout,RAISE,SAVE,create,localFloor,revealTrigger,entranceController,hit });
  if (typeof module === 'object' && module.exports) module.exports = root.SinGanzir;
})(typeof window !== 'undefined' ? window : globalThis);
