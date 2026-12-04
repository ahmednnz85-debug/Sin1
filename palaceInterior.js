/* Palace interior. Assets load only after the hero walks through the open royal door.
   Originals stay in assets/. Optimized copies live in ارضيات وسقوف/optimized/.
   Build hall12 — asset URLs carry ?v=hall12 so Safari cannot reuse a stale copy.
   Final hall: wall modules, columns, marble, carpet, lions, braziers, procedural fire. */
(function () {
  const BUILD = 'hall18';
  const CONFIG = {
    useOptimizedAssets: true,
    useWings: true,
    disposeExteriorAfterEntry: true,
    hallWidthH: 14,
    hallLengthH: 30,
    hallHeightH: 8,
    carpetWidthH: 2.5,
    spawnOffsetH: 3,
    fadeOutSeconds: 2.0,
    fadeInSeconds: 2.5,
    minBlackHoldSeconds: 0.35,
    revealHoldSeconds: 0.45,
    autoWalkH: 1.5,
    // Keep the renderer light layout stable while the hero crosses room groups.
    // Sources are repositioned smoothly; K2/K3 no longer add/remove point lights.
    lightCount: 8,
    torchFlicker: 0,
    stallMs: 30000,
    retries: 3,
    columnHeightH: 6.35,
    medallionSizeH: 4.6,
    columnSpacingH: 4.4,
    throneHeightH: 2,
    stairSteps: 12,
    stairRiseH: 0.12,
    stairTreadH: 0.32,
    stairWidthH: 8,
    platformDepthH: 3.2,
    backMarginH: 0.65,
    plinthHeightH: 0,
    maxPropBytes: 3 * 1024 * 1024,
    maxPropTris: 22000,
    maxPalaceBytes: 25 * 1024 * 1024,
    archWidthRatio: 0.30,
    archHeightRatio: 0.64,
    // Pre-upgrade LOD switch distance (10H moved the far-LOD swap into
    // normal play range and made columns/lions/braziers visibly pop).
    lodDistanceH: 14,
    // Beyond this distance (× H) instanced hall props are not drawn at all.
    // The hall is 30H long (33H diagonal): the old 22H value removed the far
    // half of the hall from view and re-added it while walking. 40H keeps
    // every prop inside the hall drawn; it only trims draws from far wings.
    cullDistanceH: 40
  };

  const PLAN = (function () {
    const L = CONFIG.hallLengthH;
    const platformBackZ = L - CONFIG.backMarginH;
    const platformFrontZ = platformBackZ - CONFIG.platformDepthH;
    const stairFootZ = platformFrontZ - CONFIG.stairSteps * CONFIG.stairTreadH;
    const topY = CONFIG.stairSteps * CONFIG.stairRiseH;
    const throneZ = (platformFrontZ + platformBackZ) * 0.5;
    return { platformBackZ: platformBackZ, platformFrontZ: platformFrontZ, stairFootZ: stairFootZ, topY: topY, throneZ: throneZ };
  })();

  function mirrorXZ(rows) {
    const out = [];
    rows.forEach(function (p) {
      out.push(p.slice());
      const q = p.slice();
      q[0] = -q[0];
      out.push(q);
    });
    return out;
  }

  CONFIG.PASSAGES = [];
  CONFIG.PROPS = [
    { id: 'lantern', type: 'lantern', positions: [[-1.6, 0, 8.2], [1.6, 0, 13.4], [-1.6, 0, 18.8], [1.6, 0, 24.2]], rotY: 0, targetHeightH: 0.62, glbPath: null, collider: 'none', colliderSize: { x: 0.4, y: 0.62, z: 0.4 } }
  ];

  const FILES = {
    floor: ['marble.webp', 'IMG_2962.JPG'],
    floorOrm: ['floor-orm.webp', 'floor-orm.webp'],
    floorBorder: ['ارضية.webp', 'ارضية.JPG'],
    carpet: ['سجاد-الارضية.webp', 'سجاد الارضية.jpg'],
    ceiling: ['سقف-القصر.webp', 'سقف القصر .PNG'],
    medallion: ['المدالية المركزية.webp', 'المدالية المركزية.JPG'],
    back: ['جدار-خلف-العرش.webp', 'جدار خلف عرش البطل.PNG'],
    doorWall: ['جدران-الباب.webp', 'جدران الباب.PNG'],
    wall: ['الجدارية.glb', 'الجدارية.glb'],
    columns: ['اعمدة.glb', 'اعمدة.glb'],
    columnsLod: ['اعمدة-lod1.glb', ''],
    brazier: ['المباخر.glb', 'المباخر.glb'],
    brazierLod: ['المباخر-lod1.glb', ''],
    lion: ['lion_winged.glb', 'lion_winged.glb.glb'],
    lionLod: ['lion_winged-lod1.glb', ''],
    stairs: ['درج.glb', 'درج.glb'],
    door: ['مجسم الباب.glb', 'مجسم الباب.glb'],
    props: ['props-set.glb', 'مجموعة غراض.glb'],
    throne: ['عرش البطل.glb', 'عرش البطل.glb']
  };


  let camBack = 3.6;
  let entranceLeft = 0;
  let state = 'IDLE';
  let r3Entry = null, r3Stage = null, r3Curtain = null, r3Fade = 0;
  const r3Memory = {}, underworldMemory = {}, irkallaMemory = {};
  const chapterMemory = chapter => chapter === 'u1' ? underworldMemory : chapter === 'irkalla' ? irkallaMemory : r3Memory;
  let r3Door = null, r3Alcove = null, r3Entrance = null, r3Preview = false;
  const R3_CLEARANCE = 0.32;
  const inR3 = () => r3Entry !== null;
  const r3Locked = () => inR3() && state !== 'R3';
  let setupTask = null;
  let busy = false;
  let contextLost = false;
  const CONTEXT_RELOAD_KEY = 'sinContextReload';
  try {
    // A previous recovery reload landed on this fresh page: drop the flag so
    // a later loss can still offer one reload, and so nothing blocks palace load.
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(CONTEXT_RELOAD_KEY) === 'pending') {
      sessionStorage.setItem(CONTEXT_RELOAD_KEY, 'done');
    }
  } catch (_) {}
  let fadeT = 0;
  let holdT = 0;
  let loadPromise = null;
  let palaceLoadStarted = false;
  let loadOk = null; setupTask = null;
  let loadError = null;
  let H = 1.8;
  let group = null;
  let floorY = 0;
  let approachY = null;
  let colliders = [];
  let lights = [];
  let lightTargets = [];
  const lightCandidates = [];
  let clock = 0;
  let loadEl = null;
  let barFill = null;
  let statusEl = null;
  let pctEl = null;
  let errEl = null;
  let retryBtn = null;
  let debugEl = null;
  let saved = null;
  let assets = null;
  let specs = null;
  let occupant = false;
  let portalFront = 0;
  let portalX = 0;
  let hallLen = 0;
  let hallW = 0;
  let exteriorHidden = false;
  let hallBuilt = false;
  let gpuFlushed = false;
  // Teardown gate before any palace asset work:
  // 0 idle → 1 pause/black → 2 city disposed → 3 GPU flushed → 4 counts verified → 5 assets loading
  let teardownPhase = 0;
  let preTeardownInfo = null;
  let postTeardownInfo = null;
  let warmFrame = false;
  let libraryEntryPending = false;
  let loadStartedAt = 0;
  let loadStage = 0;
  const LOAD_STAGES = ['جاري تحميل القصر الرئيسي', 'جاري تحميل جناح الملوك', 'جاري تحميل المكتبة الكبرى', 'جاري تحميل المعبد الملكي للقمر', 'جاري تجهيز الإضاءة والخامات والمؤثرات', 'جاري تجهيز الكاميرا والموارد المشتركة', 'اكتمل تحميل القصر'];
  let contextWatch = false;
  let lastDoor = false;
  let heroSnap = '—';
  let ramp = null;
  let flames = [];
  let slotModes = [];
  let palaceEnv = null, palaceEnvTarget = null;
  let fireMats = [];
  let lodPacks = [];
  let instanceWallPacks = [];
  let hallShellMeshes = [];
  let hallDecorMeshes = [];
  let propCullList = [];
  let fireList = [];
  let wingRuntime = null;
  let lightAssignAt = 0;
  let overlapNotes = [];
  let propsProbed = false;
  let wingsProbed = false;
  let warmMeshes = null;
  let warmIndex = 0;
  let warmSlow = 0;
  let warmProxy = null;
  let warmProxyI = null;
  let warmScene = null;
  let warmPending = false;
  let liveCompilePending = false;
  let liveCompileDone = false;
  let streamHoldFrames = 0;
  const aniso = { v: 4 };
  const runtimeErrors = [];
  const LOG = [];
  const MARKS = [];
  let paintQueued = false;
  let perfNote = '';
  function mark(msg) {
    MARKS.push(Math.round(performance.now()) + ' ' + msg);
    if (MARKS.length > 240) MARKS.shift();
    note(msg);
  }

  function debugOn() {
    const href = String(location.href || '');
    return /(?:[?&#])debug=1(?:&|#|$)/.test(href);
  }
  function wingArchOpen(side, index) {
    return CONFIG.useWings && ((side < 0 && index === 2) || (side > 0 && (index === 0 || index === 2)));
  }

  function r3Passage(passages) {
    const id = window.SinR3SealedZone?.passageId;
    return passages?.find(p => p.id === id && p.state === 'sealed');
  }

  function inR3Alcove(x, z) {
    return r3Alcove && x >= r3Alcove.back && x <= r3Alcove.front &&
      Math.abs(z - r3Alcove.z) <= r3Alcove.half;
  }

  function note(msg) {
    LOG.push(Math.round(performance.now()) + ' ' + msg);
    if (LOG.length > 50) LOG.shift();
    renderDebug();
  }

  window.addEventListener('error', function (ev) {
    runtimeErrors.push(String(ev.message || 'error') + (ev.filename ? ' @ ' + String(ev.filename).split('/').pop() + ':' + ev.lineno + ':' + ev.colno : ''));
    renderDebug();
  });
  window.addEventListener('unhandledrejection', function (ev) {
    const r = ev.reason;
    runtimeErrors.push('unhandledrejection: ' + (r && (r.stack || r.message) || r));
    renderDebug();
  });

  function dir() { return CONFIG.useOptimizedAssets ? 'ارضيات وسقوف/optimized/' : 'assets/'; }
  function bust(url) { return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + BUILD; }

  function easeInOut(t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  function ensureLoadScreen() {
    if (loadEl) return loadEl;
    const css = document.createElement('style');
    css.textContent = [
      '#palace-load{position:fixed;inset:0;z-index:90;background:#050403;display:flex;align-items:center;justify-content:center;opacity:0;pointer-events:none;color:#f6e8d0}',
      '#palace-load .pl-inner{display:flex;flex-direction:column;align-items:flex-start;gap:14px;width:min(440px,88vw);direction:ltr}',
      '#palace-load .pl-mark{font:700 clamp(48px,12vw,78px)/.9 Georgia,"Times New Roman",serif;letter-spacing:.12em;color:#edcf91;text-shadow:0 3px 18px #000}',
      '#palace-load .pl-sub{font:600 13px/1.4 Georgia,serif;letter-spacing:.22em;color:#d4b783}',
      '#palace-load .pl-bar{width:min(340px,78vw);height:7px;border:1px solid rgba(225,183,111,.72);background:rgba(12,9,7,.85);overflow:hidden}',
      '#palace-load .pl-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#8a5a28,#f1d18d)}',
      '#palace-load .pl-status{font:600 15px/1.6 system-ui,-apple-system,Tahoma,sans-serif;color:#f6e8d0;direction:rtl;width:100%}',
      '#palace-load .pl-pct{font:600 13px/1 Georgia,serif;letter-spacing:.18em;color:#e1b76f}',
      '#palace-load .pl-err{display:none;white-space:pre-wrap;font:14px/1.65 system-ui,Tahoma,sans-serif;color:#ffb4a0;direction:rtl;width:100%}',
      '#palace-load button{display:none;margin-top:4px;padding:12px 22px;border:1px solid #efce87;background:linear-gradient(100deg,#a9783e,#60421f 58%,#241b12);color:#fff2d1;font:700 16px/1 system-ui,sans-serif;cursor:pointer}',
      '#palace-debug{display:none;position:fixed;z-index:140;left:4px;right:4px;bottom:4px;max-height:42vh;overflow:auto;background:rgba(0,0,0,.86);color:#d6ffd0;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;padding:8px;direction:ltr;pointer-events:auto}'
    ].join('\n');
    document.head.appendChild(css);
    loadEl = document.createElement('div');
    loadEl.id = 'palace-load';
    loadEl.innerHTML = '<div class="pl-inner"><div class="pl-mark">SIN</div><div class="pl-sub">THE CURSE OF BABYLON</div><div class="pl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="palace-bar-fill"></i></div><div class="pl-status" id="palace-status">جارٍ تحميل: القصر الملكي</div><div class="pl-pct" id="palace-pct">0%</div><div class="pl-err" id="palace-err"></div><button type="button" id="palace-retry">إعادة المحاولة</button></div>';
    document.body.appendChild(loadEl);
    barFill = loadEl.querySelector('#palace-bar-fill');
    statusEl = loadEl.querySelector('#palace-status');
    pctEl = loadEl.querySelector('#palace-pct');
    errEl = loadEl.querySelector('#palace-err');
    retryBtn = loadEl.querySelector('#palace-retry');
    retryBtn.addEventListener('click', onRetry);
    debugEl = document.createElement('div');
    debugEl.id = 'palace-debug';
    document.body.appendChild(debugEl);
    if (debugOn()) debugEl.style.display = 'block';
    return loadEl;
  }

  function fileURL(pair) {
    const name = CONFIG.useOptimizedAssets ? pair[0] : (pair[1] || pair[0]);
    if (!name) return '';
    const folder = CONFIG.useOptimizedAssets ? 'ارضيات وسقوف/optimized/' : 'assets/';
    return bust(encodeURI(folder + name));
  }

  function makeSpecs() {
    const list = [];
    if (CONFIG.useOptimizedAssets) {
      list.push({ id: 'decoder', key: 'decoder', name: 'meshopt_decoder.js', kind: 'js', url: bust(encodeURI('vendor/meshopt_decoder.js')) });
    }
    ['floor', 'floorOrm', 'floorBorder', 'carpet', 'ceiling', 'back', 'doorWall'].forEach(function (key) {
      const pair = FILES[key];
      const name = CONFIG.useOptimizedAssets ? pair[0] : pair[1];
      list.push({ id: 'tex:' + key, key: key, name: name, kind: 'tex', url: fileURL(pair), linear: key === 'floorOrm' });
    });
    ['wall', 'columns', 'columnsLod', 'brazier', 'brazierLod', 'lion', 'lionLod', 'stairs', 'door', 'props', 'throne'].forEach(function (key) {
      const pair = FILES[key];
      const name = CONFIG.useOptimizedAssets ? pair[0] : pair[1];
      if (!name) return;
      list.push({ id: 'glb:' + key, key: key, name: name, kind: 'glb', url: fileURL(pair), optional: /Lod$/.test(key) || key === 'stairs' || key === 'door' });
    });
    if (CONFIG.useWings && window.SinR3SealedDoor) {
      const url = SinR3SealedDoor.FILE;
      list.push({ id: 'glb:r3-door', key: 'r3Door', name: url.split('/').pop(),
        kind: 'r3-door', url: bust(encodeURI(url)), optional: true });
    }
    list.forEach(function (s) {
      s.status = 'pending'; s.loaded = 0; s.total = 0; s.error = ''; s.attempt = 0; s.buf = null; s.result = null;
      if (s.optional == null) s.optional = false;
    });
    return list;
  }

  function byteTotals() {
    let loaded = 0, total = 0, unknown = 0;
    (specs || []).forEach(function (s) {
      if (!specCounts(s)) return;
      const t = s.total || (s.buf ? s.buf.byteLength : 0);
      const l = s.loaded || 0;
      loaded += l;
      if (t > 0) total += Math.max(t, l);
      else unknown++;
    });
    return { loaded: loaded, total: total, unknown: unknown };
  }

  function progressRatio() {
    if (!specs || !specs.length) return 0;
    const done = specs.filter(function (s) { return s.status === 'loaded' || (s.optional && (s.status === 'skipped' || s.status === 'missing')); }).length;
    const b = byteTotals();
    if (b.total <= 0) return done / specs.length;
    const byteRatio = Math.min(1, b.loaded / b.total);
    if (!b.unknown) return byteRatio;
    return byteRatio * ((specs.length - b.unknown) / specs.length) + (done / specs.length) * (b.unknown / specs.length);
  }

  function specCounts(s) {
    return !(s.optional && (s.status === 'skipped' || s.status === 'missing'));
  }

  function filesReady() {
    return !!specs && specs.length > 0 && specs.every(function (s) {
      if (s.optional && (s.status === 'skipped' || s.status === 'missing')) return true;
      return s.status === 'loaded' && s.result;
    });
  }

  function shownPercent() {
    if (libraryEntryPending && warmFrame && state === 'REVEAL') return 99;
    if (warmFrame && hallBuilt && filesReady()) return 100;
    if (state === 'REVEAL' && warmMeshes && warmMeshes.length) {
      return Math.min(99, 92 + Math.floor((7 * warmIndex) / warmMeshes.length));
    }
    return Math.min(99, Math.floor(progressRatio() * 100));
  }

  function renderUI() {
    ensureLoadScreen();
    const pct = shownPercent();
    if (barFill) barFill.style.width = pct + '%';
    const bar = loadEl.querySelector('.pl-bar');
    if (bar) bar.setAttribute('aria-valuenow', String(pct));
    if (pctEl) pctEl.textContent = pct + '%';
    if (statusEl) {
      if (state === 'FAILED') statusEl.textContent = 'توقف تحميل القصر الملكي';
      else if (state === 'REVEAL') statusEl.textContent = libraryEntryPending && warmFrame
        ? 'جاري تجهيز جناح المكتبة' : 'جاري تجهيز الإضاءة والخامات والمؤثرات';
      else if (filesReady() && !warmFrame) statusEl.textContent = 'جاري تجهيز الكاميرا والموارد المشتركة';
      else if (pct >= 100) statusEl.textContent = LOAD_STAGES[6];
      else statusEl.textContent = LOAD_STAGES[Math.max(0, Math.min(5, loadStage))];
    }
    renderDebug();
  }

  function paint() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(function () { paintQueued = false; renderUI(); });
  }

  function debugText() {
    const elapsed = loadStartedAt ? Math.round(performance.now() - loadStartedAt) : 0;
    const b = byteTotals();
    const lines = [];
    lines.push('build: ' + BUILD);
    lines.push('state: ' + state);
    lines.push('doorOpen: ' + lastDoor);
    lines.push('hero: ' + heroSnap);
    lines.push('elapsed_ms: ' + elapsed);
    lines.push('percent: ' + shownPercent());
    lines.push('hallBuilt: ' + hallBuilt + ' warmFrame: ' + warmFrame + ' loadOk: ' + loadOk);
    lines.push('bytes: ' + b.loaded + '/' + (b.total || '?') + (b.unknown ? ' unknown=' + b.unknown : ''));
    lines.push('perf: ' + (perfNote || '—'));
    lines.push('passages: ' + ((CONFIG.PASSAGES && CONFIG.PASSAGES.length) || 0) + ' ceilingH=' + (CONFIG.hallHeightH || 0).toFixed(2));
    lines.push('slots: ' + (slotModes.length ? slotModes.map(function (s) { return s.id + 'x' + s.count + ':' + s.mode; }).join(' ') : CONFIG.PROPS.map(function (s) { return s.id + 'x' + s.positions.length; }).join(' ')));
    if (overlapNotes.length) lines.push('overlaps: ' + overlapNotes.slice(0, 8).join(' | '));
    lines.push('--- files ---');
    (specs || []).forEach(function (s) {
      lines.push(s.status + ' ' + (s.loaded || 0) + '/' + (s.total || '?') + ' try=' + s.attempt + ' ' + s.url);
      if (s.error) lines.push('  error: ' + s.error);
    });
    lines.push('--- window errors ---');
    if (!runtimeErrors.length) lines.push('(none)');
    runtimeErrors.forEach(function (e) { lines.push(e); });
    lines.push('--- log ---');
    LOG.forEach(function (l) { lines.push(l); });
    lines.push('--- marks ---');
    MARKS.forEach(function (l) { lines.push(l); });
    return lines.join('\n');
  }

  let debugStamp = 0;
  let debugLast = '';
  function renderDebug() {
    if (!debugOn()) return;
    const now = performance.now();
    if (now - debugStamp < 200 && state !== 'FAILED' && state !== 'DONE') return;
    debugStamp = now;
    ensureLoadScreen();
    const text = debugText();
    if (text === debugLast) return;
    debugLast = text;
    debugEl.style.display = 'block';
    debugEl.textContent = text;
  }

  function formatError(err) {
    if (!err) return 'تعذّر بناء القاعة';
    if (typeof err === 'string') return err;
    const name = err.name || 'Error';
    const message = err.message || String(err);
    const stack = err.stack ? String(err.stack).split('\n').slice(0, 6).join('\n') : '';
    return name + ': ' + message + (stack ? '\n' + stack : '');
  }

  function showFail(err) {
    ensureLoadScreen();
    const failed = (specs || []).filter(function (s) { return s.status !== 'loaded'; });
    const lines = [];
    failed.forEach(function (s) {
      if (s.status === 'pending' && !s.error) return;
      lines.push('الملف: ' + s.name + '\n' + (s.error || 'فشل غير معروف'));
    });
    if (err) lines.push(formatError(err));
    if (!lines.length) lines.push('تعذّر بناء القاعة');
    try {
      const snap = window.SinMemoryOverlay && SinMemoryOverlay.sample
        ? SinMemoryOverlay.sample({ renderer: lastContext && lastContext.renderer, scene: lastContext && lastContext.scene })
        : null;
      if (snap) {
        lines.push('mem geo=' + snap.geometries + ' tex=' + snap.textures +
          ' tris=' + Math.round((snap.triangles || 0) / 1000) + 'k' +
          ' cityReleased=' + snap.cityReleased);
      }
    } catch (_) {}
    errEl.style.display = 'block';
    errEl.textContent = lines.join('\n\n');
    retryBtn.style.display = 'inline-block';
    loadEl.style.opacity = '1';
    loadEl.style.pointerEvents = 'auto';
    renderUI();
    note('FAIL ' + lines[0]);
    try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', lines[0]); } catch (_) {}
  }

  function onRetry() {
    if (inR3()) return;
    if (state !== 'FAILED') return;
    if (contextLost) {
      note('retry after context loss — clean page reload');
      try {
        if (sessionStorage.getItem(CONTEXT_RELOAD_KEY) === 'pending') {
          // Already reloaded once this session for a context loss: do not loop.
          if (statusEl) statusEl.textContent = 'أعد فتح الصفحة يدوياً إن لم يُستعد الرسم';
          return;
        }
        sessionStorage.setItem(CONTEXT_RELOAD_KEY, 'pending');
      } catch (_) {}
      try { location.reload(); } catch (_) {}
      return;
    }
    busy = false;
    note('retry');
    errEl.style.display = 'none';
    errEl.textContent = '';
    retryBtn.style.display = 'none';
    (specs || []).forEach(function (s) {
      if (s.status !== 'loaded') {
        s.buf = null; s.result = null; s.loaded = 0; s.total = 0; s.error = ''; s.status = 'pending'; s.attempt = 0;
      }
    });
    if (!filesReady()) assets = null;
    hallBuilt = false;
    warmFrame = false;
    gpuFlushed = false;
    teardownPhase = 0;
    preTeardownInfo = null;
    postTeardownInfo = null;
    warmMeshes = null;
    loadOk = null; setupTask = null;
    loadError = null;
    palaceLoadStarted = false;
    holdT = CONFIG.minBlackHoldSeconds;
    window.__sinEntryBlackout = true;
    state = 'LOADING';
    renderUI();
    startPalaceLoad(lastContext);
  }

  function keepHallTex(t) {
    if (!t) return t;
    if (!t.userData) t.userData = {};
    t.userData.sinKeepCpu = true;
    t.userData.sinHallShell = true;
    return t;
  }
  function srgb(tex) {
    if (!tex) return tex;
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = aniso.v;
    // A GPU-compressed twin carries its own mip levels.
    tex.generateMipmaps = !tex.isCompressedTexture;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    // Never bump version if the CPU image is already gone — that would
    // make Three.js replace the good GPU copy with a 1×1 black default.
    const img = tex.image || (tex.source && tex.source.data);
    if (img) tex.needsUpdate = true;
    return tex;
  }

  function fetchOnce(spec) {
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', spec.url, true);
      xhr.responseType = 'arraybuffer';
      let lastBytes = -1;
      let lastMove = performance.now();
      let settled = false;
      let stalled = false;
      const timer = setInterval(function () {
        if (settled) return;
        if (performance.now() - lastMove >= CONFIG.stallMs) {
          stalled = true;
          try { xhr.abort(); } catch (e) {}
          fail(new Error('توقف التنزيل لأكثر من ٣٠ ثانية — ' + spec.name));
        }
      }, 400);
      function fail(err) {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        reject(err);
      }
      function ok(buf) {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        resolve(buf);
      }
      function bump(n, total) {
        if (n > lastBytes) { lastBytes = n; lastMove = performance.now(); }
        spec.loaded = n;
        if (total > 0) spec.total = total;
        spec.status = 'loading';
        paint();
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 2) return;
        const n = parseInt(xhr.getResponseHeader('Content-Length') || '0', 10);
        if (n > 0 && !(spec.total > 0)) { spec.total = n; paint(); }
      };
      xhr.onprogress = function (e) { bump(e.loaded, e.lengthComputable ? e.total : 0); };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
          bump(xhr.response.byteLength, xhr.response.byteLength);
          ok(xhr.response);
        } else fail(new Error('HTTP ' + xhr.status + ' — ' + spec.name));
      };
      xhr.onerror = function () { fail(new Error('خطأ في الشبكة — ' + spec.name)); };
      xhr.onabort = function () {
        if (stalled) fail(new Error('توقف التنزيل لأكثر من ٣٠ ثانية — ' + spec.name));
        else fail(new Error('انقطع التنزيل — ' + spec.name));
      };
      xhr.send();
    });
  }

  // Strict one-at-a-time GLB/texture fetch+parse to keep peak RAM flat on iOS.
  const MAX_INFLIGHT = 1;
  let inflight = 0;
  const slotQueue = [];
  function acquireSlot() {
    if (inflight < MAX_INFLIGHT) { inflight++; return Promise.resolve(); }
    return new Promise(function (resolve) { slotQueue.push(resolve); });
  }
  function releaseSlot() {
    const next = slotQueue.shift();
    if (next) next();
    else inflight = Math.max(0, inflight - 1);
  }

  // After the GPU has a copy, drop CPU-side ImageBitmap / HTMLImage pixels.
  // Visual-regression fix: the previous version nulled `texture.image` one
  // texture at a time (and from an onUpdate hook), and also for the loose
  // floor/wall/ceiling/carpet pictures. In r187 `texture.image` is the shared
  // `texture.source.data`, so every texture.clone() (tiledMap, carpetSeg,
  // floor/border/back/ceiling maps) and every glTF texture that shares an
  // image source lost its pixels BEFORE it was uploaded. Those textures were
  // bound as the 1x1 empty texture (rgba 0,0,0,0): black albedo, roughness 0
  // and metalness 0 from the zeroed ORM map, a broken normal map — so only
  // the warm-gold environment reflection was left ("gold and black").
  // Now: (1) only parsed glTF results are released (loose pictures are clone
  // templates and keep their pixels), (2) every texture of the glTF is
  // uploaded first, (3) pixels are dropped only for sources whose textures
  // all have a live GPU copy, and (4) nothing is dropped without a renderer.
  const CPU_RELEASE_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'displacementMap', 'lightMap'];
  function textureUploaded(renderer, t) {
    try {
      const p = renderer.properties && renderer.properties.get(t);
      // Match process-memory: any live GL name means the GPU has a copy.
      // Requiring the property version to equal the texture version skipped almost every texture.
      return !!(p && (p.__webglTexture || p.__webglInit));
    } catch (_) { return false; }
  }
  // GPU uploads during palace LOADING used to run synchronously inside
  // settle() — every material of props-set / throne / K1 in one
  // initTexture burst. On WebKit that blocked the main thread for minutes
  // and grew process RSS to ~3.6 GB (the estimator only saw ~98 MB: the
  // extra is the software-GL / ImageBitmap blind spot), which is what
  // jetsams iPhone Safari after palace entry.
  const gpuUploadQ = [];
  const loadProfile = [];
  function collectTextures(root, into) {
    const out = into || [];
    if (!root) return out;
    function add(t) {
      if (!t || !t.isTexture || t.isCompressedTexture || t.isRenderTargetTexture) return;
      if (out.indexOf(t) < 0) out.push(t);
    }
    if (root.isTexture) { add(root); return out; }
    if (!root.traverse) return out;
    root.traverse(function (o) {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      mats.forEach(function (m) {
        if (!m) return;
        CPU_RELEASE_KEYS.forEach(function (k) { add(m[k]); });
        if (m.uniforms) Object.keys(m.uniforms).forEach(function (uk) {
          const v = m.uniforms[uk] && m.uniforms[uk].value;
          if (v && v.isTexture) add(v);
        });
      });
    });
    return out;
  }
  function capCpuTexture(t) {
    if (!t || t.userData?.r3DoorOriginal) return;
    try {
      const deviceMax = (window.SinDevice && SinDevice.detect && SinDevice.detect().maxTextureSize) || 0;
      // These shared palace atlases stay resident while the wings stream.
      // A 4K RGBA atlas costs ~85 MiB with mipmaps. Bound the resident core
      // separately from the room models and the display resolution.
      const max = Math.min(deviceMax, 1536);
      if (max && window.SinDevice && SinDevice.capTexture) SinDevice.capTexture(t, max);
    } catch (_) {}
  }
  function enqueueGpu(root) {
    collectTextures(root, gpuUploadQ);
  }
  // At most budgetMs of initTexture + cap work, then return. Caller yields.
  let pumpStamp = -1;
  function pumpGpuUploads(renderer, budgetMs) {
    renderer = renderer || (lastContext && lastContext.renderer);
    if (!renderer || typeof renderer.initTexture !== 'function') { gpuUploadQ.length = 0; return true; }
    const t0 = performance.now();
    // One pump per animation frame — LOADING tick and the async loader
    // share this gate so we never spend 2×50 ms on the same frame.
    const stamp = Math.floor(t0 / 16);
    if (stamp === pumpStamp) return gpuUploadQ.length === 0;
    pumpStamp = stamp;
    const budget = budgetMs != null ? budgetMs : 50;
    let n = 0;
    while (gpuUploadQ.length && performance.now() - t0 < budget) {
      const t = gpuUploadQ.shift();
      if (!t) continue;
      try { capCpuTexture(t); } catch (_) {}
      try {
        const img = t.image || (t.source && t.source.data);
        const w = img && (img.width || img.naturalWidth) || 0;
        const h = img && (img.height || img.naturalHeight) || 0;
        if (w && Math.max(w, h) > 1024 && !t.userData?.r3DoorOriginal) {
          try { console.warn('[palace load] uncapped tex', w, h); } catch (_) {}
          try { capCpuTexture(t); } catch (_) {}
        }
        if ((t.image || (t.source && t.source.data)) && !textureUploaded(renderer, t)) {
          const tU = performance.now();
          renderer.initTexture(t);
          if (t.userData?.r3DoorOriginal && textureUploaded(renderer, t) && window.SinProcessMemory) {
            t.userData.sinKeepCpu = false;
            SinProcessMemory.dropTextureCpu(t);
          }
          const dtU = performance.now() - tU;
          n++;
          if (dtU > 30) {
            try { console.info('[palace load] initTexture', Math.round(dtU) + 'ms', w, 'x', h, 'mips', !!t.generateMipmaps); } catch (_) {}
          }
          // One expensive upload is enough for this frame — the 50 ms
          // budget cannot preempt a single initTexture, so yield next.
          if (dtU > 16) break;
        }
      } catch (_) {}
      try {
        if (window.SinProcessMemory && SinProcessMemory.dropTextureCpu && textureUploaded(renderer, t)) {
          SinProcessMemory.dropTextureCpu(t);
        }
      } catch (_) {}
    }
    const dt = performance.now() - t0;
    if (n || dt > 20) {
      try { note('gpu pump ' + n + ' tex ' + Math.round(dt) + 'ms q=' + gpuUploadQ.length); } catch (_) {}
    }
    return gpuUploadQ.length === 0;
  }
  function releaseCpuFromObject(root, renderer, opts) {
    if (!root || !root.traverse || !renderer || typeof renderer.initTexture !== 'function') return;
    const upload = !!(opts && opts.upload);
    const bySource = new Map();
    const list = collectTextures(root);
    list.forEach(function (t) {
      capCpuTexture(t);
      if (!t.source) return;
      const arr = bySource.get(t.source) || [];
      if (arr.indexOf(t) < 0) arr.push(t);
      bySource.set(t.source, arr);
    });
    if (upload) {
      list.forEach(function (t) { try { if (t.image) renderer.initTexture(t); } catch (_) {} });
    } else if (!opts || opts.enqueue !== false) {
      list.forEach(function (tex) {
        if (!textureUploaded(renderer, tex) && gpuUploadQ.indexOf(tex) < 0) gpuUploadQ.push(tex);
      });
    }
    // Drop pixels only for sources already on the GPU.
    // Hall floor/ceiling/carpet/back (sinKeepCpu) must keep their CPU
    // image: a later srgb/cap/needsUpdate with a null image would upload
    // the 1×1 black default and the marble, coffered ceiling and throne
    // mural go black on the phone (P3 / memory drain). Also skip any
    // source that still has needsUpdate (pending cap / first upload).
    bySource.forEach(function (arr, source) {
      if (!source.data || !arr.every(function (t) { return textureUploaded(renderer, t); })) return;
      if (arr.some(function (t) { return t.userData && t.userData.sinKeepCpu; })) return;
      if (arr.some(function (t) { return !!t.needsUpdate; })) return;
      try {
        const img = source.data;
        source.data = null;
        arr.forEach(function (t) { try { t.image = null; } catch (_) {} });
        if (img && typeof img.close === 'function') img.close();
      } catch (_) {}
    });
  }

  function drainCpuNow(ctx, tag) {
    if (!ctx || !ctx.renderer) return;
    // Do not walk ctx.scene: it already contains group and the wings, and
    // any leftover outdoor node would make this a multi-minute traverse
    // on WebKit software GL. GPU uploads already ran during LOADING.
    const roots = [group, wingRuntime && wingRuntime.root, ctx.hero];
    for (let i = 0; i < roots.length; i++) {
      if (!roots[i]) continue;
      try { releaseCpuFromObject(roots[i], ctx.renderer, { upload: false, enqueue: false }); } catch (_) {}
      try { if (window.SinProcessMemory) SinProcessMemory.releaseCpuFromObject(roots[i], ctx.renderer, { upload: false }); } catch (_) {}
    }
    if (tag) mark('cpu drain ' + tag);
  }

  function releaseCpuFromResult(result, renderer) {
    if (!result) return;
    // Loose textures (tex/wtex) are cloned per surface at build time and
    // handed to the wings; they must keep their pixels until then — but
    // still cap to maxTextureSize so a 4K bitmap is not held.
    if (result.isTexture) { capCpuTexture(result); enqueueGpu(result); return; }
    const root = result.scene || result;
    collectTextures(root).forEach(capCpuTexture);
    enqueueGpu(root);
    // Never initTexture here: that was the multi-minute main-thread block.
    releaseCpuFromObject(root, renderer, { upload: false });
    try {
      if (window.SinProcessMemory && root) {
        SinProcessMemory.releaseCpuFromObject(root, renderer, { upload: false });
      }
    } catch (_) {}
  }

  function snapshotMeshBudget(tag, ctx) {
    const info = snapshotRendererInfo(ctx || lastContext || {});
    const sample = window.SinMemoryOverlay && SinMemoryOverlay.sample
      ? SinMemoryOverlay.sample({ renderer: (ctx || lastContext || {}).renderer, scene: (ctx || lastContext || {}).scene })
      : null;
    const row = {
      tag: tag,
      at: Date.now(),
      geometries: info.geometries,
      textures: info.textures,
      programs: info.programs,
      calls: info.calls,
      triangles: info.triangles,
      texMB: sample && sample.texMB,
      fps: sample && sample.fps,
      cityReleased: info.cityReleased,
      teardownPhase: teardownPhase
    };
    try {
      window.__sinMeshBudget = window.__sinMeshBudget || {};
      window.__sinMeshBudget[tag] = row;
      if (window.SinMemoryOverlay) SinMemoryOverlay.note('budget', tag + ' draw=' + row.calls + ' tris=' + Math.round((row.triangles || 0) / 1000) + 'k tex=' + row.textures);
    } catch (_) {}
    return row;
  }

  function fetchWithRetry(spec) {
    const waits = [1000, 2000, 4000].slice(0, CONFIG.retries);
    return (async function () {
      let err;
      for (let i = 0; i < waits.length + 1; i++) {
        spec.attempt = i + 1;
        spec.status = 'loading';
        spec.error = '';
        if (i > 0) spec.loaded = 0;
        await acquireSlot();
        let buf = null;
        let failed = false;
        try { buf = await fetchOnce(spec); }
        catch (e) {
          failed = true;
          err = e;
          spec.status = 'failed';
          spec.error = (e && e.message) || String(e);
          note('retry ' + spec.name + ' #' + spec.attempt + ' ' + spec.error);
          paint();
        }
        finally { releaseSlot(); }
        if (!failed) return buf;
        if (i < waits.length) await new Promise(function (r) { setTimeout(r, waits[i]); });
      }
      throw err;
    })();
  }

  // Meshopt buffers are decoded by two background workers (the same WASM
  // decoder, the same bytes): a large room GLB no longer blocks the main
  // thread while it is decompressed during the room's preparation.
  function meshoptWorkers(D, isolatedChapter = false) {
    if (!isolatedChapter && inR3()) return D;
    try {
      if (D && !D.__sinWorkers && typeof D.useWorkers === 'function' && typeof Worker === 'function' && typeof Blob === 'function') {
        D.useWorkers(2);
        D.__sinWorkers = true;
      }
    } catch (_) {}
    return D;
  }
  window.__sinMeshoptWorkers = meshoptWorkers;
  function installDecoder(buf) {
    if (window.MeshoptDecoder && MeshoptDecoder.ready) return MeshoptDecoder.ready.then(function () { return meshoptWorkers(MeshoptDecoder); });
    const code = new TextDecoder().decode(new Uint8Array(buf));
    (0, eval)(code);
    if (!window.MeshoptDecoder) throw new Error('MeshoptDecoder لم يعمل على هذا المتصفح');
    return MeshoptDecoder.ready.then(function () {
      if (MeshoptDecoder.supported === false) throw new Error('MeshoptDecoder غير مدعوم على هذا الجهاز');
      return meshoptWorkers(MeshoptDecoder);
    });
  }

  // Phones with ASTC: the hall surface's pre-encoded twin (ktx2-textures.js)
  // replaces the decoded image — same picture, same size, a quarter of the
  // GPU memory. It was encoded upside down, so flipY stays off.
  function textureFromBytes(buf, name, linear) {
    const twin = window.SinKtx && SinKtx.textureFromBytes(buf, linear);
    if (twin) {
      return twin.then(function (tex) {
        if (!tex) return decodeTextureBytes(buf, name, linear);
        tex.flipY = false;
        tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        tex.anisotropy = aniso.v;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.name = tex.name || name;
        keepHallTex(tex);
        return tex;
      });
    }
    return decodeTextureBytes(buf, name, linear);
  }
  function decodeTextureBytes(buf, name, linear) {
    const mime = /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/webp';
    const blob = new Blob([buf], { type: mime });
    const url = URL.createObjectURL(blob);
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        if (!img.naturalWidth) { reject(new Error('صورة فارغة — ' + name)); return; }
        const tex = new THREE.Texture(img);
        tex.needsUpdate = true;
        if (linear) {
          tex.anisotropy = aniso.v;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
        } else srgb(tex);
        keepHallTex(tex);
        resolve(tex);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('المتصفح رفض الصورة — ' + name));
      };
      img.src = url;
    });
  }

  // Visual-regression fix: restore the pre-upgrade rule. Only a material
  // that is fully metallic WITHOUT a metallic-roughness map is clamped; when
  // the GLB ships an ORM map the authored per-texel metalness is respected.
  // (The 'soften regardless of metalnessMap' override rewrote every stone,
  // wood and gold surface to 0.22 metal to hide what was really the
  // unuploaded-texture bug + the missing PI scale on point lights.)
  function softenPalaceMetal(m) {
    if (!m || !m.isMeshStandardMaterial) return m;
    if ((m.metalness == null || m.metalness >= 0.99) && !m.metalnessMap) {
      m.metalness = 0.3;
      m.roughness = 0.5;
    }
    return m;
  }

  function tuneGLTF(gltf) {
    gltf.scene.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'].forEach(function (k) {
          if (!m[k]) return;
          m[k].userData.palaceShared = true;
          if (k === 'map' || k === 'emissiveMap') srgb(m[k]);
          else { m[k].anisotropy = aniso.v; m[k].needsUpdate = true; }
        });
        m.userData.palaceShared = true;
        softenPalaceMetal(m);
      });
    });
    return gltf;
  }

  function decoderResult() {
    const d = (specs || []).find(function (s) { return s.kind === 'js'; });
    return d && d.result ? d.result : null;
  }

  function waitDecoder() {
    if (!CONFIG.useOptimizedAssets) return Promise.resolve(null);
    const ready = decoderResult();
    if (ready) return Promise.resolve(ready);
    return new Promise(function (resolve, reject) {
      const timer = setInterval(function () {
        const d = (specs || []).find(function (s) { return s.kind === 'js'; });
        if (!d) { clearInterval(timer); reject(new Error('ملف MeshoptDecoder غير موجود')); return; }
        if (d.result) { clearInterval(timer); resolve(d.result); return; }
        if (d.status === 'failed') { clearInterval(timer); reject(new Error(d.error || 'MeshoptDecoder')); }
      }, 40);
    });
  }

  function parseGLB(buf) {
    const loader = new THREE.GLTFLoader();
    return waitDecoder().then(function (dec) {
      if (dec) loader.setMeshoptDecoder(dec);
      return new Promise(function (resolve, reject) {
        loader.parse(buf, '', function (g) { resolve(tuneGLTF(g)); }, function (e) {
          reject(new Error('تعذّر قراءة النموذج — ' + ((e && (e.message || e)) || 'GLB')));
        });
      });
    });
  }

  // Wing models are handed to PalaceWings untouched (no tuneGLTF), exactly as
  // its own GLTFLoader used to read them.
  function parseRawGLB(buf, name) {
    const loader = new THREE.GLTFLoader();
    const label = name || '__parse';
    return waitDecoder().then(function (dec) {
      if (dec) loader.setMeshoptDecoder(dec);
      return new Promise(function (resolve, reject) {
        const tParse = performance.now();
        loader.parse(buf, '', function (res) {
          const dt = performance.now() - tParse;
          try {
            if (dt > (window.__palaceMaxSliceMs || 0)) {
              window.__palaceMaxSliceMs = Math.round(dt);
              window.__palaceMaxSliceName = label;
            }
            loadProfile.push({ name: label, ms: Math.round(dt) });
            console.info('[palace load] parse-done', label, Math.round(dt) + 'ms');
          } catch (_) {}
          resolve(res);
        }, function (e) {
          reject(new Error('تعذّر قراءة النموذج — ' + ((e && (e.message || e)) || 'GLB')));
        });
      });
    });
  }

  let dracoLoaderPromise = null;
  function waitDraco() {
    if (window.THREE && THREE.DRACOLoader) {
      const d = new THREE.DRACOLoader(); d.setDecoderPath('vendor/draco/'); d.setWorkerLimit(2);
      return Promise.resolve(d);
    }
    if (dracoLoaderPromise) return dracoLoaderPromise;
    dracoLoaderPromise = new Promise(function (resolve, reject) {
      const sc = document.createElement('script'); sc.src = 'vendor/draco/DRACOLoader.js';
      sc.onload = function () { try { const d = new THREE.DRACOLoader(); d.setDecoderPath('vendor/draco/'); d.setWorkerLimit(2); resolve(d); } catch (e) { reject(e); } };
      sc.onerror = function () { reject(new Error('DRACOLoader لم يعمل')); };
      document.head.appendChild(sc);
    });
    return dracoLoaderPromise;
  }
  function parseDracoGLB(buf) {
    return Promise.all([waitDecoder(), waitDraco()]).then(function (parts) {
      const loader = new THREE.GLTFLoader(); loader.setDRACOLoader(parts[1]); if (parts[0]) loader.setMeshoptDecoder(parts[0]);
      return new Promise(function (resolve, reject) { loader.parse(buf, '', resolve, reject); });
    });
  }

  // Wing (K1, K2, corridors) files join the palace loading screen so the wings
  // are dressed on the first frame when available. They remain optional so a
  // single slow/broken wing asset cannot block entry to the palace.
  function attachWingSpecs() {
    if (wingsProbed || !CONFIG.useWings || !window.PalaceWings || typeof PalaceWings.assetList !== 'function') return;
    wingsProbed = true;
    PalaceWings.assetList().forEach(function (a) {
      const url = bust(encodeURI(a.url));
      if (specs.some(function (s) { return s.url === url; })) return; // same file as a palace asset: shared below
      specs.push({
        id: 'wing:' + a.url, key: 'wing:' + a.url, name: a.url.split('/').pop(),
        kind: a.kind === 'tex' ? 'wtex' : (a.kind === 'draco' || /طاولة|اثاث/.test(a.url) ? 'wglb-draco' : 'wglb'),
        wingPath: a.url, url: url, optional: !a.required,
        status: 'pending', loaded: 0, total: 0, error: '', attempt: 0, buf: null, result: null
      });
    });
  }

  async function shareWingAssets() {
    if (!wingsProbed || !window.PalaceWings) return;
    const list = PalaceWings.assetList();
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const url = bust(encodeURI(a.url));
      const own = specs.find(function (s) { return s.url === url && !s.wingPath; });
      if (!own || own.wingShared) continue;
      try {
        if (own.result) {
          PalaceWings.provideAsset(a.url, own.result);
          own.wingShared = true;
        } else if (own.buf) {
          PalaceWings.provideAsset(a.url, a.kind === 'tex' ? await textureFromBytes(own.buf, own.name, false) : await parseRawGLB(own.buf, a.url));
          own.wingShared = true;
          own.buf = null;
        }
      } catch (e) { console.warn('تعذّر تجهيز ملف الجناح مسبقاً', a.url, e); }
    }
  }

  async function settle(spec) {
    if (spec.status === 'loaded' && spec.result) return spec.result;
    const t0 = performance.now();
    let tAfterDl = t0, tAfterParse = t0;
    try {
      if (!spec.buf) spec.buf = await fetchWithRetry(spec);
      tAfterDl = performance.now();
      const byteLen = spec.buf ? spec.buf.byteLength : 0;
      try { console.info('[palace load] parse-start', spec.name, spec.kind, byteLen); } catch (_) {}
      if (spec.kind === 'js') spec.result = await installDecoder(spec.buf);
      else if (spec.kind === 'tex') spec.result = await textureFromBytes(spec.buf, spec.name, spec.linear);
      else if (spec.kind === 'wtex') spec.result = await textureFromBytes(spec.buf, spec.name, false);
      else if (spec.kind === 'wglb') spec.result = await parseRawGLB(spec.buf, spec.name);
      else if (spec.kind === 'r3-door') spec.result = await SinR3SealedDoor.prepare(THREE, spec.buf);
      else if (spec.kind === 'wglb-draco') spec.result = await parseDracoGLB(spec.buf);
      else {
        await waitDecoder();
        spec.result = await parseGLB(spec.buf);
      }
      tAfterParse = performance.now();
      // Free the ArrayBuffer immediately after parse/upload — do not keep it
      // until the whole batch finishes (that was a peak-RAM spike on iPhone).
      spec.buf = null;
      const renderer = lastContext && lastContext.renderer;
      if (spec.kind !== 'js') releaseCpuFromResult(spec.result, renderer);
      const tAfterUpload = performance.now();
      spec.timing = {
        downloadMs: Math.round(tAfterDl - t0),
        parseMs: Math.round(tAfterParse - tAfterDl),
        uploadMs: Math.round(tAfterUpload - tAfterParse),
        bytes: byteLen
      };
      try {
        console.info('[palace load]', spec.name, spec.timing);
        const prev = JSON.parse(sessionStorage.getItem('sinLoadTiming') || '[]');
        prev.push(Object.assign({ name: spec.name, kind: spec.kind }, spec.timing));
        sessionStorage.setItem('sinLoadTiming', JSON.stringify(prev.slice(-40)));
      } catch (_) {}
      if (spec.wingPath && window.PalaceWings) PalaceWings.provideAsset(spec.wingPath, spec.result);
      spec.status = 'loaded';
      spec.error = '';
      spec.loaded = byteLen;
      spec.total = byteLen;
      if (spec.optional && spec.kind === 'glb' && spec.result && spec.result.scene) {
        let tris = 0;
        spec.result.scene.traverse(function (o) {
          if (!o.isMesh || !o.geometry) return;
          const g = o.geometry;
          tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        });
        if (tris > CONFIG.maxPropTris) console.warn('الدعامة تتجاوز ٢٠ ألف مثلث', spec.name, Math.round(tris));
      }
      paint();
      return spec.result;
    } catch (err) {
      spec.buf = null;
      spec.status = 'failed';
      spec.error = (err && err.message) || String(err);
      paint();
      throw err;
    }
  }

  function assembleFromSpecs() {
    const tex = {};
    const props = {};
    let payload = 0;
    specs.forEach(function (s) {
      if (s.buf) payload += s.buf.byteLength;
      else if (s.total > 0) payload += s.total;
      if (s.kind === 'tex') tex[s.key] = s.result;
      if (s.optional && s.kind === 'glb' && s.result) props[s.name] = s.result;
    });
    if (payload > CONFIG.maxPalaceBytes) console.warn('حمولة القصر تتجاوز ٢٥ ميجابايت', payload);
    if (payload > 30 * 1024 * 1024) console.warn('حمولة القصر تجاوزت السقف الصلب ٣٠ ميجابايت', payload);
    const grab = function (key) {
      const s = specs.find(function (x) { return x.key === key; });
      return s && s.result ? s.result : null;
    };
    assets = {
      tex: tex,
      wall: grab('wall'),
      columns: grab('columns'),
      columnsLod: grab('columnsLod'),
      brazier: grab('brazier'),
      brazierLod: grab('brazierLod'),
      lion: grab('lion'),
      lionLod: grab('lionLod'),
      stairs: grab('stairs'),
      door: grab('door'),
      r3Door: grab('r3Door'),
      props: grab('props'),
      throne: grab('throne'),
      propFiles: props,
      payload: payload
    };
    return assets;
  }

  function propFileURL(name) {
    const folder = CONFIG.useOptimizedAssets ? 'ارضيات وسقوف/optimized/' : 'ارضيات وسقوف/props/';
    return bust(encodeURI(folder + name));
  }

  async function attachExistingPropSpecs() {
    if (propsProbed) return;
    propsProbed = true;
    const seen = {};
    const jobs = [];
    CONFIG.PROPS.forEach(function (slot) {
      if (!slot.glbPath || seen[slot.glbPath]) return;
      seen[slot.glbPath] = true;
      jobs.push((async function () {
        const url = propFileURL(slot.glbPath);
        let status = 0;
        let len = 0;
        try {
          const res = await fetch(url, { method: 'HEAD' });
          status = res.status;
          len = parseInt(res.headers.get('content-length') || '0', 10);
        } catch (e) {
          console.warn('تعذّر فحص ملف الدعامة', slot.id, slot.glbPath);
          return;
        }
        if (status === 404 || status === 403) {
          console.warn('الدعامة غير موجودة، يُبقى الشكل المؤقت', slot.id, slot.glbPath);
          return;
        }
        if (status < 200 || status >= 300) {
          console.warn('تعذّر فحص الدعامة', slot.id, status, slot.glbPath);
          return;
        }
        if (len > CONFIG.maxPropBytes) console.warn('حجم الدعامة يتجاوز ٣ ميجابايت', slot.glbPath, len);
        specs.push({
          id: 'prop:' + slot.glbPath, key: 'prop:' + slot.glbPath, name: slot.glbPath, kind: 'glb', url: url, optional: true,
          status: 'pending', loaded: 0, total: len, error: '', attempt: 0, buf: null, result: null
        });
      })());
    });
    await Promise.all(jobs);
  }


  let colliderBakePromise = null;
  function loadColliderBake() {
    if (colliderBakePromise) return colliderBakePromise;
    colliderBakePromise = fetch('data/palace-colliders.json?v=20261117l1', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        try { window.__palaceColliderBake = j; } catch (_) {}
        if (window.PalaceWings && typeof PalaceWings.provideBake === 'function') PalaceWings.provideBake(j);
        try { console.info('[palace load] collider-bake-loaded', (j.colliders || []).length, 'boxes'); } catch (_) {}
        return j;
      })
      .catch(function (e) {
        try { console.warn('[palace load] collider-bake-missing', e && e.message); } catch (_) {}
        return null;
      });
    return colliderBakePromise;
  }

  function loadPalaceAssets() {
    if (inR3()) return Promise.reject(new Error('Previous stage retired'));
    // Refuse to parse/create palace assets until outdoor teardown verified.
    if (teardownPhase < 4) {
      const err = new Error('palace load blocked until outdoor teardown (phase ' + teardownPhase + ')');
      note(err.message);
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', err.message); } catch (_) {}
      return Promise.reject(err);
    }
    if (assets && filesReady()) return Promise.resolve(assets);
    if (loadPromise) return loadPromise;
    if (!specs) specs = makeSpecs();
    loadPromise = (async function () {
      if (teardownPhase < 4) throw new Error('palace load blocked mid-flight tear=' + teardownPhase);
      loadStage = 0; paint();
      loadColliderBake();
      await attachExistingPropSpecs();
      attachWingSpecs();
      loadStage = 1; paint();
      // One GLB/texture at a time — never parse the next until the previous
      // ArrayBuffer has been freed.
      function nextFrame() {
        return new Promise(function (r) {
          let done = false;
          const go = function () { if (done) return; done = true; r(); };
          try { requestAnimationFrame(function () { go(); }); } catch (_) {}
          setTimeout(go, 0); // yield to the event loop even if rAF is paused (headless / blocked WebGL)
        });
      }
      for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        try {
          await settle(s);
        } catch (err) {
          if (s.optional) {
            s.status = 'skipped';
            console.warn('فشل تحميل الدعامة، يُبقى الشكل المؤقت', s.name, s.error || (err && err.message) || err);
          } else {
            // Keep going so we can report every failure; throw below.
          }
        }
        s.buf = null;
        try {
          if (s.timing) loadProfile.push(Object.assign({ name: s.name, kind: s.kind }, s.timing));
        } catch (_) {}
        // Yield every asset so a single GLB parse cannot freeze the tab.
        // GPU upload is deferred to the 50 ms pump below — never initTexture
        // the whole hall in this loop.
        try {
          if (window.SinProcessMemory && lastContext) {
            if (s.result) SinProcessMemory.releaseCpuFromObject(s.result.scene || s.result, lastContext.renderer, { upload: false });
            SinProcessMemory.releaseCpuFromObject(lastContext.scene, lastContext.renderer, { upload: false });
          }
        } catch (_) {}
        await nextFrame();
      }
      // Black-screen GPU upload, ≤50 ms per frame. This is the work that
      // previously ran inside settle() and held the main thread for minutes
      // at ~3.6 GB RSS on WebKit.
      {
        const renderer = lastContext && lastContext.renderer;
        specs.forEach(function (s) { if (s.result) enqueueGpu(s.result.scene || s.result); });
        const tUp = performance.now();
        let pumps = 0;
        try { console.info('[palace load] gpu-pump-start q=' + gpuUploadQ.length); } catch (_) {}
        await nextFrame();
        while (!pumpGpuUploads(renderer, 50)) {
          pumps++;
          if (statusEl) statusEl.textContent = 'جارٍ تجهيز القاعة';
          try { paint(); } catch (_) {}
          await nextFrame();
          if (pumps > 2000) break;
        }
        loadProfile.push({ name: '__gpuUpload', uploadMs: Math.round(performance.now() - tUp), pumps: pumps, leftover: gpuUploadQ.length });
        try { window.__palaceLoadProfile = loadProfile.slice(); } catch (_) {}
        try { console.info('[palace load] gpu-pump-end', 'pumps=' + pumps, Math.round(performance.now() - tUp) + 'ms', 'leftover', gpuUploadQ.length); } catch (_) {}
        note('gpu upload done pumps=' + pumps + ' ' + Math.round(performance.now() - tUp) + 'ms');
      }
      loadStage = 4; paint();
      await shareWingAssets();
      loadStage = 5; paint();
      specs.forEach(function (s) { s.buf = null; });
      const failed = specs.filter(function (s) { return !s.optional && (s.status !== 'loaded' || !s.result); });
      if (failed.length) {
        const err = new Error(failed.map(function (s) { return s.name + ': ' + (s.error || 'فشل'); }).join(' | '));
        err.file = failed[0].name;
        throw err;
      }
      const result = assembleFromSpecs();
      loadStage = 6; paint();
      try { snapshotMeshBudget('palace-assets-ready', lastContext); } catch (_) {}
      return result;
    })().catch(function (err) { loadPromise = null; throw err; });
    return loadPromise;
  }

  specs = makeSpecs();

  function mat(map, opts) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ map: map || null, roughness: .86, metalness: .04 }, opts || {}));
    if (map) srgb(map);
    return m;
  }

  function plane(w, h, y, map, ox, oz) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(map));
    g.rotation.x = -Math.PI / 2;
    g.position.set(ox || 0, y, oz || 0);
    g.receiveShadow = true;
    g.castShadow = false;
    return g;
  }

  function tiledMap(src, rx, ry) {
    const map = src.clone();
    srgb(map);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(rx, ry);
    return keepHallTex(map);
  }

  function normalizeColumn(node, targetH) {
    const inner = new THREE.Group();
    inner.add(node.clone(true));
    inner.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    const h = Math.max(0.001, size.y);
    inner.scale.setScalar(targetH / h);
    inner.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(inner);
    const c = b2.getCenter(new THREE.Vector3());
    inner.position.set(-c.x, -b2.min.y, -c.z);
    const outer = new THREE.Group();
    outer.name = node.name || 'column';
    outer.add(inner);
    outer.updateMatrixWorld(true);
    return outer;
  }

  function columnPrefabs(gltf, targetH) {
    let root = null;
    gltf.scene.traverse(o => { if (o.name === 'GLTF_SceneRootNode') root = o; });
    const kids = (root ? root.children : gltf.scene.children).slice();
    const made = kids.map(k => {
      const tmp = k.clone(true);
      tmp.updateMatrixWorld(true);
      const h = new THREE.Box3().setFromObject(tmp).getSize(new THREE.Vector3()).y;
      return { node: k, h };
    }).sort((a, b) => b.h - a.h).slice(0, 4);
    console.info('أعمدة القاعة:', made.map(m => m.node.name + ' h=' + m.h.toFixed(2)).join(' | '));
    return made.map(m => normalizeColumn(m.node, targetH));
  }

  function wrapFitted(obj, targetH) {
    obj.updateMatrixWorld(true);
    const h = Math.max(0.001, new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).y);
    obj.scale.multiplyScalar(targetH / h);
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    const c = b.getCenter(new THREE.Vector3());
    obj.position.x -= c.x;
    obj.position.y -= b.min.y;
    obj.position.z -= c.z;
    const outer = new THREE.Group();
    outer.add(obj);
    return outer;
  }

  function flameSprite() {
    if (!flameSprite.mat) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const r = g.createRadialGradient(32, 28, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,236,190,1)');
      r.addColorStop(.4, 'rgba(255,140,40,.7)');
      r.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      flameSprite.mat = new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    }
    return new THREE.Sprite(flameSprite.mat);
  }

  function addBox(min, max) {
    colliders.push({ minx: min.x, miny: min.y, minz: min.z, maxx: max.x, maxy: max.y, maxz: max.z });
  }

  function releaseCity(scene, hero) {
    if (!scene || scene.userData.cityReleased) return;
    const keptNodes = new Set(), retainedResources = new Set();
    function hold(root) {
      if (!root) return;
      root.traverse(function (o) { keptNodes.add(o); });
    }
    function retainResource(value) { if (value && typeof value === 'object') retainedResources.add(value); }
    function collectResources(root) {
      root.traverse(function (o) {
        retainResource(o.geometry);
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach(function (m) {
          if (!m) return;
          retainResource(m);
          ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','envMap','lightMap','alphaMap','bumpMap','displacementMap'].forEach(function (k) { retainResource(m[k]); });
          if (m.uniforms) Object.keys(m.uniforms).forEach(function (k) { retainResource(m.uniforms[k] && m.uniforms[k].value); });
        });
      });
    }
    // Outside is a one-way phase: after palace entry the player never returns.
    // Trees, gate, courtyard, sky meshes and their textures are torn down so
    // they cannot share GPU memory with the hall. Visual-regression fix: the
    // pre-upgrade interior was lit by the three tagged outdoor lights
    // (hemi / sun / cold fill, userData.keepDuringPalace) and by the outdoor
    // sky PMREM as scene.environment. Dropping them (4de3f03) is what made
    // the palace dark. Keep the lights themselves and retire the exterior
    // PMREM and sun shadow resources in __releaseExteriorStage.
    hold(hero); hold(group);
    scene.traverse(function (o) {
      if (!o.userData || !o.userData.keepDuringPalace) return;
      let root = o;
      while (root.parent && root.parent !== scene) root = root.parent;
      if (root.parent === scene) hold(root);
    });
    scene.children.forEach(function (ch) { if (keptNodes.has(ch) || ch === hero || ch === group) collectResources(ch); });
    retainResource(scene.environment); retainResource(scene.background);
    const drop = scene.children.filter(function (ch) { return !keptNodes.has(ch) && ch !== hero && ch !== group; });
    const geometries = new Set(), materials = new Set(), textures = new Set();
    drop.forEach(function (root) {
      root.traverse(function (o) {
        if (o.isLight && o.shadow && o.shadow.map && o.shadow.map.dispose) {
          try { o.shadow.map.dispose(); o.shadow.map = null; } catch (_) {}
        }
        if (o.geometry) geometries.add(o.geometry);
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach(function (m) {
          if (!m) return; materials.add(m);
          ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','envMap','lightMap','alphaMap','bumpMap','displacementMap'].forEach(function (k) { if (m[k]) textures.add(m[k]); });
          if (m.uniforms) Object.keys(m.uniforms).forEach(function (k) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) textures.add(v); });
        });
      });
    });
    drop.forEach(function (root) { scene.remove(root); });
    geometries.forEach(function (g) { if (!retainedResources.has(g) && !(g.userData && g.userData.palaceShared) && g.dispose) g.dispose(); });
    materials.forEach(function (m) { if (!retainedResources.has(m) && !(m.userData && m.userData.palaceShared) && m.dispose) m.dispose(); });
    textures.forEach(function (t) { if (!retainedResources.has(t) && !(t.userData && t.userData.palaceShared) && t.dispose) t.dispose(); });
    scene.userData.cityReleased = true;
    try {
      window.__releaseExteriorStage?.();
      window.__retireRoyalDoor?.();
    } catch (e) { note('exterior refs ' + (e && e.message || e)); }
    note('city released ' + drop.length + ' roots, ' + geometries.size + ' geometries, ' + materials.size + ' materials, ' + textures.size + ' textures');
    try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('teardown', 'city released g' + geometries.size + ' t' + textures.size); } catch (_) {}
    try {
      if (window.SinProcessMemory) {
        const renderer = (lastContext && lastContext.renderer) || (scene && scene.userData && scene.userData.renderer) || (typeof window !== 'undefined' && window.__R) || null;
        if (SinProcessMemory.purgeOrphanTextures && renderer) {
          const pur = SinProcessMemory.purgeOrphanTextures(renderer, scene);
          note('orphan purge ' + JSON.stringify(pur));
        }
        if (SinProcessMemory.releaseCpuFromObject && renderer) {
          SinProcessMemory.releaseCpuFromObject(scene, renderer, { upload: false });
        }
        const pe = SinProcessMemory.estimate({ scene: scene, renderer: renderer, phase: 'teardown', detail: true });
        note('process after city release ~' + (pe && pe.processMB) + 'MB cpu ' + (pe && pe.cpuMB) + ' gpu ' + (pe && pe.gpuMB) + ' orphans-top ' + (pe && pe.topTextures && pe.topTextures.slice(0, 4).map(function (r) { return r.w + 'x' + r.h + '@' + r.gpuMB; })));
      }
    } catch (_) {}
  }

  function snapshotRendererInfo(ctx) {
    const mem = ctx && ctx.renderer && ctx.renderer.info && ctx.renderer.info.memory;
    const render = ctx && ctx.renderer && ctx.renderer.info && ctx.renderer.info.render;
    const programs = mem && mem.programs;
    return {
      geometries: mem && mem.geometries || 0,
      textures: mem && mem.textures || 0,
      programs: Array.isArray(programs) ? programs.length : (programs || 0),
      calls: render && render.calls || 0,
      triangles: render && render.triangles || 0,
      cityReleased: !!(ctx && ctx.scene && ctx.scene.userData && ctx.scene.userData.cityReleased)
    };
  }

  // dispose() only returns the buffers to the driver. One emptied black frame
  // must render and flush BEFORE any palace asset is created/parsed, or the
  // city and the palace sit in GPU memory together and iOS kills the tab.
  function flushReleasedGPU(ctx) {
    if (!ctx || !ctx.renderer || !ctx.scene || !ctx.camera) return snapshotRendererInfo(ctx);
    try {
      ctx.renderer.shadowMap.enabled = false;
      // Drop any leftover shadow render-target still held by disposed lights.
      ctx.scene.traverse(function (o) {
        if (o.isLight && o.shadow && o.shadow.map && o.shadow.map.dispose) {
          try { o.shadow.map.dispose(); o.shadow.map = null; } catch (_) {}
        }
      });
      try {
        if (ctx.renderer.setClearColor) ctx.renderer.setClearColor(0x000000, 1);
        ctx.renderer.clear(true, true, true);
      } catch (_) {}
      ctx.renderer.render(ctx.scene, ctx.camera);
      if (ctx.renderer.renderLists && ctx.renderer.renderLists.dispose) ctx.renderer.renderLists.dispose();
      const gl = ctx.renderer.getContext && ctx.renderer.getContext();
      if (gl && gl.flush) gl.flush();
      if (gl && gl.finish) {
        try { gl.finish(); } catch (_) {}
      }
      const mem = ctx.renderer.info && ctx.renderer.info.memory;
      if (mem) {
        note('gpu flush info geo=' + mem.geometries + ' tex=' + mem.textures + ' prog=' + (Array.isArray(mem.programs) ? mem.programs.length : (mem.programs || '?')));
        try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('flush', 'geo=' + mem.geometries + ' tex=' + mem.textures); } catch (_) {}
      }
    } catch (e) { note('flush ' + (e && e.message || e)); }
    return snapshotRendererInfo(ctx);
  }

  function beginPalaceAssetLoad(ctx) {
    if (palaceLoadStarted) return;
    // HARD GATE: nothing from the palace may parse/create before teardown verified.
    if (teardownPhase < 4) {
      note('blocked palace load teardownPhase=' + teardownPhase);
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', 'blocked load tear=' + teardownPhase); } catch (_) {}
      return;
    }
    if (!(ctx && ctx.scene && ctx.scene.userData && ctx.scene.userData.cityReleased)) {
      note('blocked palace load: city not released');
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', 'blocked load cityAlive'); } catch (_) {}
      return;
    }
    palaceLoadStarted = true;
    loadStartedAt = performance.now();
    teardownPhase = 5;
    note('palace assets start (after teardown)');
    try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('load', 'palace assets start tear=5'); } catch (_) {}
    loadPalaceAssets().then(function () {
      loadOk = true;
      note('assets ready');
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('load', 'palace assets ready'); } catch (_) {}
    }, function (err) {
      loadError = err;
      loadOk = false;
      note('assets failed ' + (err && err.message));
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', 'assets failed ' + (err && err.message)); } catch (_) {}
    });
  }

  // Drive black → pause → dispose outside → confirm drop → only then load.
  // Returns true while the gate is still working (caller should wait).
  function advanceTeardownGate(ctx) {
    if (teardownPhase >= 5) return false;
    if (teardownPhase === 0) {
      // Pause outdoor work via blackout flag. Do NOT set __holdSim — that
      // early-returns the main loop before PalaceInterior.tick runs.
      window.__sinEntryBlackout = true;
      preTeardownInfo = snapshotRendererInfo(ctx);
      note('teardown pause geo=' + preTeardownInfo.geometries + ' tex=' + preTeardownInfo.textures + ' tris=' + preTeardownInfo.triangles);
      try {
        snapshotMeshBudget('pre-teardown', ctx);
        if (window.SinMemoryOverlay) {
          SinMemoryOverlay.note('teardown', 'pause geo=' + preTeardownInfo.geometries + ' tex=' + preTeardownInfo.textures);
          SinMemoryOverlay.reportHeaviest(ctx.scene, 'pre-teardown');
        }
      } catch (_) {}
      teardownPhase = 1;
      return true;
    }
    if (teardownPhase === 1) {
      try { releaseCity(ctx && ctx.scene, ctx && ctx.hero); }
      catch (e) { note('city release failed ' + (e && e.message || e)); }
      teardownPhase = 2;
      return true;
    }
    if (teardownPhase === 2) {
      flushReleasedGPU(ctx);
      gpuFlushed = true;
      teardownPhase = 3;
      return true;
    }
    if (teardownPhase === 3) {
      // Second emptied frame so renderer.info reflects disposed buffers.
      postTeardownInfo = flushReleasedGPU(ctx);
      const pre = preTeardownInfo || { geometries: 0, textures: 0, triangles: 0 };
      const post = postTeardownInfo || snapshotRendererInfo(ctx);
      const geoDrop = pre.geometries - post.geometries;
      const texDrop = pre.textures - post.textures;
      const released = !!(ctx && ctx.scene && ctx.scene.userData && ctx.scene.userData.cityReleased);
      note('teardown verify released=' + released + ' Δgeo=' + geoDrop + ' Δtex=' + texDrop +
        ' now geo=' + post.geometries + ' tex=' + post.textures);
      try {
        snapshotMeshBudget('post-teardown', ctx);
        if (window.SinMemoryOverlay) {
          SinMemoryOverlay.note('teardown', 'verify Δg=' + geoDrop + ' Δt=' + texDrop + ' released=' + released);
          SinMemoryOverlay.reportHeaviest(ctx.scene, 'post-teardown');
        }
      } catch (_) {}
      // Require cityReleased. Prefer a drop in geo/tex; if WebGL info lags, still proceed
      // once the scene graph is empty of outdoor roots (releaseCity sets the flag).
      if (!released) {
        note('teardown verify FAILED — city still present');
        try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', 'teardown verify failed'); } catch (_) {}
        loadError = new Error('تعذّر تفريغ المدينة قبل تحميل القصر');
        loadOk = false;
        teardownPhase = 4; // allow FAILED path; beginPalaceAssetLoad still blocked by cityReleased
        return true;
      }
      teardownPhase = 4;
      return true;
    }
    if (teardownPhase === 4) {
      beginPalaceAssetLoad(ctx);
      return teardownPhase < 5;
    }
    return false;
  }

  function startPalaceLoad(ctx) {
    // Legacy entry used by retry: kick the gated LOADING path, never load early.
    if (teardownPhase === 0) advanceTeardownGate(ctx);
    else if (teardownPhase >= 4) beginPalaceAssetLoad(ctx);
  }

  let lightsCulled = false;
  const outsideLights = [];
  function cullOutsideLights(scene, on) {
    if (window.__perfLab && window.__perfLab.flags.skipLightWork) return;
    if (!scene) return;
    scene.traverse(function (o) {
      if (!o.isLight) return;
      let p = o.parent, inside = false;
      while (p) {
        if (p === group || p.name === 'PalaceWings') { inside = true; break; }
        p = p.parent;
      }
      if (inside) return;
      if (o.userData._palaceIntensityBase == null) o.userData._palaceIntensityBase = o.intensity;
      o.userData._palaceIntensityTarget = on ? 0 : o.userData._palaceIntensityBase;
      o.userData._palaceCullActive = !!on;
      if (outsideLights.indexOf(o) < 0) outsideLights.push(o);
    });
    lightsCulled = on;
    if (on) {
      let n = 0;
      scene.traverse(function (o) { if (o.isLight && o.intensity > 0) n++; });
      mark('palace lights ' + n);
    }
  }
  function updateOutsideLightFades(dt) {
    if (window.__perfLab && window.__perfLab.flags.skipLightWork) return;
    const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0));
    const k = 1 - Math.exp(-safeDt / 0.28);
    for (let i = outsideLights.length - 1; i >= 0; i--) {
      const o = outsideLights[i], target = o.userData._palaceIntensityTarget;
      if (target == null) { outsideLights.splice(i, 1); continue; }
      o.intensity += (target - o.intensity) * k;
      if (Math.abs(target - o.intensity) < 0.005) {
        o.intensity = target;
        if (!o.userData._palaceCullActive) {
          delete o.userData._palaceIntensityBase;
          delete o.userData._palaceIntensityTarget;
          delete o.userData._palaceCullActive;
          outsideLights.splice(i, 1);
        }
      }
    }
  }

  function holdCull(scene, hero) {
    if (inR3()) return;
    const _tr = (typeof window !== 'undefined' && window.__sinTrace) ? window.__sinTrace : null;
    const _tHc = (_tr && performance.now) ? performance.now() : 0;
    if (!scene || !group) return;
    // After the exterior teardown there are no outdoor meshes left to hide,
    // but the kept outdoor lights (sun / hemi / fill, keepDuringPalace) must
    // still fade to 0 inside exactly as in the pre-upgrade game. The early
    // return used to skip the light cull too, so the 2.6 sun + 0.9 hemi lit
    // the interior (washed-out left wall / floor in the hall).
    const released = !!(scene.userData && scene.userData.cityReleased);
    const on = state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' || state === 'FAILED' || (state === 'DONE' && occupant);
    if (!released) scene.children.forEach(function (ch) {
      if (ch === group || ch === hero || ch.isLight || ch.name === 'SkyPhoto' || ch.name === 'PalaceInterior' || ch.name === 'PalaceWings') return;
      if (on) {
        if (ch.userData._palaceWas == null) ch.userData._palaceWas = ch.visible;
        ch.visible = false;
      } else if (ch.userData._palaceWas != null) {
        ch.visible = ch.userData._palaceWas;
        ch.userData._palaceWas = null;
      }
    });
    const onLights = state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' || state === 'FAILED' || (state === 'DONE' && occupant);
    if (onLights && !lightsCulled) cullOutsideLights(scene, true);
    if (!onLights && lightsCulled) cullOutsideLights(scene, false);
    if (_tr) _tr('holdCull-end');
  }

  function setExteriorVisible(scene, visible) {
    if (CONFIG.disposeExteriorAfterEntry && exteriorHidden) return;
    const ext = scene.getObjectByName('PalaceExterior');
    if (!ext) return;
    ext.visible = visible;
    exteriorHidden = !visible;
  }

  function disposeObject(obj) {
    obj.traverse(o => {
      if (o.geometry && !o.geometry.userData.palaceShared && o.geometry.dispose) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      mats.forEach(m => {
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'envMap'].forEach(k => {
          if (m[k] && m[k].dispose && !m[k].userData.palaceShared) m[k].dispose();
        });
        if (m.dispose && !m.userData.palaceShared) m.dispose();
      });
    });
  }

  function removeGroup(scene) {
    if (wingRuntime && window.PalaceWings) { PalaceWings.dispose(); wingRuntime = null; }
    if (!group) return;
    scene.remove(group);
    disposeObject(group);
    if (palaceEnvTarget) palaceEnvTarget.dispose();
    else if (palaceEnv && palaceEnv.dispose && !palaceEnv.userData.keep) palaceEnv.dispose();
    palaceEnv = palaceEnvTarget = null;
    flameSprite.mat = null;
    group = null;
    r3Door = r3Alcove = r3Entrance = null;
    delete window.__r3DoorTest;
    colliders = [];
    lights = [];
    lightTargets = [];
    ramp = null;
    flames = [];
    fireMats = [];
    lodPacks = []; instanceWallPacks = [];
    fireList = [];
    lightAssignAt = 0;
  }

  const poser = new THREE.Object3D();

  const FIRE_VS = [
    'varying vec2 vUv;',
    'varying float vSeed;',
    'attribute float aSeed;',
    'void main() {',
    '  vUv = uv;',
    '  vSeed = aSeed;',
    '  vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, position.y, 0.0, 1.0)).xyz;',
    '  float sx = length(instanceMatrix[0].xyz);',
    '  vec3 toCam = cameraPosition - center;',
    '  toCam.y = 0.0;',
    '  float dlen = length(toCam);',
    '  vec3 side = dlen > 0.0001 ? vec3(toCam.z, 0.0, -toCam.x) / dlen : vec3(1.0, 0.0, 0.0);',
    '  vec3 worldPos = center + side * position.x * sx;',
    '  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);',
    '}'
  ].join('\n');
  const FIRE_FS = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'varying float vSeed;',
    'uniform float uTime;',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float noise(vec2 p){',
    '  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);',
    '}',
    'float fbm(vec2 p){ float v = 0.0; float a = 0.5; v += a * noise(p); p *= 2.03; a *= 0.5; v += a * noise(p); p *= 2.03; a *= 0.5; v += a * noise(p); p *= 2.03; a *= 0.5; v += a * noise(p); return v; }',
    'void main() {',
    '  vec2 uv = vUv;',
    '  float t = uTime * (0.65 + fract(vSeed) * 0.45);',
    '  float n = fbm(vec2(uv.x * 3.0 + vSeed, uv.y * 2.2 - t));',
    '  float n2 = fbm(vec2(uv.x * 6.0 - t * 0.4, uv.y * 4.0 - t * 1.35));',
    '  float flick = n * 0.65 + n2 * 0.35;',
    '  float width = mix(0.46, 0.07, uv.y);',
    '  width *= mix(0.72, 1.18, flick);',
    '  float dx = abs(uv.x - 0.5);',
    '  float mask = smoothstep(width, width * 0.42, dx);',
    '  float top = smoothstep(1.0, 0.7, uv.y);',
    '  float body = mask * top * smoothstep(0.0, 0.07, uv.y);',
    '  body *= smoothstep(0.12, 0.55, flick + uv.y * 0.22);',
    '  vec3 col = mix(vec3(0.32, 0.02, 0.0), vec3(1.0, 0.28, 0.02), smoothstep(0.0, 0.5, uv.y));',
    '  col = mix(col, vec3(1.0, 0.7, 0.18), smoothstep(0.4, 0.82, 1.0 - uv.y));',
    '  col = mix(col, vec3(1.0, 0.95, 0.8), smoothstep(0.55, 0.95, flick) * (1.0 - uv.y));',
    '  float alpha = body * (0.5 + 0.5 * flick);',
    '  if (alpha < 0.02) discard;',
    '  gl_FragColor = vec4(col, alpha);',
    '}'
  ].join('\n');
  const GLOW_VS = [
    'varying vec2 vUv;',
    'attribute float aSeed;',
    'void main() {',
    '  vUv = uv;',
    '  vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;',
    '  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);',
    '  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);',
    '  float sx = length(instanceMatrix[0].xyz);',
    '  float sy = length(instanceMatrix[1].xyz);',
    '  vec3 worldPos = center + camRight * position.x * sx + camUp * position.y * sy;',
    '  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);',
    '}'
  ].join('\n');
  const GLOW_FS = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'void main() {',
    '  float d = length(vUv - 0.5);',
    '  float a = smoothstep(0.5, 0.0, d);',
    '  a *= a;',
    '  if (a < 0.02) discard;',
    '  gl_FragColor = vec4(1.0, 0.55, 0.18, a * 0.45);',
    '}'
  ].join('\n');
  const EMBER_VS = [
    'attribute float aSeed;',
    'uniform float uTime;',
    'void main() {',
    '  float life = fract(uTime * (0.28 + aSeed * 0.35) + aSeed);',
    '  vec3 p = position;',
    '  float ang = aSeed * 6.28318;',
    '  p.x += cos(ang + life * 3.0) * life * 0.16;',
    '  p.z += sin(ang + life * 2.2) * life * 0.16;',
    '  p.y += life * (0.45 + fract(aSeed * 7.1) * 0.65);',
    '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
    '  gl_PointSize = max(1.0, (1.0 - life) * 12.0 * (7.0 / max(0.25, -mv.z)));',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  const EMBER_FS = [
    'precision mediump float;',
    'void main() {',
    '  float d = length(gl_PointCoord - 0.5);',
    '  if (d > 0.5) discard;',
    '  float a = smoothstep(0.5, 0.05, d);',
    '  gl_FragColor = vec4(1.0, 0.46, 0.12, a);',
    '}'
  ].join('\n');

  function pose(x, y, z, rot, sx, sy, sz) {
    poser.position.set(x, y, z);
    poser.rotation.set(0, rot || 0, 0);
    poser.scale.set(sx, sy, sz);
    poser.updateMatrix();
    return poser.matrix.clone();
  }

  function geoSize(geo) {
    geo.computeBoundingBox();
    return geo.boundingBox.getSize(new THREE.Vector3());
  }

  function recenterGeo(geo) {
    geo.computeBoundingBox();
    const b = geo.boundingBox;
    geo.translate(-(b.min.x + b.max.x) * 0.5, -b.min.y, -(b.min.z + b.max.z) * 0.5);
    geo.computeBoundingBox();
  }

  function prepMesh(gltf) {
    if (!gltf || !gltf.scene) return null;
    gltf.scene.updateMatrixWorld(true);
    let mesh = null;
    gltf.scene.traverse(function (o) { if (!mesh && o.isMesh) mesh = o; });
    if (!mesh) return null;
    const geo = mesh.geometry.clone();
    geo.userData.palaceShared = false;
    geo.applyMatrix4(mesh.matrixWorld);
    recenterGeo(geo);
    return { geo: geo, size: geoSize(geo), material: mesh.material };
  }

  function palaceMat(src) {
    const base = Array.isArray(src) ? src[0] : src;
    const m = base.clone();
    m.userData = Object.assign({}, m.userData, { palaceShared: false });
    softenPalaceMetal(m);
    m.side = THREE.DoubleSide;
    if (palaceEnv) {
      m.envMap = palaceEnv;
      m.envMapIntensity = 0.6;
    }
    return m;
  }

  function addLOD(geo0, mat0, geo1, mat1, matrices, locals, limitH) {
    const n = matrices.length;
    const near = new THREE.InstancedMesh(geo0, mat0, n);
    const far = new THREE.InstancedMesh(geo1, mat1, n);
    near.frustumCulled = false;
    far.frustumCulled = false;
    near.castShadow = far.castShadow = false;
    near.receiveShadow = far.receiveShadow = true;
    for (let i = 0; i < n; i++) near.setMatrixAt(i, matrices[i]);
    near.count = n;
    far.count = 0;
    far.visible = false;
    near.instanceMatrix.needsUpdate = true;
    near.name = 'lod-near';
    far.name = 'lod-far';
    group.add(near, far);
    if (geo0 && !geo0.boundingSphere && geo0.computeBoundingSphere) geo0.computeBoundingSphere();
    if (geo1 && !geo1.boundingSphere && geo1.computeBoundingSphere) geo1.computeBoundingSphere();
    const ns = geo0 && geo0.boundingSphere;
    const fs = geo1 && geo1.boundingSphere;
    lodPacks.push({
      near: near, far: far, matrices: matrices, local: locals, limitH: limitH,
      nearCenter: ns ? ns.center.clone() : new THREE.Vector3(),
      nearRadius: ns ? ns.radius : 1,
      farCenter: fs ? fs.center.clone() : new THREE.Vector3(),
      farRadius: fs ? fs.radius : 1
    });
  }

  function makePalaceEnv(renderer) {
    // Cinematic look: one shared HDR interior environment (cinematic.js) for
    // every palace/wing material, so new assets get correct PBR reflections.
    if (window.SinGfx && SinGfx.interiorEnvironment) { const e = SinGfx.interiorEnvironment(renderer); if (e) return e; }
    return makeCanvasPalaceEnv(renderer);
  }
  function makeCanvasPalaceEnv(renderer) {
    const c = document.createElement('canvas');
    // Original (pre-upgrade) hall probe. The brightened gold probe was a
    // compensation for the PI-dark point lights and is what tinted every
    // texture-less surface gold.
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0, '#100e0c');
    grd.addColorStop(0.4, '#3a2618');
    grd.addColorStop(0.52, '#e39a45');
    grd.addColorStop(0.64, '#5c381f');
    grd.addColorStop(1, '#0c0a09');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = 'rgba(255,214,150,0.95)';
    [[18, 34], [46, 36], [74, 33], [104, 35]].forEach(function (p) {
      g.beginPath();
      g.arc(p[0], p[1], 3.2, 0, 6.283);
      g.fill();
    });
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.encoding = THREE.sRGBEncoding;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    palaceEnvTarget = pmrem.fromEquirectangular(tex);
    pmrem.dispose();
    tex.dispose();
    return palaceEnvTarget.texture;
  }

  function reportMeshMaterials(root, tag) {
    const rows = [];
    if (!root || !root.traverse) return rows;
    root.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m, mi) {
        if (!m) return;
        rows.push({
          mesh: o.name || '(unnamed)',
          mat: mi,
          type: m.type,
          metalness: m.metalness,
          roughness: m.roughness,
          map: !!m.map,
          normalMap: !!m.normalMap,
          emissive: m.emissive ? '#' + m.emissive.getHexString() : null,
          emissiveIntensity: m.emissiveIntensity,
          colorSpace: m.map && m.map.colorSpace,
          side: m.side,
          vertexColors: !!m.vertexColors,
          envMap: !!m.envMap,
          envMapIntensity: m.envMapIntensity
        });
      });
    });
    try {
      console.table(rows.slice(0, 40));
      console.info('[palace materials]', tag, 'n=' + rows.length);
      sessionStorage.setItem('sinPalaceMats', JSON.stringify({ tag: tag, at: Date.now(), rows: rows.slice(0, 60) }));
    } catch (_) {}
    return rows;
  }

  function attachFloorShader(material) {
    material.onBeforeCompile = function (shader) {
      shader.uniforms.slabSize = { value: 1.8 };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPalaceWorld;')
        .replace('#include <project_vertex>', 'vec4 palaceWorldV = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\npalaceWorldV = instanceMatrix * palaceWorldV;\n#endif\npalaceWorldV = modelMatrix * palaceWorldV;\nvPalaceWorld = palaceWorldV.xyz;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPalaceWorld;\nuniform float slabSize;')
        .replace('#include <map_fragment>', [
          '#ifdef USE_MAP',
          'vec4 sampledDiffuseColor = texture2D(map, vMapUv);',
          'vec4 sampledHalf = texture2D(map, vMapUv + vec2(0.5, 0.5));',
          'sampledDiffuseColor = mix(sampledDiffuseColor, sampledHalf, 0.16);',
          'diffuseColor *= sampledDiffuseColor;',
          '#endif',
          '{',
          '  vec2 wp = vPalaceWorld.xz / max(0.001, slabSize);',
          '  vec2 cell = floor(wp);',
          '  vec2 f = fract(wp);',
          '  float jw = 0.028;',
          '  float joint = smoothstep(jw, jw + 0.018, f.x) * smoothstep(jw, jw + 0.018, 1.0 - f.x);',
          '  joint *= smoothstep(jw, jw + 0.018, f.y) * smoothstep(jw, jw + 0.018, 1.0 - f.y);',
          '  float ncell = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);',
          '  vec3 tint = mix(vec3(0.93, 0.90, 0.86), vec3(1.06, 1.02, 0.96), ncell);',
          '  float macro = 0.93 + 0.07 * sin(vPalaceWorld.x * 0.17) * cos(vPalaceWorld.z * 0.11);',
          '  diffuseColor.rgb *= mix(vec3(0.42, 0.38, 0.34), tint, joint) * macro;',
          '}'
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (0.55 + 0.28 * fract(sin(dot(floor(vPalaceWorld.xz / max(0.001, slabSize)), vec2(12.9, 78.2))) * 437.1)), 0.08, 0.36);');
    };
    material.customProgramCacheKey = function () { return 'palaceMarble8'; };
  }

  function instanceCullOn() {
    try { return !(typeof window !== 'undefined' && window.__sinNoInstanceCull); } catch (_) { return true; }
  }
  function cameraFrustum(cam) {
    if (!cam || !cam.projectionMatrix || !cam.matrixWorldInverse) return null;
    try { cam.updateMatrixWorld(); } catch (_) {}
    const fr = cameraFrustum._fr || (cameraFrustum._fr = new THREE.Frustum());
    const m = cameraFrustum._m || (cameraFrustum._m = new THREE.Matrix4());
    m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    fr.setFromProjectionMatrix(m);
    return fr;
  }
  function instanceInFrustum(frustum, worldMat, instMat, geoCenter, geoRadius) {
    const tmp = instanceInFrustum._tmp || (instanceInFrustum._tmp = new THREE.Matrix4());
    const sphere = instanceInFrustum._s || (instanceInFrustum._s = new THREE.Sphere());
    const c = instanceInFrustum._c || (instanceInFrustum._c = new THREE.Vector3());
    tmp.multiplyMatrices(worldMat, instMat);
    c.copy(geoCenter || instanceInFrustum._z || (instanceInFrustum._z = new THREE.Vector3()));
    c.applyMatrix4(tmp);
    const e = tmp.elements;
    const sx = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    const sy = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]);
    const sz = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
    const scale = Math.max(sx, sy, sz, 1e-6);
    sphere.center.copy(c);
    // Conservative: geo sphere * max axis scale, plus a 0.5 m pad so a
    // grazing edge never pops (look must be unchanged).
    sphere.radius = (geoRadius || 1) * scale + 0.5;
    return frustum.intersectsSphere(sphere);
  }
  function compactInstanced(mesh, matrices, worldMat, frustum, geoCenter, geoRadius) {
    if (!mesh || !matrices) return 0;
    let n = 0;
    if (!frustum) {
      n = matrices.length;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, matrices[i]);
    } else {
      for (let i = 0; i < matrices.length; i++) {
        if (instanceInFrustum(frustum, worldMat, matrices[i], geoCenter, geoRadius)) {
          mesh.setMatrixAt(n++, matrices[i]);
        }
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
    return n;
  }

  // Split a hall PlaneGeometry into tiles with tight bounding spheres so
  // frustumCulled can be true without a hall-sized sphere keeping the whole
  // floor/ceiling/mural in the corridor frustum. UVs map to the original
  // 0–1 range so the look is unchanged. A 4 cm overlap hides seams.
  function chunkHallPlane(mesh, segsX, segsY) {
    if (!mesh || !mesh.geometry || !mesh.parent) return mesh;
    try { if (typeof window !== 'undefined' && window.__sinNoShellChunk) return mesh; } catch (_) {}
    const params = mesh.geometry.parameters;
    if (!params || !(params.width > 0) || !(params.height > 0)) {
      try {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      } catch (_) {}
      mesh.frustumCulled = true;
      hallShellMeshes.push(mesh);
      return mesh;
    }
    const W = params.width, Ht = params.height;
    const sx = Math.max(2, segsX || 4), sy = Math.max(2, segsY || 6);
    const parent = mesh.parent;
    const holder = new THREE.Group();
    holder.name = (mesh.name || 'shell') + '-chunks';
    holder.position.copy(mesh.position);
    holder.rotation.copy(mesh.rotation);
    holder.scale.copy(mesh.scale);
    holder.userData.hallShell = true;
    holder.userData.sinKeepVisible = true;
    const overlap = 0.04;
    const mat = mesh.material;
    for (let i = 0; i < sx; i++) {
      for (let j = 0; j < sy; j++) {
        const u0 = i / sx, u1 = (i + 1) / sx;
        const v0 = j / sy, v1 = (j + 1) / sy;
        const cw = (u1 - u0) * W + overlap, ch = (v1 - v0) * Ht + overlap;
        const cx = ((u0 + u1) / 2) * W - W / 2;
        const cy = ((v0 + v1) / 2) * Ht - Ht / 2;
        const g = new THREE.PlaneGeometry(cw, ch);
        const uv = g.attributes.uv;
        for (let k = 0; k < uv.count; k++) {
          const uu = uv.getX(k), vv = uv.getY(k);
          uv.setXY(k, u0 + uu * (u1 - u0), v0 + vv * (v1 - v0));
        }
        uv.needsUpdate = true;
        try { g.computeBoundingBox(); g.computeBoundingSphere(); } catch (_) {}
        const tile = new THREE.Mesh(g, mat);
        tile.position.set(cx, cy, 0);
        tile.name = mesh.name || 'shell-tile';
        tile.userData.hallShell = true;
        tile.userData.sinKeepVisible = true;
        tile.receiveShadow = !!mesh.receiveShadow;
        tile.castShadow = !!mesh.castShadow;
        tile.frustumCulled = true;
        if (mesh.material && mesh.material.polygonOffset) {
          tile.material = mesh.material;
        }
        holder.add(tile);
        hallShellMeshes.push(tile);
      }
    }
    parent.add(holder);
    parent.remove(mesh);
    try { if (mesh.geometry && mesh.geometry.dispose) mesh.geometry.dispose(); } catch (_) {}
    return holder;
  }
  function cameraInHall(cam) {
    if (!cam || !cam.position) return false;
    const lx = cam.position.x - portalX;
    const lz = cam.position.z - portalFront;
    return lz >= -1.2 && lz <= hallLen + 1.6 && Math.abs(lx) <= hallW / 2 + 1.6;
  }
  // True when the camera is in the hall, or an open hall doorway (passage
  // into a wing) intersects the frustum — the only way to actually see the
  // hall from a corridor. Conservative pads so a grazing look never pops
  // or leaves a black void. Used to hide hall *content* (pillars, decor)
  // and off-screen shell when the doorway is behind the camera; the hall
  // group itself stays visible (occupant).
  function hallPortalInFrustum(cam, frustum) {
    try { if (typeof window !== 'undefined' && window.__sinNoPortalCull) return true; } catch (_) {}
    if (cameraInHall(cam)) return true;
    if (!frustum || !group || !CONFIG.PASSAGES || !CONFIG.PASSAGES.length) return true;
    const wp = hallPortalInFrustum._wp || (hallPortalInFrustum._wp = new THREE.Vector3());
    const sphere = hallPortalInFrustum._s || (hallPortalInFrustum._s = new THREE.Sphere());
    let anyOpen = false;
    for (let i = 0; i < CONFIG.PASSAGES.length; i++) {
      const p = CONFIG.PASSAGES[i];
      if (!p || p.state !== 'open') continue;
      anyOpen = true;
      wp.set(p.position[0], (p.height || 4) * 0.5, p.position[2]);
      group.localToWorld(wp);
      const halfW = (p.width || 4) * 0.5, halfH = (p.height || 6) * 0.5;
      // Wide pad (3 m + opening) — iPhone portrait wedge must not miss a door.
      sphere.center.copy(wp);
      sphere.radius = Math.sqrt(halfW * halfW + halfH * halfH) + 3.2;
      if (frustum.intersectsSphere(sphere)) return true;
      if (cam.position.distanceTo(wp) < 14) return true;
    }
    // No open passage recorded: keep the hall (never a black void).
    if (!anyOpen) return true;
    return false;
  }
  function setHallShellVisible(on) {
    for (let i = 0; i < hallShellMeshes.length; i++) {
      const o = hallShellMeshes[i];
      if (o) o.visible = !!on;
    }
  }

  function updateLODs(cam) {
    if (!cam || !group) return;
    group.updateMatrixWorld(true);
    const wp = updateLODs._wp || (updateLODs._wp = new THREE.Vector3());
    const frustum = instanceCullOn() ? cameraFrustum(cam) : null;
    const worldMat = group.matrixWorld;
    for (let p = 0; p < lodPacks.length; p++) {
      const pack = lodPacks[p];
      const lim = (pack.limitH || CONFIG.lodDistanceH) * H;
      const cull = (pack.cullH != null ? pack.cullH : CONFIG.cullDistanceH) * H;
      let ni = 0;
      let fi = 0;
      const nCenter = pack.nearCenter;
      const nRad = pack.nearRadius;
      const fCenter = pack.farCenter;
      const fRad = pack.farRadius;
      for (let i = 0; i < pack.local.length; i++) {
        wp.copy(pack.local[i]);
        group.localToWorld(wp);
        const dist = cam.position.distanceTo(wp);
        if (dist > cull) {
          if (pack.nearState) pack.nearState[i] = false;
          continue; // distance cull: draw neither near nor far LOD
        }
        if (frustum) {
          const rad = Math.max(nRad || 0, fRad || 0);
          const ctr = nCenter || fCenter;
          if (!instanceInFrustum(frustum, worldMat, pack.matrices[i], ctr, rad)) {
            if (pack.nearState) pack.nearState[i] = false;
            continue;
          }
        }
        if (!pack.nearState) pack.nearState = new Array(pack.local.length).fill(false);
        const wasNear = pack.nearState[i];
        const isNear = wasNear ? dist < lim * 1.12 : dist < lim;
        pack.nearState[i] = isNear;
        if (!isNear) pack.far.setMatrixAt(fi++, pack.matrices[i]);
        else pack.near.setMatrixAt(ni++, pack.matrices[i]);
      }
      pack.near.count = ni;
      pack.far.count = fi;
      pack.near.visible = ni > 0;
      pack.far.visible = fi > 0;
      if (ni) pack.near.instanceMatrix.needsUpdate = true;
      if (fi) pack.far.instanceMatrix.needsUpdate = true;
    }
    // Per-instance frustum for wall / back-wall packs (same look, fewer tris).
    if (instanceWallPacks && instanceWallPacks.length) {
      for (let w = 0; w < instanceWallPacks.length; w++) {
        const pack = instanceWallPacks[w];
        compactInstanced(pack.mesh, pack.matrices, worldMat, frustum, pack.center, pack.radius);
      }
    }
    if (frustum && !updateLODs._loggedCull) {
      updateLODs._loggedCull = true;
      try {
        const bits = lodPacks.map(function (pk) {
          return (pk.near && pk.near.name || 'lod') + ' ' + (pk.matrices ? pk.matrices.length : 0) + '->' + ((pk.near && pk.near.count) || 0) + '+' + ((pk.far && pk.far.count) || 0);
        }).concat(instanceWallPacks.map(function (pk) {
          return (pk.mesh && pk.mesh.name || 'wall') + ' ' + (pk.matrices ? pk.matrices.length : 0) + '->' + ((pk.mesh && pk.mesh.count) || 0);
        }));
        console.info('[palace load] instance-cull', bits.join(' | '));
      } catch (_) {}
    }
    // Distance-cull non-instanced prop roots (look unchanged at play distances).
    if (propCullList && propCullList.length) {
      const cullProp = CONFIG.cullDistanceH * H;
      for (let i = 0; i < propCullList.length; i++) {
        const entry = propCullList[i];
        if (!entry || !entry.root) continue;
        const d = cam.position.distanceTo(entry.world);
        entry.root.visible = d <= cullProp * 1.05;
      }
    }
    // Portal cull: if the hall doorway is not in the camera frustum, drop
    // hall interior (pillars, lions, props, fire) and shell tiles. The
    // PalaceInterior group stays visible (occupant). Surfaces in view
    // through an open doorway still render via the branch above.
    const portalOpen = hallPortalInFrustum(cam, frustum);
    updateLODs._portalOpen = portalOpen;
    if (!portalOpen) {
      for (let p = 0; p < lodPacks.length; p++) {
        const pack = lodPacks[p];
        if (!pack) continue;
        if (pack.near) { pack.near.count = 0; pack.near.visible = false; }
        if (pack.far) { pack.far.count = 0; pack.far.visible = false; }
      }
      for (let w = 0; w < instanceWallPacks.length; w++) {
        const pack = instanceWallPacks[w];
        if (pack && pack.mesh) { pack.mesh.count = 0; pack.mesh.visible = false; }
      }
      for (let i = 0; i < propCullList.length; i++) {
        if (propCullList[i] && propCullList[i].root) propCullList[i].root.visible = false;
      }
      for (let i = 0; i < hallDecorMeshes.length; i++) {
        if (hallDecorMeshes[i]) hallDecorMeshes[i].visible = false;
      }
      setHallShellVisible(false);
    } else {
      for (let i = 0; i < hallDecorMeshes.length; i++) {
        if (hallDecorMeshes[i]) hallDecorMeshes[i].visible = true;
      }
      setHallShellVisible(true);
    }
  }

  // When the hero is in a wing room (hops from the hall > 1), drop the
  // hall's high-poly near-LOD InstancedMeshes from the scene and release
  // their GPU geometry. The far-LOD packs stay as a cheap stand-in if the
  // hall is glimpsed through a doorway. Returning to the hall restores
  // the near packs (BufferGeometry.dispose releases GPU only; attributes
  // remain and re-upload on the next draw).
  let hallDeep = false;
  function setDeepWing(deep) {
    deep = !!deep;
    if (hallDeep === deep) return hallDeep;
    hallDeep = deep;
    for (let p = 0; p < lodPacks.length; p++) {
      const pack = lodPacks[p];
      if (!pack || !pack.near) continue;
      if (deep) {
        pack.near.visible = false;
        pack.near.count = 0;
        if (pack.near.parent && !pack._nearParent) {
          pack._nearParent = pack.near.parent;
          pack.near.parent.remove(pack.near);
        }
        try { if (pack.near.geometry && pack.near.geometry.dispose) pack.near.geometry.dispose(); } catch (_) {}
      } else {
        if (pack._nearParent && pack.near.parent !== pack._nearParent) {
          pack._nearParent.add(pack.near);
        }
        pack._nearParent = null;
        if (pack.near.geometry) pack.near.geometry.needsUpdate = true;
      }
    }
    return hallDeep;
  }

  function animateHall(dt, ctx) {
    if (!group) return;
    const _tr = (typeof window !== 'undefined' && window.__sinTrace) ? window.__sinTrace : null;
    const cam = ctx.camera;
    if (cam) updateLODs(cam);
    if (_tr) _tr('animateHall-updateLODs');
    updatePalaceLights(dt, ctx.hero);
    if (_tr) _tr('animateHall-updatePalaceLights');
    if (wingRuntime && window.PalaceWings) PalaceWings.tick(dt, ctx);
    if (_tr) _tr('animateHall-PalaceWings.tick');
  }

  function updatePalaceLights(dt, hero) {
    if (window.__perfLab && window.__perfLab.flags.skipLightWork) return;
    // Lights are assigned once to fixed braziers during build(). Re-ranking them
    // by hero distance (the 4-nearest switcher) made light pools jump on/off and
    // travel across walls while walking. Keep the baked positions/intensities.
    void dt; void hero;
  }


  async function build(ctx) {
    const _y0 = { t: performance.now() };
    function yieldBuild() {
      return new Promise(function (r) {
        let d = false;
        const go = function () { if (!d) { d = true; r(); } };
        try { requestAnimationFrame(go); } catch (_) {}
        setTimeout(go, 0);
      });
    }
    async function yieldSlice(force) {
      if (!force && performance.now() - _y0.t < 45) return;
      try { console.info('[palace load] build-yield', Math.round(performance.now() - _y0.t) + 'ms', force ? 'force' : ''); } catch (_) {}
      await yieldBuild();
      _y0.t = performance.now();
    }
    const W = CONFIG.hallWidthH * H, L = CONFIG.hallLengthH * H;
    let CH = CONFIG.hallHeightH * H;
    const portal = ctx.portal;
    hallW = W;
    hallLen = L;
    portalFront = portal.frontZ;
    portalX = portal.x;
    if (group) removeGroup(ctx.scene);
    group = new THREE.Group();
    group.name = 'PalaceInterior';
    const gy = floorY;
    group.position.set(portal.x, gy, portal.frontZ);
    ctx.scene.add(group);
    const query = new URLSearchParams(location.search);
    // The closed gate stops normal gameplay at the existing alcove. Preserve
    // direct access to already registered R3 areas for the Developer Hub.
    r3Preview = query.get('dev') === '1' &&
      (await window.SinAreas?.get(query.get('level')))?.stage === 'r3';
    if (ctx.renderer && ctx.renderer.shadowMap) ctx.renderer.shadowMap.enabled = false;
    // Fixed light budget from here on (light-rig.js): rooms appearing or
    // leaving the view never change the light layout, so no shader program
    // has to be rebuilt in front of the player.
    try { if (window.SinLightRig) SinLightRig.install(ctx.scene, ctx.renderer); } catch (e) { console.warn('[light-rig] install', e); }
    // Release the exterior once the palace is ready; holdCull already hides it
    // during the transition, and the palace/wings remain retained.
    if (CONFIG.disposeExteriorAfterEntry) {
      try { releaseCity(ctx.scene, ctx.hero); } catch (relErr) { note('release ' + (relErr && relErr.message)); }
    }
    flames = [];
    slotModes = [];
    overlapNotes = [];
    ramp = null;
    lodPacks = []; instanceWallPacks = [];
    hallShellMeshes = []; hallDecorMeshes = [];
    propCullList = [];
    fireList = [];
    fireMats = [];
    lightAssignAt = 0;
    const dummy = new THREE.Object3D();
    const extras = [];
    const pendingWatch = [];
    const tex = assets.tex;
    Object.keys(tex).forEach(function (k) { if (tex[k]) tex[k].userData.palaceShared = true; });
    if (!assets.props) console.warn('مجموعة الأغراض غير محمّلة — القاعة بلا أثاث مفصول.');
    try {
      palaceEnv = ctx.renderer ? makePalaceEnv(ctx.renderer) : null;
      if (palaceEnv) {
        palaceEnv.userData.palaceShared = true;
        // scene.environment stays the outdoor sky PMREM (pre-upgrade look);
        // only when it is missing does the hall probe become the scene IBL.
        if (ctx.scene && !ctx.scene.environment) ctx.scene.environment = palaceEnv;
      }
    } catch (envErr) {
      palaceEnv = null;
      console.warn('تعذّر إنشاء انعكاس القاعة', envErr && envErr.message);
    }

    const stairFootZ = PLAN.stairFootZ * H;
    let platformFrontZ = PLAN.platformFrontZ * H;
    let topY = PLAN.topY * H;
    let throneZ = PLAN.throneZ * H;
    const stepDepth = CONFIG.stairTreadH * H;
    const stepH = CONFIG.stairRiseH * H;
    const stepsN = CONFIG.stairSteps;
    let stairW = CONFIG.stairWidthH * H;
    let stairOuter = stairW * 0.5;

    const wallSrc = prepMesh(assets.wall);
    if (!wallSrc) throw new Error('نموذج الجدارية بلا شبكة');
    if (wallSrc.size.x > wallSrc.size.z) {
      wallSrc.geo.rotateY(Math.PI / 2);
      recenterGeo(wallSrc.geo);
      wallSrc.size = geoSize(wallSrc.geo);
    }
    let n = 3;
    for (let k = 2; k <= 6; k++) {
      const hTry = wallSrc.size.y * ((L / k) / Math.max(1e-4, wallSrc.size.z));
      if (hTry >= 5.5 * H && hTry <= 8 * H) { n = k; break; }
    }
    const moduleLen = L / n;
    const wallScale = moduleLen / Math.max(1e-4, wallSrc.size.z);
    CH = wallSrc.size.y * wallScale;
    if (CH > 8 * H) {
      const fit = (8 * H) / CH;
      CH = 8 * H;
      console.warn('ارتفاع الجدارية مقصوص عند 8H', fit);
    }
    CONFIG.hallHeightH = CH / H;
    const wallThick = wallSrc.size.x * wallScale;
    const halfT = wallThick * 0.5;
    const wallMat = palaceMat(wallSrc.material);
    const wallMats = [];
    const wallLocals = [];
    let sealedWallMatrix = null;
    for (let i = 0; i < n; i++) {
      const zc = (i + 0.5) * moduleLen;
      [-1, 1].forEach(function (side) {
        const x = side < 0 ? (-W / 2 - halfT) : (W / 2 + halfT);
        const scx = side < 0 ? wallScale : -wallScale;
        const matrix = pose(x, -0.05, zc, 0, scx, wallScale, wallScale * 1.08);
        if (side < 0 && i === 0 && CONFIG.useWings && assets.r3Door && window.SinR3SealedZone) {
          sealedWallMatrix = matrix;
          return;
        }
        wallMats.push(matrix);
        wallLocals.push(new THREE.Vector3(x, CH * 0.5, zc));
      });
    }
    const wallsMesh = new THREE.InstancedMesh(wallSrc.geo, wallMat, wallMats.length);
    wallsMesh.name = 'wall-module'; wallsMesh.userData.hallShell = true; wallsMesh.userData.sinKeepVisible = true;
    wallsMesh.frustumCulled = false;
    wallsMesh.castShadow = false;
    wallMats.forEach(function (m, i) { wallsMesh.setMatrixAt(i, m); });
    wallsMesh.instanceMatrix.needsUpdate = true;
    group.add(wallsMesh);
    if (wallSrc.geo && !wallSrc.geo.boundingSphere && wallSrc.geo.computeBoundingSphere) wallSrc.geo.computeBoundingSphere();
    const wallBs = wallSrc.geo && wallSrc.geo.boundingSphere;
    instanceWallPacks.push({
      mesh: wallsMesh, matrices: wallMats,
      center: wallBs ? wallBs.center.clone() : new THREE.Vector3(),
      radius: wallBs ? wallBs.radius : 4
    });
    const wallCount = wallMats.length + Number(!!sealedWallMatrix);
    slotModes.push({ id: 'wall', count: wallCount, mode: 'real' });
    mark('phase walls n=' + wallCount);

    const archW = CONFIG.archWidthRatio * moduleLen;
    const archH = CONFIG.archHeightRatio * CH;
    CONFIG.PASSAGES = [];
    const alcoveMat = new THREE.MeshStandardMaterial({ color: 0x14110e, roughness: 0.96, metalness: 0.02 });
    if (palaceEnv) { alcoveMat.envMap = palaceEnv; alcoveMat.envMapIntensity = 0.15; }
    function inArch(z) {
      for (let i = 0; i < n; i++) {
        if (Math.abs(z - (i + 0.5) * moduleLen) < archW * 0.5 + 0.25 * H) return true;
      }
      return false;
    }
    for (let i = 0; i < n; i++) {
      const zc = (i + 0.5) * moduleLen;
      [-1, 1].forEach(function (side) {
        const depth = 1.15 * H;
        const inner = side * (W / 2);
        const outer = inner + side * wallThick;
        const backX = outer + side * depth;
        const r3 = CONFIG.useWings && side < 0 && i === 0 && window.SinR3SealedZone;
        if (!wingArchOpen(side, i)) {
          const stone = r3 && assets.r3Door?.edgeMaterial;
          const finish = stone || alcoveMat;
          const courses = length => stone ? Math.ceil(length / 0.72) : 1;
          const surface = geometry => stone ? SinR3SealedDoor.stoneSurface(geometry) : geometry;
          const block = (x, y, z) => surface(new THREE.BoxGeometry(x, y, z, courses(x), courses(y), courses(z)));
          if (!stone) {
            const back = new THREE.Mesh(new THREE.PlaneGeometry(archW, archH), alcoveMat);
            back.position.set(backX, archH * 0.5, zc);
            back.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
            back.name = 'passage-back';
            group.add(back);
          }
          if (r3) {
            r3Alcove = { back: backX, front: inner, z: zc, half: archW * 0.41,
              ceiling: archH, floor: 0 };
            if (!stone) extras.push({ min: new THREE.Vector3(backX, 0, zc - archW / 2),
              max: new THREE.Vector3(backX + R3_CLEARANCE, archH, zc + archW / 2), r3Alcove: true });
          }
          const sideGeo = block(depth, archH, 0.08 * H);
          [-1, 1].forEach(function (k) {
            const jamb = new THREE.Mesh(sideGeo, finish);
            jamb.position.set((outer + backX) / 2, archH * 0.5, zc + k * (archW / 2));
            jamb.name = 'passage-jamb';
            group.add(jamb);
            if (r3) {
              // The actual arch is narrower than the nominal passage
              // used by the wing layout. Follow the masonry cut.
              const innerEdge = zc + k * r3Alcove.half;
              const outerEdge = zc + k * (archW / 2 + R3_CLEARANCE);
              extras.push({ min: new THREE.Vector3(backX, 0, Math.min(innerEdge, outerEdge)),
                max: new THREE.Vector3(inner, archH, Math.max(innerEdge, outerEdge)), r3Alcove: true });
            }
          });
          const ceilGeo = block(depth, 0.06 * H, archW);
          const cl = new THREE.Mesh(ceilGeo, finish);
          cl.position.set((outer + backX) / 2, archH, zc);
          cl.name = 'passage-slab';
          // End the passage floor at the wall, flush with the hall marble.
          const floorSpan = Math.abs(backX - inner) + (r3 ? 0 : 0.2 * H);
          const fl = new THREE.Mesh(block(floorSpan, 0.1 * H, archW + 0.2 * H), finish);
          fl.position.set((inner + backX) / 2, r3 ? -0.05 * H : -0.02, zc);
          fl.name = 'passage-slab';
          group.add(fl, cl);
          const span = 0.22 * H;
          const x0 = Math.min(inner, inner - side * span);
          const x1 = Math.max(inner, inner - side * span);
          if (!r3) extras.push({ min: new THREE.Vector3(x0, 0, zc - archW / 2), max: new THREE.Vector3(x1, archH, zc + archW / 2) });
        }
        CONFIG.PASSAGES.push({
          id: 'passage-' + (side < 0 ? 'L' : 'R') + i,
          position: [inner, 0, zc],
          rotY: side < 0 ? Math.PI / 2 : -Math.PI / 2,
          width: archW,
          height: archH,
          state: wingArchOpen(side, i) ? 'open' : (CONFIG.useWings && side < 0 && i === 0 ? 'sealed' : 'closed')
        });
      });
    }

    const sealedPassage = r3Passage(CONFIG.PASSAGES);
    if (sealedPassage && assets.r3Door) {
      r3Door = SinR3SealedDoor.mount(THREE, assets.r3Door, group, sealedPassage);
      if (sealedWallMatrix) {
        const wall = new THREE.Mesh(r3Door.recessWall(wallSrc.geo, sealedWallMatrix), wallMat);
        wall.name = 'R3-RecessedWall';
        wall.userData.hallShell = true;
        wall.userData.sinKeepVisible = true;
        wall.applyMatrix4(sealedWallMatrix);
        group.add(wall);
      }
      if (query.get('r3DoorTest') === '1' && (query.get('dev') === '1' || query.has('startInHall'))) {
        window.__r3DoorTest = {
          state: () => r3Door?.state(),
          open() {
            if (state !== 'DONE' || r3Preview || !r3Door?.open()) return false;
            if (!r3Entrance) {
              const hall = { wallThickness: wallThick, alcoveDepth: 1.15 * H };
              r3Entrance = SinR3SealedZone.mount(THREE, sealedPassage, hall, group.position, { entranceOnly: true });
              group.add(r3Entrance.root);
            }
            r3Entrance.root.visible = true;
            return true;
          },
          entranceReady: () => r3Entrance?.ready(),
          // Capture can step the exact game animation while the follow
          // camera is suspended. This entry exists only in test sessions.
          step: dt => { if (window.__holdSim && state === 'DONE') tickR3Door(dt, ctx.hero); },
          reset: () => window.__holdSim && state === 'DONE' && !!r3Door?.resetForTest(ctx.hero.position)
        };
      }
    }

    const colSrc = prepMesh(assets.columns);
    const colLod = prepMesh(assets.columnsLod) || colSrc;
    if (!colSrc) throw new Error('نموذج الأعمدة بلا شبكة');
    const colH = Math.max(H, CH - 0.05);
    const colScale = colH / Math.max(1e-4, colSrc.size.y);
    const colRad = Math.max(colSrc.size.x, colSrc.size.z) * 0.5 * colScale;
    let colX = W / 2 - colRad - 1.22 * H;
    const minColX = 1.5 * H + colRad + 0.15 * H;
    if (colX < minColX) {
      console.warn('صف الأعمدة زاحم الممر', (colX / H).toFixed(2));
      colX = minColX;
    }
    const aisle = 2 * (colX - colRad);
    if (aisle < 3 * H) console.warn('الممر أضيق من 3H', (aisle / H).toFixed(2));
    const colZs = [];
    for (let i = 0; i <= n; i++) {
      let z = i * moduleLen;
      if (i === 0) z = Math.min(colRad * 0.92, moduleLen * 0.12);
      if (i === n) z = Math.max(L - colRad * 0.92, L - moduleLen * 0.12);
      colZs.push(z);
    }
    for (let i = 0; i < n; i++) {
      const mid = (colZs[i] + colZs[i + 1]) * 0.5;
      const archZ = (i + 0.5) * moduleLen;
      if (Math.abs(mid - archZ) > 0.75 * H) console.warn('قوس بعيد عن منتصف عمودين', i, (mid / H).toFixed(2), (archZ / H).toFixed(2));
    }
    const colMat = palaceMat(colSrc.material);
    const colMatrices = [];
    const colLocals = [];
    colZs.forEach(function (z) {
      [-1, 1].forEach(function (side) {
        const x = side * colX;
        colMatrices.push(pose(x, 0, z, 0, colScale, colScale, colScale));
        colLocals.push(new THREE.Vector3(x, colH * 0.5, z));
        extras.push({ min: new THREE.Vector3(x - colRad * 0.72, 0, z - colRad * 0.72), max: new THREE.Vector3(x + colRad * 0.72, colH, z + colRad * 0.72) });
        pendingWatch.push({ name: 'column', min: new THREE.Vector3(x - colRad, 0, z - colRad), max: new THREE.Vector3(x + colRad, colH, z + colRad) });
      });
    });
    addLOD(colSrc.geo, colMat, colLod.geo === colSrc.geo ? colSrc.geo.clone() : colLod.geo, colMat, colMatrices, colLocals, 5.2);
    slotModes.push({ id: 'column', count: colMatrices.length, mode: 'real' });
    mark('phase columns n=' + colMatrices.length);

    const floorPadX = Math.max(0.5 * H, wallThick * 0.9);
    const floorPadZ = 0.05 * H;
    const marble = keepHallTex(tex.floor.clone());
    srgb(marble);
    marble.wrapS = marble.wrapT = THREE.RepeatWrapping;
    marble.repeat.set((W + floorPadX * 2) / 1.8, (L + floorPadZ * 2) / 1.8);
    const orm = tex.floorOrm ? keepHallTex(tex.floorOrm.clone()) : null;
    if (orm) {
      orm.wrapS = orm.wrapT = THREE.RepeatWrapping;
      orm.repeat.copy(marble.repeat);
    }
    const floorGeo = new THREE.PlaneGeometry(W + floorPadX * 2, L + floorPadZ * 2);
    floorGeo.setAttribute('uv2', floorGeo.attributes.uv);
    const floorMat = new THREE.MeshStandardMaterial({
      map: marble, roughness: 1, metalness: 0.08, roughnessMap: orm, aoMap: orm, aoMapIntensity: 0.7
    });
    if (palaceEnv) { floorMat.envMap = palaceEnv; floorMat.envMapIntensity = 1.35; }
    attachFloorShader(floorMat);
    floorMat.side = THREE.DoubleSide;
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.015, L / 2);
    floor.name = 'floor';
    floor.userData.hallShell = true;
    floor.userData.sinKeepVisible = true;
    floor.receiveShadow = true;
    floor.frustumCulled = true;
    if (floor.geometry && floor.geometry.computeBoundingSphere) floor.geometry.computeBoundingSphere();
    if (floor.geometry && floor.geometry.computeBoundingBox) floor.geometry.computeBoundingBox();
    group.add(floor);
    chunkHallPlane(floor, 4, 8);

    const borderMap = keepHallTex(tex.floorBorder.clone());
    srgb(borderMap);
    borderMap.wrapS = borderMap.wrapT = THREE.RepeatWrapping;
    const borderMat = new THREE.MeshStandardMaterial({ map: borderMap, roughness: 0.72, metalness: 0.08 });
    if (palaceEnv) { borderMat.envMap = palaceEnv; borderMat.envMapIntensity = 0.35; }
    const bw = 0.48 * H;
    function borderStrip(w, len, x, z, alongX) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), borderMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.006 * H, z);
      m.material = borderMat.clone();
      m.material.map = keepHallTex(borderMap.clone());
      srgb(m.material.map);
      m.material.map.wrapS = m.material.map.wrapT = THREE.RepeatWrapping;
      m.material.map.repeat.set(alongX ? w / (1.2 * H) : 1, alongX ? 1 : len / (1.2 * H));
      if (palaceEnv) { m.material.envMap = palaceEnv; m.material.envMapIntensity = 0.35; }
      m.material.polygonOffset = true;
      m.material.polygonOffsetFactor = -1;
      m.material.polygonOffsetUnits = -1;
      m.name = 'floor-border';
      m.userData.hallShell = true;
      m.userData.sinKeepVisible = true;
      m.frustumCulled = true;
      try { m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox(); } catch (_) {}
      hallShellMeshes.push(m);
      group.add(m);
    }
    borderStrip(W, bw, 0, bw / 2, true);
    borderStrip(W - bw * 2, bw, 0, stairFootZ - bw * 0.65, true);
    borderStrip(bw, stairFootZ - bw, -W / 2 + bw / 2, (stairFootZ - bw) / 2, false);
    borderStrip(bw, stairFootZ - bw, W / 2 - bw / 2, (stairFootZ - bw) / 2, false);

    const cw = CONFIG.carpetWidthH * H;
    const carpetSrc = tex.carpet;
    const img = carpetSrc.image || { width: 1067, height: 1809 };
    const iw = img.naturalWidth || img.width || 1067;
    const ih = img.naturalHeight || img.height || 1809;
    const portrait = ih >= iw;
    const tileLen = portrait ? cw * (ih / Math.max(1, iw)) : cw * (iw / Math.max(1, ih));
    function carpetSeg(z0, z1) {
      const len = Math.max(0.2, z1 - z0);
      const map = keepHallTex(carpetSrc.clone());
      srgb(map);
      map.wrapS = THREE.ClampToEdgeWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(1, len / tileLen);
      if (!portrait) { map.rotation = Math.PI / 2; map.center.set(0.5, 0.5); }
      const m = plane(cw, len, 0.012 * H, map, 0, (z0 + z1) / 2);
      m.material.roughness = 0.84;
      m.material.metalness = 0.02;
      m.material.polygonOffset = true;
      m.material.polygonOffsetFactor = -4;
      m.material.polygonOffsetUnits = -4;
      m.name = 'carpet'; m.userData.hallShell = true; m.userData.sinKeepVisible = true;
      return m;
    }
    const carpetEnd = stairFootZ + 0.04 * H;
    const carpetMesh = carpetSeg(0.4 * H, carpetEnd);
    group.add(carpetMesh);
    chunkHallPlane(carpetMesh, 1, 8);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbb9a4, roughness: 0.62, metalness: 0.04 });
    if (palaceEnv) { stoneMat.envMap = palaceEnv; stoneMat.envMapIntensity = 0.28; }
    if (assets.stairs && assets.stairs.scene) {
      const model = assets.stairs.scene.clone(true);
      model.rotation.y = Math.PI;
      const holder = new THREE.Group();
      holder.name = 'stairs';
      const fit = H / 1.8;
      holder.scale.setScalar(fit);
      holder.add(model);
      holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const size = box.getSize(new THREE.Vector3());
      const fitOk = [size.x, size.y, size.z].every(Number.isFinite) && size.y > 0.2 && size.z > 0.2 && size.x > 0.2;
      if (!fitOk) {
        console.warn('قياس الدرج غير صالح — يُبقى الدرج البرمجي', size.x, size.y, size.z);
      } else {
      holder.position.x -= (box.min.x + box.max.x) * 0.5;
      holder.position.y -= box.min.y;
      holder.position.z += stairFootZ - box.min.z;
      model.traverse(function (o) {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        o.frustumCulled = true;
      });
      group.add(holder);
      const rise = size.y * (3.09022 / 4.49554);
      const run = size.z * (7.17277 / 7.45301);
      stairW = size.x * (8.84 / 11.26);
      stairOuter = size.x * 0.5;
      platformFrontZ = stairFootZ + run;
      topY = rise;
      const platBack = L - CONFIG.backMarginH * H;
      throneZ = (platformFrontZ + platBack) * 0.5;
      const stepHalf = stairW * 0.5;
      extras.push({ min: new THREE.Vector3(-stairOuter, 0, stairFootZ), max: new THREE.Vector3(-stepHalf + 0.04 * H, topY + 0.4 * H, platformFrontZ) });
      extras.push({ min: new THREE.Vector3(stepHalf - 0.04 * H, 0, stairFootZ), max: new THREE.Vector3(stairOuter, topY + 0.4 * H, platformFrontZ) });
      }
    }
    if (!group.getObjectByName('stairs')) {
      console.warn('درج.glb غير موجود — يُبقى الدرج البرمجي');
      for (let i = 0; i < stepsN; i++) {
        const zFront = stairFootZ + i * stepDepth;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(stairW, stepH, stepDepth + 0.02 * H), stoneMat);
        mesh.position.set(0, stepH * 0.5 + i * stepH, zFront + stepDepth * 0.5);
        mesh.name = 'step';
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      stairOuter = stairW * 0.5;
    }
    const platLen = Math.max(1.2 * H, (L - 0.08 * H) - platformFrontZ);
    const platform = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.12 * H, platLen), stoneMat);
    platform.position.set(0, topY - 0.06 * H, platformFrontZ + platLen * 0.5);
    platform.name = 'platform';
    platform.receiveShadow = true;
    group.add(platform);
    ramp = { x0: -stairW / 2, x1: stairW / 2, z0: stairFootZ, z1: platformFrontZ, zPlat: L - 0.2 * H, yTop: topY };

    let throneObj;
    if (assets.throne) {
      throneObj = wrapFitted(assets.throne.scene.clone(true), CONFIG.throneHeightH * H);
      throneObj.name = 'throne';
      throneObj.position.set(0, topY, throneZ);
      throneObj.rotation.y = Math.PI;
    } else {
      console.error('عرش البطل.glb غير موجود — وُضع عرش بديل.');
      throneObj = new THREE.Group();
      throneObj.name = 'throne-stand-in';
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.35 * H, 0.42 * H, 1.05 * H), stoneMat);
      seat.position.y = 0.21 * H;
      throneObj.add(seat);
      throneObj.position.set(0, topY, throneZ);
    }
    group.add(throneObj);

    const backImg = tex.back.image || { width: 1536, height: 1024 };
    const bwA = (backImg.naturalWidth || backImg.width || 1536) / Math.max(1, backImg.naturalHeight || backImg.height || 1024);
    let panelH = CH * 0.94;
    let panelW = panelH * bwA;
    if (panelW > W * 0.94) { panelW = W * 0.94; panelH = panelW / bwA; }
    const backMap = keepHallTex(tex.back.clone());
    srgb(backMap);
    const backEmit = keepHallTex(backMap.clone());
    srgb(backEmit);
    const backMat = new THREE.MeshStandardMaterial({
      map: backMap, emissive: new THREE.Color(0xffffff), emissiveMap: backEmit, emissiveIntensity: 0.2,
      roughness: 0.9, metalness: 0.05
    });
    if (palaceEnv) { backMat.envMap = palaceEnv; backMat.envMapIntensity = 0.25; }
    const northFill = new THREE.Mesh(new THREE.PlaneGeometry(W + wallThick * 2 + 0.8, CH + 0.5), new THREE.MeshStandardMaterial({ color: 0x1a140f, roughness: 0.94, metalness: 0.02 }));
    northFill.position.set(0, CH / 2, L + 0.04);
    northFill.rotation.y = Math.PI;
    northFill.name = 'north-wall';
    group.add(northFill);
    const backPanel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), backMat);
    backPanel.position.set(0, 0.04 * H + panelH / 2, L - 0.06);
    backPanel.rotation.y = Math.PI;
    backPanel.name = 'back-relief';
    group.add(backPanel);
    (function fillThroneGaps() {
      const gapW = (W - panelW) * 0.5;
      if (gapW < 0.2 * H) return;
      const overlapSide = 0.7 * H;
      const overlapMural = 0.35 * H;
      const span = gapW + overlapSide + overlapMural;
      const naturalH = span * (wallSrc.size.y / Math.max(1e-4, wallSrc.size.z));
      const rows = Math.max(1, Math.ceil((CH + 0.04) / Math.max(0.35 * H, naturalH)));
      const rowH = (CH + 0.05) / rows;
      const sy = (rowH * 1.04) / wallSrc.size.y;
      const sz = span / wallSrc.size.z;
      const sx = Math.min(wallScale * 0.7, (0.7 * H) / Math.max(1e-4, wallSrc.size.x));
      const thick = wallSrc.size.x * sx;
      const z = L - thick * 0.35;
      const mats = [];
      for (let r = 0; r < rows; r++) {
        const y = r * rowH - 0.04;
        [-1, 1].forEach(function (side) {
          const x = side * (panelW * 0.5 - overlapMural + span * 0.5);
          mats.push(pose(x, y, z, Math.PI / 2, sx, sy, sz));
        });
      }
      const fill = new THREE.InstancedMesh(wallSrc.geo, wallMat, mats.length);
      fill.name = 'back-wall-fill';
      fill.frustumCulled = false;
      fill.castShadow = false;
      mats.forEach(function (m, i) { fill.setMatrixAt(i, m); });
      fill.instanceMatrix.needsUpdate = true;
      group.add(fill);
      if (wallSrc.geo && !wallSrc.geo.boundingSphere && wallSrc.geo.computeBoundingSphere) wallSrc.geo.computeBoundingSphere();
      const fillBs = wallSrc.geo && wallSrc.geo.boundingSphere;
      instanceWallPacks.push({
        mesh: fill, matrices: mats.slice(),
        center: fillBs ? fillBs.center.clone() : new THREE.Vector3(),
        radius: fillBs ? fillBs.radius : 4
      });
      slotModes.push({ id: 'backFill', count: mats.length, mode: 'real' });
      const seamMat = new THREE.MeshStandardMaterial({ color: 0x4a3824, roughness: 0.72, metalness: 0.18 });
      if (palaceEnv) { seamMat.envMap = palaceEnv; seamMat.envMapIntensity = 0.2; }
      [-1, 1].forEach(function (side) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.28, CH + 0.2, 0.28), seamMat);
        seam.position.set(side * (W / 2), (CH + 0.2) * 0.5 - 0.08, L - 0.12);
        seam.name = 'corner-seal';
        group.add(seam);
      });
    })();

    const tile = 3.15 * H;
    const doorMap = tex.doorWall ? tiledMap(tex.doorWall, (W + wallThick * 2) / tile, (CH + 0.4) / tile) : null;
    if (doorMap) doorMap.anisotropy = aniso.v;
    const southMat = new THREE.MeshStandardMaterial({
      map: doorMap, color: doorMap ? 0xfff1d4 : 0x2a241e,
      roughness: 0.58, metalness: 0.22
    });
    if (palaceEnv) { southMat.envMap = palaceEnv; southMat.envMapIntensity = 0.42; }
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(W + wallThick * 2, CH + 0.45, 0.28), southMat);
    southWall.position.set(0, (CH + 0.45) * 0.5 - 0.08, 0.02);
    southWall.name = 'south-wall';
    southWall.receiveShadow = true;
    group.add(southWall);
    if (assets.door && assets.door.scene) {
      const model = assets.door.scene.clone(true);
      model.traverse(function (o) {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.material) {
          // Pre-upgrade door path: keep the authored GLB material (clone only).
          o.material = o.material.clone();
          o.material.side = THREE.DoubleSide;
        }
      });
      const holder = new THREE.Group();
      holder.name = 'entry-door';
      holder.add(model);
      holder.updateMatrixWorld(true);
      let box = new THREE.Box3().setFromObject(holder);
      let size = box.getSize(new THREE.Vector3());
      if (size.z > size.x) {
        model.rotation.y = Math.PI / 2;
        holder.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(holder);
        size = box.getSize(new THREE.Vector3());
      }
      const fitW = Math.max(1.2, portal.width);
      const fitH = Math.min(CH * 0.78, fitW * (size.y / Math.max(0.01, size.x)));
      const s = Math.min(fitW / Math.max(0.01, size.x), fitH / Math.max(0.01, size.y));
      holder.scale.setScalar(s);
      holder.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(holder);
      holder.position.x -= (box.min.x + box.max.x) * 0.5;
      holder.position.y -= box.min.y;
      holder.position.z += 0.28 - box.min.z;
      group.add(holder);
      slotModes.push({ id: 'entryDoor', count: 1, mode: 'real' });
    } else {
      console.warn('مجسم الباب غير موجود — فتحة الدخول مغلقة بجدار فقط');
    }

    const ceilOver = wallThick + 0.4 * H;
    const ceilSpanX = W + ceilOver * 2;
    const ceilSpanZ = L + 0.7 * H;
    const ceilMap = keepHallTex(tex.ceiling.clone());
    srgb(ceilMap);
    ceilMap.wrapS = ceilMap.wrapT = THREE.RepeatWrapping;
    const ceilTile = 4.2 * H;
    ceilMap.repeat.set(ceilSpanX / ceilTile, ceilSpanZ / ceilTile);
    const ceiling = plane(ceilSpanX, ceilSpanZ, CH, ceilMap, 0, L / 2);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = CH - 0.22;
    ceiling.name = 'ceiling';
    ceiling.userData.hallShell = true;
    ceiling.userData.sinKeepVisible = true;
    ceiling.material.color = new THREE.Color(0xffffff);
    ceiling.material.roughness = 0.62;
    ceiling.material.metalness = 0.16;
    ceiling.material.emissive = new THREE.Color(0x3a2a16);
    ceiling.material.emissiveIntensity = 0.08;
    ceiling.material.side = THREE.DoubleSide;
    ceiling.frustumCulled = true;
    if (ceiling.geometry && ceiling.geometry.computeBoundingSphere) ceiling.geometry.computeBoundingSphere();
    if (ceiling.geometry && ceiling.geometry.computeBoundingBox) ceiling.geometry.computeBoundingBox();
    group.add(ceiling);
    chunkHallPlane(ceiling, 4, 8);
    const corniceMat = new THREE.MeshStandardMaterial({ color: 0x8d6840, roughness: 0.62, metalness: 0.28 });
    if (palaceEnv) { corniceMat.envMap = palaceEnv; corniceMat.envMapIntensity = 0.3; }
    const beamH = 0.26 * H;
    const beamT = 0.34 * H;
    function cornice(w, d, x, z) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, beamH, d), corniceMat);
      m.position.set(x, CH - beamH * 0.42, z);
      m.name = 'cornice';
      group.add(m);
    }
    cornice(W + wallThick, beamT, 0, beamT * 0.2);
    cornice(W + wallThick, beamT, 0, L - beamT * 0.2);
    cornice(beamT, L, -W / 2 + beamT * 0.12, L / 2);
    cornice(beamT, L, W / 2 - beamT * 0.12, L / 2);
    mark('phase ceiling');

    const lionSrc = prepMesh(assets.lion);
    const lionLod = prepMesh(assets.lionLod) || lionSrc;
    if (!lionSrc) throw new Error('نموذج الأسد بلا شبكة');
    const lionMat = palaceMat(lionSrc.material);
    const lionMatrices = [];
    const lionLocals = [];
    function addLion(x, y, z, scale, rot, name) {
      lionMatrices.push(pose(x, y, z, rot, scale, scale, scale));
      lionLocals.push(new THREE.Vector3(x, y + lionSrc.size.y * scale * 0.5, z));
      const sx = lionSrc.size.x * scale * 0.5;
      const sz = lionSrc.size.z * scale * 0.5;
      const swap = Math.abs(Math.sin(rot)) > 0.7;
      const hx = swap ? sz : sx;
      const hz = swap ? sx : sz;
      const hy = lionSrc.size.y * scale;
      const box = { name: name, min: new THREE.Vector3(x - hx, y, z - hz), max: new THREE.Vector3(x + hx, y + hy, z + hz) };
      pendingWatch.push(box);
      extras.push({ min: box.min.clone(), max: box.max.clone() });
    }
    const lionH = 4.25;
    const lionS = lionH / Math.max(1e-4, lionSrc.size.y);
    const lionLen = lionSrc.size.z * lionS;
    const carpetHalf = CONFIG.carpetWidthH * H * 0.5;
    const lionCenterX = carpetHalf + 0.42 * H + lionLen * 0.5;
    const lionZ = stairFootZ - 1.2 * H;
    [-1, 1].forEach(function (side) {
      addLion(side * lionCenterX, 0, lionZ, lionS, side < 0 ? Math.PI / 2 : -Math.PI / 2, 'lion');
    });
    const smallS = 2.2 / Math.max(1e-4, lionSrc.size.y);
    [-1, 1].forEach(function (side) {
      addLion(side * 1.65 * H, topY, throneZ + 0.22 * H, smallS, Math.PI, 'lionSmall');
    });
    addLOD(lionSrc.geo, lionMat, lionLod.geo === lionSrc.geo ? lionSrc.geo.clone() : lionLod.geo, lionMat, lionMatrices, lionLocals, 9);
    slotModes.push({ id: 'lion', count: 2, mode: 'real' });
    slotModes.push({ id: 'lionSmall', count: 2, mode: 'real' });

    const brzSrc = prepMesh(assets.brazier);
    const brzLod = prepMesh(assets.brazierLod) || brzSrc;
    if (!brzSrc) throw new Error('نموذج المباخر بلا شبكة');
    const brzMat = palaceMat(brzSrc.material);
    const brzMatrices = [];
    const brzLocals = [];
    function addBrazier(x, z, y, targetMeters, intensity, rot) {
      const s = targetMeters / Math.max(1e-4, brzSrc.size.y);
      brzMatrices.push(pose(x, y, z, rot || 0, s, s, s));
      brzLocals.push(new THREE.Vector3(x, y + targetMeters * 0.5, z));
      const r = Math.max(brzSrc.size.x, brzSrc.size.z) * s * 0.5;
      extras.push({ min: new THREE.Vector3(x - r, y, z - r), max: new THREE.Vector3(x + r, y + targetMeters, z + r) });
      pendingWatch.push({ name: 'brazier', min: new THREE.Vector3(x - r, y, z - r), max: new THREE.Vector3(x + r, y + targetMeters, z + r) });
      fireList.push({ x: x, y: y + targetMeters * 0.66, z: z, intensity: intensity, seed: fireList.length * 1.7 + 0.2 });
    }
    [4.2, 9.0, 13.8, 18.6].forEach(function (zH) {
      [-1, 1].forEach(function (side) {
        addBrazier(side * 2.2 * H, zH * H, 0, 3.05, 1.55, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      });
    });
    [-1, 1].forEach(function (side) {
      const rot = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      addBrazier(side * (stairOuter + 0.55 * H), stairFootZ - 0.35 * H, 0, 3.25, 1.75, rot);
      addBrazier(side * 2.15 * H, platformFrontZ + 0.55 * H, topY, 2.55, 1.4, rot);
    });
    addLOD(brzSrc.geo, brzMat, brzLod.geo === brzSrc.geo ? brzSrc.geo.clone() : brzLod.geo, brzMat, brzMatrices, brzLocals, 7);
    slotModes.push({ id: 'brazier', count: brzMatrices.length, mode: 'real' });

    async function splitProps(gltf) {
      const parts = [];
      if (!gltf || !gltf.scene) return parts;
      gltf.scene.updateMatrixWorld(true);
      const meshes = [];
      gltf.scene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
      if (!meshes.length) return parts;
      if (meshes.length > 2) {
        for (let i = 0; i < meshes.length; i++) {
          const o = meshes[i];
          const geo = o.geometry.clone();
          geo.applyMatrix4(o.matrixWorld);
          recenterGeo(geo);
          parts.push({ geo: geo, size: geoSize(geo), material: o.material, name: o.name || ('part' + i) });
          if ((i & 7) === 7) await yieldSlice();
        }
        return parts;
      }
      const mesh = meshes[0];
      const src = mesh.geometry;
      const index = src.index;
      const posAttr = src.attributes.position;
      if (!index || !posAttr) return parts;
      const nrm = src.attributes.normal;
      const uv = src.attributes.uv;
      const ntri = index.count / 3;
      try { console.info('[palace load] splitProps ntri=' + ntri + ' meshes=' + meshes.length); } catch (_) {}
      const voxel = 0.012;
      const parent = new Uint32Array(ntri);
      for (let i = 0; i < ntri; i++) parent[i] = i;
      function find(a) {
        while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
        return a;
      }
      function union(a, b) {
        const ra = find(a), rb = find(b);
        if (ra !== rb) parent[rb] = ra;
      }
      const cells = new Map();
      const v = new THREE.Vector3();
      const mw = mesh.matrixWorld;
      for (let t = 0; t < ntri; t++) {
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(posAttr, index.getX(t * 3 + k)).applyMatrix4(mw);
          sx += v.x; sy += v.y; sz += v.z;
        }
        const key = Math.floor(sx / 3 / voxel) + ',' + Math.floor(sy / 3 / voxel) + ',' + Math.floor(sz / 3 / voxel);
        const list = cells.get(key);
        if (list) list.push(t);
        else cells.set(key, [t]);
        if ((t & 2047) === 2047) await yieldSlice();
      }
      const cellKeys = Array.from(cells.keys());
      for (let c = 0; c < cellKeys.length; c++) {
        const key = cellKeys[c];
        const tris = cells.get(key);
        for (let i = 1; i < tris.length; i++) union(tris[0], tris[i]);
        const bits = key.split(',');
        const x = parseInt(bits[0], 10), y = parseInt(bits[1], 10), z = parseInt(bits[2], 10);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dz = -1; dz <= 1; dz++) {
              if (!dx && !dy && !dz) continue;
              const nb = cells.get((x + dx) + ',' + (y + dy) + ',' + (z + dz));
              if (nb) union(tris[0], nb[0]);
            }
          }
        }
        if ((c & 255) === 255) await yieldSlice();
      }
      const groups = new Map();
      for (let t = 0; t < ntri; t++) {
        const r = find(t);
        const g = groups.get(r);
        if (g) g.push(t);
        else groups.set(r, [t]);
        if ((t & 2047) === 2047) await yieldSlice();
      }
      let pi = 0;
      const groupList = Array.from(groups.values());
      for (let gi = 0; gi < groupList.length; gi++) {
        const tris = groupList[gi];
        if (tris.length < 40) continue;
        const mapV = new Map();
        const positions = [];
        const normals = [];
        const uvs = [];
        const indices = [];
        function add(vi) {
          let n = mapV.get(vi);
          if (n == null) {
            n = positions.length / 3;
            mapV.set(vi, n);
            v.fromBufferAttribute(posAttr, vi).applyMatrix4(mw);
            positions.push(v.x, v.y, v.z);
            if (nrm) {
              v.fromBufferAttribute(nrm, vi).transformDirection(mw);
              normals.push(v.x, v.y, v.z);
            }
            if (uv) uvs.push(uv.getX(vi), uv.getY(vi));
          }
          indices.push(n);
        }
        for (let ti = 0; ti < tris.length; ti++) {
          const tt = tris[ti];
          add(index.getX(tt * 3));
          add(index.getX(tt * 3 + 1));
          add(index.getX(tt * 3 + 2));
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        if (normals.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        else geo.computeVertexNormals();
        if (uvs.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        recenterGeo(geo);
        const size = geoSize(geo);
        parts.push({ geo: geo, size: size, material: mesh.material, name: 'piece' + (pi++) });
        await yieldSlice();
      }
      try { console.info('[palace load] splitProps parts=' + parts.length); } catch (_) {}
      return parts;
    }
    let propParts = [];
    try { propParts = await splitProps(assets.props); } catch (propErr) { console.warn('فصل الأغراض فشل', propErr); note('props split ' + (propErr && propErr.message)); }
    try { console.info('[palace load] after-split'); } catch (_) {}
    await yieldSlice(true);
    note('props parts=' + propParts.length);
    await yieldSlice(true);
    try { console.info('[palace load] palaceMat'); } catch (_) {}
    const propMat = propParts.length ? palaceMat(propParts[0].material) : null;
    try { console.info('[palace load] palaceMat-done'); } catch (_) {}
    function dropProp(part, x, z, rot, targetH, y) {
      if (!part) return;
      y = y || 0;
      const s = targetH / Math.max(1e-4, part.size.y);
      const mesh = new THREE.Mesh(part.geo, propMat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rot || 0;
      mesh.scale.setScalar(s);
      mesh.name = 'prop-real';
      group.add(mesh);
      const sx = part.size.x * s * 0.5;
      const sz = part.size.z * s * 0.5;
      const swap = Math.abs(Math.sin(rot || 0)) > 0.7;
      const hx = swap ? sz : sx;
      const hz = swap ? sx : sz;
      extras.push({ min: new THREE.Vector3(x - hx, y, z - hz), max: new THREE.Vector3(x + hx, y + targetH, z + hz) });
    }
    function roleOf(size) {
      const thin = Math.min(size.x, size.z);
      const wide = Math.max(size.x, size.z);
      const tall = Math.max(size.y, wide);
      if (thin / tall < 0.26 && size.y > thin * 2.2) return 'banner';
      if (size.y / Math.max(1e-4, wide) < 0.62) return 'low';
      return 'vessel';
    }
    function splitBanner(part) {
      const size = part.size;
      const flat = Math.min(size.x, size.z) / Math.max(size.x, size.y, size.z);
      if (flat > 0.26) return [part];
      const axis = size.x < size.z ? 2 : 0;
      const geo = part.geo;
      const pos = geo.attributes.position;
      const index = geo.index;
      if (!index) return [part];
      const ntri = index.count / 3;
      let min = Infinity, max = -Infinity;
      const cents = new Float32Array(ntri);
      const read = axis === 0 ? function (i) { return pos.getX(i); } : (axis === 1 ? function (i) { return pos.getY(i); } : function (i) { return pos.getZ(i); });
      for (let t = 0; t < ntri; t++) {
        let s = 0;
        for (let k = 0; k < 3; k++) s += read(index.getX(t * 3 + k));
        cents[t] = s / 3;
        if (cents[t] < min) min = cents[t];
        if (cents[t] > max) max = cents[t];
      }
      const bins = 16;
      const hist = new Array(bins).fill(0);
      const span = Math.max(1e-6, max - min);
      for (let t = 0; t < ntri; t++) hist[Math.min(bins - 1, Math.floor((cents[t] - min) / span * bins))]++;
      let gap = 6, gapV = Infinity;
      for (let b = 5; b <= 10; b++) if (hist[b] < gapV) { gapV = hist[b]; gap = b; }
      const avg = (hist[Math.max(0, gap - 1)] + hist[Math.min(bins - 1, gap + 1)]) * 0.5;
      if (!(gapV < avg * 0.4 && avg > 8)) return [part];
      const cut = min + (gap + 0.5) / bins * span;
      function take(side) {
        const mapV = new Map();
        const positions = [], normals = [], uvs = [], indices = [];
        const nrm = geo.attributes.normal, uv = geo.attributes.uv;
        const v = new THREE.Vector3();
        function add(vi) {
          let n = mapV.get(vi);
          if (n == null) {
            n = positions.length / 3;
            mapV.set(vi, n);
            v.fromBufferAttribute(pos, vi);
            positions.push(v.x, v.y, v.z);
            if (nrm) { v.fromBufferAttribute(nrm, vi); normals.push(v.x, v.y, v.z); }
            if (uv) uvs.push(uv.getX(vi), uv.getY(vi));
          }
          indices.push(n);
        }
        for (let t = 0; t < ntri; t++) {
          if (side < 0 ? cents[t] < cut : cents[t] >= cut) {
            add(index.getX(t * 3)); add(index.getX(t * 3 + 1)); add(index.getX(t * 3 + 2));
          }
        }
        if (indices.length < 30) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        if (normals.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        if (uvs.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        g.setIndex(indices);
        recenterGeo(g);
        return { geo: g, size: geoSize(g), material: part.material, name: part.name + (side < 0 ? 'L' : 'R') };
      }
      const a = take(-1), b = take(1);
      return a && b ? [a, b] : [part];
    }
    const banners = [], lows = [], vessels = [];
    try { console.info('[palace load] role-start', propParts.length); } catch (_) {}
    for (let pi = 0; pi < propParts.length; pi++) {
      const part = propParts[pi];
      const role = roleOf(part.size);
      if (role === 'banner') splitBanner(part).forEach(function (b) { banners.push(b); });
      else if (role === 'low') lows.push(part);
      else vessels.push(part);
      await yieldSlice();
    }
    try { console.info('[palace load] role-done banners', banners.length, 'lows', lows.length); } catch (_) {}
    lows.sort(function (a, b) { return (b.size.x * b.size.z) - (a.size.x * a.size.z); });
    vessels.sort(function (a, b) { return b.size.y - a.size.y; });
    const couch = lows[0] || null;
    const chest = lows[1] || lows[0] || null;
    const vase = vessels[0] || null;
    const jar = vessels[1] || vessels[0] || null;
    const pot = vessels.length > 2 ? vessels[vessels.length - 1] : jar;
    function seatOf(part, height) {
      const pos = part.geo.attributes.position;
      const ys = [];
      const step = Math.max(1, Math.floor(pos.count / 700));
      for (let i = 0; i < pos.count; i += step) {
        if (Math.abs(pos.getX(i)) > part.size.x * 0.3 || Math.abs(pos.getZ(i)) > part.size.z * 0.3) continue;
        ys.push(pos.getY(i));
      }
      if (!ys.length) return height * 0.74;
      ys.sort(function (a, b) { return a - b; });
      const y = ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.78))];
      return Math.max(0.2, (y / Math.max(1e-4, part.size.y)) * height - 0.02);
    }
    function fitted(part, height) {
      const s = height / Math.max(1e-4, part.size.y);
      const longIsX = part.size.x >= part.size.z;
      return {
        along: (longIsX ? part.size.x : part.size.z) * s,
        across: (longIsX ? part.size.z : part.size.x) * s,
        rot: longIsX ? Math.PI / 2 : 0
      };
    }
    try { console.info('[palace load] furniture-start'); } catch (_) {}
    if (couch && chest) {
      const stations = 3;
      const z0 = 4.2 * H;
      const z1 = Math.max(z0 + 8, stairFootZ - 1.7 * H);
      const couchH = 1.08, chestH = 1.2, vaseH = 1.9, jarH = 0.78, potH = 0.46;
      const couchFit = fitted(couch, couchH);
      const chestFit = fitted(chest, chestH);
      const carpetEdge = CONFIG.carpetWidthH * H * 0.5;
      for (let s = 0; s < stations; s++) {
        const zc = stations === 1 ? (z0 + z1) * 0.5 : z0 + (z1 - z0) * (s / (stations - 1));
        [-1, 1].forEach(function (side) {
          const couchX = side * (carpetEdge + couchFit.across * 0.5 + 0.42);
          const gap = couchFit.along * 0.58;
          dropProp(couch, couchX, zc - gap, side < 0 ? couchFit.rot : -couchFit.rot, couchH, 0);
          dropProp(couch, couchX, zc + gap, side < 0 ? couchFit.rot : -couchFit.rot, couchH, 0);
          const chestX = side * (Math.abs(couchX) + couchFit.across * 0.5 + 0.55 + chestFit.across * 0.5);
          dropProp(chest, chestX, zc, side < 0 ? chestFit.rot : -chestFit.rot, chestH, 0);
          if (vase) {
            const vaseFit = fitted(vase, vaseH);
            const vaseX = side * (Math.abs(chestX) + chestFit.across * 0.5 + vaseFit.across * 0.5 + 0.28);
            dropProp(vase, vaseX, zc - chestFit.along * 0.15, 0, vaseH, 0);
          }
          if (jar) dropProp(jar, chestX, zc - chestFit.along * 0.12, 0, jarH, seatOf(chest, chestH));
          if (pot && pot !== jar) dropProp(pot, chestX, zc + chestFit.along * 0.12, 0, potH, seatOf(chest, chestH));
        });
      }
      slotModes.push({ id: 'furniture', count: stations * 2, mode: 'arranged' });
    }
    try { console.info('[palace load] furniture-done'); } catch (_) {}
    await yieldSlice(true);
    (function hangBanners() {
      const flags = banners.length ? banners : [];
      if (!flags.length) return;
      const left = flags[0];
      const right = flags[1] || flags[0];
      const bannerH = Math.max(4.2, Math.min(CH * 0.58, CH - topY - 0.7));
      const bottom = topY + 0.1;
      const x = 2.45 * H;
      const z = L - 0.48;
      function hang(part, px) {
        const thinIsX = part.size.x <= part.size.z;
        const face = thinIsX ? part.size.z : part.size.x;
        const sH = bannerH / Math.max(1e-4, part.size.y);
        const sFace = 1.65 / Math.max(1e-4, face);
        const sThin = sH;
        const mesh = new THREE.Mesh(part.geo, propMat);
        if (thinIsX) mesh.scale.set(sThin, sH, sFace);
        else mesh.scale.set(sFace, sH, sThin);
        mesh.rotation.y = thinIsX ? Math.PI / 2 : 0;
        mesh.position.set(px, bottom, z);
        mesh.name = 'throne-banner';
        group.add(mesh);
      }
      hang(left, -x);
      hang(right, x);
      slotModes.push({ id: 'banner', count: 2, mode: 'throne-wall' });
    })();
    if (!propParts.length) slotModes.push({ id: 'propsSheet', count: 0, mode: 'missing' });

    // Intensities tuned for r187 + three-compat (point lights keep author units;
    // hemi/ambient receive ×π only while rendering). Outdoor sun/hemi are zeroed.
    try { console.info('[palace load] banners-done'); } catch (_) {}
    await yieldSlice(true);
    // Throne-hall look (user reference): warm golden-amber fill, hall only.
    // Intensities are authored here; cinematic.js leaves PalaceHall* colors
    // and gains alone so rooms/corridors stay on the existing look.
    const hemi = new THREE.HemisphereLight(0xffe8c0, 0x6a3e1c, 0.52);
    hemi.name = 'PalaceHallHemi';
    group.add(hemi);
    const fill = new THREE.AmbientLight(0xffd0a4, 0.14);
    fill.name = 'PalaceHallAmbient';
    group.add(fill);
    lights = [];
    for (let i = 0; i < CONFIG.lightCount; i++) {
      const pl = new THREE.PointLight(0xffb15a, 0, 12 * H, 2);
      pl.castShadow = false;
      pl.position.set(0, 2.2 * H, L * 0.45);
      pl.name = 'PalaceHallPoint' + i;
      group.add(pl);
      lights.push(pl);
    }
    // One unshadowed window key — cheap, hall-only, not in the 8-point budget.
    const windowSun = new THREE.DirectionalLight(0xffe0a8, 0.62);
    windowSun.name = 'PalaceHallWindowSun';
    windowSun.castShadow = false;
    windowSun.position.set(-W * 0.18, CH * 0.98, L * 0.12);
    windowSun.target.position.set(0, 0.35 * H, L * 0.70);
    group.add(windowSun);
    group.add(windowSun.target);
    try { console.info('[palace load] lights-done'); } catch (_) {}
    console.info('قاعة', n, 'وحدات، ارتفاع', (CH / H).toFixed(2), 'H، مباخر', brzMatrices.length, 'أقواس', CONFIG.PASSAGES.length);
    await yieldSlice(true);


    function buildHallLightShafts() {
      // Cheap additive billboards from the high side windows. One instanced
      // draw, no shadows, hall group only — rooms and corridors are untouched.
      const vs = 'varying vec2 vUv;\nvoid main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
      const fs = [
        'varying vec2 vUv;',
        'uniform float uTime;',
        'void main(){',
        '  float beam = smoothstep(0.0,0.20,vUv.x)*smoothstep(1.0,0.80,vUv.x);',
        '  float fall = pow(max(0.0,1.0-vUv.y),1.25);',
        '  float dust = 0.88+0.12*sin(uTime*0.31+vUv.y*9.0);',
        '  float a = beam*fall*0.26*dust;',
        '  gl_FragColor = vec4(1.0,0.84,0.52,a);',
        '}'
      ].join('\n');
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: vs, fragmentShader: fs,
        transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide
      });
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.translate(0, -0.5, 0);
      const mesh = new THREE.InstancedMesh(geo, mat, 6);
      mesh.name = 'hall-light-shafts';
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      const dummy = new THREE.Object3D();
      const zs = [0.20, 0.42, 0.64];
      let i = 0;
      for (let side = -1; side <= 1; side += 2) {
        for (let k = 0; k < zs.length; k++) {
          dummy.position.set(side * (W * 0.36), CH * 0.93, L * zs[k]);
          dummy.scale.set(1.25 * H, CH * 0.82, 1);
          dummy.rotation.set(side * 0.16, 0, side * 0.28);
          dummy.updateMatrix();
          mesh.setMatrixAt(i++, dummy.matrix);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
      hallDecorMeshes.push(mesh);
      fireMats.push(mat);
    }

    function buildFires() {
      if (!fireList.length) return;
      const layers = [
        { w: 0.16 * H, h: 0.32 * H, seed: 0 },
        { w: 0.26 * H, h: 0.48 * H, seed: 2.3 },
        { w: 0.36 * H, h: 0.62 * H, seed: 5.1 }
      ];
      const count = fireList.length * layers.length;
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.translate(0, 0.5, 0);
      const seeds = new Float32Array(count);
      const matrices = new Array(count);
      let si = 0;
      layers.forEach(function (layer) {
        fireList.forEach(function (f, i) {
          seeds[si] = f.seed + layer.seed;
          matrices[si] = pose(f.x, f.y, f.z, 0, layer.w, layer.h, 1);
          si++;
        });
      });
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      const fireMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: FIRE_VS,
        fragmentShader: FIRE_FS,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const fireMesh = new THREE.InstancedMesh(geo, fireMat, count);
      fireMesh.name = 'fire';
      fireMesh.frustumCulled = false;
      fireMesh.renderOrder = 2;
      matrices.forEach(function (m, i) { fireMesh.setMatrixAt(i, m); });
      fireMesh.instanceMatrix.needsUpdate = true;
      group.add(fireMesh);
      hallDecorMeshes.push(fireMesh);
      fireMats.push(fireMat);

      const per = 8;
      const en = fireList.length * per;
      const epos = new Float32Array(en * 3);
      const eseed = new Float32Array(en);
      fireList.forEach(function (f, fi) {
        for (let k = 0; k < per; k++) {
          const ei = fi * per + k;
          epos[ei * 3] = f.x;
          epos[ei * 3 + 1] = f.y;
          epos[ei * 3 + 2] = f.z;
          eseed[ei] = (fi * 0.17 + k * 0.13) % 1;
        }
      });
      const egeo = new THREE.BufferGeometry();
      egeo.setAttribute('position', new THREE.BufferAttribute(epos, 3));
      egeo.setAttribute('aSeed', new THREE.BufferAttribute(eseed, 1));
      const emat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: EMBER_VS,
        fragmentShader: EMBER_FS,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const embers = new THREE.Points(egeo, emat);
      embers.name = 'embers';
      embers.frustumCulled = false;
      embers.renderOrder = 3;
      group.add(embers);
      hallDecorMeshes.push(embers);
      fireMats.push(emat);

      fireMats.forEach(function (m) {
        if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = clock;
      });
      const sorted = fireList.slice().sort(function (a, b) { return a.z - b.z || a.x - b.x; });
      const ly = Math.min(CH * 0.46, 3.1 * H);
      for (let i = 0; i < lights.length; i++) {
        const f = sorted[Math.min(sorted.length - 1, Math.round(i * (sorted.length - 1) / Math.max(1, lights.length - 1)))];
        lights[i].position.set(f.x, ly, f.z);
        const baseIntensity = 1.48 * Math.max(0.6, Math.min(1.7, Number(f.intensity) || 1));
        lights[i].intensity = baseIntensity;
        lights[i].distance = 12 * H;
        lightTargets[i] = { x: f.x, y: ly, z: f.z, baseIntensity: baseIntensity, seed: Number(f.seed) || i };
      }
      // (Additive torch-glow sprites removed: they only existed to fake light
      // from braziers whose PointLights had been switched off by the 4-nearest
      // switcher; all brazier lights are restored, so the sprites changed the look.)
    }

    const TYPE_COLOR = {
      lionWinged: 0xd4652f, pedestal: 0xa0845c, brazier: 0xe07a2f, lantern: 0xf0c14a,
      banner: 0x2f6fbe, statueAlcove: 0xc49a7a, tableLow: 0x8d6b4a, benchCushion: 0xa33b48, vase: 0x3e7d9a,
      daybed: 0x8a3a34, lampStand: 0xe0b15a
    };
    const matCache = {};
    function phMat(type, part) {
      const key = (debugOn() ? 'd:' : 'n:') + type + ':' + (part || '');
      if (matCache[key]) return matCache[key];
      let color = 0xc6ae86, rough = 0.62, metal = 0.16;
      if (debugOn()) color = TYPE_COLOR[type] || 0xff00aa;
      else if (type === 'banner' && part === 'disc') { color = 0xe6c36a; metal = 0.45; rough = 0.4; }
      else if (type === 'banner') { color = 0x163e78; metal = 0.02; rough = 0.82; }
      else if (type === 'brazier') { color = part === 'bowl' ? 0xc4923e : 0x4a3b32; metal = 0.55; rough = 0.42; }
      else if (type === 'lantern') { color = 0xc4923e; metal = 0.6; rough = 0.38; }
      else if (part === 'gold' || part === 'cushion') { color = part === 'cushion' ? 0x8a3a34 : 0xd4b06a; metal = 0.35; }
      else if (type === 'vase') { color = 0xb9925a; metal = 0.28; }
      else if (type === 'daybed') { color = 0x6a3a32; metal = 0.08; rough = 0.72; }
      else if (type === 'lampStand') { color = 0xc4923e; metal = 0.55; rough = 0.4; }
      const m = new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal });
      if (type === 'lantern' || type === 'lampStand') {
        m.emissive = new THREE.Color(0xffb45a);
        m.emissiveIntensity = 0.9;
      }
      matCache[key] = m;
      return m;
    }
    function mergeParts(parts) {
      let vcount = 0, icount = 0;
      parts.forEach(function (g) {
        const pc = g.attributes.position.count;
        vcount += pc;
        icount += g.index ? g.index.count : pc;
      });
      const pos = new Float32Array(vcount * 3);
      const nrm = new Float32Array(vcount * 3);
      const idx = new Uint32Array(icount);
      let vo = 0, io = 0;
      parts.forEach(function (g) {
        const p = g.attributes.position;
        const n = g.attributes.normal;
        const base = vo;
        for (let i = 0; i < p.count; i++) {
          pos[(vo + i) * 3] = p.getX(i);
          pos[(vo + i) * 3 + 1] = p.getY(i);
          pos[(vo + i) * 3 + 2] = p.getZ(i);
          if (n) {
            nrm[(vo + i) * 3] = n.getX(i);
            nrm[(vo + i) * 3 + 1] = n.getY(i);
            nrm[(vo + i) * 3 + 2] = n.getZ(i);
          }
        }
        vo += p.count;
        if (g.index) {
          for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + base;
        } else {
          for (let i = 0; i < p.count; i++) idx[io++] = base + i;
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      return g;
    }
    function xformBox(w, h, d, x, y, z, rotZ, rotY) {
      const g = new THREE.BoxGeometry(w, h, d);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY || 0, rotZ || 0));
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
      return g;
    }
    function fitGeo(geo, targetH) {
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      const h = Math.max(0.001, b.max.y - b.min.y);
      const cx = (b.max.x + b.min.x) / 2;
      const cz = (b.max.z + b.min.z) / 2;
      geo.translate(-cx, -b.min.y, -cz);
      const s = targetH / h;
      geo.scale(s, s, s);
      return geo;
    }
    function lionGeo(h) {
      return fitGeo(mergeParts([
        xformBox(0.42 * h, 0.32 * h, 0.72 * h, 0, 0.36 * h, 0, 0, 0),
        xformBox(0.3 * h, 0.24 * h, 0.26 * h, 0, 0.5 * h, 0.36 * h, 0, 0),
        xformBox(0.22 * h, 0.2 * h, 0.22 * h, 0, 0.66 * h, 0.5 * h, 0, 0),
        xformBox(0.08 * h, 0.46 * h, 0.55 * h, -0.28 * h, 0.62 * h, -0.02 * h, 0.7, 0.2),
        xformBox(0.08 * h, 0.46 * h, 0.55 * h, 0.28 * h, 0.62 * h, -0.02 * h, -0.7, -0.2)
      ]), h);
    }
    function pedestalGeo(h) {
      return fitGeo(mergeParts([
        xformBox(1.05 * h, 0.22 * h, 0.9 * h, 0, 0.11 * h, 0),
        xformBox(0.78 * h, 0.78 * h, 0.66 * h, 0, 0.6 * h, 0)
      ]), h);
    }
    function brazierGeo(h) {
      const foot = new THREE.CylinderGeometry(0.22 * h, 0.26 * h, 0.1 * h, 8);
      foot.translate(0, 0.05 * h, 0);
      const stem = new THREE.CylinderGeometry(0.07 * h, 0.09 * h, 0.48 * h, 6);
      stem.translate(0, 0.34 * h, 0);
      const bowl = new THREE.CylinderGeometry(0.32 * h, 0.2 * h, 0.2 * h, 8);
      bowl.translate(0, 0.64 * h, 0);
      return fitGeo(mergeParts([foot, stem, bowl]), h);
    }
    function lanternGeo(h) {
      const body = new THREE.CylinderGeometry(0.16 * h, 0.18 * h, 0.55 * h, 6);
      body.translate(0, 0.32 * h, 0);
      const cap = new THREE.ConeGeometry(0.2 * h, 0.22 * h, 6);
      cap.translate(0, 0.68 * h, 0);
      return fitGeo(mergeParts([body, cap]), h);
    }
    function statueGeo(h) {
      const base = new THREE.BoxGeometry(0.46 * h, 0.12 * h, 0.4 * h);
      base.translate(0, 0.06 * h, 0);
      const body = new THREE.CylinderGeometry(0.12 * h, 0.16 * h, 0.48 * h, 6);
      body.translate(0, 0.38 * h, 0);
      const head = new THREE.SphereGeometry(0.12 * h, 8, 6);
      head.translate(0, 0.72 * h, 0);
      return fitGeo(mergeParts([base, body, head]), h);
    }
    function tableGeo(h) {
      const top = new THREE.BoxGeometry(1.7 * h, 0.12 * h, 0.9 * h);
      top.translate(0, 0.9 * h, 0);
      const parts = [top];
      [[-0.7, -0.32], [0.7, -0.32], [-0.7, 0.32], [0.7, 0.32]].forEach(function (p) {
        const leg = new THREE.BoxGeometry(0.1 * h, 0.84 * h, 0.1 * h);
        leg.translate(p[0] * h, 0.42 * h, p[1] * h);
        parts.push(leg);
      });
      return fitGeo(mergeParts(parts), h);
    }
    function benchGeo(h) {
      const seat = new THREE.BoxGeometry(0.7 * h, 0.16 * h, 1.5 * h);
      seat.translate(0, 0.55 * h, 0);
      const parts = [seat];
      [[-0.24, -0.55], [0.24, -0.55], [-0.24, 0.55], [0.24, 0.55]].forEach(function (p) {
        const leg = new THREE.BoxGeometry(0.1 * h, 0.48 * h, 0.1 * h);
        leg.translate(p[0] * h, 0.24 * h, p[1] * h);
        parts.push(leg);
      });
      return fitGeo(mergeParts(parts), h);
    }
    function cushionGeo(h) {
      const g = new THREE.BoxGeometry(h * 0.95, h * 0.1, h * 2.0);
      g.translate(0, h + h * 0.05, 0);
      return g;
    }
    function vaseGeo(h) {
      const belly = new THREE.CylinderGeometry(0.22 * h, 0.16 * h, 0.55 * h, 8);
      belly.translate(0, 0.32 * h, 0);
      const neck = new THREE.CylinderGeometry(0.1 * h, 0.14 * h, 0.28 * h, 8);
      neck.translate(0, 0.7 * h, 0);
      return fitGeo(mergeParts([belly, neck]), h);
    }
    function clothGeo(h) {
      const g = new THREE.PlaneGeometry(h * (1.2 / 3.5), h);
      g.translate(0, h / 2, 0);
      return g;
    }
    function daybedGeo(h) {
      const base = new THREE.BoxGeometry(h * 1.15, h * 0.28, h * 2.35);
      base.translate(0, h * 0.34, 0);
      const head = new THREE.BoxGeometry(h * 1.15, h * 0.42, h * 0.16);
      head.translate(0, h * 0.62, -h * 1.05);
      const pad = new THREE.BoxGeometry(h * 0.9, h * 0.12, h * 1.7);
      pad.translate(0, h * 0.52, 0.08 * h);
      return fitGeo(mergeParts([base, head, pad]), h);
    }
    function lampStandGeo(h) {
      const foot = new THREE.CylinderGeometry(0.12 * h, 0.14 * h, 0.06 * h, 6);
      foot.translate(0, 0.03 * h, 0);
      const pole = new THREE.CylinderGeometry(0.035 * h, 0.05 * h, 0.78 * h, 6);
      pole.translate(0, 0.42 * h, 0);
      const cup = new THREE.CylinderGeometry(0.11 * h, 0.07 * h, 0.1 * h, 6);
      cup.translate(0, 0.86 * h, 0);
      return fitGeo(mergeParts([foot, pole, cup]), h);
    }
    function discGeo(h) {
      const g = new THREE.CircleGeometry(h * 0.075, 16);
      g.translate(0, h * 0.72, 0.02 * H);
      return g;
    }
    function slotRot(slot, i) {
      if (slot.rotYs && slot.rotYs[i] != null) return slot.rotYs[i];
      return slot.rotY || 0;
    }
    const slotMeshes = {};
    function stamp(slot, geo, material, name) {
      const mesh = new THREE.InstancedMesh(geo, material, slot.positions.length);
      mesh.name = name || ('prop:' + slot.id);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      slot.positions.forEach(function (p, i) {
        dummy.position.set(p[0] * H, p[1] * H, p[2] * H);
        dummy.rotation.set(0, slotRot(slot, i), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
      (slotMeshes[slot.id] || (slotMeshes[slot.id] = [])).push(mesh);
      return mesh;
    }
    const builders = {
      lionWinged: function (slot) { stamp(slot, lionGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      pedestal: function (slot) { stamp(slot, pedestalGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      brazier: function (slot) {
        stamp(slot, brazierGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id);
        slot.positions.forEach(function (p) {
          const f = flameSprite();
          f.position.set(p[0] * H, p[1] * H + slot.targetHeightH * H * 0.92, p[2] * H);
          const sc = 0.42 * H;
          f.scale.setScalar(sc);
          f.userData.base = sc;
          f.userData.seed = p[0] * 3 + p[2];
          f.name = 'flame';
          group.add(f);
          flames.push(f);
        });
      },
      lantern: function (slot) {
        const h = slot.targetHeightH * H;
        const yHang = Math.max(0.8 * H, CH - h - 0.85 * H);
        const fake = Object.assign({}, slot, { positions: slot.positions.map(function (p) { return [p[0], yHang / H, p[2]]; }) });
        stamp(fake, lanternGeo(h), phMat(slot.type, 'gold'), 'prop:' + slot.id);
        const chainLen = Math.max(0.2 * H, CH - (yHang + h));
        const chainGeo = new THREE.CylinderGeometry(0.012 * H, 0.012 * H, chainLen, 4);
        chainGeo.translate(0, chainLen / 2, 0);
        const chains = new THREE.InstancedMesh(chainGeo, phMat(slot.type), fake.positions.length);
        chains.name = 'lantern-chain';
        chains.frustumCulled = false;
        fake.positions.forEach(function (p, i) {
          dummy.position.set(p[0] * H, p[1] * H + h, p[2] * H);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          chains.setMatrixAt(i, dummy.matrix);
        });
        chains.instanceMatrix.needsUpdate = true;
        group.add(chains);
        (slotMeshes[slot.id] || (slotMeshes[slot.id] = [])).push(chains);
      },
      banner: function (slot) {
        const h = slot.targetHeightH * H;
        const yHang = Math.max(0.4 * H, CH - h - 0.3 * H);
        const fake = Object.assign({}, slot, { positions: slot.positions.map(function (p) { return [p[0], yHang / H, p[2]]; }) });
        stamp(fake, clothGeo(h), phMat(slot.type), 'prop:' + slot.id);
        stamp(fake, discGeo(h), phMat(slot.type, 'disc'), 'prop:' + slot.id + ':disc');
      },
      statueAlcove: function (slot) { stamp(slot, statueGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      tableLow: function (slot) { stamp(slot, tableGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      benchCushion: function (slot) {
        stamp(slot, benchGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id);
        stamp(slot, cushionGeo(slot.targetHeightH * H), phMat(slot.type, 'cushion'), 'prop:' + slot.id + ':cushion');
      },
      vase: function (slot) { stamp(slot, vaseGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      daybed: function (slot) { stamp(slot, daybedGeo(slot.targetHeightH * H), phMat(slot.type), 'prop:' + slot.id); },
      lampStand: function (slot) {
        const h = slot.targetHeightH * H;
        stamp(slot, lampStandGeo(h), phMat(slot.type, 'gold'), 'prop:' + slot.id);
        slot.positions.forEach(function (p, i) {
          fireList.push({ x: p[0] * H, y: p[1] * H + h * 0.92, z: p[2] * H, intensity: 0.9, seed: 50 + i });
        });
      }
    };
    const labelTex = {};
    function labelSprite(id) {
      if (!labelTex[id]) {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 96;
        const g = c.getContext('2d');
        g.fillStyle = 'rgba(0,0,0,.72)';
        g.fillRect(0, 8, 512, 80);
        g.fillStyle = '#ffe7a8';
        g.font = 'bold 36px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(id, 256, 48);
        const t = new THREE.CanvasTexture(c);
        labelTex[id] = t;
      }
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex[id], transparent: true, depthWrite: false, depthTest: false }));
      s.scale.set(1.7 * H, 0.32 * H, 1);
      s.name = 'label:' + id;
      return s;
    }
    CONFIG.PROPS.forEach(function (slot) {
      if (slot.rotYs && slot.rotYs.length !== slot.positions.length) console.warn('rotYs لا يطابق المواضع', slot.id);
      const gltf = slot.glbPath && assets.propFiles && assets.propFiles[slot.glbPath];
      const buildPh = builders[slot.type] || builders[slot.id];
      if (!buildPh) { console.warn('لا يوجد شكل مؤقت لهذا النوع', slot.type); return; }
      buildPh(slot);
      if (gltf) {
        (slotMeshes[slot.id] || []).forEach(function (m) {
          group.remove(m);
          if (m.geometry && m.geometry.dispose) m.geometry.dispose();
        });
        // Prefer InstancedMesh for repeated props (same look, fewer draws).
        const fitted = wrapFitted(gltf.scene.clone(true), slot.targetHeightH * H);
        fitted.position.set(0, 0, 0);
        fitted.rotation.set(0, 0, 0);
        fitted.scale.set(1, 1, 1);
        fitted.updateMatrixWorld(true);
        const parts = [];
        fitted.traverse(function (o) {
          if (o.isMesh && o.geometry) parts.push(o);
        });
        let instanced = false;
        if (parts.length && slot.positions.length > 1) {
          instanced = true;
          const tmp = new THREE.Matrix4();
          parts.forEach(function (part, pi) {
            const mat = palaceMat(part.material);
            const im = new THREE.InstancedMesh(part.geometry, mat, slot.positions.length);
            im.name = 'prop:' + slot.id + (pi ? (':' + pi) : '');
            im.frustumCulled = true;
            im.castShadow = false;
            im.receiveShadow = true;
            const local = part.matrixWorld.clone();
            slot.positions.forEach(function (p, i) {
              dummy.position.set(p[0] * H, p[1] * H, p[2] * H);
              dummy.rotation.set(0, slotRot(slot, i), 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              tmp.copy(dummy.matrix).multiply(local);
              im.setMatrixAt(i, tmp);
            });
            im.instanceMatrix.needsUpdate = true;
            group.add(im);
            (slotMeshes[slot.id] || (slotMeshes[slot.id] = [])).push(im);
          });
        } else {
          slot.positions.forEach(function (p, i) {
            const obj = i === 0 ? fitted : wrapFitted(gltf.scene.clone(true), slot.targetHeightH * H);
            obj.name = 'prop:' + slot.id;
            obj.position.set(p[0] * H, p[1] * H, p[2] * H);
            obj.rotation.y = slotRot(slot, i);
            group.add(obj);
            propCullList.push({
              root: obj,
              world: new THREE.Vector3(portalX + p[0] * H, floorY + p[1] * H, portalFront + p[2] * H)
            });
          });
        }
        slotModes.push({ id: slot.id, count: slot.positions.length, mode: instanced ? 'instanced' : 'real' });
      } else {
        if (slot.glbPath) console.warn('الدعامة غير جاهزة، يُبقى الشكل المؤقت', slot.id, slot.glbPath);
        slotModes.push({ id: slot.id, count: slot.positions.length, mode: 'placeholder' });
      }
      if (debugOn()) {
        slot.positions.forEach(function (p) {
          const s = labelSprite(slot.id);
          s.position.set(p[0] * H, p[1] * H + slot.targetHeightH * H + 0.28 * H, p[2] * H);
          group.add(s);
        });
      }
    });

    try { console.info('[palace load] props-slots-done'); } catch (_) {}
    await yieldSlice(true);
    if (CONFIG.useWings && window.PalaceWings) {
      const tWings = performance.now();
      mark('phase wings start');
      try { console.info('[palace load] wings-start'); } catch (_) {}
      const baked = await loadColliderBake();
      if (baked && typeof PalaceWings.provideBake === 'function') PalaceWings.provideBake(baked);
      wingRuntime = await PalaceWings.build(ctx, {
        width: W, length: L, wallThickness: wallThick, alcoveDepth: 1.15 * H,
        floorY: gy, passages: CONFIG.PASSAGES, H: H
      });
      try { console.info('[palace load] wings-end', Math.round(performance.now() - tWings) + 'ms'); } catch (_) {}
      note('wings ' + Math.round(performance.now() - tWings) + 'ms');
      wingRuntime.fires.forEach(function (f) { f._wing = true; fireList.push(f); });
    }
    buildHallLightShafts();
    buildFires();
    if (wingRuntime) {
      ['fire', 'fire-glow', 'embers'].forEach(function (name) {
        const obj = group.children.find(function (ch) { return ch.name === name; });
        if (obj) { group.remove(obj); wingRuntime.root.add(obj); }
      });
    }
    const dustN = 48;
    const pos = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) {
      pos[i * 3] = (Math.random() - .5) * (W - 2);
      pos[i * 3 + 1] = 0.5 + Math.random() * (CH - 1.4);
      pos[i * 3 + 2] = 1 + Math.random() * (L - 2);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffd2a0, size: 0.045 * H, transparent: true, opacity: .22, depthWrite: false, fog: false }));
    dust.name = 'haze';
    dust.frustumCulled = false;
    group.add(dust);
    hallDecorMeshes.push(dust);

    group.updateMatrixWorld(true);
    const ox = portal.x, oz = portal.frontZ;
    colliders = [];
    function worldBox(min, max) {
      addBox(new THREE.Vector3(ox + min.x, gy + min.y, oz + min.z), new THREE.Vector3(ox + max.x, gy + max.y, oz + max.z));
    }
    [-1, 1].forEach(function (side) {
      if (!CONFIG.useWings) {
        worldBox(new THREE.Vector3(side * (W / 2) - 0.45, 0, 0), new THREE.Vector3(side * (W / 2) + 0.45, CH, L));
        return;
      }
      const cuts = [];
      const entry = side < 0 && wingRuntime && r3Passage(CONFIG.PASSAGES);
      if (entry) {
        const z = entry.position[2];
        const half = entry.width / 2 - R3_CLEARANCE;
        cuts.push({ z0: z - half, z1: z + half });
      }
      for (let i = 0; i < 3; i++) if (wingArchOpen(side, i)) {
        const zc = (i + 0.5) * (L / 3);
        cuts.push({ z0: zc - archW / 2, z1: zc + archW / 2 });
      }
      let cursor = 0;
      cuts.forEach(function (cut) {
        if (cut.z0 > cursor) worldBox(new THREE.Vector3(side * (W / 2) - 0.45, 0, cursor), new THREE.Vector3(side * (W / 2) + 0.45, CH, cut.z0));
        worldBox(new THREE.Vector3(side * (W / 2) - 0.45, archH, cut.z0), new THREE.Vector3(side * (W / 2) + 0.45, CH, cut.z1));
        cursor = cut.z1;
      });
      if (cursor < L) worldBox(new THREE.Vector3(side * (W / 2) - 0.45, 0, cursor), new THREE.Vector3(side * (W / 2) + 0.45, CH, L));
    });
    worldBox(new THREE.Vector3(-W / 2, 0, L - 0.45), new THREE.Vector3(W / 2, CH, L + 0.45));
    worldBox(new THREE.Vector3(-W / 2 - 0.3, 0, -0.4), new THREE.Vector3(W / 2 + 0.3, CH, 0.85));
    const hx = stairW / 2;
    worldBox(new THREE.Vector3(-hx - 0.3 * H, 0, platformFrontZ), new THREE.Vector3(-hx + 0.04 * H, topY + H, L));
    worldBox(new THREE.Vector3(hx - 0.04 * H, 0, platformFrontZ), new THREE.Vector3(hx + 0.3 * H, topY + H, L));
    extras.forEach(function (b) {
      worldBox(b.min, b.max);
      if (b.r3Alcove) colliders.at(-1)._wing = true;
    });
    if (wingRuntime) wingRuntime.colliders.forEach(function (b) {
      colliders.push({
        minx: ox + b.minx, maxx: ox + b.maxx, miny: gy + b.miny, maxy: gy + b.maxy,
        minz: oz + b.minz, maxz: oz + b.maxz, _wing: true
      });
    });
    group.traverse(function (o) {
      if (o.name !== 'throne' && o.name !== 'throne-stand-in') return;
      const b = new THREE.Box3().setFromObject(o);
      b.expandByScalar(-0.05);
      addBox(b.min, b.max);
    });
    const watch = [];
    function watchBox(name, min, max) { watch.push({ name: name, min: min, max: max }); }
    pendingWatch.forEach(function (w) {
      watchBox(w.name, new THREE.Vector3(ox + w.min.x, gy + w.min.y, oz + w.min.z), new THREE.Vector3(ox + w.max.x, gy + w.max.y, oz + w.max.z));
    });
    const tb = new THREE.Box3().setFromObject(throneObj); watchBox('throne', tb.min, tb.max);
    CONFIG.PROPS.forEach(function (slot) {
      if (slot.collider !== 'box' || !slot.colliderSize) return;
      slot.positions.forEach(function (p, i) {
        const ry = slotRot(slot, i);
        const swap = Math.abs(Math.sin(ry)) > 0.7;
        const sx = slot.colliderSize.x * H * 0.5;
        const sz = slot.colliderSize.z * H * 0.5;
        const ex = swap ? sz : sx;
        const ez = swap ? sx : sz;
        const cx = ox + p[0] * H, cy = gy + p[1] * H, cz = oz + p[2] * H;
        const sy = slot.colliderSize.y * H;
        const min = new THREE.Vector3(cx - ex, cy, cz - ez);
        const max = new THREE.Vector3(cx + ex, cy + sy, cz + ez);
        watchBox(slot.id, min, max);
        worldBox(new THREE.Vector3(p[0] * H - ex, p[1] * H, p[2] * H - ez), new THREE.Vector3(p[0] * H + ex, p[1] * H + sy, p[2] * H + ez));
      });
    });
    function allowOverlap(a, b) {
      const pair = [a.name, b.name].sort().join('+');
      if (pair !== 'lion+pedestal' && pair !== 'lionSmall+pedestalThrone') return false;
      const acx = (a.min.x + a.max.x) / 2, acz = (a.min.z + a.max.z) / 2;
      const bcx = (b.min.x + b.max.x) / 2, bcz = (b.min.z + b.max.z) / 2;
      return Math.hypot(acx - bcx, acz - bcz) < 1.35 * H;
    }
    for (let i = 0; i < watch.length; i++) {
      for (let j = i + 1; j < watch.length; j++) {
        const a = watch[i], b = watch[j];
        if (allowOverlap(a, b)) continue;
        if (a.min.x >= b.max.x || b.min.x >= a.max.x || a.min.y >= b.max.y || b.min.y >= a.max.y || a.min.z >= b.max.z || b.min.z >= a.max.z) continue;
        const msg = a.name + '/' + b.name;
        if (overlapNotes.length < 12) overlapNotes.push(msg);
        console.warn('تداخل في القاعة', a.name, b.name);
      }
    }

    group.traverse(function (o) { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    setExteriorVisible(ctx.scene, false);
    if (CONFIG.disposeExteriorAfterEntry) {
      const ext = ctx.scene.getObjectByName('PalaceExterior');
      if (ext) ext.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    }
    if (palaceEnv) {
      group.traverse(function (o) {
        if (!o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (!m.isMeshStandardMaterial || m.envMap) return;
          m.envMap = palaceEnv;
          if (!m.envMapIntensity) m.envMapIntensity = 0.45;
        });
      });
    }
    try { reportMeshMaterials(group, 'post-palace-build'); } catch (_) {}
    function geomLoad() {
      let draws = 0, tris = 0;
      group.traverse(function (o) {
        if (!o.visible) return;
        if (o.isSprite || o.isPoints) { draws++; return; }
        if (!o.isMesh || !o.geometry) return;
        draws++;
        const g = o.geometry;
        const t = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        tris += t * (o.isInstancedMesh ? o.count : 1);
      });
      return { draws: draws, tris: tris };
    }
    let worst = { draws: 0, tris: 0, at: '—' };
    [[0, 3], [0, 12], [0, 20], [2.4, 20], [0, PLAN.throneZ]].forEach(function (s) {
      updateLODs({ position: new THREE.Vector3(portal.x + s[0] * H, gy + 1.6 * H, portal.frontZ + s[1] * H) });
      const gstat = geomLoad();
      if (gstat.tris > worst.tris) worst = { draws: gstat.draws, tris: gstat.tris, at: s[0] + ',' + s[1] };
    });
    if (ctx.camera) updateLODs(ctx.camera);
    const live = geomLoad();
    let blockedZ = -1;
    for (let z = 0.6 * H; z < stairFootZ - 0.2 * H; z += 0.45 * H) {
      if (blocks(ox, oz + z)) { blockedZ = z; break; }
    }
    note('hall built points=' + lights.length + ' hemi=1 draws~' + live.draws + ' tris~' + Math.round(live.tris) + ' worst~' + Math.round(worst.tris) + '@' + worst.at + ' passages=' + CONFIG.PASSAGES.length + ' centerBlock=' + (blockedZ < 0 ? 'clear' : blockedZ.toFixed(1)));
  }

  function aimCamera(ctx, snap) {
    const hp = ctx.hero.position;
    if (hallBuilt && colliders.length) {
      // ENTRANCE SHOT. The hero spawns ~1 m in front of the hall's inner front wall,
      // between the two open door leaves, so a chase camera was crushed against that
      // wall (≈1 m behind his head) and shook as the old lerp + collision clamp
      // fought every frame; any side angle is blocked by a door leaf.
      // Instead: a fixed camera inside the hall, facing him, framed by the doorway.
      // He walks in towards it, then the shot cuts cleanly to the normal follow
      // camera straight behind him (same collision rig as play, so no hand-off jump).
      if (state === 'SETTLE' || state === 'DONE') {
        followCamera(ctx.camera, ctx.hero, 0, FOLLOW_PITCH, FOLLOW_DIST, lastDt, !entryCut, true);
        entryCut = true;
        return;
      }
      if (snap || !entryCam) {
        entryCut = false;
        const px = hp.x, py = hp.y + CAM_PIVOT, pz = hp.z;
        const cp = Math.cos(ENTRY_PITCH), uy = Math.sin(ENTRY_PITCH), uz = cp;
        let d = castCamera(px, py, pz, 0, uy, uz, ENTRY_DIST, hp.y, false);
        d = Math.min(d, castCamera(px, py, pz, 0, uy, uz, d, hp.y, true));
        entryCam = new THREE.Vector3(px, py + uy * d, pz + uz * d);
      }
      ctx.camera.position.copy(entryCam);
      ctx.camera.lookAt(hp.x, hp.y + ENTRY_LOOK, hp.z);
      rig.fresh = true; // already collision-checked: nothing else may move this shot
      return;
    }
    // Door / fade path: camera must stay BEHIND the hero on -Z and never pass
    // through his body (outdoor chase often sits in front; lerping would clip).
    const DOOR_CAM_MIN = 3.2;
    const goal = 6.2;
    if (snap) camBack = Math.max(DOOR_CAM_MIN, 4.2);
    else camBack += (goal - camBack) * (1 - Math.exp(-Math.max(0.001, lastDt) * 0.62));
    camBack = Math.max(DOOR_CAM_MIN, camBack);
    const pivot = new THREE.Vector3(hp.x, hp.y + 1.55, hp.z);
    const dest = new THREE.Vector3(hp.x, hp.y + 1.75, hp.z - camBack);
    const cur = ctx.camera.position;
    const aheadOfHero = cur.z > hp.z - 0.6;
    const tooClose = cur.distanceTo(pivot) < DOOR_CAM_MIN;
    if (snap || aheadOfHero || tooClose || !cur.distanceTo(dest)) ctx.camera.position.copy(dest);
    else ctx.camera.position.lerp(dest, 1 - Math.exp(-Math.max(0.001, lastDt) * 2.2));
    // Re-assert minimum distance after lerp so the lens never sits in the torso.
    if (ctx.camera.position.distanceTo(pivot) < DOOR_CAM_MIN) ctx.camera.position.copy(dest);
    ctx.camera.lookAt(hp.x, hp.y + 1.28, hp.z + 12);
  }

  function placeHero(ctx) {
    const spawnZ = ctx.portal.frontZ + 1.05 * H;
    ctx.hero.position.set(ctx.portal.x, floorY, spawnZ);
    ctx.setFacing(0);
    occupant = true;
    entranceLeft = 1.7;
    aimCamera(ctx, true);
    constrainCamera(ctx.camera, ctx.hero);
    const blockedSpawn = blocks(ctx.hero.position.x, ctx.hero.position.z);
    if (blockedSpawn) ctx.hero.position.z = ctx.portal.frontZ + Math.min(hallLen * 0.35, 2.4);
  }

  function watchContext(renderer) {
    if (contextWatch || !renderer || !renderer.getContext) return;
    const gl = renderer.getContext();
    if (!gl || !gl.canvas) return;
    contextWatch = true;
    gl.canvas.addEventListener('webglcontextlost', function (e) {
      // Keep the canvas from being cleared so we can show a recovery UI.
      // Do NOT auto-reload (that loops on a dying tab) and do NOT auto-retry
      // an in-place rebuild (GPU resources are gone; the palace would fail to
      // open). A single user-initiated reload starts clean.
      if (e && e.preventDefault) e.preventDefault();
      contextLost = true;
      window.__sinWebGLLost = true;
      runtimeErrors.push('webglcontextlost');
      if (inR3()) {
        failR3(new Error('فُقد سياق الرسم في مقام العهد المدفون'));
        return;
      }
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('error', 'webglcontextlost'); } catch (_) {}
      try { if (window.SinDevice) SinDevice.rememberCrash({ reason: 'webglcontextlost', phase: state }); } catch (_) {}
      const detail = new Error('فُقد سياق الرسم WebGL — اضغط لإعادة التحميل');
      detail.name = 'WebGLContextLost';
      loadError = detail;
      state = (state === 'IDLE') ? 'IDLE' : 'FAILED';
      if (state === 'FAILED') busy = false;
      ensureLoadScreen();
      loadEl.style.opacity = '1';
      loadEl.style.pointerEvents = 'auto';
      if (statusEl) statusEl.textContent = 'فُقد سياق الرسم — اضغط لإعادة التحميل';
      if (retryBtn) retryBtn.textContent = 'إعادة التحميل';
      showFail(loadError);
      renderDebug();
    }, false);
    gl.canvas.addEventListener('webglcontextrestored', function () {
      runtimeErrors.push('webglcontextrestored');
      try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('info', 'webglcontextrestored'); } catch (_) {}
      note('webglcontextrestored');
      if (inR3()) return;
      // GPU objects from the previous context are invalid. Do not auto-onRetry
      // (that left the palace unable to open). Offer one clean reload instead.
      if (statusEl) statusEl.textContent = 'تم استعادة الرسم — اضغط لإعادة التحميل';
      if (retryBtn) { retryBtn.style.display = 'inline-block'; retryBtn.textContent = 'إعادة التحميل'; }
    }, false);
  }

  function floorAt(x, z, fromY) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return floorY;
    const lx = x - portalX;
    const lz = z - portalFront;
    if (inR3()) {
      const y = fromY ?? lastContext.hero.position.y;
      const support = r3Stage?.nearFloor(lx, lz, y - floorY);
      return support ? floorY + support.y : y;
    }
    const sill = r3Door?.support(x, z);
    if (sill != null) return sill;
    const stairFloor = r3Entrance?.floorAt(lx, lz);
    if (stairFloor) return floorY + stairFloor.y;
    if (inR3Alcove(lx, lz)) return floorY + r3Alcove.floor;
    if (wingRuntime && window.PalaceWings) {
      const wh = PalaceWings.floorAt(lx, lz, fromY == null ? 0 : fromY - floorY);
      if (wh != null) return floorY + wh;
    }
    if (!ramp) return floorY;
    let h = 0;
    if (lx >= ramp.x0 && lx <= ramp.x1) {
      if (lz >= ramp.z1 && lz <= ramp.zPlat) h = ramp.yTop;
      else if (lz > ramp.z0 && lz < ramp.z1) h = ramp.yTop * ((lz - ramp.z0) / Math.max(0.001, ramp.z1 - ramp.z0));
    }
    return floorY + h;
  }

  let lastDt = 0.016;



  // Walk only palace roots (never leftover outdoor) and report what the
  // first DONE frame would submit: visible meshes / tris / draws, shadow
  // casters and passes, region vis, leftover city. Logs before the
  // blackout lifts so a later llvmpipe stall cannot swallow the numbers.
  function prepareHallFrustumCull(root) {
    if (!root || !root.traverse) return 0;
    try { root.updateMatrixWorld(true); } catch (_) {}
    let n = 0;
    root.traverse(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o.isSprite || o.isPoints) return;
      if (o.frustumCulled !== false) return;
      try {
        if (o.geometry) {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        }
        o.frustumCulled = true;
        n++;
      } catch (_) {}
    });
    return n;
  }

  function censusPendingFrame(ctx, tag) {
    const t0 = performance.now();
    const out = {
      tag: tag,
      cityReleased: false,
      leftoverVisible: [],
      roots: [],
      lights: 0,
      shadowLights: 0,
      pointShadowPasses: 0,
      dirSpotShadowPasses: 0,
      shadowMapEnabled: false,
      meshes: 0,
      visMeshes: 0,
      visDraws: 0,
      visTris: 0,
      visCasters: 0,
      unculledVis: 0,
      unculledVisTris: 0,
      inFrustum: 0,
      inFrustumTris: 0,
      hallVis: 0,
      hallTris: 0,
      wingVis: 0,
      wingTris: 0,
      heroVis: 0,
      heroTris: 0,
      otherVis: 0,
      otherTris: 0,
      regions: null,
      regionCount: 0,
      ms: 0
    };
    try {
      const scene = ctx && ctx.scene, cam = ctx && ctx.camera, renderer = ctx && ctx.renderer;
      if (!scene) { out.ms = performance.now() - t0; console.info('[palace load] frame-census', JSON.stringify(out)); return out; }
      out.cityReleased = !!(scene.userData && scene.userData.cityReleased);
      out.shadowMapEnabled = !!(renderer && renderer.shadowMap && renderer.shadowMap.enabled);
      const keep = { PalaceInterior: 1, PalaceWings: 1 };
      (scene.children || []).forEach(function (ch) {
        const name = ch.name || ch.type || '?';
        out.roots.push(name + ':vis=' + !!ch.visible + (ch.isLight ? ':light' : ''));
        if (ch === (ctx && ctx.hero) || (ctx && ctx.hero && ch === ctx.hero.parent)) return;
        if (keep[name] || (ch.userData && ch.userData.keepDuringPalace) || ch.isLight || ch.isCamera) return;
        if (ch.visible) out.leftoverVisible.push(name);
      });
      let frustum = null;
      try {
        if (cam && THREE.Frustum && THREE.Matrix4) {
          cam.updateMatrixWorld();
          frustum = new THREE.Frustum();
          const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
          frustum.setFromProjectionMatrix(m);
        }
      } catch (_) {}
      function trisOf(o) {
        const g = o.geometry;
        if (!g) return 0;
        const t = g.index ? g.index.count / 3 : (g.attributes && g.attributes.position ? g.attributes.position.count / 3 : 0);
        return t * (o.isInstancedMesh && o.count ? o.count : 1);
      }
      function worldVisible(o) {
        let p = o;
        while (p) { if (p.visible === false) return false; p = p.parent; }
        return true;
      }
      function kindOf(o) {
        let p = o;
        while (p) {
          if (p.name === 'PalaceInterior') return 'hall';
          if (p.name === 'PalaceWings') return 'wing';
          if (ctx && ctx.hero && (p === ctx.hero || p.name === 'hero' || p.name === 'Hero')) return 'hero';
          p = p.parent;
        }
        return 'other';
      }
      function walk(root) {
        if (!root || !root.traverse) return;
        root.traverse(function (o) {
          if (o.isLight) {
            out.lights++;
            const on = o.intensity == null || o.intensity > 0;
            if (o.castShadow && on) {
              out.shadowLights++;
              if (o.isPointLight) out.pointShadowPasses += 6;
              else out.dirSpotShadowPasses += 1;
            }
            return;
          }
          if (!o.isMesh && !o.isSprite && !o.isPoints && !o.isInstancedMesh) return;
          out.meshes++;
          if (!worldVisible(o)) return;
          const tris = trisOf(o);
          const draws = 1;
          out.visMeshes++;
          out.visDraws += draws;
          out.visTris += tris;
          if (o.castShadow) out.visCasters++;
          if (o.frustumCulled === false) { out.unculledVis++; out.unculledVisTris += tris; }
          let inF = false;
          if (frustum) {
            try {
              if (o.isSprite || o.isPoints) inF = true;
              else if (typeof frustum.intersectsObject === 'function') inF = frustum.intersectsObject(o);
              else inF = true;
            } catch (_) { inF = true; }
          }
          if (inF) { out.inFrustum++; out.inFrustumTris += tris; }
          const k = kindOf(o);
          if (k === 'hall') { out.hallVis++; out.hallTris += tris; }
          else if (k === 'wing') { out.wingVis++; out.wingTris += tris; }
          else if (k === 'hero') { out.heroVis++; out.heroTris += tris; }
          else { out.otherVis++; out.otherTris += tris; }
          if (!out.top) out.top = [];
          out.top.push({ n: o.name || o.type || '?', k: k, tris: Math.round(tris), cull: o.frustumCulled !== false, f: inF, sh: !!o.castShadow, inst: !!o.isInstancedMesh });
        });
      }
      walk(group);
      if (wingRuntime && wingRuntime.root) walk(wingRuntime.root);
      if (ctx && ctx.hero) walk(ctx.hero);
      // Lights that live on the scene (kept outdoor hemi/sun) — shallow.
      (scene.children || []).forEach(function (ch) {
        if (ch.isLight) {
          out.lights++;
          const on = ch.intensity == null || ch.intensity > 0;
          if (ch.castShadow && on) {
            out.shadowLights++;
            if (ch.isPointLight) out.pointShadowPasses += 6;
            else out.dirSpotShadowPasses += 1;
          }
        }
      });
      try {
        const vis = window.PalaceWings && PalaceWings.state && PalaceWings.state.visibility;
        const v = vis && vis.visible;
        out.regions = v ? (Array.isArray(v) ? v.slice() : Array.from(v)) : null;
        out.regionCount = out.regions ? out.regions.length : 0;
        const st = window.PalaceWings && PalaceWings.state;
        if (st && st.regionGroups && st.regionGroups.forEach) {
          const shown = [];
          st.regionGroups.forEach(function (g, id) { if (g && g.visible) shown.push(id); });
          out.regionGroupsVisible = shown;
          out.regionGroupsVisibleCount = shown.length;
        }
      } catch (_) {}
      out.visTris = Math.round(out.visTris);
      out.hallTris = Math.round(out.hallTris);
      out.wingTris = Math.round(out.wingTris);
      out.unculledVisTris = Math.round(out.unculledVisTris);
      out.inFrustumTris = Math.round(out.inFrustumTris);
    } catch (e) {
      out.err = String(e && e.message || e).slice(0, 160);
    }
    out.ms = Math.round(performance.now() - t0);
    try {
      console.info('[palace load] frame-census', out.tag,
        'cityReleased', out.cityReleased,
        'leftover', (out.leftoverVisible || []).join(',') || 'none',
        'shadowMap', out.shadowMapEnabled,
        'lights', out.lights, 'shadowLights', out.shadowLights,
        'pointPasses', out.pointShadowPasses, 'dirPasses', out.dirSpotShadowPasses,
        'casters', out.visCasters);
      console.info('[palace load] frame-census-draw',
        'visMeshes', out.visMeshes, 'visDraws', out.visDraws, 'visTris', out.visTris,
        'unculled', out.unculledVis, 'unculledTris', out.unculledVisTris,
        'inFrustum', out.inFrustum, 'inFrustumTris', out.inFrustumTris);
      console.info('[palace load] frame-census-roots',
        'hall', out.hallVis, out.hallTris,
        'wing', out.wingVis, out.wingTris,
        'hero', out.heroVis, out.heroTris,
        'other', out.otherVis, out.otherTris,
        'regions', out.regionGroupsVisibleCount, (out.regionGroupsVisible || []).join(','),
        'ms', out.ms);
      console.info('[palace load] frame-census-scene', (out.roots || []).join(' | '));
      if (out.top && out.top.length) {
        out.top.sort(function (a, b) { return b.tris - a.tris; });
        out.top.slice(0, 12).forEach(function (m, i) {
          console.info('[palace load] frame-census-mesh', i + 1, m.n, m.k, 'tris', m.tris, 'frustumCulled', m.cull, 'inF', m.f, 'castShadow', m.sh, 'inst', m.inst);
        });
      }
    } catch (_) {}
    return out;
  }

  // When KHR_parallel_shader_compile is missing, isReady() is immediately
  // true and the next GL call can stall 30–90 s on a still-linking program.
  // A WebGL2 fence after compile lets us poll GPU completion without a
  // blocking gl.finish(), so the JS heartbeat keeps running on the iPhone
  // and in the lab alike.
  function waitForGlIdle(gl) {
    return new Promise(function (resolve) {
      if (!gl || typeof gl.fenceSync !== 'function') { resolve(); return; }
      let sync;
      try { sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); } catch (_) { resolve(); return; }
      if (!sync) { resolve(); return; }
      try { gl.flush(); } catch (_) {}
      function poll() {
        let r;
        try { r = gl.clientWaitSync(sync, 0, 0); } catch (_) { r = gl.WAIT_FAILED; }
        if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED || r === gl.WAIT_FAILED) {
          try { gl.deleteSync(sync); } catch (_) {}
          resolve();
          return;
        }
        setTimeout(poll, 10);
      }
      poll();
    });
  }

  // Restore hall / wing / hero visibility and drop the stand-in compile scene.
  function restoreWarmRoots(ctx) {
    const restored = new Set();
    if (warmMeshes) {
      warmMeshes.forEach(function (e2) {
        if (restored.has(e2.obj)) return;
        restored.add(e2.obj);
        e2.obj.visible = e2.obj.userData._warmVis !== false;
        delete e2.obj.userData._warmVis;
      });
    }
    if (ctx && ctx.hero && ctx.hero.userData._warmHero != null) {
      ctx.hero.visible = ctx.hero.userData._warmHero !== false;
      delete ctx.hero.userData._warmHero;
    }
    if (group && group.userData._warmRootVis != null) {
      group.visible = group.userData._warmRootVis !== false;
      delete group.userData._warmRootVis;
    }
    if (wingRuntime && wingRuntime.root && wingRuntime.root.userData._warmRootVis != null) {
      wingRuntime.root.visible = wingRuntime.root.userData._warmRootVis !== false;
      delete wingRuntime.root.userData._warmRootVis;
    }
    if (warmProxy) {
      if (warmScene) warmScene.remove(warmProxy);
      else if (ctx && ctx.scene) ctx.scene.remove(warmProxy);
      try { warmProxy.geometry.dispose(); } catch (_) {}
      warmProxy = null;
    }
    if (warmProxyI) {
      if (warmScene) warmScene.remove(warmProxyI);
      else if (ctx && ctx.scene) ctx.scene.remove(warmProxyI);
      try { warmProxyI.geometry.dispose(); } catch (_) {}
      warmProxyI = null;
    }
    if (warmScene) { warmScene.environment = null; warmScene = null; }
  }

  function finishWarm(ctx) {
    restoreWarmRoots(ctx);
    warmPending = false;
    warmFrame = true;
    mark('warm slices max=' + Math.round(warmSlow) + 'ms n=' + warmIndex);
    try { console.info('[palace load] warm-done', warmIndex, 'max', Math.round(warmSlow) + 'ms'); } catch (_) {}
    warmMeshes = null;
    renderUI();
  }

  // Fresh shader compiles can stall the GL driver 30–90 s AFTER compile()
  // returns, on the next GL call. r187 compileAsync runs compile() then
  // polls program.isReady() through KHR_parallel_shader_compile (non-blocking)
  // every 10 ms. The next material starts only when that program is ready.
  // Cached programs resolve in a few ms; we start the next one in this turn
  // up to WARM_BUDGET_MS so 65 entry materials finish in a couple of frames.
  // This is the same path on the iPhone and in the lab — no webdriver gate.
  const WARM_BUDGET_MS = 12;

  function beginWarmSlice(ctx) {
    if (warmPending || warmFrame || !warmMeshes) return;
    if (warmIndex >= warmMeshes.length) { finishWarm(ctx); return; }
    const e = warmMeshes[warmIndex];
    const o = e && e.obj;
    const heavy = o && (o.isSprite || o.isPoints || o.isSkinnedMesh);
    const proxy = !o ? null : heavy ? o : (o.isInstancedMesh ? warmProxyI : warmProxy);
    if (proxy && proxy !== o) {
      proxy.material = e.mat;
      const dir = new THREE.Vector3();
      ctx.camera.getWorldDirection(dir);
      proxy.position.copy(ctx.camera.position).addScaledVector(dir, 0.45);
      proxy.quaternion.copy(ctx.camera.quaternion);
      proxy.visible = true;
    } else if (o) {
      o.visible = o.userData._warmVis !== false;
      if (e.mat) o.material = o.material;
    }
    try { console.info('[palace load] warm-begin', warmIndex, '/', warmMeshes.length, e && e.mat && (e.mat.name || e.mat.type) || '', e && e.obj && (e.obj.name || e.obj.type) || ''); } catch (_) {}
    const tWarm = performance.now();
    const target = warmScene || ctx.scene;
    try { if (ctx.renderer.debug) ctx.renderer.debug.checkShaderErrors = false; } catch (_) {}

    function afterCompile() {
      const gl = ctx.renderer.getContext && ctx.renderer.getContext();
      return waitForGlIdle(gl).then(finishSlice);
    }

    function finishSlice() {
      const took = performance.now() - tWarm;
      try { console.info('[palace load] warm', warmIndex, '/', warmMeshes.length, Math.round(took) + 'ms'); } catch (_) {}
      if (took > warmSlow) warmSlow = took;
      if (took > 120) mark('warm ' + Math.round(took) + 'ms ' + ((e && e.mat && (e.mat.name || e.mat.type)) || (o && (o.name || o.type)) || '?'));
      if (proxy && proxy !== o) proxy.visible = false;
      else if (o) o.visible = false;
      warmIndex += 1;
      if (statusEl) statusEl.textContent = 'جارٍ تجهيز القاعة';
      renderUI();
      try { console.info('[palace load] warm-slice-end', warmIndex); } catch (_) {}
      warmPending = false;
      if (!warmMeshes || warmIndex >= warmMeshes.length) { finishWarm(ctx); return; }
      if (took < WARM_BUDGET_MS) beginWarmSlice(ctx);
    }

    warmPending = true;
    try {
      if (typeof ctx.renderer.compileAsync === 'function') {
        Promise.resolve(ctx.renderer.compileAsync(target, ctx.camera)).then(afterCompile, function (err) {
          mark('render ' + (err && err.message));
          afterCompile();
        });
      } else {
        if (typeof ctx.renderer.compile === 'function') ctx.renderer.compile(target, ctx.camera);
        else ctx.renderer.render(target, ctx.camera);
        afterCompile();
      }
    } catch (renderErr) {
      mark('render ' + (renderErr && renderErr.message));
      afterCompile();
    }
  }

  function r3Snapshot(ctx, phase) {
    const estimate = window.SinProcessMemory?.estimate({ scene: ctx.scene, renderer: ctx.renderer, phase, room: 'R3' });
    return {
      ...snapshotRendererInfo(ctx),
      cpuMB: estimate?.cpuMB ?? null, gpuMB: estimate?.gpuMB ?? null,
      heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      roots: ctx.scene.children.map(node => node.name || node.type)
    };
  }

  function beginR3(ctx) {
    if (!r3Preview && !r3Door?.isOpen()) return false;
    const hall = wingRuntime && window.PalaceWings?.state.hall;
    const passage = r3Passage(hall?.passages);
    if (!passage) return false;
    const p = ctx.hero.position;
    const [x, , z] = passage.position;
    const crossed = r3Entrance?.crossed(p.x - portalX, p.z - portalFront);
    if (!r3Preview && !crossed) return false;
    if (r3Preview && (portalX + x - p.x < 0.12 || portalX + x - p.x > 1.4 ||
        Math.abs(p.z - portalFront - z) > passage.width / 2 - R3_CLEARANCE ||
        Math.abs(p.y - floorY) > 0.6)) return false;
    r3Entry = { passage: { position: [...passage.position] }, hall: { wallThickness: hall.wallThickness, alcoveDepth: hall.alcoveDepth } };
    if (crossed) r3Entry.arrival = [p.x - portalX, p.y - floorY, p.z - portalFront];
    state = 'R3_FADING_OUT';
    r3Fade = 0;
    r3Curtain = document.createElement('div');
    r3Curtain.id = 'r3-transition';
    Object.assign(r3Curtain.style, {position:'fixed', inset:'0', zIndex:'12000', background:'#000', opacity:'0', pointerEvents:'auto'});
    document.body.appendChild(r3Curtain);
    r3Memory.before = r3Snapshot(ctx, 'R3-before');
    return true;
  }

  async function retireBeforeChapter(ctx, R3, memory, detachedAssets) {
    const {scene, hero, renderer} = ctx;
    const previous = scene.children.filter(node => node !== hero);
    const wingAssets = window.PalaceWings?.stageAssets() || [];
    const lookResources = window.SinGfx?.retireStageLook?.() || [];
    const previousResources = R3.resources([...previous, scene.environment, scene.background, palaceEnv, palaceEnvTarget,
      assets, specs?.map(spec => spec.result), wingAssets, gpuUploadQ, flameSprite.mat, lodPacks,
      instanceWallPacks, lookResources, detachedAssets, window.__r3LegacyResources?.(),
      renderer.properties?._map && Array.from(renderer.properties._map.keys()).filter(item => item?.isTexture)]);
    const previousEnvironment = scene.environment;
    hero.traverse(node => {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of materials) if (m?.envMap && (m.envMap === previousEnvironment || m.envMap === palaceEnv)) {
        m.envMap = null;
        m.needsUpdate = true;
      }
    });
    const retained = R3.resources([hero]);
    window.__releaseExteriorStage?.();
    window.__retireRoyalDoor?.();
    window.SinLightRig?.uninstall();
    scene.environment = scene.background = scene.fog = null;
    for (const node of previous) node.removeFromParent();
    const stoppingWings = window.PalaceWings?.retire();
    wingRuntime = null;
    group = null; hallBuilt = false; r3Door = r3Alcove = r3Entrance = null;
    delete window.__r3DoorTest;
    assets = specs = loadPromise = loadOk = setupTask = saved = colliderBakePromise = null;
    palaceEnv = palaceEnvTarget = null;
    colliders = []; lights = []; lightTargets = []; lightCandidates.length = 0;
    ramp = null; flames = []; fireMats = []; fireList = []; flameSprite.mat = null;
    outsideLights.length = 0;
    lodPacks = []; instanceWallPacks = []; hallShellMeshes = []; hallDecorMeshes = []; propCullList = [];
    gpuUploadQ.length = 0;
    delete window.__palaceColliderBake;
    // These buffers belong to the old hall; keeping the renderer and hero
    // preserves the active WebGL context, current animation and equipment.
    memory.disposed = R3.release(previousResources, retained);
    renderer.renderLists?.dispose();
    THREE.Cache.clear();
    await stoppingWings;
    const draco = await dracoLoaderPromise?.catch(() => null);
    draco?.dispose();
    dracoLoaderPromise = null;
    window.MeshoptDecoder?.disposeWorkers?.();
    if (window.MeshoptDecoder) window.MeshoptDecoder.__sinWorkers = false;
    window.SinProcessMemory?.purgeOrphanTextures(renderer, scene);
    memory.released = { ...flushReleasedGPU(ctx), ...r3Snapshot(ctx, 'chapter-released') };
  }

  async function loadR3(ctx) {
    const R3 = window.SinR3SealedZone;
    const chapter = r3Entry.chapter || 'r3';
    const memory = chapterMemory(chapter);
    const releaseStage = retireBeforeChapter(ctx, R3, memory, r3Stage?.detachedAssets?.());
    r3Stage?.dispose?.();
    r3Stage = null;
    await releaseStage;
    const origin = new THREE.Vector3(portalX, floorY, portalFront);
    const stage = R3.mount(THREE, r3Entry.passage, r3Entry.hall, origin, { chapter, entry: r3Entry });
    const envelope = new THREE.Group();
    envelope.name = chapter === 'u1' ? 'U1Stage' : chapter === 'irkalla' ? 'IrkallaStage' : 'R3Stage';
    envelope.position.copy(origin);
    envelope.add(stage.root, new THREE.HemisphereLight(0xe9e9e9, 0x525252, 1.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(3, 9, -4);
    envelope.add(key);
    ctx.scene.add(envelope);
    stage.applyEnvironment?.(ctx.scene);
    await stage.ready(ctx.renderer, ctx.hero);
    r3Stage = stage;
    const arrival = r3Entry.arrival || stage.spawn;
    if (r3Entry.arrival) arrival[1] = stage.nearFloor(arrival[0], arrival[2], arrival[1])?.y ?? arrival[1];
    // A direct chapter start lands past the stage's own start: keep the
    // curtain down until the deferred dressing there is complete.
    if (r3Entry.chapter && r3Entry.arrival) await stage.settled?.();
    ctx.hero.position.set(origin.x + arrival[0], origin.y + arrival[1], origin.z + arrival[2]);
    const facing = r3Entry.facing ?? stage.spawnFacing ?? -Math.PI / 2;
    ctx.setFacing(facing);
    stage.update(...arrival);
    followCamera(ctx.camera, ctx.hero, facing, FOLLOW_PITCH, FOLLOW_DIST, 0.016, true, true);
    const warmup = window.SinZoneStreamer?.prepareRender;
    if (warmup) memory.prewarm = await warmup(THREE, ctx.renderer, ctx.scene, ctx.camera, {
      roots: [envelope, ctx.hero, ...(stage.encounter?.()?.prepare || [])],
      shouldContinue: () => r3Stage === stage && envelope.parent === ctx.scene
    });
    ctx.renderer.render(ctx.scene, ctx.camera);
    memory.loaded = { ...r3Snapshot(ctx, chapter + '-loaded'), budget: stage.budget, cost: stage.cost };
    r3Fade = 0;
    state = 'R3_FADING_IN';
    stage.prefetch?.();
  }

  function failR3(error) {
    state = 'R3_FAILED';
    if (!r3Curtain) {
      r3Curtain = document.createElement('div');
      r3Curtain.id = 'r3-transition';
      document.body.appendChild(r3Curtain);
    }
    r3Curtain.textContent = r3Entry?.chapter === 'u1' ? 'تعذّر تحميل العالم السفلي' :
      r3Entry?.chapter === 'irkalla' ? 'تعذّر تحميل مملكة إركالا' : 'تعذّر عرض مقام العهد المدفون';
    Object.assign(r3Curtain.style, {position:'fixed', inset:'0', zIndex:'12000', background:'#000', opacity:'1',
      display:'grid', placeItems:'center', color:'#fff'});
    console.error('[R3] transition failed', error);
  }

  function tickR3(dt, ctx) {
    if (state === 'R3_FADING_OUT') {
      r3Fade = Math.min(1, r3Fade + dt / 0.55);
      r3Curtain.style.opacity = String(r3Fade);
      if (r3Fade < 1) return;
      state = 'R3_BLACK';
      requestAnimationFrame(() => {
        loadR3(ctx).catch(error => {
          failR3(error);
        });
      });
      return;
    }
    if (state === 'R3_FADING_IN') {
      r3Fade = Math.min(1, r3Fade + dt / (r3Entry.chapter === 'u1' || r3Entry.chapter === 'irkalla' ? 0.8 : 0.55));
      r3Curtain.style.opacity = String(1 - r3Fade);
      if (r3Fade === 1) {
        r3Curtain.remove();
        r3Curtain = null;
        state = 'R3';
      }
    }
    if (state === 'R3' || state === 'R3_FADING_IN') {
      const p = ctx.hero.position;
      if (state === 'R3' && tickR3Lift(dt, ctx)) return;
      if (state === 'R3' && r3Stage.tickGate) r3Stage.tickGate(dt, ctx, ctx.gateMotion > .18);
      if (state === 'R3' && r3Entry.chapter === 'u1' && r3Stage.crossing?.(p.x - portalX, p.y - floorY, p.z - portalFront)) {
        beginIrkalla(ctx);
        return;
      }
      r3Stage.update(p.x - portalX, p.y - floorY, p.z - portalFront, dt);
    }
  }

  // The black frame is the lift's one-way chapter boundary. Keep the
  // same position relative to the cabin and the same player instance.
  let r3LiftVeil = null;
  function tickR3Lift(dt, ctx) {
    const p = ctx.hero.position;
    const ride = r3Stage.lift?.(p.x - portalX, p.y - floorY, p.z - portalFront, dt);
    if (!ride) return false;
    if (ride.fade > 0 && !r3LiftVeil) {
      r3LiftVeil = document.createElement('div');
      r3LiftVeil.id = 'r3-lift-veil';
      Object.assign(r3LiftVeil.style, { position: 'fixed', inset: '0', zIndex: '11990', background: '#000',
        opacity: '0', pointerEvents: 'none' });
      document.body.appendChild(r3LiftVeil);
    }
    if (r3LiftVeil) r3LiftVeil.style.opacity = String(ride.fade);
    if (ride.fade === 0 && r3LiftVeil) { r3LiftVeil.remove(); r3LiftVeil = null; }
    if (!ride.shift) return false;
    underworldMemory.before = r3Snapshot(ctx, 'u1-before');
    Object.assign(r3Entry, { chapter: 'u1', arrival: [p.x - portalX, p.y - floorY + ride.shift[1], p.z - portalFront],
      facing: ctx.hero.rotation.y });
    r3Curtain = r3LiftVeil;
    r3LiftVeil = null;
    r3Curtain.style.pointerEvents = 'auto';
    state = 'R3_BLACK';
    requestAnimationFrame(() => loadR3(ctx).catch(failR3));
    return true;
  }

  // The Gate of Irkalla is the point of no return into the kingdom (irkalla-world.js). The curtain falls,
  // the whole sealed chapter (U1 and everything still resident before it) is released by the same
  // retirement as every chapter boundary, and Irkalla loads as a world of its own; Sîn, his equipment,
  // controls and camera continue. Nothing leads back: no chapter before it is ever mounted again.
  const IRKALLA_SAVE = 'sin:irkalla-world:v1';
  function beginIrkalla(ctx) {
    const p = ctx.hero.position;
    irkallaMemory.before = r3Snapshot(ctx, 'irkalla-before');
    Object.assign(r3Entry, { chapter: 'irkalla', arrival: [p.x - portalX, p.y - floorY, p.z - portalFront],
      facing: ctx.hero.rotation.y, irkSpawn: null });
    try { localStorage.setItem(IRKALLA_SAVE, JSON.stringify({ entered: true, at: Date.now() })); } catch (_) { /* storage off */ }
    state = 'R3_FADING_OUT';
    r3Fade = 0;
    r3Curtain = document.createElement('div');
    r3Curtain.id = 'r3-transition';
    Object.assign(r3Curtain.style, { position: 'fixed', inset: '0', zIndex: '12000', background: '#000', opacity: '0', pointerEvents: 'auto' });
    document.body.appendChild(r3Curtain);
  }

  function tickR3Door(dt, hero) {
    r3Door?.update(dt, hero.position, Math.max(1.9, H * 1.05));
  }

  function tick(dt, ctx) {
    rig.idle++; // frames since the camera rig last ran (a re-entry snaps instead of swinging)
    try {
      if (inR3()) { lastContext = ctx; lastDt = dt; tickR3(dt, ctx); return; }
      if (state === 'DONE') {
        if (beginR3(ctx)) { lastContext = ctx; return; }
        tickR3Door(dt, ctx.hero);
      }
      tickInner(dt, ctx);
    }
    catch (err) {
      console.error(err);
      runtimeErrors.push('tick: ' + (err && (err.stack || err.message) || err));
      if (inR3()) { failR3(err); return; }
      if (state !== 'IDLE' && state !== 'FAILED') {
        loadError = err;
        state = 'FAILED';
        try { showFail(err); } catch (e2) { /* keep the page alive */ }
      }
    }
  }
  let lastContext = null;
  function tickInner(dt, ctx) {
    lastContext = ctx;
    lastDt = dt;
    updateOutsideLightFades(dt);
    clock += dt;
    fireMats.forEach(function (m) {
      if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = clock;
    });
    if (group && hallBuilt && (state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' || state === 'DONE')) animateHall(dt, ctx);
    if (ctx.hero) heroSnap = ctx.hero.position.x.toFixed(2) + ', ' + ctx.hero.position.y.toFixed(2) + ', ' + ctx.hero.position.z.toFixed(2);
    lastDoor = !!ctx.doorOpen;
    if (ctx.renderer) {
      aniso.v = ctx.renderer.capabilities.getMaxAnisotropy();
      watchContext(ctx.renderer);
    }
    const portal = ctx.portal;
    if (!portal) return;
    if (debugOn()) renderDebug();
    if (state === 'IDLE') {
      if (!ctx.doorOpen || busy) return;
      const p = ctx.hero.position;
      if (p.z <= portal.frontZ + 0.02) approachY = p.y;
      if (p.z > portal.frontZ + 0.05 && Math.abs(p.x - portal.x) < portal.width * 0.42) {
        busy = true;
        saved = p.clone();
        const box = new THREE.Box3().setFromObject(ctx.hero);
        H = Math.max(1.2, box.getSize(new THREE.Vector3()).y);
        floorY = approachY == null ? p.y : approachY;
        p.y = floorY;
        ensureLoadScreen();
        loadEl.style.opacity = '0';
        loadEl.style.pointerEvents = 'auto';
        if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
        if (retryBtn) retryBtn.style.display = 'none';
        state = 'FADING_OUT';
        fadeT = 0;
        holdT = 0;
        loadOk = null; setupTask = null;
        loadError = null;
        hallBuilt = false;
        warmFrame = false;
        gpuFlushed = false;
        teardownPhase = 0;
        preTeardownInfo = null;
        postTeardownInfo = null;
        warmMeshes = null;
        occupant = true;
        palaceLoadStarted = false;
        loadStartedAt = 0;
        // Snap camera behind the hero immediately so the door walk never
        // starts with the outdoor chase lens inside his body.
        aimCamera(ctx, true);
        note('threshold x=' + p.x.toFixed(2) + ' z=' + p.z.toFixed(2) + ' door=' + ctx.doorOpen);
        try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('info', 'threshold door entry'); } catch (_) {}
        renderUI();
      }
      return;
    }
    if (state === 'FADING_OUT') {
      fadeT += dt;
      const u = Math.min(1, fadeT / CONFIG.fadeOutSeconds);
      loadEl.style.opacity = String(easeInOut(u));
      ctx.hero.position.y = floorY;
      ctx.hero.position.z += 1.28 * dt;
      ctx.setFacing(0);
      aimCamera(ctx, false);
      // No palace fetch/parse/create while the outside is still alive.
      if (u >= 1) {
        state = 'LOADING';
        holdT = 0;
        window.__sinEntryBlackout = true;
        note('black');
        try { if (window.SinMemoryOverlay) SinMemoryOverlay.note('info', 'black screen — begin teardown gate'); } catch (_) {}
      }
      return;
    }
    if (state === 'LOADING') {
      holdT += dt;
      ctx.hero.position.y = floorY;
      aimCamera(ctx, false);
      renderUI();
      // Keep GPU uploads inside the 50 ms budget even if the async loader
      // is between assets. Never do an unbounded initTexture burst here.
      try { pumpGpuUploads(ctx.renderer, 50); } catch (_) {}
      // Strict order: pause → dispose outside → confirm drop → only then load.
      if (teardownPhase < 5) {
        advanceTeardownGate(ctx);
        if (loadOk === false) { state = 'FAILED'; showFail(loadError); }
        return;
      }
      if (loadOk === true && holdT >= CONFIG.minBlackHoldSeconds) {
        state = 'SETUP';
      }
      if (loadOk === false && holdT >= CONFIG.minBlackHoldSeconds) { state = 'FAILED'; showFail(loadError); }
      return;
    }
    if (state === 'FAILED') {
      ctx.hero.position.y = floorY;
      loadEl.style.opacity = '1';
      window.__sinEntryBlackout = false;
      return;
    }
    if (state === 'SETUP') {
      if (statusEl) statusEl.textContent = 'جارٍ بناء القاعة';
      renderUI();
      if (!setupTask) {
        const saved = ctx;
        setupTask = (async function () {
          try {
            try { window.__palaceSetupBusy = true; } catch (_) {}
            const tBuild = performance.now();
            try { console.info('[palace load] SETUP build-start'); } catch (_) {}
            await build(saved);
            try { console.info('[palace load] SETUP build-end', Math.round(performance.now() - tBuild) + 'ms'); } catch (_) {}
            hallBuilt = true;
            const tPost = performance.now();
            placeHero(saved);
            try { console.info('[palace load] SETUP placeHero', Math.round(performance.now() - tPost) + 'ms'); } catch (_) {}
            // Hide the city before any palace frame. Drawing the whole avenue
            // together with the new hall uploads enough geometry to kill the tab,
            // which reloads the game back to the opening loading screen at 99%.
            holdCull(saved.scene, saved.hero);
            try { console.info('[palace load] SETUP holdCull', Math.round(performance.now() - tPost) + 'ms'); } catch (_) {}
            note('built ' + Math.round(performance.now() - tBuild) + 'ms');
            try { console.info('[palace load] SETUP after-note'); } catch (_) {}
            // Do not schedule reportHeaviest(scene) here. A setTimeout(0)
            // walk of the full scene raced the first REVEAL warm slice and
            // froze WebKit for 30s+ (it still traversed leftover outdoor
            // nodes). Diagnostics run on palace roots after DONE.
            try { console.info('[palace load] SETUP to-reveal'); } catch (_) {}
            // Keep the blackout through REVEAL warm-up so the main loop does
            // not draw a full palace frame (that compiles every shader at once
            // and kills the iPhone tab). Tick still runs the one-material warm.
            renderUI();
            state = 'REVEAL';
            fadeT = 0;
            warmFrame = false;
            libraryEntryPending = !!(wingRuntime && window.PalaceWings && PalaceWings.prepareEntryLibrary);
            warmMeshes = null;
            warmScene = null;
            warmPending = false;
            liveCompilePending = false;
            liveCompileDone = false;
            streamHoldFrames = 0;
            try { window.__sinStreamHold = false; } catch (_) {}
            try { window.__palaceSetupBusy = false; } catch (_) {}
            try { console.info('[palace load] REVEAL-enter'); } catch (_) {}
          } catch (err) {
            console.error(err);
            runtimeErrors.push('SETUP: ' + (err && (err.stack || err.message) || err));
            loadError = err;
            state = 'FAILED';
            showFail(err);
          }
        })();
      }
      return;
    }
    if (state === 'REVEAL') {
      // One full palace frame used to compile every new shader and draw the
      // whole hall at once. The browser treats that as a dead tab and reloads
      // the opening screen while the bar is stuck at 99%. Compile one material
      // per frame on a tiny stand-in, then draw the real hall once.
      if (!warmFrame) {
        if (!warmPending) holdCull(ctx.scene, ctx.hero);
        if (!warmMeshes) {
          try { console.info('[palace load] REVEAL-warm-collect'); } catch (_) {}
          const seen = new Set();
          warmMeshes = [];
          const consider = function (root, visibleOnly) {
            if (!root) return;
            root.traverse(function (o) {
              if (visibleOnly) {
                let parent = o;
                while (parent) {
                  if (!parent.visible) return;
                  if (parent === root) break;
                  parent = parent.parent;
                }
              }
              if (!o.isMesh && !o.isSprite && !o.isPoints) return;
              const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
              if (!mats.length || mats.every(function (m) { return !m || seen.has(m.uuid); })) return;
              mats.forEach(function (m) {
                if (!m || seen.has(m.uuid)) return;
                seen.add(m.uuid);
                warmMeshes.push({ obj: o, mat: m });
              });
            });
          };
          consider(group);
          // Hidden wing rooms can contain dozens of large authored materials.
          // Warming them all at the palace entrance caused long stalls and GPU resets.
          if (wingRuntime && wingRuntime.root) consider(wingRuntime.root, true);
          if (ctx.hero) consider(ctx.hero);
          // The first warm frame used to leave every mesh that shares a material
          // visible, so it drew the whole hall while compiling and the browser
          // reloaded the game back to the opening screen before 100%.
          if (group) {
            group.userData._warmRootVis = group.visible;
            group.visible = false;
          }
          if (wingRuntime && wingRuntime.root) {
            wingRuntime.root.userData._warmRootVis = wingRuntime.root.visible;
            wingRuntime.root.visible = false;
          }
          warmMeshes.forEach(function (e) {
            if (e.obj.userData._warmVis == null) e.obj.userData._warmVis = e.obj.visible;
            e.obj.visible = false;
          });
          if (ctx.hero && ctx.hero.userData._warmHero == null) {
            ctx.hero.userData._warmHero = ctx.hero.visible;
            ctx.hero.visible = false;
          }
          const tiny = new THREE.BufferGeometry();
          tiny.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.04, 0, 0, 0, 0.04, 0], 3));
          tiny.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
          tiny.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1], 2));
          tiny.setIndex([0, 1, 2]);
          warmProxy = new THREE.Mesh(tiny, new THREE.MeshBasicMaterial());
          warmProxy.frustumCulled = false;
          warmProxy.visible = false;
          warmProxy.name = 'warm-proxy';
          warmProxyI = new THREE.InstancedMesh(tiny.clone(), new THREE.MeshBasicMaterial(), 1);
          warmProxyI.frustumCulled = false;
          warmProxyI.visible = false;
          warmProxyI.name = 'warm-proxy-i';
          const idm = new THREE.Object3D();
          idm.updateMatrix();
          warmProxyI.setMatrixAt(0, idm.matrix);
          warmProxyI.instanceMatrix.needsUpdate = true;
          // Isolated compile scene: the first renderer.render(ctx.scene) after
          // SETUP walked every leftover outdoor node (updateMatrixWorld) and
          // compiled hall shaders against the full graph — a multi-minute
          // software-GL stall at REVEAL-warm-n. Lights are cloned so the
          // compiled program matches the first real hall frame.
          // With the light rig the compile scene carries exactly the fixed
          // layout every palace frame uses (no lights copied from the hall).
          const rigScene = window.SinLightRig && SinLightRig.active() ? SinLightRig.compileScene(ctx.scene) : null;
          warmScene = rigScene || new THREE.Scene();
          warmScene.environment = ctx.scene.environment;
          if (ctx.scene.environmentIntensity != null) warmScene.environmentIntensity = ctx.scene.environmentIntensity;
          if (ctx.scene.fog) warmScene.fog = ctx.scene.fog;
          const addLights = function (root) {
            if (!root || !root.traverse) return;
            root.traverse(function (o) {
              if (!o.isLight || (o.intensity != null && o.intensity <= 0)) return;
              try {
                const c = o.clone();
                const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
                o.getWorldPosition(wp); o.getWorldQuaternion(wq); o.getWorldScale(ws);
                c.position.copy(wp); c.quaternion.copy(wq); c.scale.copy(ws);
                warmScene.add(c);
              } catch (_) {}
            });
          };
          if (!rigScene) {
            addLights(group);
            addLights(wingRuntime && wingRuntime.root);
          }
          warmScene.add(warmProxy);
          warmScene.add(warmProxyI);
          warmIndex = 0;
          warmSlow = 0;
          mark('warm materials ' + warmMeshes.length);
          try { console.info('[palace load] REVEAL-warm-n', warmMeshes.length); } catch (_) {}
          // Sync drainCpuNow here walked the hall and wings long enough to
          // freeze WebKit for minutes. GPU uploads already ran during LOADING.
          // A deferred drain still runs after the last warm slice.
          try { console.info('[palace load] REVEAL-warm-ready'); } catch (_) {}
          try {
            const gl = ctx.renderer.getContext();
            const extInfo = gl && gl.getExtension('WEBGL_debug_renderer_info');
            const rn = extInfo ? String(gl.getParameter(extInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
            const khr = !!(gl && gl.getExtension('KHR_parallel_shader_compile'));
            console.info('[palace load] gl-renderer', rn || '(hidden)', 'khr-parallel', khr, 'compileAsync', typeof ctx.renderer.compileAsync === 'function');
          } catch (_) {}
        }
        if (!warmPending) beginWarmSlice(ctx);
        return;
      }
      if (libraryEntryPending) {
        const libraryPhase = PalaceWings.prepareEntryLibrary(() => drainCpuNow(ctx, 'library-budget'));
        if (libraryPhase !== 'ready') return;
        libraryEntryPending = false;
      }
      fadeT += dt;
      loadEl.style.opacity = '1';
      renderUI();
      ctx.hero.position.y = floorY;
      aimCamera(ctx, false);
      if (fadeT >= CONFIG.revealHoldSeconds && shownPercent() >= 100) {
        // Keep the blackout through the load fade so the first full hall
        // renderer.render (and its shader compiles) cannot freeze WebKit
        // before we reach DONE. The game loop ticks FADING_IN without a
        // 3D present; blackout lifts when state becomes DONE.
        state = 'FADING_IN';
        fadeT = 0;
        note('reveal');
        try { console.info('[palace load] FADING_IN'); } catch (_) {}
      }
      return;
    }
    if (state === 'FADING_IN') {
      fadeT += dt;
      const u = Math.min(1, fadeT / CONFIG.fadeInSeconds);
      loadEl.style.opacity = String(1 - easeOut(u));
      ctx.hero.position.y = floorY;
      aimCamera(ctx, false);
      // Entrance materials were compiled on proxies. The first live
      // renderer.render can still compile new program variants (skinning,
      // shadows, the real light list). Do that here, on the real scene,
      // while the blackout is up, then lift it.
      if (u >= 1 && !liveCompileDone) {
        if (!liveCompilePending) {
          liveCompilePending = true;
          try { console.info('[palace load] live-compile-begin'); } catch (_) {}
          const tLive = performance.now();
          function afterLive() {
            const took = performance.now() - tLive;
            try { console.info('[palace load] live-compile-end', Math.round(took) + 'ms'); } catch (_) {}
            const gl = ctx.renderer.getContext && ctx.renderer.getContext();
            waitForGlIdle(gl).then(function () {
              liveCompilePending = false;
              liveCompileDone = true;
            });
          }
          try {
            if (ctx.renderer.debug) ctx.renderer.debug.checkShaderErrors = false;
            if (typeof ctx.renderer.compileAsync === 'function') {
              Promise.resolve(ctx.renderer.compileAsync(ctx.scene, ctx.camera)).then(afterLive, afterLive);
            } else if (typeof ctx.renderer.compile === 'function') {
              ctx.renderer.compile(ctx.scene, ctx.camera);
              afterLive();
            } else {
              afterLive();
            }
          } catch (e) {
            mark('live-compile ' + (e && e.message));
            afterLive();
          }
        }
        return;
      }
      if (u >= 1 && liveCompileDone) {
        loadEl.style.opacity = '0';
        loadEl.style.pointerEvents = 'none';
        // Finish the load fade directly into gameplay; skip the scripted entrance walk/camera shot.
        // Force a cull with the current camera so the census (and the
        // first present) see the same region vis as a steady hall frame.
        try { if (wingRuntime && window.PalaceWings && PalaceWings.tick) PalaceWings.tick(0, ctx); } catch (_) {}
        // PMREM + interior look while still blacked out (see SinGfx.prepareInteriorLook).
        try { if (window.SinGfx && SinGfx.prepareInteriorLook) SinGfx.prepareInteriorLook(); } catch (_) {}
        try {
          const n = prepareHallFrustumCull(group);
          console.info('[palace load] hall-frustum-cull', n);
        } catch (_) {}
        try { if (ctx && ctx.camera) updateLODs(ctx.camera); } catch (_) {}
        try { censusPendingFrame(ctx, 'pre-DONE'); } catch (ce) { try { console.info('[palace load] frame-census-fail', String(ce).slice(0, 160)); } catch (_) {} }
        state = 'DONE';
        fadeT = 0;
        entranceLeft = 0;
        entryCut = true;
        note('done (entrance cinematic skipped)');
        renderDebug();
        streamHoldFrames = 3;
        try { window.__sinStreamHold = true; } catch (_) {}
        window.__sinEntryBlackout = false;
        try { console.info('[palace load] DONE'); } catch (_) {}
        setTimeout(function () {
          try {
            if (inR3()) return;
            snapshotMeshBudget('post-palace-build', ctx);
            if (window.SinMemoryOverlay) {
              if (group) SinMemoryOverlay.reportHeaviest(group, 'post-palace-build');
              if (wingRuntime && wingRuntime.root) SinMemoryOverlay.reportHeaviest(wingRuntime.root, 'post-palace-build-wings');
            }
          } catch (_) {}
        }, 500);
      }
      return;
    }
    if (state === 'ENTRANCE') {
      const step = Math.min(entranceLeft, 0.48 * dt);
      const p = ctx.hero.position;
      const nz = p.z + step;
      if (!blocks(p.x, nz)) p.z = nz;
      else entranceLeft = 0;
      entranceLeft = Math.max(0, entranceLeft - step);
      p.y = floorAt(p.x, p.z);
      ctx.setFacing(0);
      aimCamera(ctx, false);
      if (entranceLeft <= 0) { state = 'SETTLE'; fadeT = 0; note('settle'); }
      return;
    }
    if (state === 'SETTLE') {
      fadeT += dt;
      ctx.hero.position.y = floorAt(ctx.hero.position.x, ctx.hero.position.z);
      ctx.setFacing(0);
      aimCamera(ctx, false);
      if (fadeT >= 0.9) { state = 'DONE'; note('done'); renderDebug(); }
      return;
    }
    if (state === 'DONE') {
      const _trD = (typeof window !== 'undefined' && window.__sinTrace) ? window.__sinTrace : null;
      if (_trD) _trD('PalaceInterior.tick-DONE-enter');
      if (streamHoldFrames > 0) {
        streamHoldFrames -= 1;
        try { window.__sinStreamHold = streamHoldFrames > 0; } catch (_) {}
        if (streamHoldFrames <= 0) {
          try { console.info('[palace load] stream-hold-lifted'); } catch (_) {}
        }
      }
      const lx = ctx.hero.position.x - portalX;
      const lz = ctx.hero.position.z - portalFront;
      const inHall = lz >= -0.08 && lz <= hallLen + 0.4 && Math.abs(lx) <= hallW / 2 + 0.2;
      const inWings = !!(wingRuntime && window.PalaceWings && PalaceWings.contains(lx, lz));
      occupant = inHall || inWings || !!inR3Alcove(lx, lz) || !!r3Entrance?.floorAt(lx, lz);
      // The hall shell (floor, ceiling, murals) must NEVER be hidden while
      // the player is in the palace. The previous `wingRuntime ? (inHall ||
      // palaceSeen) : occupant` set group.visible = false the moment the
      // player stepped into a corridor (inHall false) if palaceVisible() /
      // inWedge failed — on a real iPhone that dropped draws 149→31 and
      // left the clear-color void where the hall should be. palaceSeen is
      // kept for LOD / setDeepWing only. Frustum-cull off-screen meshes;
      // do not hide the hall group.
      const palaceSeen = inWings && (typeof PalaceWings.palaceVisible !== 'function' || PalaceWings.palaceVisible());
      void palaceSeen;
      if (group) group.visible = !!occupant;
      setExteriorVisible(ctx.scene, !occupant);
      if (ctx.renderer && ctx.renderer.info && ctx.renderer.info.render) {
        const inf = ctx.renderer.info.render;
        if (inf.calls) perfNote = 'calls=' + inf.calls + ' tris=' + inf.triangles;
      }
    }
  }

  function blocks(x, z) {
    if (inR3()) {
      if (r3Locked()) return true;
      const p = lastContext.hero.position;
      return r3Stage.blocks(x - portalX, z - portalFront, p.y - floorY, p.x - portalX, p.z - portalFront, 0.32);
    }
    const active = state === 'FADING_IN' || state === 'REVEAL' || state === 'SETUP' || state === 'ENTRANCE' || state === 'SETTLE' || (state === 'DONE' && occupant);
    if (!active) return false;
    const hero = wingRuntime && window.PalaceWings && PalaceWings.state.ctx.hero;
    const fromY = hero ? hero.position.y : floorY;
    if (r3Entrance && hero) {
      const lx = x - portalX, lz = z - portalFront;
      const hx = hero.position.x - portalX, hz = hero.position.z - portalFront;
      if (r3Entrance.floorAt(lx, lz) || r3Entrance.floorAt(hx, hz)) {
        return r3Entrance.blocks(lx, lz, hx, hz, R3_CLEARANCE);
      }
    }
    if (wingRuntime && window.PalaceWings && PalaceWings.capsuleBlocked(x - portalX, z - portalFront, 0.32, fromY - floorY)) return true;
    // Height-aware: boxes entirely above the hero's head (arch lintels over the open wing
    // passages) or below the feet must not act as full-height walls in this 2D check.
    const feet = floorAt(x, z, fromY), head = feet + Math.max(1.9, H * 1.05);
    if (r3Door?.blocks(x, z, feet, head, R3_CLEARANCE)) return true;
    for (const c of colliders) {
      if (c.miny >= head || c.maxy <= feet + 0.08) continue;
      if (x > c.minx && x < c.maxx && z > c.minz && z < c.maxz) return true;
    }
    return false;
  }

  function rayHit(ox, oy, oz, dx, dy, dz, b) {
    let tmin = 0, tmax = 1;
    const slabs = [[ox, dx, b.minx, b.maxx], [oy, dy, b.miny, b.maxy], [oz, dz, b.minz, b.maxz]];
    for (let i = 0; i < slabs.length; i++) {
      const o = slabs[i][0], d = slabs[i][1], mn = slabs[i][2], mx = slabs[i][3];
      if (Math.abs(d) < 1e-8) { if (o < mn || o > mx) return null; }
      else {
        let t1 = (mn - o) / d, t2 = (mx - o) / d;
        if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    if (tmax < 0 || tmin > 1) return null;
    return tmin;
  }

  // ---------------------------------------------------------------------------
  // THIRD-PERSON CAMERA RIG (palace hall + wings)
  // The camera always sits on the ray from a pivot at the hero's shoulders,
  // pointing back along the view yaw/pitch, at the longest distance that keeps a
  // CAM_RADIUS sphere clear of walls, door jambs, lintels, floor and ceiling.
  //   - it pulls IN instantly when something comes between (never clips through);
  //   - it eases back OUT slowly (no pumping);
  //   - it is rigidly attached to the hero (no position lerp that lags behind on
  //     a sprint and then gets snapped by a collision clamp: that fight was the
  //     shake on entry and the "camera flies away" in the narrow wing corridors).
  // Small free-standing hall props (throne, braziers) do not yank the camera in
  // when they pass between it and the hero; the camera is only stopped in front
  // of one when it would otherwise end up inside it. Every wing box (walls, door
  // jambs, columns, lions, plants) is a full obstacle.
  const CAM_RADIUS = 0.3;      // clearance kept around the lens (m)
  const CAM_PIVOT = 1.18;      // look height; matches index.html CAM_LOOK so the body stays framed
  const CAM_MIN = 0.35;        // closest the lens may get to the pivot (m)
  const CAM_OUT = 2.4;         // ease-out rate after an obstruction clears (1/s)
  const CAM_ZOOM = 4;          // ease rate for requested distance changes (1/s)
  const CAM_TURN = 10;         // yaw/pitch smoothing (1/s) — light, keeps touch drag responsive
  const FOLLOW_DIST = 3.45, FOLLOW_PITCH = 0.22;                // = index.html CAM_DIST / CAM_PITCH
  const ENTRY_DIST = 3.85, ENTRY_PITCH = 0.24, ENTRY_LOOK = 1.12; // entrance: doorway shot, same cinematic scale
  let entryCam = null, entryCut = false;
  const rig = { d: -1, ds: FOLLOW_DIST, yaw: 0, pitch: FOLLOW_PITCH, idle: 0, fresh: false, escapeYaw: 0, escapePitch: 0, escapeTargetYaw: 0, escapeTargetPitch: 0, escapeCheckAt: 0 };
  const camBox = { minx: 0, maxx: 0, miny: 0, maxy: 0, minz: 0, maxz: 0 };
  const noCameraColliders = [];
  function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function insideBox(x, y, z, b) { return x >= b.minx && x <= b.maxx && y >= b.miny && y <= b.maxy && z >= b.minz && z <= b.maxz; }

  // Ceiling height (world y) above a point, or +Infinity when unknown.
  function ceilingAt(x, z, feetY) {
    if (r3Stage) return floorY + (r3Stage.nearFloor(x - portalX, z - portalFront, feetY - floorY)?.ceiling ?? Infinity);
    const stairFloor = r3Entrance?.floorAt(x - portalX, z - portalFront);
    if (stairFloor) return floorY + stairFloor.ceiling;
    if (wingRuntime && window.PalaceWings && PalaceWings.state && PalaceWings.state.root) {
      const root = PalaceWings.state.root.position, lx = x - root.x, lz = z - root.z;
      if (PalaceWings.contains(lx, lz)) {
        const r = PalaceWings.regionAt(lx, lz);
        if (r && r.height > 0) return root.y + r.height;
      }
    }
    const lx = x - portalX, lz = z - portalFront;
    if (inR3Alcove(lx, lz)) return floorY + r3Alcove.ceiling;
    if (Math.abs(lx) <= hallW / 2 + 0.6 && lz >= -0.5 && lz <= hallLen + 0.6) return floorY + CONFIG.hallHeightH * H;
    return Infinity;
  }

  function isProp(b) { return !b._wing && Math.max(b.maxx - b.minx, b.maxz - b.minz) < 8; }
  function padBox(b, r) {
    camBox.minx = b.minx - r; camBox.maxx = b.maxx + r;
    camBox.miny = b.miny - r; camBox.maxy = b.maxy + r;
    camBox.minz = b.minz - r; camBox.maxz = b.maxz + r;
    return camBox;
  }
  // Longest clear distance (≤ len) along the unit ray (ux,uy,uz) from the pivot.
  // props=false: walls only. props=true: only props that would contain the lens at len.
  function castCamera(px, py, pz, ux, uy, uz, len, feetY, props) {
    const r = CAM_RADIUS;
    const ex = px + ux * len, ey = py + uy * len, ez = pz + uz * len;
    const lox = Math.min(px, ex) - r, hix = Math.max(px, ex) + r;
    const loy = Math.min(py, ey) - r, hiy = Math.max(py, ey) + r;
    const loz = Math.min(pz, ez) - r, hiz = Math.max(pz, ez) + r;
    let best = len;
    const wings = wingRuntime && window.PalaceWings && PalaceWings.state;
    const library = wings && wings.library;
    const libraryBoxes = (library && library.cameraColliders) || noCameraColliders;
    const archiveBoxes = (wings && wings.archive && wings.archive.cameraColliders) || noCameraColliders;
    const observatoryBoxes = (wings && wings.observatory && wings.observatory.cameraColliders) || noCameraColliders;
    const sacredHallBoxes = (wings && wings.sacredHall && wings.sacredHall.cameraColliders) || noCameraColliders;
    const entranceBoxes = (wings && wings.sacredEntrance && wings.sacredEntrance.cameraColliders) || noCameraColliders;
    const templeDoors=wings?.templeDoors?.cameraBoxes||noCameraColliders;
    const libraryDoors=wings?.libraryDoors?.cameraBoxes||noCameraColliders;
    const studyBoxes=wings?.study?.cameraColliders||noCameraColliders;
    const kingBoxes=wings?.k5Dress?.cameraColliders||noCameraColliders;
    const purificationBoxes = (wings && wings.purificationHall && wings.purificationHall.cameraColliders) || noCameraColliders;
    const sanctuaryBoxes = (wings && wings.lunarSanctuary && wings.lunarSanctuary.cameraColliders) || noCameraColliders;
    const offeringsBoxes = (wings && wings.royalOfferings && wings.royalOfferings.cameraColliders) || noCameraColliders;
    const staticCount = colliders.length, libraryCount = staticCount + libraryBoxes.length;
    const archiveCount = libraryCount + archiveBoxes.length;
    const observatoryCount = archiveCount + observatoryBoxes.length;
    const sacredHallCount = observatoryCount + sacredHallBoxes.length;
    const offeringsCount = sacredHallCount + offeringsBoxes.length;
    const sanctuaryCount = offeringsCount + sanctuaryBoxes.length;
    const purificationCount = sanctuaryCount + purificationBoxes.length;
    const entranceCount = purificationCount + entranceBoxes.length;
    const templeDoorCount=entranceCount+templeDoors.length,libraryDoorCount=templeDoorCount+libraryDoors.length;
    const studyCount=libraryDoorCount+studyBoxes.length;
    const kingCount = studyCount + kingBoxes.length;
    const stair = r3Stage || r3Entrance;
    const r3Boxes = stair?.cameraBoxesAt(px - portalX, pz - portalFront, feetY - floorY) || noCameraColliders;
    for (let i = 0; i < kingCount + r3Boxes.length; i++) {
      const b = i < staticCount ? colliders[i] : i < libraryCount ? libraryBoxes[i - staticCount] :
        i < archiveCount ? archiveBoxes[i - libraryCount] : i < observatoryCount ? observatoryBoxes[i - archiveCount] :
        i < sacredHallCount ? sacredHallBoxes[i - observatoryCount] :
        i < offeringsCount ? offeringsBoxes[i - sacredHallCount] :
        i < sanctuaryCount ? sanctuaryBoxes[i - offeringsCount] :
        i < purificationCount ? purificationBoxes[i - sanctuaryCount] :
        i < entranceCount ? entranceBoxes[i - purificationCount] :
        i < templeDoorCount ? templeDoors[i-entranceCount] : i < libraryDoorCount ? libraryDoors[i-templeDoorCount] :
        i < studyCount ? studyBoxes[i-libraryDoorCount] : i < kingCount ? kingBoxes[i-studyCount] : r3Boxes[i-kingCount];
      if (b.maxx < lox || b.minx > hix || b.maxy < loy || b.miny > hiy || b.maxz < loz || b.minz > hiz) continue;
      if (isProp(b) !== !!props) continue;
      let box = padBox(b, r);
      if (insideBox(px, py, pz, camBox)) {
        // Hero hugging a wall / brushing a plant: the padded box already contains (or
        // touches) the pivot. Test the real box instead; a box the pivot is in or on
        // cannot be between the hero and the lens.
        if (insideBox(px, py, pz, b)) continue;
        box = b;
      }
      if (props && !insideBox(ex, ey, ez, box)) continue;
      const t = rayHit(px, py, pz, ux * len, uy * len, uz * len, box);
      if (t != null && t * len < best) best = t * len;
    }
    if (props) return best;
    if (r3Door) best = Math.min(best, len * r3Door.cameraFraction(px, py, pz, ux * len, uy * len, uz * len, r, rayHit));
    // Ceiling / floor planes (rooms and corridors have different heights).
    const ceil = Math.min(ceilingAt(px, pz, feetY), ceilingAt(ex, ez, feetY));
    if (uy > 1e-4 && Number.isFinite(ceil)) best = Math.min(best, Math.max(0, (ceil - r - py) / uy));
    if (uy < -1e-4) best = Math.min(best, Math.max(0, (feetY + r - py) / uy));
    return Math.max(0, best - 0.03);
  }

  const sealedRig = { yaw: 0, pitch: FOLLOW_PITCH, goalYaw: 0, goalPitch: FOLLOW_PITCH, distance: 0, hold: 0 };
  const SEALED_HEAD = 2.62;
  const SEALED_RADIUS = CAM_RADIUS + 0.012;
  const SEALED_BODY = 0.91;
  const sealedOrbits = [0, 0.62, -0.62, 1.22, -1.22, 1.90, -1.90, 2.57, -2.57, Math.PI];
  const sealedElevations = [0.63, 0.94, 1.21, -0.28];
  const sealedView = { x: 0, y: 0, z: 0, length: 0, clearBody: false };
  const stageAim = { x: 0, y: 0, z: 0 };
  const pivotNeighbors = [];
  function pointBoxDistance(x, y, z, b) {
    return Math.hypot(Math.max(0, b.minx - x, x - b.maxx),
      Math.max(0, b.miny - y, y - b.maxy), Math.max(0, b.minz - z, z - b.maxz));
  }

  // Sweep a lens sphere against the rounded faces, edges and corners of an
  // obstacle. Distance to the box is a lower bound on safe forward travel.
  function sweepLens(x, y, z, ux, uy, uz, length, b) {
    const first = rayHit(x, y, z, ux * length, uy * length, uz * length, padBox(b, SEALED_RADIUS));
    if (first === null) return length;
    let travel = first * length;
    for (let i = 0; i < 10; i++) {
      const gap = pointBoxDistance(x + ux * travel, y + uy * travel, z + uz * travel, b) - SEALED_RADIUS;
      if (gap < 0.004) return travel;
      travel += gap;
      if (travel > length) return length;
    }
    return travel;
  }

  function testSealedView(p, yaw, pitch, distance, boxes, view) {
    const cp = Math.cos(pitch);
    const ux = -Math.sin(yaw) * cp, uy = Math.sin(pitch), uz = -Math.cos(yaw) * cp;
    const x = p.x, y = p.y + CAM_PIVOT, z = p.z;
    const ex = x + ux * distance, ey = y + uy * distance, ez = z + uz * distance;
    const pad = CAM_RADIUS + 0.02;
    let clear = distance;
    pivotNeighbors.length = 0;
    for (const b of boxes) {
      if (b.minx > Math.max(x, ex) + pad || b.maxx < Math.min(x, ex) - pad ||
          b.miny > Math.max(y, ey) + pad || b.maxy < Math.min(y, ey) - pad ||
          b.minz > Math.max(z, ez) + pad || b.maxz < Math.min(z, ez) - pad) continue;
      const bx = x - Math.max(b.minx, Math.min(x, b.maxx));
      const by = y - Math.max(b.miny, Math.min(y, b.maxy));
      const bz = z - Math.max(b.minz, Math.min(z, b.maxz));
      if (bx * bx + by * by + bz * bz < SEALED_RADIUS * SEALED_RADIUS) {
        // A legal player position can put the shoulder pivot just inside an
        // inflated collider. Allow an outward cast, but still test its lens.
        if (bx * ux + by * uy + bz * uz <= 0) { clear = 0; break; }
        pivotNeighbors.push(b);
      } else clear = sweepLens(x, y, z, ux, uy, uz, clear, b);
      if (clear < 0.01) break;
    }
    // Traversal surfaces are sampled along the cast so short landings, stair
    // treads and the curved seal-hall vault work between collider boxes too.
    const dx = x - portalX, dz = z - portalFront, feet = p.y - floorY;
    for (let ahead = Math.min(0.36, clear); ahead > 0; ahead = Math.min(ahead + 0.36, clear)) {
      const surface = r3Stage.cameraSurfaceAt(dx + ux * ahead, dz + uz * ahead, feet);
      const probeY = feet + CAM_PIVOT + uy * ahead;
      if (surface && (probeY < surface.y + pad || probeY > surface.ceiling - pad)) {
        clear = Math.max(0, ahead - 0.36);
        break;
      }
      if (ahead >= clear) break;
    }
    for (const b of pivotNeighbors) {
      if (pointBoxDistance(x + ux * clear, y + uy * clear, z + uz * clear, b) < SEALED_RADIUS) {
        clear = 0;
        break;
      }
    }
    view.x = ux;
    view.y = uy;
    view.z = uz;
    view.length = clear;
    view.clearBody = cp * clear >= SEALED_BODY || CAM_PIVOT + uy * clear >= SEALED_HEAD;
    return view;
  }

  function followSealedCamera(cam, p, dt, snap) {
    const s = sealedRig;
    const boxes = r3Stage.cameraBoxesAt(p.x - portalX, p.z - portalFront, p.y - floorY) || noCameraColliders;
    // Off-centre lens and target preserve the shoulder framing. The orbit
    // itself is the sphere-cast path; no untested lateral motion follows it.
    const baseYaw = rig.yaw - 0.12;
    const basePitch = Math.max(-0.20, Math.min(1.16, rig.pitch));
    const distance = rig.ds;
    const direct = testSealedView(p, baseYaw, basePitch, distance, boxes, sealedView);
    s.hold = snap ? 0 : Math.max(0, s.hold - dt);
    if (direct.clearBody && direct.length >= Math.min(1.18, distance - 0.14)) {
      s.goalYaw = baseYaw;
      s.goalPitch = basePitch;
      s.hold = 0;
    } else {
      const retained = testSealedView(p, s.goalYaw, s.goalPitch, distance, boxes, sealedView);
      if (s.hold === 0 || !retained.clearBody) {
        let bestScore = -Infinity;
        const priorYaw = s.goalYaw, elevations = [basePitch, ...sealedElevations];
        for (const offset of sealedOrbits) {
          for (const elevation of elevations) {
            const y = baseYaw + offset;
            const v = testSealedView(p, y, elevation, distance, boxes, sealedView);
            // Bias toward the input, with a small preference for the previous
            // side so nearly identical candidates do not alternate.
            const score = (v.clearBody ? 4 : 0) + v.length - 0.86 * Math.abs(offset)
              - 0.60 * Math.abs(elevation - basePitch) - 0.20 * Math.abs(wrapAngle(y - priorYaw));
            if (score > bestScore) {
              bestScore = score;
              s.goalYaw = y;
              s.goalPitch = elevation;
            }
          }
        }
        s.hold = 0.26;
      }
    }
    const factor = 1 - Math.exp(-dt * 8), maxTurn = 3.9 * dt;
    const dy = wrapAngle(s.goalYaw - s.yaw);
    const yawStep = snap ? dy : Math.max(-maxTurn, Math.min(maxTurn, dy * factor));
    const dp = s.goalPitch - s.pitch;
    const pitchStep = snap ? dp : Math.max(-maxTurn * 0.7, Math.min(maxTurn * 0.7, dp * factor));
    const retract = Math.max(0, s.distance - 7.5 * dt);
    let angle = s.yaw + yawStep, elevation = s.pitch + pitchStep;
    let chosen = testSealedView(p, angle, elevation, distance, boxes, sealedView);
    let tucked = false;
    if (!snap && (!chosen.clearBody || chosen.length < retract)) {
      // Swing through a shorter arc first. When the shoulder cannot turn
      // yet, retract on the safe heading before attempting the corner again.
      for (let step = 0.5; step >= 0.125; step /= 2) {
        angle = s.yaw + yawStep * step;
        elevation = s.pitch + pitchStep * step;
        chosen = testSealedView(p, angle, elevation, distance, boxes, sealedView);
        if (chosen.clearBody && chosen.length >= retract) break;
      }
      if (!chosen.clearBody || chosen.length < retract) {
        angle = s.yaw;
        elevation = s.pitch;
        chosen = testSealedView(p, angle, elevation, distance, boxes, sealedView);
        tucked = true;
      }
    }
    if (!chosen.clearBody) {
      angle = s.goalYaw;
      elevation = s.goalPitch;
      chosen = testSealedView(p, angle, elevation, distance, boxes, sealedView);
    }
    s.yaw = angle;
    s.pitch = elevation;
    const horizontal = Math.hypot(chosen.x, chosen.z);
    const safeBody = Math.min(SEALED_BODY / horizontal, chosen.y > 0 ? (SEALED_HEAD - CAM_PIVOT) / chosen.y : Infinity);
    const eased = s.distance + (chosen.length - s.distance) * (1 - Math.exp(-dt * CAM_OUT));
    s.distance = Math.min(chosen.length, snap ? chosen.length : Math.max(safeBody, tucked ? retract : eased));
    cam.position.set(p.x + chosen.x * s.distance, p.y + CAM_PIVOT + chosen.y * s.distance, p.z + chosen.z * s.distance);
    const shoulder = Math.min(0.27, Math.max(0, s.distance - 0.75) * 0.17);
    stageAim.x = p.x - Math.cos(s.yaw) * shoulder;
    stageAim.y = p.y + CAM_PIVOT;
    stageAim.z = p.z + Math.sin(s.yaw) * shoulder;
    cam.lookAt(stageAim.x, stageAim.y, stageAim.z);
    rig.d = s.distance;
    rig.fresh = true;
    return true;
  }

  // Positions + aims the camera. Returns false when the rig is not in charge.
  function followCamera(cam, hero, yaw, pitch, dist, dt, snap, cinematic) {
    if (!cam || !hero || (!r3Stage && (!hallBuilt || colliders.length === 0))) return false;
    if (!cinematic && !((state === 'DONE' && occupant) || state === 'R3')) return false;
    const p = hero.isObject3D ? hero.position : hero;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return false;
    if (![yaw, pitch, dist].every(Number.isFinite)) return false;
    dt = Math.min(0.1, Math.max(0.001, dt || lastDt));
    if (snap || rig.d < 0 || rig.idle > 3) { snap = true; rig.yaw = yaw; rig.pitch = pitch; rig.ds = dist; }
    rig.idle = 0;
    const turn = 1 - Math.exp(-dt * CAM_TURN);
    rig.yaw += wrapAngle(yaw - rig.yaw) * turn;
    rig.pitch += (pitch - rig.pitch) * turn;
    rig.ds += (dist - rig.ds) * (1 - Math.exp(-dt * CAM_ZOOM));
    if (r3Stage) return followSealedCamera(cam, p, dt, snap);
    const px = p.x, py = p.y + CAM_PIVOT, pz = p.z;
    const now = performance.now();
    const basePitch = Math.max(-0.1, Math.min(1.2, rig.pitch));
    if (now >= rig.escapeCheckAt) {
      const baseCp = Math.cos(basePitch);
      const baseSafe = castCamera(px, py, pz, -Math.sin(rig.yaw) * baseCp, Math.sin(basePitch), -Math.cos(rig.yaw) * baseCp, rig.ds, p.y, false);
      if (baseSafe < 1.35) {
        // Tested clear directions for tight palace/doorway framing. This short
        // candidate scan runs only while the direct camera path is obstructed.
        const candidates = [[-1.1, 0.55], [1.1, 0.55]];
        let bestSafe = baseSafe, bestYaw = 0, bestPitch = 0;
        for (let i = 0; i < candidates.length; i++) {
          const cy = rig.yaw + candidates[i][0];
          const cpitch = Math.max(-0.1, Math.min(1.2, basePitch + candidates[i][1]));
          const ccos = Math.cos(cpitch);
          const candidateSafe = castCamera(px, py, pz, -Math.sin(cy) * ccos, Math.sin(cpitch), -Math.cos(cy) * ccos, rig.ds, p.y, false);
          if (candidateSafe > bestSafe) { bestSafe = candidateSafe; bestYaw = candidates[i][0]; bestPitch = candidates[i][1]; }
        }
        if (bestSafe > Math.max(1.35, baseSafe + 0.45)) {
          rig.escapeTargetYaw = bestYaw; rig.escapeTargetPitch = bestPitch;
        } else { rig.escapeTargetYaw = 0; rig.escapeTargetPitch = 0; }
      } else if (baseSafe > 1.8) { rig.escapeTargetYaw = 0; rig.escapeTargetPitch = 0; }
      rig.escapeCheckAt = now + 500;
    }
    rig.escapeYaw += wrapAngle(rig.escapeTargetYaw - rig.escapeYaw) * turn;
    rig.escapePitch += (rig.escapeTargetPitch - rig.escapePitch) * turn;
    const camYaw = rig.yaw + rig.escapeYaw;
    const pt = Math.max(-0.1, Math.min(1.2, rig.pitch + rig.escapePitch)), cp = Math.cos(pt);
    const ux = -Math.sin(camYaw) * cp, uy = Math.sin(pt), uz = -Math.cos(camYaw) * cp;
    const safe = castCamera(px, py, pz, ux, uy, uz, rig.ds, p.y, false);
    const want = Math.max(Math.min(CAM_MIN, safe), Math.min(rig.ds, safe));
    if (snap || want < rig.d) rig.d = want;
    else rig.d += (want - rig.d) * (1 - Math.exp(-dt * CAM_OUT));
    if (rig.d > 0.05) rig.d = Math.max(Math.min(CAM_MIN, rig.d), Math.min(rig.d, castCamera(px, py, pz, ux, uy, uz, rig.d, p.y, true)));
    cam.position.set(px + ux * rig.d, py + uy * rig.d, pz + uz * rig.d);
    cam.lookAt(px, py, pz);
    rig.fresh = true;
    return true;
  }

  function constrainCamera(cam, hero) {
    if (!cam || !hero || colliders.length === 0) return;
    // The rig already placed this frame's camera collision-free; a second,
    // different clamp on top of it is what used to make the view shake.
    if (rig.fresh) { rig.fresh = false; return; }
    if (state === 'IDLE' || state === 'FAILED' || state === 'FADING_OUT' || state === 'LOADING') return;
    if (state === 'DONE' && !occupant) return;
    const p = hero.isObject3D ? hero.position : hero;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return;
    const inWings = !!(wingRuntime && window.PalaceWings && PalaceWings.contains(p.x - portalX, p.z - portalFront));
    const ox = p.x, oy = p.y + 1.45, oz = p.z;
    const savedCam = cam.position.clone();
    const dx = cam.position.x - ox, dy = cam.position.y - oy, dz = cam.position.z - oz;
    let hit = 1;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (!b._wing && Math.max(b.maxx - b.minx, b.maxz - b.minz) < 8) continue;
      const t = rayHit(ox, oy, oz, dx, dy, dz, b);
      if (t != null && t < hit) hit = t;
    }
    const margin = 0.35 * H;
    const minX = portalX - hallW / 2 + margin, maxX = portalX + hallW / 2 - margin;
    const minZ = portalFront + margin, maxZ = portalFront + hallLen - margin;
    if (hit < 0.98) {
      const t = Math.max(0.18, hit - 0.05);
      cam.position.set(ox + dx * t, oy + dy * t, oz + dz * t);
    }
    const stairFloor = r3Entrance?.floorAt(cam.position.x - portalX, cam.position.z - portalFront);
    if (stairFloor) {
      cam.position.y = Math.max(floorY + stairFloor.y + 0.35, Math.min(floorY + stairFloor.ceiling - 0.25, cam.position.y));
    } else if (inR3Alcove(cam.position.x - portalX, cam.position.z - portalFront)) {
      cam.position.y = Math.max(floorY + 0.35, Math.min(floorY + r3Alcove.ceiling - 0.25, cam.position.y));
    } else if (inWings) {
      // The main follow rig already applies the player's touch yaw/pitch.
      // Do not re-anchor behind hero.rotation here: that erased camera
      // rotation every frame while the player stood inside K1.
      PalaceWings.resolveCamera(cam);
      cam.position.y = Math.max(p.y + 0.45, Math.min(p.y + 10.0, cam.position.y));
    } else {
      cam.position.x = Math.max(minX, Math.min(maxX, cam.position.x));
      cam.position.z = Math.max(minZ, Math.min(maxZ, cam.position.z));
      cam.position.y = Math.max(floorY + 0.35, Math.min(floorY + CONFIG.hallHeightH * H - 0.25, cam.position.y));
    }
    if (![cam.position.x, cam.position.y, cam.position.z].every(Number.isFinite)) cam.position.copy(savedCam);
  }

  function clampFollowTarget(want) {
    if (!want || state !== 'DONE' || !occupant || inR3Alcove(want.x - portalX, want.z - portalFront)) return;
    if (r3Entrance?.floorAt(want.x - portalX, want.z - portalFront)) return;
    if (wingRuntime && window.PalaceWings && PalaceWings.contains(want.x - portalX, want.z - portalFront)) {
      PalaceWings.clampFollowTarget(want); return;
    }
    const margin = 0.7 * H;
    want.x = Math.max(portalX - hallW / 2 + margin, Math.min(portalX + hallW / 2 - margin, want.x));
    want.z = Math.max(portalFront + 0.9, Math.min(portalFront + hallLen - margin, want.z));
    want.y = Math.max(floorY + 1.2, Math.min(floorY + Math.max(2.4, CONFIG.hallHeightH * H * 0.55), want.y));
  }

  // Direct chapter starts (sin-areas.js chapters; used by the developer
  // entry only, never by normal play). Each begins exactly where the story
  // crosses into the chapter, through this module's own loaders.
  //   palace: Sîn stands on the open royal threshold; the ordinary entry
  //           (fade, palace load screen, hall build, reveal) takes over.
  //   r3/u1:  the R3 stage is mounted by the same loader as the passage-L0
  //           transition, from the canonical hall layout bake.
  function waitState(done, ms = 1500000) {
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      (function poll() {
        if (done()) return resolve(state);
        if (state === 'FAILED' || state === 'R3_FAILED') return reject(new Error('palace state ' + state));
        if (performance.now() - t0 > ms) return reject(new Error('timeout in state ' + state));
        setTimeout(poll, 100);
      })();
    });
  }
  function bootPalace(ctx) {
    approachY = ctx.floorY; // the exterior ground at the door, as a walk-in would record it
    ctx.place(ctx.portal.x, ctx.floorY, ctx.portal.frontZ + 0.1, 0);
    return waitState(() => state === 'DONE');
  }
  async function bootSealedChapter(ctx, { chapter = 'r3', developer = false, ganzirResume = false } = {}, area = null) {
    if (state !== 'IDLE') throw new Error('R3 direct start needs a fresh stage (state ' + state + ')');
    const bake = await fetch('data/palace-colliders.json?v=20261117l1', { cache: 'no-cache' }).then(r => r.json());
    const passage = r3Passage(bake.hall && bake.hall.passages);
    if (!passage) throw new Error('passage-L0 missing from the hall bake');
    portalX = ctx.portal.x; portalFront = ctx.portal.frontZ; floorY = ctx.floorY;
    const box = new THREE.Box3().setFromObject(ctx.hero);
    H = Math.max(1.2, box.getSize(new THREE.Vector3()).y);
    r3Entry = { passage: { position: [...passage.position] },
      hall: { wallThickness: bake.hall.wallThickness, alcoveDepth: bake.hall.alcoveDepth }, chapter, developer, ganzirResume };
    // Arrive at the chosen area's own spawn (R3 stage space -> stage root).
    const s = area && area.spawn;
    if (s && s.irk) r3Entry.irkSpawn = s;                   // Irkalla: local metres, resolved by its own stage
    else if (s && !s.stageSpawn) r3Entry.arrival = [passage.position[0] - s.u, s.y, passage.position[2] + s.v];
    r3Curtain = document.createElement('div');
    r3Curtain.id = 'r3-transition';
    Object.assign(r3Curtain.style, { position: 'fixed', inset: '0', zIndex: '12000', background: '#000', opacity: '1', pointerEvents: 'auto' });
    document.body.appendChild(r3Curtain);
    lastContext = ctx;
    state = 'R3_BLACK';
    const memory = chapterMemory(chapter);
    memory.before = r3Snapshot(ctx, 'direct-' + chapter);
    await loadR3(ctx).catch(error => { failR3(error); throw error; });
    return waitState(() => state === 'R3');
  }

  // Area registry (sin-areas.js): the throne hall is this module's stage.
  if (window.SinAreas) SinAreas.chapter({ stage: 'palace', order: 20, ar: 'القصر الملكي', en: 'Royal palace',
    boundary: 'royal door', boot: bootPalace, preview: view => window.PalaceWings?.preview(view) }, 'palaceInterior');
  if (window.SinAreas) SinAreas.group('hall', 'قاعة العرش', 'Throne hall', 20)
    .register({ id: 'HALL', stage: 'palace', group: 'hall', ar: 'قاعة العرش', en: 'Throne hall', spawn: { teleport: 'Palace' } }, 'palaceInterior');

  window.PalaceInterior = {
    enterR3Direct: (ctx, options, area) => bootSealedChapter(ctx, { ...options, developer: true }, area),
    resumeGanzir: ctx => bootSealedChapter(ctx, { chapter: 'irkalla', ganzirResume: true }),
    // Frame of the R3 stage in world space (portal, floor, passage-L0).
    r3Frame: () => r3Entry && { portalX, front: portalFront, floorY,
      px: r3Entry.passage.position[0], pz: r3Entry.passage.position[2] },
    CONFIG: CONFIG,
    BUILD: BUILD,
    tick: tick,
    locksControl: function () { return r3Locked() || r3Stage?.gateActive?.() || state === 'FADING_OUT' || state === 'LOADING' || state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' || state === 'FAILED'; },
    ownsCamera: function () { return r3Locked() || state === 'FADING_OUT' || state === 'LOADING' || state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' || state === 'FAILED'; },
    inR3,
    onR3Steps(p) {
      const x = p.x - portalX, z = p.z - portalFront;
      return !!(r3Stage?.nearFloor(x, z, p.y - floorY) || r3Entrance?.floorAt(x, z))?.steps;
    },
    r3Memory: () => structuredClone(r3Memory),
    underworldMemory: () => structuredClone(underworldMemory),
    irkallaMemory: () => structuredClone(irkallaMemory),
    irkalla: () => r3Entry?.chapter === 'irkalla' ? r3Stage : null,
    activeSealedChapter: () => r3Stage ? r3Entry.chapter || 'r3' : null,
    // Deferred R3 dressing (R3-03 streams in after arrival): resolves when complete.
    previewR3: view => r3Stage?.preview(view),
    r3Settled: () => (r3Stage?.settled ? r3Stage.settled() : Promise.resolve('none')),
    wantsWalk: function () { return state === 'ENTRANCE' || !!r3Stage?.gateApproach?.(); },
    restoreGatePose: () => r3Stage?.restoreGatePose?.(),
    gateCamera: (cam, hero, yaw, pitch, dist, dt) =>
      r3Stage?.gateCamera?.(cam, () => followCamera(cam, hero, yaw, pitch, dist, dt, false, false)),
    encounter: () => r3Stage?.encounter?.(),
    combatYaw: () => r3Stage?.encounter?.()?.cameraYaw?.() ?? null,
    combatCamera(cam, hero, yaw, pitch, dist, dt, manual) {
      return r3Stage?.encounter?.()?.frameCamera(cam, hero, dt, manual,
        wider => followCamera(cam, hero, yaw, pitch, dist + wider, dt, false, false),
        (lens, feet) => {
          const dx = lens.position.x - feet.x, dy = lens.position.y - feet.y - CAM_PIVOT;
          const dz = lens.position.z - feet.z, length = Math.hypot(dx, dy, dz);
          if (length < .01) return;
          const angle = Math.atan2(-dx, -dz), elevation = Math.asin(dy / length);
          const boxes = r3Stage.cameraBoxesAt(feet.x - portalX, feet.z - portalFront, feet.y - floorY) || noCameraColliders;
          const hit = testSealedView(feet, angle, elevation, length, boxes, sealedView);
          if (!hit.clearBody) followCamera(lens, feet, yaw, pitch, dist, dt, false, false);
          else if (hit.length < length) lens.position.set(feet.x + hit.x * hit.length,
            feet.y + CAM_PIVOT + hit.y * hit.length, feet.z + hit.z * hit.length);
          rig.fresh = true;
        });
    },
    clampFollowTarget: clampFollowTarget,
    ownsGround: function () { return inR3() || state === 'FADING_OUT' || state === 'LOADING' || state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'FAILED' || (state === 'DONE' && occupant); },
    blocks: blocks,
    constrainCamera: constrainCamera,
    followCamera: function (cam, hero, yaw, pitch, dist, dt) { return followCamera(cam, hero, yaw, pitch, dist, dt, false, false); },
    floorY: function () { return floorY; },
    floorAt: floorAt,
    holdCull: holdCull,
    slots: function () {
      if (slotModes.length) return slotModes.map(function (s) { return { id: s.id, count: s.count, mode: s.mode }; });
      return CONFIG.PROPS.map(function (s) { return { id: s.id, count: s.positions.length, mode: s.glbPath ? 'pending' : 'placeholder' }; });
    },
    loadPalaceAssets: loadPalaceAssets,
    state: function () { return state; },
    status: function () {
      // Cheap current-room only. PalaceWings.metrics() walks the whole wings
      // graph and then asks zoneStreamer.report() → SinProcessMemory.estimate()
      // which used to call this status() again — an infinite recurse that
      // froze the first DONE frame whenever the hero was still in the hall
      // (current === null, so the metrics() fallback always ran).
      const wingRoom = (wingRuntime && wingRuntime.current)
        || (window.PalaceWings && typeof PalaceWings.current === 'function' && PalaceWings.current())
        || (window.PalaceWings && PalaceWings.state && PalaceWings.state.current)
        || null;
      const room = inR3() ? 'R3' : wingRoom || (hallBuilt || state === 'DONE' || state === 'SETUP' || state === 'REVEAL' || state === 'FADING_IN' || state === 'ENTRANCE' || state === 'SETTLE' ? 'Palace' : (state === 'LOADING' || state === 'FADING_OUT' || state === 'FAILED' ? 'entry' : 'outside'));
      return {
        phase: state,
        room: room,
        cityReleased: !!(lastContext && lastContext.scene && lastContext.scene.userData && lastContext.scene.userData.cityReleased),
        hallBuilt: !!hallBuilt,
        warmFrame: !!warmFrame,
        occupant: !!occupant,
        percent: shownPercent(),
        teardownPhase: teardownPhase,
        preTeardown: preTeardownInfo,
        postTeardown: postTeardownInfo,
        palaceLoadStarted: !!palaceLoadStarted,
        contextLost: !!contextLost
      };
    },
    percent: shownPercent,
    debugText: debugText,
    mark: mark,
    // Used by the streamer's onBudgetStall hook so a deferred door can
    // drop leftover exterior memory rather than wait forever.
    releaseCity: function (scene, hero) {
      const s = scene || (lastContext && lastContext.scene);
      const h = hero || (lastContext && lastContext.hero);
      return releaseCity(s, h);
    },
    loadProfile: function () { return loadProfile.slice(); },
    gpuUploadPending: function () { return gpuUploadQ.length; },
    setDeepWing: setDeepWing,
    metrics: function () { return { H: H, length: hallLen, width: hallW, front: portalFront, x: portalX, state: state, occupant: occupant, lights: lights.length + 1, ramp: ramp ? ramp.yTop : 0 }; }
  };
  if (debugOn()) { ensureLoadScreen(); renderDebug(); }
})();
