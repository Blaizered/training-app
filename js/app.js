// Точка входа: маршруты, обработка нажатий, жизненный цикл тренировки
import { store, load, saveCfg, onChange, sync, startAutoSync, hasRemote, putSession, deleteSession, setLoad, setIssue, setSettings, setLink, putMeasure, setProgram, replaceAll, resetLocal, moveSession, addCustom, setPlan } from './store.js';
import { $, $$, esc, todayStr, addDays, num, fmtNum, normW, uid, debounce, toast, unlockAudio, beep, fmtDur } from './util.js';
import { P, sessionBlocks, queue, stepSlot, sameSlot, advance, isIntro, itemSets, evaluate, loadDisplay, loadValue, prefillWeight, stepValue, loadTitle, parseGear, gearStr, isManual, entriesFor, sessionsSorted, sessionMods, planMods, loadOptions, planDiff, plannedSets, formLoad, loadGear, blockSize } from './rules.js';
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
  draft = { id, date, dayId, week, layout: todayStr(), intro: !free && isIntro(week), mods: planMods(dayId), sleepShort: false, entries: {}, checks: {}, completed: false, cycle: P().cycle };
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
    const e = { ex: it.ex, load: it.load || null, planned: plannedSets(s, k), noGate: !!it.noGate, ...(it.swappedFrom ? { swappedFrom: it.swappedFrom } : {}), sets: Array.from({ length: n }, () => ({})) };
    const L = it.load ? P().loads[it.load] : null;
    if (L?.kind === 'gear' && L.mods) e.mod = loadValue(it.load)?.mod || 0; // стадия темпа на момент записи
    s.entries[k] = e;
    markDose(s, k);
  }
  while (s.entries[k].sets.length < itemSets(b, it)) s.entries[k].sets.push({});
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
// ---------- изменения состава в этой тренировке ----------
let sw = null; // черновик формы замены
const rawItem = (s, k) => { const it = itemOf(s, k).it; return it.base || it; };
function itemOf(s, k) { const m = /^b(\d+)i(\d+)$/.exec(k); const b = blockOf(s, +m[1]); return { b, it: b.items[+m[2]] }; }
function setMod(s, k, mod) {
  s.mods = { ...sessionMods(s) }; delete s.swaps;
  if (mod && Object.keys(mod).some(x => x !== 'plan')) s.mods[k] = mod; else delete s.mods[k];
}
const doneCount = (s, k) => (s.entries[k]?.sets || []).filter(x => x.done).length;
const lastDone = (s, k) => (s.entries[k]?.sets || []).reduce((n, x, i) => (x.done ? i + 1 : n), 0);
// привести число строк к n; сделанные подходы не пропадают
function resize(s, k, n) {
  const e = s.entries[k];
  n = Math.max(n, lastDone(s, k));
  if (e) e.sets.length > n ? e.sets.splice(n) : null;
  return n;
}
function afterChange(s) { commit(s, true); rerenderKeepScroll(); refreshMarks(); }
function changeSets(k, d, si = null) {
  const s = curSession(), { b, it } = itemOf(s, k), n = itemSets(b, it);
  const e = s.entries[k];
  if (d < 0) {
    if (e?.sets?.[si]?.done && !confirm(`Подход ${si + 1} уже отмечен. Удалить его?`)) return;
    if (e && si < e.sets.length) e.sets.splice(si, 1);
    if (n - 1 === 0) delete s.entries[k];
  }
  setMod(s, k, { ...sessionMods(s)[k], sets: n + d });
  afterChange(s);
}
function removeItem(k) {
  const s = curSession();
  if (doneCount(s, k) && !confirm('Здесь есть отмеченные подходы — они сотрутся. Убрать упражнение?')) return;
  delete s.entries[k];
  setMod(s, k, { ...sessionMods(s)[k], sets: 0 });
  afterChange(s);
}
// вернуть место к программе (с учётом того, что сохранено на будущее)
function undoItem(k) {
  const s = curSession(), was = itemOf(s, k).it, pm = planMods(s.dayId)[k];
  const mods = { ...sessionMods(s) }; delete mods[k]; if (pm) mods[k] = pm;
  const now = itemOf({ ...s, mods, swaps: null }, k);
  if (now.it.ex !== was.ex || now.it.load !== was.load) {
    if (doneCount(s, k) && !confirm('Отмеченные подходы этого упражнения сотрутся. Вернуть как в программе?')) return;
    delete s.entries[k];
    setMod(s, k, pm);
  } else {
    const want = itemSets(now.b, now.it), n = resize(s, k, want);
    setMod(s, k, n === want ? pm : { ...pm, sets: n });
    if (s.entries[k]) { delete s.entries[k].top; delete s.entries[k].edited; }
  }
  afterChange(s);
}
// ---------- форма замены ----------
const lastW = key => entriesFor(key).pop()?.e.sets.find(x => x.done && x.w)?.w || '';
function defWeight(f) {
  const L = formLoad(f), intro = curSession().intro;
  if (f.key && loadGear(f.key) === f.gear && L.kind !== 'bw') { const w = prefillWeight(f.key, intro) || lastW(f.key); if (w) return w; }
  return L.kind === 'gear' || L.kind === 'bw' ? 'без веса' : '';
}
function openSwapForm(k, src) {
  const s = curSession(), { b, it } = itemOf(s, k);
  const f = { k, ...src };
  if (!f.gear) f.gear = f.key ? loadGear(f.key) : P().exercises[f.ex]?.gear || 'bw';
  f.unit = it.max ? 'max' : it.time ? 'sec' : 'reps';
  f.reps = it.time ? String(it.time) : it.r ? (it.r[0] === it.r[1] ? String(it.r[0]) : it.r.join('–')) : '';
  f.side = f.name || f.ex === it.ex ? !!it.perSide : !!P().exercises[f.ex]?.side;
  f.sets = itemSets(b, it) || b.rounds || 1;
  f.w = f.ex === it.ex && it.w ? it.w : defWeight(f);
  sw = f; showModal(V.swapFormHtml(s, sw));
}
function readSwap() {
  const F = $('#swapform'); if (!F) return;
  sw.w = F.elements.w?.value.trim() || ''; if (sw.gear === 'db' && /^\d+([.,]\d+)?$/.test(sw.w)) sw.w += ' кг';
  if (F.elements.reps) sw.reps = F.elements.reps.value.trim();
  sw.side = F.elements.side.checked;
}
function repaintSwap() { const open = $('#swapform details')?.open; $('#modal .modal-card').innerHTML = V.swapFormHtml(curSession(), sw); if (open) $('#swapform details').open = true; }
function applySwap() {
  readSwap();
  const s = curSession(), f = sw, { b, it } = itemOf(s, f.k), raw = rawItem(s, f.k);
  // доза
  let d;
  if (f.unit === 'max') d = { reps: 'MAX (RPE 8–8,5)', max: true };
  else {
    const m = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(f.reps);
    if (!m || +m[1] < 1 || (m[2] && +m[2] < +m[1])) { $('#swapform [name="reps"]').focus(); toast(f.unit === 'sec' ? 'Впиши секунды, например 30' : 'Впиши повторы: 10 или 8–12'); return; }
    if (f.unit === 'sec') d = { reps: `${+m[1]} с`, time: +m[1] };
    else d = { reps: m[2] && m[2] !== m[1] ? `${+m[1]}–${+m[2]}` : String(+m[1]), r: [+m[1], +(m[2] || m[1])] };
  }
  d.perSide = f.side;
  if (f.gear === 'kb' && !f.w || f.gear === 'db' && !num(normW(f.w))) { $('#swapform [name="w"]').focus(); toast('Укажи вес'); return; }
  const sameDose = x => (f.unit === 'max' ? !!x.max : f.unit === 'sec' ? x.time === d.time : !x.time && !x.max && !!x.r && x.r[0] === d.r[0] && x.r[1] === d.r[1]) && !!x.perSide === f.side;
  // вес и снаряд: родной вес упражнения или отдельный вариант с другим снарядом
  const pair = /\d\s*\+\s*\d/.test(f.w), bare = !f.w || f.w === 'без веса';
  let ex = f.ex, load = null;
  const variant = (id, rec) => { const c = store.db.state.custom?.[id]; if (!c || !!c.pair !== pair && f.gear === 'kb' || c.gear !== f.gear) addCustom(id, { ...(c || rec), gear: f.gear, ...(f.gear === 'kb' ? { pair } : {}) }); return id; };
  if (f.name) { ex = load = variant('c_' + uid(), { name: f.name }); }
  else if (f.key && loadGear(f.key) === f.gear && (P().loads[f.key].kind !== 'bw' || bare)) { load = f.key; if (P().loads[load].own) variant(load, {}); }
  else if (ex === it.ex && !it.load && bare && f.gear === (P().exercises[ex].gear || 'bw')) load = null;
  else load = variant(`x_${ex}_${f.gear}`, { ex });
  const swapped = ex !== it.ex || (load || null) !== (it.load || null);
  if (swapped && doneCount(s, f.k) && !confirm('В этом упражнении уже есть отмеченные подходы — они сотрутся. Заменить?')) return;
  const mod = {};
  if (ex !== raw.ex || (load || null) !== (raw.load || null)) { mod.ex = ex; mod.load = load; }
  const L = load ? P().loads[load] : null;
  if (L && L.kind !== 'bw' && f.w && normW(f.w) !== normW(prefillWeight(load, s.intro))) {
    if (L.spare) setLoad(load, L.kind === 'num' ? num(normW(f.w)) : L.kind === 'gear' ? parseGear(f.w) : f.w, 'выбран при замене');
    else mod.w = f.w; // вес упражнения из программы меняют правила, здесь — только для этого места
  }
  if (!sameDose(raw)) Object.assign(mod, d);
  if (swapped) delete s.entries[f.k];
  const n = swapped ? f.sets : resize(s, f.k, f.sets);
  if (n !== itemSets(b, raw)) mod.sets = n;
  const old = sessionMods(s)[f.k];
  if (old?.plan && !swapped) mod.plan = true;
  setMod(s, f.k, mod);
  if (s.entries[f.k]) markDose(s, f.k);
  sw = null; closeModal(); afterChange(s);
}
// порог прибавки запоминается вместе с записью: доза могла быть своей
function markDose(s, k) {
  const { it } = itemOf(s, k), e = s.entries[k], top = it.time || it.r?.[1];
  if (it.mod?.reps && top) e.edited = true; else delete e.edited;
  if (top) e.top = top; else delete e.top;
}
// ---------- сохранить изменения на будущее ----------
function saveChanges() {
  const s = curSession(), diffs = planDiff(s), out = {};
  $$('#modal [data-diff]').forEach(c => {
    if (!c.checked) return;
    const d = diffs[+c.dataset.diff], one = $(`#modal [data-diffdays="${c.dataset.diff}"]`)?.value === 'one';
    (one ? [s.dayId] : d.days).forEach(day => { out[day + d.tail] = d.mod; });
    // вес, с которым замену сделали сегодня, становится для неё текущим
    const L = d.now.load && P().loads[d.now.load], w = L?.spare && s.entries[d.k]?.sets.filter(x => x.done && x.w).pop()?.w;
    if (w && normW(w) !== normW(prefillWeight(d.now.load))) setLoad(d.now.load, L.kind === 'num' ? num(normW(w)) : L.kind === 'gear' ? parseGear(w) : L.kind === 'ladder' ? loadOptions(d.now.load).find(x => normW(x) === normW(w)) || w : w, 'с тренировки, где заменил');
  });
  if (Object.keys(out).length) setPlan(out);
  return Object.keys(out).length;
}

