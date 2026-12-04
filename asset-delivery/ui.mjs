const base = new URL('../', import.meta.url);
const service = new URL('sin-service-worker.js', base);
const $ = id => document.getElementById(id);
const view = new Intl.NumberFormat('ar', {maximumFractionDigits: 1});
const mb = bytes => view.format((bytes || 0) / 1e6) + ' م.ب';
const messages = {
  quota: 'مساحة التخزين غير كافية. حرّر مساحة على الجهاز ثم أعد المحاولة.',
  connection: 'توقّف التنزيل بسبب الاتصال. أعد المحاولة لاستكمال الملفات المتبقية.',
  verification: 'تعذّر التحقق من الموارد. أعد المحاولة بعد استقرار الاتصال.',
  unsupported: 'التخزين المحلي للعبة غير متاح في هذه الجلسة. افتح اللعبة في Safari أو من أيقونتها على الشاشة الرئيسية.'
};
const stages = {check: 'جارٍ فحص إصدار اللعبة والموارد المحفوظة…', download: 'جارٍ تنزيل موارد اللعبة…',
  verify: 'جارٍ التحقق من سلامة الموارد…', install: 'جارٍ تثبيت الإصدار بعد التحقق…'};
let result = null, pending = false;

async function control() {
  if (!('serviceWorker' in navigator) || !window.caches || !window.indexedDB) return false;
  if (navigator.serviceWorker.controller?.scriptURL === service.href) return true;
  try {
    await navigator.serviceWorker.register(service, {scope: base.pathname, updateViaCache: 'none'});
    if (navigator.serviceWorker.controller?.scriptURL === service.href) return true;
    return await new Promise(resolve => {
      const done = success => {
        clearTimeout(timer);
        navigator.serviceWorker.removeEventListener('controllerchange', changed);
        resolve(success);
      };
      const changed = () => {
        if (navigator.serviceWorker.controller?.scriptURL === service.href) done(true);
      };
      const timer = setTimeout(() => done(false), 12000);
      navigator.serviceWorker.addEventListener('controllerchange', changed);
      changed();
    });
  } catch (_) { return false; }
}

function ask(type, timeout = 2500) {
  const channel = new MessageChannel();
  return new Promise(resolve => {
    const done = value => { clearTimeout(timer); channel.port1.close(); resolve(value); };
    const timer = setTimeout(() => done({}), timeout);
    channel.port1.onmessage = event => done(event.data);
    const target = navigator.serviceWorker.controller;
    if (target) target.postMessage({type, session: new URL(location.href).searchParams.get('sin-session')}, [channel.port2]);
    else done({});
  });
}

const time = seconds => seconds > 60 ? view.format(seconds / 60) + ' د' : view.format(Math.ceil(seconds)) + ' ث';
function progress(data, settings) {
  const ratio = data.total > 0 ? Math.min(1, data.done / data.total) : null;
  const transfer = ratio === null ? '' : view.format(ratio * 100) + '٪ · ' + mb(data.done) + ' / ' + mb(data.total);
  const rate = data.speed > 0 ? ' · ' + mb(data.speed) + '/ث' : '';
  const remaining = data.speed > 0 && data.done < data.total ? ' · المتبقي تقريبًا ' + time((data.total - data.done) / data.speed) : '';
  $(settings ? 'asset-settings-status' : 'asset-progress').textContent = settings ?
    (stages[data.stage] || '') + (transfer ? ' ' + transfer + rate + remaining : '') : transfer + rate + remaining;
  if (settings) return;
  $('st').textContent = stages[data.stage] || '';
  const bar = $('bar');
  if (ratio === null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(Math.floor(ratio * 100)));
  bar.querySelector('i').style.width = ratio === null ? '0%' : (100 * ratio) + '%';
}

function run(mode, settings = false) {
  return new Promise(resolve => {
    const target = navigator.serviceWorker.controller;
    if (!target) { resolve({error: 'unsupported'}); return; }
    const channel = new MessageChannel();
    let timer;
    const finish = value => { clearTimeout(timer); channel.port1.close(); resolve(value); };
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish({error: 'connection'}), 60_000);
    };
    channel.port1.onmessage = event => {
      const data = event.data;
      if (data.kind === 'progress') { watch(); progress(data, settings); }
      if (data.kind === 'done') finish(data.result);
      if (data.kind === 'failed') finish({error: data.code, detail: data.detail});
    };
    watch();
    target.postMessage({type: 'delivery', mode}, [channel.port2]);
  });
}

async function persistence(request = false) {
  try {
    if (request && !await navigator.storage?.persisted?.()) await navigator.storage?.persist?.();
    if (!navigator.storage?.persisted) return 'لا يتيح المتصفح تأكيد التخزين الدائم';
    return await navigator.storage.persisted() ? 'التخزين الدائم مفعّل' : 'تخزين محلي خاضع لسياسة المتصفح';
  } catch (_) { return 'تعذّر تأكيد التخزين الدائم'; }
}

