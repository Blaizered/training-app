// Точка входа: маршруты, обработка нажатий, жизненный цикл тренировки
import { store, load, saveCfg, onChange, sync, startAutoSync, hasRemote, putSession, deleteSession, setLoad, setIssue, setSettings, setLink, putMeasure, setProgram, replaceAll, resetLocal, moveSession, addCustom } from './store.js';
import { $, $$, esc, todayStr, addDays, num, fmtNum, normW, uid, debounce, toast, unlockAudio, beep, fmtDur } from './util.js';
import { P, sessionBlocks, queue, stepSlot, sameSlot, advance, isIntro, itemSets, evaluate, loadDisplay, loadValue, prefillWeight, stepValue, loadTitle, parseGear, gearStr, isManual, entriesFor, sessionsSorted } from './rules.js';
import * as V from './views.js';
import { addPhoto, savePhotos, forget, hydrate } from './photos.js';
import { startRest, stopRest, openBlockTimer, keepAwake } from './timer.js';

const main = () => $('#main');
let route = { name: 'today', args: [] };
const mui = { draft: null, chart: {}, cmp: {} }; // экран замеров: открытая форма, график, сравнение фото
let draft = null; // тренировка, которая ещё не сохранена (нет ни одной отметки)

// ---------- каркас ----------
const NAV = [
  ['today', 'Сегодня', 'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z'],
  ['program', 'Программа', 'M4 4h16v4H4zM4 10h16v4H4zM4 16h10v4H4z'],
  ['exercises', 'Упражнения', 'M6 8h2v8H6zM16 8h2v8h-2zM8 11h8v2H8zM3 10h2v4H3zM19 10h2v4h-2z'],
  ['stretch', 'Растяжка', 'M12 4a2 2 0 1 0 0 .01M4 20h16M7 20l5-6 5 6M12 14V8M6 10l6-2 6 2', 'desk'],
  ['log', 'Журнал', 'M5 3h11l3 3v15H5zM8 9h8M8 13h8M8 17h5'],
  ['measures', 'Замеры', 'M3 17l5-5 4 4 8-8M15 8h5v5', 'desk'],
  ['issues', 'Если болит', 'M12 3l10 18H2zM12 10v5M12 18v.5', 'desk'],
  ['ref', 'Справочник', 'M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM9 20V8', 'desk'],
  ['settings', 'Настройки', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1', 'desk'],
  ['more', 'Ещё', 'M5 12h.01M12 12h.01M19 12h.01', 'mob'],
];
function shell() {
  document.body.innerHTML = `
  <aside id="side"><div class="brand"><span class="logo">●</span> Тренировки</div>
    <nav>${NAV.filter(n => n[3] !== 'mob').map(n => `<a href="#/${n[0]}" data-nav="${n[0]}"><svg viewBox="0 0 24 24"><path d="${n[2]}"/></svg>${n[1]}</a>`).join('')}</nav>
    <div id="side-sync"></div></aside>
  <header id="top"><div class="brand"><span class="logo">●</span> Тренировки</div><div id="top-sync"></div></header>
  <main id="main"></main>
  <nav id="tabbar">${NAV.filter(n => n[3] !== 'desk').map(n => `<a href="#/${n[0]}" data-nav="${n[0]}"><svg viewBox="0 0 24 24"><path d="${n[2]}"/></svg><span>${n[1]}</span></a>`).join('')}</nav>
  <div id="modal" hidden></div>`;
}
function paintSync() {
  const pill = V.syncPill();
  $('#side-sync').innerHTML = pill;
  $('#top-sync').innerHTML = pill;
}

// ---------- маршруты ----------
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, ...args] = h.split('/');
  return { name: name || 'today', args: args.map(decodeURIComponent) };
}
function render() {
  route = parseHash();
  paintSync();
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === route.name || (route.name === 'workout' && a.dataset.nav === (/STRETCH/.test(route.args[0]) && innerWidth >= 900 ? 'stretch' : 'today')) || (route.name === 'exercise' && a.dataset.nav === 'exercises') || (['measures', 'issues', 'ref', 'settings'].includes(route.name) && a.dataset.nav === 'more' && innerWidth < 900)));
  if (!P()) { main().innerHTML = V.viewSetup(); return; }
  const a = route.args;
  let html;
  switch (route.name) {
    case 'workout': html = V.viewWorkout(getSession(a[0])); break;
    case 'program': html = V.viewProgram(a[0]); break;
    case 'exercises': html = V.viewExercises(); break;
    case 'exercise': html = V.viewExercise(a[0], a[1], backTarget()); break;
    case 'log': html = V.viewLog(); break;
    case 'measures': html = V.viewMeasures(mui); break;
    case 'issues': html = V.viewIssues(); break;
    case 'ref': html = V.viewRef(); break;
    case 'settings': html = V.viewSettings(); break;
    case 'more': html = V.viewMore(); break;
    case 'stretch': location.replace(`#/workout/${todayStr()}_STRETCH`); return;
    default: html = V.viewToday();
  }
  main().innerHTML = html;
  hydrate(main());
  if (route.name === 'workout') { const s = getSession(a[0]); if (s.startedAt && !s.completed) keepAwake(true); }
  else keepAwake(false);
}
// ---------- возврат туда, откуда пришёл ----------
const navStack = [];
const scrollMap = {};
const BACK_LABEL = { workout: 'к тренировке', today: 'к сегодняшнему дню', program: 'к программе', exercises: 'все упражнения', log: 'к журналу', exercise: 'назад' };
function backTarget() {
  const prev = navStack[navStack.length - 2];
  if (!prev) return { href: '#/exercises', label: 'все упражнения' };
  const name = prev.replace(/^#\/?/, '').split('/')[0] || 'today';
  return { href: prev, label: BACK_LABEL[name] || 'назад' };
}
function onNav(e) {
  const oldH = e?.oldURL ? new URL(e.oldURL).hash || '#/today' : null;
  if (oldH) scrollMap[oldH] = scrollY;
  const h = location.hash || '#/today';
  if (navStack[navStack.length - 2] === h) navStack.pop();
  else if (navStack[navStack.length - 1] !== h) navStack.push(h);
  if (navStack.length > 30) navStack.shift();
  closeModal();
  render();
  scrollTo(0, scrollMap[h] && /^#\/workout\//.test(h) ? scrollMap[h] : 0);
}
function rerenderKeepScroll() {
  const y = scrollY;
  render();
  scrollTo(0, y);
}

// ---------- тренировка ----------
function getSession(id) {
  const saved = store.db.sessions[id];
  if (saved && !saved.deleted) return saved;
  if (draft?.id === id) return draft;
  const [date, dayId, wk] = id.split('_');
  const free = !!P().days[dayId]?.free;
  const week = wk ? Number(wk) : free ? queue().week : 0;
  draft = { id, date, dayId, week, layout: todayStr(), intro: !free && isIntro(week), swaps: {}, sleepShort: false, entries: {}, checks: {}, completed: false, cycle: P().cycle };
  return draft;
}
function curSession() { return route.name === 'workout' ? getSession(route.args[0]) : null; }
const saveSession = debounce(s => putSession(s), 600);
function commit(s, now = false) {
  if (!s.startedAt) s.startedAt = new Date().toISOString();
  if (draft?.id === s.id) draft = null;
  store.db.sessions[s.id] = s;
  if (now) putSession(s); else saveSession(s);
}
function blockOf(s, bIdx) { return sessionBlocks(s)[bIdx]; }
function ensureEntry(s, k) {
  const m = /^b(\d+)i(\d+)$/.exec(k);
  const b = blockOf(s, +m[1]), it = b.items[+m[2]];
  if (!s.entries[k]) {
    const n = itemSets(b, it);
    const e = { ex: it.ex, load: it.load || null, planned: n, noGate: !!it.noGate, ...(it.swappedFrom ? { swappedFrom: it.swappedFrom } : {}), sets: Array.from({ length: n }, () => ({})) };
    const L = it.load ? P().loads[it.load] : null;
    if (L?.kind === 'gear' && L.mods) e.mod = loadValue(it.load)?.mod || 0; // стадия темпа на момент записи
    s.entries[k] = e;
  }
  return { e: s.entries[k], b, it };
}
// значение поля; пустое — берём серую подсказку (прошлый раз / текущий вес), если она настоящая
function fieldVal(row, f) {
  const el = row.querySelector(`[data-f="${f}"]`);
  if (!el) return '';
  if (el.value) return el.value;
  if (el.tagName === 'INPUT' && !el.dataset.hint && f !== 'rpe') {
    const ph = el.placeholder || '';
    if (f === 'r') return /^\d+([.,]\d+)?$/.test(ph) ? ph : '';
    return ph;
  }
  return '';
}
function toggleDone(btn) {
  const row = btn.closest('.set');
  const s = curSession();
  const k = row.dataset.k, si = +row.dataset.s;
  const { e, b } = ensureEntry(s, k);
  const set = e.sets[si];
  if (set.done) { set.done = false; row.classList.remove('done'); commit(s); refreshMarks(); return; }
  const r = fieldVal(row, 'r'), w = fieldVal(row, 'w'), rpe = row.querySelector('[data-f="rpe"]')?.value || '';
  if (!r) { row.querySelector('[data-f="r"]').focus(); toast('Впиши, сколько получилось'); return; }
  const wEl = row.querySelector('[data-f="w"]');
  if (wEl && wEl.tagName === 'INPUT' && !w && P().loads[e.load]?.kind === 'num') { wEl.focus(); toast('Впиши вес'); return; }
  Object.assign(set, { w, r, rpe, done: true, at: new Date().toISOString() });
  const rEl = row.querySelector('[data-f="r"]'); if (!rEl.value) rEl.value = r;
  if (wEl && wEl.tagName === 'INPUT' && !wEl.value) wEl.value = w;
  wEl?.classList.remove('auto');
  row.querySelector('[data-f="rpe"]')?.classList.remove('auto');
  row.classList.add('done');
  commit(s);
  refreshMarks();
  // отдых
  const day = P().days[s.dayId];
  if (b.rest && (b.own || !day.video || store.cfg.autoRestVideo)) {
    if (b.kind === 'sets') startRest(b.rest);
    else {
      const roundDone = b.items.every((x, i) => {
        const n = itemSets(b, x);
        if (si >= n) return true;
        return s.entries[`b${b.idx}i${i}`]?.sets?.[si]?.done;
      });
      if (roundDone) startRest(b.rest, `Отдых · раунд ${si + 1} готов`);
    }
  }
  propagate(k, si, { w, r, rpe });
}
// сделанный подход — образец для следующих: вес, повторы и RPE встают серым, ✓ их записывает
function propagate(k, si, { w, r, rpe }) {
  $$(`.set[data-k="${k}"]`).filter(r2 => +r2.dataset.s > si && !r2.classList.contains('done')).forEach(r2 => {
    const el = r2.querySelector('[data-f="w"]');
    if (el && w) {
      if (el.tagName === 'INPUT') { if (!el.value) { el.placeholder = w; delete el.dataset.hint; } }
      else if (el.classList.contains('auto')) {
        if (![...el.options].some(o => o.value === w)) el.add(new Option(w, w), 0);
        el.value = w;
      }
    }
    const rEl = r2.querySelector('[data-f="r"]');
    if (!rEl.value) rEl.placeholder = r;
    const p = r2.querySelector('[data-f="rpe"]');
    if (rpe && (p.classList.contains('empty') || p.classList.contains('auto'))) { p.value = rpe; p.classList.remove('empty'); p.classList.add('auto'); }
  });
}
// замена упражнения на одну тренировку
function doSwap(k, to) {
  const s = curSession();
  const has = s.entries[k]?.sets?.some(x => x.done);
  if (has && !confirm('В этом упражнении уже есть отмеченные подходы — они сотрутся. Заменить?')) return;
  delete s.entries[k];
  s.swaps = { ...(s.swaps || {}) };
  if (to) s.swaps[k] = to; else delete s.swaps[k];
  commit(s, true); closeModal(); rerenderKeepScroll();
}

// подсветка следующего подхода и счётчик
function refreshMarks() {
  const s = curSession();
  if (!s) return;
  $$('section.blk[data-blk]').forEach(sec => {
    sec.querySelectorAll('.set.next').forEach(x => x.classList.remove('next'));
    const b = blockOf(s, +sec.dataset.blk);
    const maxSets = Math.max(...b.items.map(it => itemSets(b, it)));
    for (let si = 0; si < maxSets; si++) {
      for (let i = 0; i < b.items.length; i++) {
        if (si >= itemSets(b, b.items[i])) continue;
        if (!s.entries[`b${b.idx}i${i}`]?.sets?.[si]?.done) { sec.querySelector(`.set[data-k="b${b.idx}i${i}"][data-s="${si}"]`)?.classList.add('next'); return; }
      }
    }
  });
  const pr = V.sessionProgress(s);
  const p = $('#wkprog'), t = $('#wkprog-t');
  if (p) { p.value = pr.done; p.max = pr.planned; }
  if (t) t.textContent = `${pr.done} из ${pr.planned} подходов`;
}
function onSetInput(inp) {
  const row = inp.closest('.set');
  const s = curSession();
  if (inp.value === 'пояс…') {
    const kg = num(prompt('Вес на поясе, кг') || '');
    if (!kg) { inp.selectedIndex = 0; return; }
    const val = gearStr({ gear: 'пояс', kg });
    if (![...inp.options].some(o => o.value === val)) inp.add(new Option(val, val), inp.options.length - 1);
    inp.value = val;
  }
  const { e } = ensureEntry(s, row.dataset.k);
  const set = e.sets[+row.dataset.s];
  set[inp.dataset.f] = inp.value;
  inp.classList.remove('auto');
  if (inp.dataset.f === 'rpe') inp.classList.toggle('empty', !inp.value);
  commit(s);
}

// завершение: первая запись становится текущим весом, затем — решения по правилам
function finishWorkout() {
  const s = curSession();
  s.completed = true;
  s.endedAt = new Date().toISOString();
  if (!s.startedAt) s.startedAt = s.endedAt;
  const adopted = [];
  if (!s.intro) {
    for (const e of Object.values(s.entries)) {
      if (!e.load || loadValue(e.load) !== null) continue;
      const L = P().loads[e.load];
      const w = e.sets.find(x => x.done && x.w)?.w;
      if (!w) continue;
      let val = null;
      if (L.kind === 'num') val = num(normW(w));
      else if (L.kind === 'ladder') val = L.ladder.find(x => normW(x) === normW(w)) || null;
      else if (L.kind === 'level' || L.kind === 'text') val = w;
      else if (L.kind === 'gear') val = parseGear(w);
      if (val !== null) { setLoad(e.load, val, 'первая запись'); adopted.push(`${loadTitle(e.load)}: ${loadDisplay(e.load)}`); }
    }
  }
  commit(s, true);
  const slot = { week: s.week, dayId: s.dayId };
  if (sameSlot(slot, queue())) setSettings({ queue: advance(slot) });
  stopRest(); keepAwake(false);
  const keys = [...new Set(Object.values(s.entries).filter(e => !e.noGate).map(e => e.load).filter(Boolean))];
  const dec = s.intro || s.sleepShort ? [] : keys.map(k => ({ k, ev: evaluate(k) })).filter(x => x.ev.status === 'up' || x.ev.status === 'down');
  const sets = Object.values(s.entries).reduce((a, e) => a + e.sets.filter(x => x.done).length, 0);
  const free = P().days[s.dayId]?.free;
  showModal(`<h2>${free ? 'Растяжка сделана' : 'Тренировка завершена'}</h2>
    <p>${free ? '' : `${sets} подходов · `}${fmtDur(new Date(s.endedAt) - new Date(s.startedAt))}${s.intro ? ' · вводная, в счёт прибавки не идёт' : ''}${s.sleepShort ? ' · спал меньше 6 ч, в счёт прибавки не идёт' : ''}</p>
    ${adopted.length ? `<p class="small"><b>Записаны текущие веса:</b><br>${adopted.map(esc).join('<br>')}</p>` : ''}
    ${dec.length ? `<h3>Правила сработали</h3><div id="modal-dec"></div>` : free || s.intro || s.sleepShort ? '' : '<p class="muted">Правила прибавки сегодня не сработали — веса остаются.</p>'}
    ${free ? '' : `<p>Следующая по очереди: <b>${esc(P().days[queue().dayId].title)}</b></p>`}
    <div class="row gap mt"><button class="btn primary grow" data-act="closemodal-home">Готово</button></div>`);
  if (dec.length) $('#modal-dec').innerHTML = dec.map(x => V.decisionBanner(x.k, x.ev, true)).join('');
}

function acceptDecision(key, btn) {
  const ev = evaluate(key);
  const L = P().loads[key];
  let to = ev.to;
  const inp = btn.closest('.decision').querySelector('[data-level-for]');
  if (inp) {
    const t = inp.value.trim();
    if (!t) { inp.focus(); toast('Впиши новое значение'); return; }
    if (L.kind === 'gear') { const kg = num(t); if (!kg) { inp.focus(); toast('Впиши вес в кг'); return; } to = { gear: 'пояс', kg, mod: 0 }; }
    else to = t;
  }
  if (to === null || to === undefined) return;
  setLoad(key, to, ev.title || '');
  toast(`${loadTitle(key)}: ${loadDisplay(key)}`);
  btn.closest('.decision').outerHTML = `<div class="decision done">✓ ${esc(loadTitle(key))}: ${esc(loadDisplay(key))}</div>`;
}

// ---------- модальное окно ----------
function showModal(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-card">${html}</div>`;
  m.hidden = false;
  document.body.classList.add('modal-open');
}
function closeModal() { $('#modal').hidden = true; document.body.classList.remove('modal-open'); }

// ---------- события ----------
function bind() {
  document.addEventListener('click', e => {
    unlockAudio();
    const done = e.target.closest('[data-done]');
    if (done) { toggleDone(done); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    const s = curSession();
    switch (act) {
      case 'start': commit(s, true); keepAwake(true); rerenderKeepScroll(); break;
      case 'finish': {
        const all = Object.values(s.entries), done = all.reduce((n, e) => n + e.sets.filter(x => x.done).length, 0);
        const planned = sessionBlocks(s).filter(b => b.items && b.kind !== 'check').reduce((n, b) => n + b.items.reduce((m, it) => m + itemSets(b, it), 0), 0);
        if (done < planned && !confirm(`Отмечено ${done} из ${planned} подходов. Завершить тренировку?`)) break;
        finishWorkout(); break;
      }
      case 'reopen': s.completed = false; s.endedAt = null; commit(s, true); rerenderKeepScroll(); break;
      case 'delsession':
        if (confirm('Удалить эту запись тренировки?')) { if (store.db.sessions[s.id]) deleteSession(s.id); draft = null; location.hash = '#/log'; }
        break;
      case 'tech': { const it = a.closest('.item').querySelector('.it-tech'); it.hidden = !it.hidden; a.classList.toggle('on', !it.hidden); break; }
      case 'cktech': { e.preventDefault(); const f = a.closest('.ck-main').querySelector('.ck-full'); f.hidden = !f.hidden; a.classList.toggle('on', !f.hidden); break; }
      case 'expand': a.closest('.blk').classList.remove('collapsed'); a.closest('.done-line').remove(); break;
      case 'back': if (navStack.length > 1) { e.preventDefault(); history.back(); } break;
      case 'csv': exportCsv(); break;
      case 'checkall': {
        const b = blockOf(s, +a.dataset.b);
        const all = b.items.every((_, i) => s.checks[`b${b.idx}i${i}`]);
        b.items.forEach((_, i) => { s.checks[`b${b.idx}i${i}`] = !all; });
        commit(s); rerenderKeepScroll(); break;
      }
      case 'blocktimer': {
        const b = blockOf(s, +a.dataset.b);
        const names = b.items.map(it => { const wt = it.load && P().loads[it.load].kind !== 'bw' ? loadDisplay(it.load, s.intro) : ''; return `${P().exercises[it.ex].name}${it.side ? ' · ' + it.side : ''} — ${it.reps || it.dose}${wt ? ' · ' + wt : ''}`; });
        if (b.kind === 'check') {
          openBlockTimer(b, b.items.map(it => P().exercises[it.ex].name), b.title, () => {
            b.items.forEach((_, i) => { s.checks[`b${b.idx}i${i}`] = true; });
            commit(s); rerenderKeepScroll();
          });
          commit(s);
          break;
        }
        openBlockTimer(b, names, b.title);
        break;
      }
      case 'accept': acceptDecision(a.dataset.key, a); break;
      case 'closemodal': closeModal(); break;
      case 'qskip': {
        const q = queue();
        if (confirm(`Пропустить «${P().days[q.dayId].title}»? Вернуть можно кнопкой «Вернуть предыдущую».`)) { setSettings({ queue: stepSlot(q, 1) }); rerenderKeepScroll(); }
        break;
      }
      case 'qback': { const pr = stepSlot(queue(), -1); if (pr) { setSettings({ queue: pr }); rerenderKeepScroll(); } break; }
      case 'qset': setSettings({ queue: { week: s.week, dayId: s.dayId } }); toast('Очередь продолжится отсюда'); rerenderKeepScroll(); break;
      case 'swap': showModal(V.swapHtml(s, a.dataset.k)); break;
      case 'pickswap': doSwap(a.dataset.k, { ex: P().loads[a.dataset.key].ex, load: a.dataset.key }); break;
      case 'unswap': doSwap(a.dataset.k, null); break;
      case 'ownswap': {
        const name = $('#swapown').value.trim();
        if (!name) { $('#swapown').focus(); break; }
        const same = Object.keys(P().loads).find(k2 => P().exercises[P().loads[k2].ex]?.name.toLowerCase() === name.toLowerCase());
        const id = same || 'c_' + uid();
        if (!same) addCustom(id, name);
        doSwap(a.dataset.k, { ex: P().loads[id].ex, load: id });
        break;
      }
      case 'closemodal-home': closeModal(); location.hash = '#/today'; break;
      case 'signal': {
        const id = a.dataset.id, st = store.db.state.issues[id] || { signals: [] };
        setIssue(id, { signals: [...new Set([...(st.signals || []), todayStr()])] });
        if (id === 'neck' && !P().days.WED && loadValue('neck_effort') !== P().loads.neck_effort?.ladder[0]) setLoad('neck_effort', P().loads.neck_effort.ladder[0], 'сигнал шеи');
        toast('Сигнал записан'); rerenderKeepScroll(); break;
      }
      case 'stepnext': { const st = store.db.state.issues[a.dataset.id] || { step: 0 }; setIssue(a.dataset.id, { step: (st.step || 0) + 1, since: todayStr() }); rerenderKeepScroll(); break; }
      case 'stepback': { const st = store.db.state.issues[a.dataset.id]; setIssue(a.dataset.id, { step: Math.max(0, st.step - 1), since: todayStr() }); rerenderKeepScroll(); break; }
      case 'stepclear': if (confirm('Вернуть все шаги?')) { setIssue(a.dataset.id, { step: 0, since: null }); rerenderKeepScroll(); } break;
case 'delmeasure': {
        const m = store.db.measures[a.dataset.id];
        if (!m || !confirm(`Удалить замер от ${m.date.split('-').reverse().join('.')}${m.photos?.length ? ' вместе с фото' : ''}?`)) break;
        savePhotos([], (m.photos || []).map(p => p.path));
        putMeasure({ id: m.id, type: m.type, date: m.date, deleted: true }); rerenderKeepScroll(); break;
      }
      case 'mnew': closeDraft(); mui.draft = { type: a.dataset.type, id: null, date: todayStr(), v: {}, photos: [], fresh: [] }; rerenderKeepScroll(); break;
      case 'editmeasure': {
        const m = store.db.measures[a.dataset.id];
        closeDraft(); mui.draft = { type: m.type, id: m.id, date: m.date, v: { ...m.v }, photos: [...(m.photos || [])], fresh: [] };
        rerenderKeepScroll(); $(`#m-${m.type}`).scrollIntoView(); break;
      }
      case 'mcancel': closeDraft(); rerenderKeepScroll(); break;
      case 'phdel': mui.draft.photos.splice(+a.dataset.i, 1); rerenderKeepScroll(); break;
      case 'photo': showModal(`<img class="ph-full" data-photo="${esc(a.dataset.path)}" alt=""><div class="row between mt"><span class="muted">${esc(a.dataset.cap)}</span><button class="btn" data-act="closemodal">Закрыть</button></div>`); hydrate($('#modal')); break;
      case 'cmppose': mui.cmp[a.dataset.m] = { pose: a.dataset.pose }; rerenderKeepScroll(); break;
      case 'mcsv': exportMeasures(); break;
      case 'testsound': unlockAudio(); beep(988, 180); beep(1318, 300, 0.25); navigator.vibrate?.(200); break;
      case 'export': exportAll(); break;
      case 'reset': if (confirm('Стереть все данные на этом устройстве? То, что уже в GitHub, останется.')) resetLocal(); break;
    }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('.mform') && mui.draft && t.name) { if (t.name === 'date') mui.draft.date = t.value || todayStr(); else mui.draft.v[t.name] = t.value; }
    else if (t.matches('.set [data-f]')) onSetInput(t);
    else if (t.matches('[data-snote]')) { const s = curSession(); s.note = t.value; commit(s); }
    else if (t.id === 'exsearch' || t.id === 'swapsearch') {
      const q = t.value.toLowerCase();
      $$(t.id === 'exsearch' ? '#exlist .ex-row' : '#swaplist .ex-row').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q); });
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-phadd]')) attachPhotos(t);
    else if (t.matches('[data-mchart]')) { mui.chart[t.dataset.mchart] = t.value; rerenderKeepScroll(); }
    else if (t.matches('[data-cmp]')) { const box = t.closest('.cmp'); mui.cmp[t.dataset.m] = { pose: t.closest('.card').querySelector('[data-act="cmppose"].strong').dataset.pose, a: box.querySelector('[data-cmp="a"]').value, b: box.querySelector('[data-cmp="b"]').value }; rerenderKeepScroll(); }
    else if (t.matches('[data-check]')) { const s = curSession(); s.checks[t.dataset.check] = t.checked; t.closest('.check').classList.toggle('on', t.checked); commit(s); }
    else if (t.matches('[data-sflag]')) { const s = curSession(); s[t.dataset.sflag] = t.checked; commit(s, true); rerenderKeepScroll(); }
    else if (t.matches('[data-sdate]')) {
      const s = curSession();
      if (!t.value) { t.value = s.date; return; }
      if (store.db.sessions[s.id]) moveSession(s, t.value); else s.date = t.value;
      toast('Дата записана'); rerenderKeepScroll();
    }
    else if (t.matches('[data-setload]')) { setLoad(t.dataset.setload, t.value, 'вручную'); toast('Вес изменён'); rerenderKeepScroll(); }
    else if (t.matches('[data-setnum]')) { const v = num(t.value); if (v !== null && v >= 1 && v <= 60) { setLoad(t.dataset.setnum, v, 'вручную'); toast('Вес изменён'); rerenderKeepScroll(); } else toast('Вес — число от 1 до 60 кг'); }
    else if (t.matches('[data-setgear]')) {
      const key = t.dataset.setgear, cur = loadValue(key);
      let g = t.value === 'пояс…' ? (() => { const kg = num(prompt('Вес на поясе, кг') || ''); return kg ? { gear: 'пояс', kg } : null; })() : parseGear(t.value);
      if (!g) { rerenderKeepScroll(); return; }
      setLoad(key, { ...g, mod: cur?.mod || 0 }, 'вручную'); toast('Вес изменён'); rerenderKeepScroll();
    }
    else if (t.matches('[data-setmod]')) { const key = t.dataset.setmod; setLoad(key, { ...loadValue(key), mod: Number(t.value) }, 'вручную'); toast('Стадия изменена'); rerenderKeepScroll(); }
    else if (t.matches('[data-settext]')) { setLoad(t.dataset.settext, t.value.trim() || null, 'вручную'); toast('Сохранено'); }
    else if (t.matches('[data-link]')) { setLink(t.dataset.link, t.value.trim()); toast('Ссылка сохранена'); rerenderKeepScroll(); }
    else if (t.matches('[data-cfg]')) { store.cfg[t.dataset.cfg] = t.checked; saveCfg(); }
    else if (t.id === 'importfile') importFile(t.files[0]);
  });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('.set [data-f]')) return;
    e.preventDefault();
    const row = e.target.closest('.set');
    const fields = [...row.querySelectorAll('[data-f]')];
    const i = fields.indexOf(e.target);
    if (i < fields.length - 1) fields[i + 1].focus();
    else row.querySelector('[data-done]').click();
  });

  document.addEventListener('submit', e => {
    const f = e.target;
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(f));
    if (f.id === 'ghform') {
      store.cfg.owner = fd.owner.trim(); store.cfg.repo = fd.repo.trim(); store.cfg.token = fd.token.trim();
      saveCfg();
      sync().then(() => { toast(store.meta.lastError ? `Ошибка: ${store.meta.lastError}` : 'Синхронизировано'); render(); });
    } else if (f.id === 'cycleform') {
      setSettings({ startDate: fd.startDate, introWeeks: Number(fd.introWeeks) });
      toast('Сохранено'); render();
    } else if (f.dataset.measure) {
      const m = P().measures.find(x => x.id === f.dataset.measure);
const d = mui.draft, v = {};
      for (const fl of m.fields) {
        const t = String(fd[fl.k] ?? '').trim();
        if (!t) continue;
        const n = fl.text ? t : num(t.replace(/[−–]/g, '-'));
        if (n === null) { toast(`«${fl.label}»: нужно число`); return; }
        v[fl.k] = n;
      }
      if (!Object.keys(v).length && !d.photos.length) { toast('Пусто — нечего записывать'); return; }
      const was = (d.id && store.db.measures[d.id]?.photos || []).map(p => p.path), nowP = d.photos.map(p => p.path);
      savePhotos(nowP.filter(p => !was.includes(p)), was.filter(p => !nowP.includes(p)));
      d.fresh.filter(p => !nowP.includes(p)).forEach(forget);
      putMeasure({ id: d.id || uid(), type: m.id, date: fd.date || todayStr(), v, ...(d.photos.length ? { photos: d.photos } : {}) });
      mui.draft = null;
      toast('Замер записан'); rerenderKeepScroll();
    }
  });

  addEventListener('hashchange', onNav);
  // часы тренировки
  setInterval(() => {
    const el = $('#elapsed'), s = curSession();
    if (el && s?.startedAt && !s.endedAt) el.textContent = fmtDur(Date.now() - new Date(s.startedAt));
  }, 30000);
}