// подсветка следующего подхода и счётчик
function refreshMarks() {
  const s = curSession();
  if (!s) return;
  $$('section.blk[data-blk]').forEach(sec => {
    sec.querySelectorAll('.set.next').forEach(x => x.classList.remove('next'));
    const b = blockOf(s, +sec.dataset.blk);
    const maxSets = blockSize(b).rounds;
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
        const diffs = planDiff(s);
        if (diffs.length) showModal(V.changesHtml(s, diffs)); else finishWorkout();
        break;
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
        const names = b.items.map(it => { if (b.kind !== 'check' && !itemSets(b, it)) return 'Отдых'; const wt = it.load && P().loads[it.load].kind !== 'bw' ? it.w || loadDisplay(it.load, s.intro) : ''; return `${P().exercises[it.ex].name}${it.side ? ' · ' + it.side : ''} — ${it.reps || it.dose}${wt ? ' · ' + wt : ''}`; });
        if (b.kind === 'check') {
          openBlockTimer(b, b.items.map(it => P().exercises[it.ex].name), b.title, () => {
            b.items.forEach((_, i) => { s.checks[`b${b.idx}i${i}`] = true; });
            commit(s); rerenderKeepScroll();
          });
          commit(s);
          break;
        }
        const on = b.items.map((it, i) => i).filter(i => b.kind === 'emom' || itemSets(b, b.items[i]));
        openBlockTimer({ ...b, ...blockSize(b), items: on.map(i => b.items[i]) }, on.map(i => names[i]), b.title);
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
      case 'swapedit': { const it = itemOf(s, a.dataset.k).it; openSwapForm(a.dataset.k, { key: it.load || null, ex: it.ex }); break; }
      case 'swappick': openSwapForm(a.dataset.k, a.dataset.key ? { key: a.dataset.key, ex: P().loads[a.dataset.key].ex } : { ex: a.dataset.ex }); break;
      case 'swapown': {
        const name = $('#swapsearch').value.trim(), q = name.toLowerCase();
        const same = Object.entries(P().exercises).find(([, x]) => !x.old && (x.name.toLowerCase() === q || x.alias?.includes(q)));
        if (same) openSwapForm(a.dataset.k, { ex: same[0], key: Object.keys(P().loads).find(x => P().loads[x].ex === same[0]) });
        else openSwapForm(a.dataset.k, { name, gear: itemOf(s, a.dataset.k).it.load ? loadGear(itemOf(s, a.dataset.k).it.load) : 'bw' });
        break;
      }
      case 'swapgear': {
        readSwap(); sw.gear = a.dataset.gear;
        if (!sw.name && (!sw.key || loadGear(sw.key) !== sw.gear)) sw.key = Object.keys(P().loads).find(x => P().loads[x].ex === sw.ex && loadGear(x) === sw.gear) || null;
        sw.w = defWeight(sw); repaintSwap(); break;
      }
      case 'swapunit': readSwap(); if (sw.unit !== a.dataset.unit) { sw.unit = a.dataset.unit; sw.reps = sw.unit === 'sec' ? '30' : sw.unit === 'reps' ? '8–12' : ''; } repaintSwap(); break;
      case 'swapsets': readSwap(); sw.sets = Math.min(12, Math.max(1, sw.sets + +a.dataset.d)); repaintSwap(); break;
      case 'delset': { const row = a.closest('.set'); changeSets(row.dataset.k, -1, +row.dataset.s); break; }
      case 'addset': changeSets(a.dataset.k, 1); break;
      case 'delitem': removeItem(a.dataset.k); break;
      case 'undoitem': undoItem(a.dataset.k); break;
      case 'finishsave': { const n = saveChanges(); finishWorkout(); if (n) toast('Изменения сохранены в программе'); break; }
      case 'finishonce': finishWorkout(); break;
      case 'askchanges': showModal(V.changesHtml(s, planDiff(s), true)); break;
      case 'savechanges': if (saveChanges()) toast('Изменения сохранены в программе'); closeModal(); rerenderKeepScroll(); break;
      case 'planback': if (confirm('Вернуть, как было в исходной программе?')) { setPlan({ [a.dataset.slot]: null }); rerenderKeepScroll(); } break;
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
      if (t.id === 'exsearch') $$('.page .ex-row').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q); });
      else {
        const rows = $$('#swaplist [data-q]'), own = $('#swapown');
        rows.forEach(r => { r.hidden = !r.dataset.q.includes(q.trim()); });
        $$('#swaplist .grp').forEach(g => { g.hidden = !!q.trim(); });
        own.hidden = q.trim().length < 2 || rows.some(r => r.querySelector('.ex-n').firstChild.textContent.trim().toLowerCase() === q.trim());
        own.querySelector('span').textContent = t.value.trim();
      }
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.closest('#swapform') && t.name === 'w' && t.value === 'пояс…') {
      const kg = num(prompt('Вес на поясе, кг') || ''), val = kg ? gearStr({ gear: 'пояс', kg }) : 'без веса';
      if (![...t.options].some(o => o.value === val)) t.add(new Option(val, val), t.options.length - 1);
      t.value = val;
    }
    else if (t.matches('[data-phadd]')) attachPhotos(t);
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
    if (f.id === 'swapform') applySwap();
    else if (f.id === 'ghform') {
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
