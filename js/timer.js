// Таймер отдыха (нижняя полоса) и таймер блока (EMOM и интервалы)
import { store } from './store.js';
import { beep, buzz, fmtClock, esc } from './util.js';

const signal = (kind) => {
  if (store.cfg.sound) {
    if (kind === 'end') { beep(988, 180); beep(988, 180, 0.25); beep(1318, 380, 0.5); }
    else if (kind === 'tick') beep(660, 90);
    else if (kind === 'go') beep(1175, 300);
  }
  if (store.cfg.vibrate) buzz(kind === 'tick' ? 60 : kind === 'go' ? 250 : [250, 120, 250, 120, 400]);
};

// ---------- экран не гаснет во время тренировки ----------
let lock = null, wantLock = false;
export async function keepAwake(on) {
  wantLock = on;
  try {
    if (on && 'wakeLock' in navigator && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* не поддерживается */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantLock) keepAwake(true); });

// ---------- отдых ----------
const rest = { end: 0, total: 0, raf: null, warned: false };
function restBar() {
  let el = document.getElementById('restbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'restbar';
    el.innerHTML = `<div class="rb-fill"></div><div class="rb-row">
      <button data-rest="-15" class="rb-btn">−15</button>
      <div class="rb-mid"><div class="rb-label">Отдых</div><div class="rb-time">0:00</div></div>
      <button data-rest="15" class="rb-btn">+15</button>
      <button data-rest="stop" class="rb-btn rb-x" aria-label="Пропустить">✕</button></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-rest]');
      if (!b) return;
      const v = b.dataset.rest;
      if (v === 'stop') stopRest();
      else { rest.end += Number(v) * 1000; rest.total += Number(v) * 1000; if (rest.end - Date.now() > 3000) rest.warned = false; }
    });
  }
  return el;
}
export function startRest(sec, label = 'Отдых') {
  if (!sec) return;
  const el = restBar();
  rest.end = Date.now() + sec * 1000;
  rest.total = sec * 1000;
  rest.warned = false;
  el.querySelector('.rb-label').textContent = label;
  el.classList.add('show');
  el.classList.remove('done');
  document.body.classList.add('has-rest');
  cancelAnimationFrame(rest.raf);
  const tick = () => {
    const left = rest.end - Date.now();
    el.querySelector('.rb-time').textContent = fmtClock(Math.ceil(left / 1000));
    el.querySelector('.rb-fill').style.transform = `scaleX(${Math.max(0, left / rest.total)})`;
    if (left <= 3000 && left > 0 && !rest.warned) { rest.warned = true; signal('tick'); }
    if (left <= 0) {
      signal('end');
      el.classList.add('done');
      el.querySelector('.rb-label').textContent = 'Поехали';
      el.querySelector('.rb-time').textContent = '0:00';
      setTimeout(() => { if (rest.end <= Date.now()) stopRest(); }, 4000);
      return;
    }
    rest.raf = requestAnimationFrame(tick);
  };
  tick();
}
export function stopRest() {
  cancelAnimationFrame(rest.raf);
  rest.end = 0;
  const el = document.getElementById('restbar');
  if (el) el.classList.remove('show', 'done');
  document.body.classList.remove('has-rest');
}

// ---------- таймер блока ----------
// Строит последовательность отрезков: [{label, sub, sec, kind:'work'|'pause'}]
function buildSegments(block, names) {
  const segs = [];
  if (block.kind === 'emom') {
    const per = block.items.length;
    const total = block.minutes || block.rounds * per;
    for (let m = 0; m < total; m++) {
      const i = m % per;
      segs.push({ label: names[i], sub: `Минута ${m + 1} из ${total} · раунд ${Math.floor(m / per) + 1} из ${Math.ceil(total / per)}`, sec: 60, kind: 'work' });
    }
  } else if (block.kind === 'check') {
    // растяжка: отрезки у каждого упражнения свои, между ними — время сменить положение
    const flat = block.items.flatMap((it, i) => (it.segs || []).map(([sub, sec]) => ({ label: names[i], sub, sec })));
    flat.forEach((x, i) => {
      segs.push({ label: 'Приготовься', sub: `дальше: ${x.label}${x.sub ? ' · ' + x.sub : ''}`, sec: i ? 8 : 5, kind: 'pause' });
      segs.push({ label: x.label, sub: `${x.sub ? x.sub + ' · ' : ''}${i + 1} из ${flat.length}`, sec: x.sec, kind: 'work' });
    });
  } else if (block.kind === 'interval') {
    const per = block.items.length;
    for (let r = 0; r < block.rounds; r++) for (let i = 0; i < per; i++) {
      segs.push({ label: names[i], sub: `Раунд ${r + 1} из ${block.rounds}`, sec: block.work, kind: 'work' });
      const last = r === block.rounds - 1 && i === per - 1;
      if (!last && block.pause) segs.push({ label: 'Отдых', sub: `дальше: ${names[(i + 1) % per]}`, sec: block.pause, kind: 'pause' });
    }
  }
  return segs;
}

const bt = { segs: [], i: 0, segEnd: 0, paused: false, left: 0, raf: null, lastBeep: -1 };
export function openBlockTimer(block, names, title, onDone = null) {
  bt.onDone = onDone;
  stopRest();
  bt.segs = buildSegments(block, names);
  bt.i = 0; bt.done = false; bt.paused = true; bt.left = bt.segs[0].sec * 1000; bt.lastBeep = -1;
  let el = document.getElementById('blocktimer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'blocktimer';
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-bt]');
      if (!b) return;
      const a = b.dataset.bt;
      if (a === 'close') closeBlockTimer();
      else if (a === 'toggle') toggleBT();
      else if (a === 'next') jumpBT(1);
      else if (a === 'prev') jumpBT(-1);
    });
  }
  el.innerHTML = `<div class="bt-head"><div class="bt-title">${esc(title)}</div><button data-bt="close" class="bt-close" aria-label="Закрыть">✕</button></div>
    <div class="bt-body"><div class="bt-sub"></div><div class="bt-ex"></div><div class="bt-time"></div><div class="bt-bar"><div class="bt-fill"></div></div><div class="bt-nextup"></div></div>
    <div class="bt-ctrl"><button data-bt="prev" class="btn ghost">‹ Назад</button><button data-bt="toggle" class="btn primary big bt-go">Старт</button><button data-bt="next" class="btn ghost">Дальше ›</button></div>`;
  el.classList.add('show');
  document.body.classList.add('modal-open');
  keepAwake(true);
  renderBT();
}
function toggleBT() {
  if (bt.paused) {
    bt.paused = false;
    bt.segEnd = Date.now() + bt.left;
    if (bt.left === bt.segs[bt.i].sec * 1000) signal('go');
    loopBT();
  } else {
    bt.paused = true;
    bt.left = bt.segEnd - Date.now();
    cancelAnimationFrame(bt.raf);
  }
  renderBT();
}
function jumpBT(d) {
  bt.i = Math.min(Math.max(0, bt.i + d), bt.segs.length - 1);
  bt.left = bt.segs[bt.i].sec * 1000;
  bt.segEnd = Date.now() + bt.left;
  bt.lastBeep = -1;
  bt.done = false;
  renderBT();
}
function loopBT() {
  cancelAnimationFrame(bt.raf);
  const tick = () => {
    if (bt.paused) return;
    let left = bt.segEnd - Date.now();
    const s = Math.ceil(left / 1000);
    if (s <= 3 && s >= 1 && bt.lastBeep !== s) { bt.lastBeep = s; signal('tick'); }
    if (left <= 0) {
      if (bt.i >= bt.segs.length - 1) {
        signal('end');
        bt.paused = true; bt.left = 0; bt.done = true; bt.onDone?.();
        renderBT();
        return;
      }
      bt.i++;
      bt.lastBeep = -1;
      bt.segEnd += bt.segs[bt.i].sec * 1000;
      signal(bt.segs[bt.i].kind === 'work' ? 'go' : 'tick');
      renderBT(); // сменилось упражнение — обновить подписи
      left = bt.segEnd - Date.now();
    }
    bt.left = left;
    renderBT(true);
    bt.raf = requestAnimationFrame(tick);
  };
  tick();
}
function renderBT(light) {
  const el = document.getElementById('blocktimer');
  if (!el) return;
  const seg = bt.segs[bt.i];
  const leftMs = bt.paused ? bt.left : bt.segEnd - Date.now();
  el.querySelector('.bt-time').textContent = fmtClock(Math.ceil(leftMs / 1000));
  el.querySelector('.bt-fill').style.transform = `scaleX(${Math.max(0, leftMs / (seg.sec * 1000))})`;
  el.classList.toggle('pause', seg.kind === 'pause');
  if (light) return;
  el.querySelector('.bt-sub').textContent = bt.done ? 'Блок закончен' : seg.sub;
  el.querySelector('.bt-ex').textContent = seg.label;
  const nx = bt.segs.slice(bt.i + 1).find(x => x.kind === 'work');
  el.querySelector('.bt-nextup').textContent = nx ? `Следом: ${nx.label}` : '';
  el.querySelector('.bt-go').textContent = bt.paused ? (leftMs === seg.sec * 1000 && bt.i === 0 ? 'Старт' : 'Продолжить') : 'Пауза';
}
export function closeBlockTimer() {
  cancelAnimationFrame(bt.raf);
  bt.paused = true; bt.done = false;
  const el = document.getElementById('blocktimer');
  if (el) el.classList.remove('show');
  document.body.classList.remove('modal-open');
}