// ---------- выгрузка / загрузка ----------
function exportAll() {
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...store.db }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `training-${todayStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function exportCsv() {
  const head = ['дата', 'неделя плана', 'день', 'тренировка', 'блок', 'упражнение', 'подход', 'вес', 'повторы', 'RPE', 'вводная', 'спал <6 ч', 'вместо', 'заметка'];
  const rows = [head];
  for (const s of sessionsSorted()) {
    const blocks = sessionBlocks(s);
    Object.entries(s.entries || {}).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })).forEach(([k, e]) => {
      const m = /^b(\d+)i(\d+)$/.exec(k);
      const blk = blocks[+m[1]];
      e.sets.forEach((x, i) => {
        if (!x.done) return;
        rows.push([s.date, s.week || '', s.dayId, P().days[s.dayId]?.title || '', blk?.title || '', P().exercises[e.ex]?.name || e.ex, i + 1, x.w || '', x.r || '', String(x.rpe || '').replace('.', ','), s.intro ? 'да' : '', s.sleepShort ? 'да' : '', e.swappedFrom ? P().exercises[e.swappedFrom]?.name || '' : '', i === 0 && k === Object.keys(s.entries)[0] ? (s.note || '') : '']);
      });
    });
  }
  downloadCsv(rows, `тренировки-${todayStr()}.csv`);
}
// ---------- замеры ----------
function closeDraft() { mui.draft?.fresh.forEach(forget); mui.draft = null; }
async function attachPhotos(inp) {
  const d = mui.draft, pose = inp.dataset.phadd;
  for (const f of [...inp.files]) {
    try {
      const path = await addPhoto(f, d.type);
      if (mui.draft !== d) { forget(path); return; }
      d.photos.push({ path, pose }); d.fresh.push(path);
    } catch (e) { toast(`Фото не добавлено: ${e.message}`, 5000); }
  }
  if (route.name === 'measures') rerenderKeepScroll();
}
function exportMeasures() {
  const rows = [['замер', 'дата', 'показатель', 'значение', 'фото']];
  for (const m of P().measures) for (const r of V.measureRecs(m)) {
    m.fields.forEach(f => { const v = r.v?.[f.k]; if (v !== undefined && v !== '') rows.push([m.title, r.date, f.label, String(v).replace('.', ','), '']); });
    (r.photos || []).forEach(p => rows.push([m.title, r.date, p.pose, '', p.path]));
  }
  downloadCsv(rows, `замеры-${todayStr()}.csv`);
}
function downloadCsv(rows, name) {
  const csv = '\ufeff' + rows.map(r => r.map(c => { const t = String(c); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importFile(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j.days && j.loads) { setProgram(j, true); toast('Программа загружена'); }
    else if (j.program && j.sessions) { replaceAll(j); toast('Данные загружены'); }
    else throw new Error('не похоже на файл программы или выгрузку');
    render();
  } catch (e) { toast(`Не удалось: ${e.message}`); }
}

// ---------- запуск ----------
load();
shell();
bind();
onChange(kind => {
  paintSync();
  if (kind === 'all' || kind === 'program') {
    const a = document.activeElement;
    if (a && a.closest('#main') && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return; // не мешать вводу
    if (mui.draft && route.name === 'measures') return; // открыта форма замера
    if (route.name === 'workout') return; // запись тренировки не перерисовываем из-за синхронизации
    rerenderKeepScroll();
  }
});
navStack.push(location.hash || '#/today');
render();
startAutoSync();
if (hasRemote()) sync();
// обновления: проверять код при каждом открытии и перезагрузиться один раз, когда пришла новая версия
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