async function settingsSummary() {
  const state = await ask('version');
  const storage = await persistence();
  const installed = result?.running || result?.active || window.__SIN_BUILD__;
  const parts = ['الإصدار المستخدم ' + installed, mb(result?.cached) + ' محفوظة من ' + mb(result?.size), storage];
  if (result?.available) parts.push('تحديث متاح ' + result.available);
  if (state.active && state.pinned && state.pinned !== state.active) parts.push('الإصدار المثبّت سيعمل عند التشغيل التالي');
  $('asset-settings-info').textContent = parts.join(' · ');
}

function wireSettings() {
  $('asset-settings').hidden = false;
  const info = $('asset-settings-status');
  $('settings-open').addEventListener('click', () => {
    settingsSummary();
    if (!pending) {
      pending = true;
      run('status', true).then(status => {
        if (!status.error) result = {...result, ...status, running: window.__SIN_BUILD__};
        return settingsSummary();
      }).finally(() => { pending = false; info.textContent = ''; });
    }
  });
  $('asset-settings').addEventListener('click', async event => {
    const mode = event.target.closest('button')?.dataset.assetMode;
    if (!mode || pending) return;
    pending = true;
    try {
      if (mode === 'persist') {
        info.textContent = await persistence(true);
        await settingsSummary();
        return;
      }
      if (mode === 'reset') {
        if (!confirm('حذف موارد اللعبة المثبّتة وإعادة تنزيلها؟ تبقى ملفات الحفظ والإعدادات على الجهاز.')) return;
        const {allowed} = await ask('reset-allowed');
        if (!allowed) {
          info.textContent = 'أغلق جلسات اللعبة الأخرى قبل إعادة التنزيل.';
          return;
        }
      }
      const next = await run(mode, true);
      if (next.error || next.deferred) {
        info.textContent = messages[next.error || next.deferred];
        return;
      }
      const running = result?.running || window.__SIN_BUILD__;
      result = {...result, ...next, running, available: null};
      if (mode === 'install' || mode === 'reset') void ask('collect', 15000);
      if (mode === 'reset') { launch(next.revision); return; }
      info.textContent = mode === 'verify' ? (next.invalid ? view.format(next.invalid) + ' ملفات تحتاج إلى إصلاح.' : 'الملفات المثبّتة سليمة.') :
        mode === 'repair' ? 'تم إصلاح ' + view.format(next.affected) + ' ملفات. تم تنزيل ' + mb(next.transferred) + '.' :
        next.active !== running ? 'ثُبّت التحديث. يسري عند تشغيل اللعبة مرة أخرى.' : 'هذا الجهاز يستخدم أحدث إصدار.';
      await settingsSummary();
    } finally { pending = false; }
  });
}

function launch(revision) {
  const url = new URL(location.href);
  url.searchParams.set('sin-release', revision);
  url.searchParams.set('sin-session', Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join(''));
  // A successful reset can target the same release as the current document.
  location.replace(url.href);
}

export async function start() {
  document.documentElement.classList.add('asset-install');
  const retry = $('asset-retry');
  for (;;) {
    const supported = await control();
    // A rejection here is expected on Safari. Cache Storage remains usable.
    if (supported) void persistence(true);
    try { result = supported ? await run('install') : {error: 'unsupported'}; }
    catch (_) { result = {error: 'verification'}; }
    if (!result.error) break;
    $('st').textContent = messages[result.error];
    $('asset-progress').textContent = '';
    retry.hidden = false;
    await new Promise(resolve => retry.addEventListener('click', resolve, {once: true}));
    retry.hidden = true;
  }
  const {pinned} = await ask('version');
  if (pinned !== result.revision) {
    if (new URL(location.href).searchParams.get('sin-release') === result.revision && !pinned) {
      $('st').textContent = 'تعذّر ربط هذه الصفحة بالإصدار المثبّت. أعد المحاولة.';
      retry.hidden = false;
      await new Promise(resolve => retry.addEventListener('click', resolve, {once: true}));
    }
    launch(result.revision);
    return false;
  }
  if (result.deferred) {
    $('st').textContent = messages[result.deferred] + ' الإصدار السابق جاهز.';
    retry.textContent = 'تشغيل الإصدار المحفوظ';
    retry.hidden = false;
    await new Promise(resolve => retry.addEventListener('click', resolve, {once: true}));
    retry.hidden = true;
  }
  wireSettings();
  // Keep GC off initial loading and retain active, previous, and all live pins.
  void ask('collect', 15000);
  $('asset-progress').textContent = '';
  $('bar').removeAttribute('aria-valuenow');
  $('bar').querySelector('i').style.removeProperty('width');
  document.documentElement.classList.remove('asset-install');
  return true;
}
