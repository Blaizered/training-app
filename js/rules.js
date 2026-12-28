// Календарь цикла, текущие веса и проверка правил прибавки
import { store } from './store.js';
import { daysBetween, todayStr, addDays, normW, num, fmtNum, fmtDate } from './util.js';

// ---------- снаряды для замен ----------
export const GEARS = {
  kb: { name: 'Гири' }, db: { name: 'Гантели' }, rings: { name: 'Кольца' }, bw: { name: 'Свой вес' }, band: { name: 'Лента' },
};
const KB1 = ['16 кг', '20 кг', '24 кг', '28 кг'], KB2 = ['16+20 кг', '20+24 кг', '24+28 кг'];
const TOP_RULE = { type: 'gate', n: 2, allDone: true, rpeMax: 8, top: true, text: 'Все подходы по верхней границе повторов (или всё заданное время) при RPE ≤8 две тренировки подряд → следующий вес.' };
function gearLoad(c) {
  if (c.gear === 'kb') return { kind: 'ladder', ladder: c.pair ? KB2 : KB1, options: [...KB1, ...KB2], value: null, rule: TOP_RULE };
  if (c.gear === 'db') return { kind: 'num', unit: 'кг', step: 1, max: 32, value: null, rule: TOP_RULE };
  if (c.gear === 'rings' || c.gear === 'bw') return { kind: 'gear', value: { gear: 'без', kg: 0 }, rule: TOP_RULE };
  return { kind: 'text', value: null, range: c.gear === 'band' ? 'лента' : 'вес, если есть' };
}
// какой вес использовать для формы замены: родной вес упражнения или вариант с другим снарядом
export function formLoad(f) {
  if (f.key && loadGear(f.key) === f.gear) return P().loads[f.key];
  return gearLoad({ gear: f.gear });
}
// снаряд, с которым записан вес
export function loadGear(key) {
  const L = P().loads[key];
  return L.gear || P().exercises[L.ex]?.gear || (L.kind === 'num' ? 'db' : L.kind === 'gear' ? 'rings' : L.kind === 'bw' ? 'bw' : 'kb');
}

// Программа + свои упражнения, добавленные в приложении
let pCache = null, pFor = null, cFor = null;
export function P() {
  const prog = store.db.program, custom = store.db.state.custom;
  if (!prog) return null;
  if (pFor === prog && cFor === custom && pCache) return pCache;
  const exs = { ...prog.exercises }, loads = { ...prog.loads };
  for (const [id, c] of Object.entries(custom || {})) {
    const base = prog.exercises[c.ex || c.like];
    if (!c.ex) exs[id] = { ...(base || {}), name: c.name, equip: GEARS[c.gear]?.name || base?.equip || 'своё упражнение', gear: c.gear || base?.gear, lib: false, custom: true };
    loads[id] = { ex: c.ex || id, spare: true, own: true, gear: c.gear, ...gearLoad(c) };
  }
  pCache = { ...prog, exercises: exs, loads };
  pFor = prog; cFor = custom;
  return pCache;
}

// ---------- цикл и очередь ----------
// Место в плане = неделя + день. Очередь (state.settings.queue) показывает следующую тренировку; дата записи — фактическая.
export function settings() {
  const d = P()?.defaults || {};
  const s = store.db.state.settings || {};
  return { startDate: s.startDate || d.startDate, introWeeks: s.introWeeks ?? d.introWeeks ?? 0, weeks: d.weeks || 6 };
}
export const weekType = w => ((w - 1) % 2) + 1;
export function weekDays(w) {
  const t = weekType(w);
  return [`W${t}D1`, 'TUE', 'WED', `W${t}D3`, `W${t}D4`].filter(d => P().days[d]);
}
export const isIntro = w => w >= 1 && w <= settings().introWeeks;
export function queue() {
  const q = store.db.state.settings?.queue || P().defaults.queue || { week: 1, dayId: weekDays(1)[0] };
  return weekDays(q.week).includes(q.dayId) ? q : { week: q.week, dayId: weekDays(q.week)[0] };
}
export function stepSlot(q, dir) {
  const days = weekDays(q.week), i = days.indexOf(q.dayId) + dir;
  if (i >= 0 && i < days.length) return { week: q.week, dayId: days[i] };
  const w = q.week + dir;
  if (w < 1) return null;
  const nd = weekDays(w);
  return { week: w, dayId: dir > 0 ? nd[0] : nd[nd.length - 1] };
}
export const sameSlot = (a, b) => !!a && !!b && a.week === b.week && a.dayId === b.dayId;
export function slotBefore(a, b) {
  return a.week !== b.week ? a.week < b.week : weekDays(a.week).indexOf(a.dayId) < weekDays(b.week).indexOf(b.dayId);
}
export function slotSession(q) {
  return sessionsSorted().filter(s => s.week === q.week && s.dayId === q.dayId).pop() || null;
}
export const slotHref = q => `#/workout/${slotSession(q)?.id || `${todayStr()}_${q.dayId}_${q.week}`}`;
// следующая по очереди после завершённой; уже сделанные пропускаются
export function advance(q) {
  let n = stepSlot(q, 1);
  for (let i = 0; i < 60 && slotSession(n)?.completed; i++) n = stepSlot(n, 1);
  return n;
}
// неделя записи: у старых записей без недели — по календарю; 0 — вне очереди
export function sessionWeek(s) {
  if (s.week !== undefined && s.week !== null) return s.week;
  return Math.floor(daysBetween(settings().startDate, s.date) / 7) + 1;
}

// ---------- блоки дня ----------
// правки, сохранённые на будущее (state.plan), накладываются на текущую программу; место = день | упражнение | какое по счёту в дне
// старые записи открываются в том составе дня, в котором делались: program.oldDays = [{ before, days }]
export function dayBlocks(dayId, date) {
  const raw = rawBlocks(dayId, date);
  return date ? raw : withMods(raw, planMods(dayId));
}
export function slotKeys(dayId) {
  const n = {}, out = {};
  for (const b of rawBlocks(dayId)) (b.items || []).forEach((it, i) => {
    n[it.ex] = (n[it.ex] || 0) + 1;
    out[`b${b.idx}i${i}`] = `${dayId}|${it.ex}|${n[it.ex]}`;
  });
  return out;
}
export function planMods(dayId) {
  const plan = store.db.state.plan || {}, out = {};
  for (const [k, slot] of Object.entries(slotKeys(dayId))) if (plan[slot]?.mod) out[k] = { ...plan[slot].mod, plan: true };
  return out;
}
// изменение одного места: другое упражнение, снаряд, повторы, число подходов (0 — убрано)
function applyMod(b, it, m) {
  const p = P();
  const o = { ...it, base: it, mod: m };
  if (m.ex && p.exercises[m.ex] && (!m.load || p.loads[m.load])) {
    o.ex = m.ex; o.load = m.load;
    if (m.ex !== it.ex || m.load !== it.load) {
      o.swappedFrom = it.ex;
      o.noGate = !(m.plan && p.loads[m.load]?.spare); // своё правило прибавки работает только у сохранённой замены
    }
  }
  if (m.reps) { o.reps = m.reps; o.r = m.r || undefined; o.time = m.time || undefined; o.max = !!m.max; o.perSide = !!m.perSide; }
  if (m.sets !== undefined) o.sets = m.sets;
  if (m.w) o.w = m.w;
  return o;
}
function withMods(blocks, mods) {
  if (!Object.keys(mods).length) return blocks;
  return blocks.map(b => !b.items ? b : { ...b, items: b.items.map((it, i) => { const m = mods[`b${b.idx}i${i}`]; return m ? applyMod(b, it, m) : it; }) });
}
function rawBlocks(dayId, date) {
  const p = P();
  const old = date && (p.oldDays || []).find(o => date < o.before && o.days[dayId]);
  const day = old ? old.days[dayId] : p.days[dayId];
  if (!day) return [];
  return day.blocks.map((b, i) => {
    const blk = typeof b === 'string' ? { ...p.blocks[b], ref: b } : b;
    return { ...blk, idx: i };
  });
}
// блоки конкретной записи: состав на день создания записи + изменения этой тренировки
export function sessionMods(s) {
  return s.mods || Object.fromEntries(Object.entries(s.swaps || {}).map(([k, w]) => [k, { ex: w.ex, load: w.load }]));
}
export function sessionBlocks(s) {
  return withMods(rawBlocks(s.dayId, s.layout || s.id.slice(0, 10)), sessionMods(s));
}
// сколько подходов по программе (с сохранёнными правками) — от него считается «сделаны все»
export function plannedSets(s, k) {
  const [, bi, ii] = /^b(\d+)i(\d+)$/.exec(k);
  const b = rawBlocks(s.dayId, s.layout || s.id.slice(0, 10))[+bi], it = b.items[+ii];
  const m = sessionMods(s)[k];
  const pm = planMods(s.dayId)[k];
  if (m?.ex && m.ex !== (pm?.ex || it.ex)) return m.sets ?? itemSets(b, it);
  return pm?.sets || itemSets(b, it);
}
// чем тренировка отличается от сохранённого плана: [{ k, was, now, mod, days }]
const FIELDS = ['ex', 'load', 'reps', 'sets', 'perSide'];
export function planDiff(s) {
  if ((P().oldDays || []).some(o => (s.layout || s.id.slice(0, 10)) < o.before && o.days[s.dayId])) return [];
  const mods = sessionMods(s), pm = planMods(s.dayId), keys = slotKeys(s.dayId), out = [];
  const raw = rawBlocks(s.dayId);
  for (const [k, slot] of Object.entries(keys)) {
    if (!mods[k] && !pm[k]) continue;
    const [, bi, ii] = /^b(\d+)i(\d+)$/.exec(k);
    const b = raw[+bi], it = b.items[+ii];
    if (b.kind === 'check') continue;
    const was = pm[k] ? applyMod(b, it, pm[k]) : it, now = mods[k] ? applyMod(b, it, mods[k]) : it;
    const val = (x, f) => f === 'sets' ? itemSets(b, x) : f === 'perSide' ? !!x.perSide : x[f];
    if (FIELDS.every(f => val(was, f) === val(now, f))) continue;
    // тот же общий блок в других днях (например, круг обоих понедельников)
    const tail = slot.slice(slot.indexOf('|')), ref = b.ref;
    const days = !ref ? [s.dayId] : Object.keys(P().days).filter(d => P().days[d].blocks.includes(ref) && Object.values(slotKeys(d)).includes(d + tail));
    // хранится только отличие от программы
    const mod = {};
    if (now.ex !== it.ex || now.load !== it.load) { mod.ex = now.ex; mod.load = now.load; }
    if (now.reps !== it.reps || !!now.perSide !== !!it.perSide) Object.assign(mod, { reps: now.reps, r: now.r || null, time: now.time || null, max: !!now.max, perSide: !!now.perSide });
    if (itemSets(b, now) !== itemSets(b, it)) mod.sets = itemSets(b, now);
    if (now.w && mod.ex && !P().loads[mod.load]?.spare) mod.w = now.w;
    out.push({ k, tail, days, was: { ...was, n: itemSets(b, was) }, now: { ...now, n: itemSets(b, now) }, mod: Object.keys(mod).length ? mod : null });
  }
  return out;
}
export function itemSets(block, item) {
  return item.sets ?? block.rounds ?? 1;
}
// сколько раундов на самом деле в блоке после правок и сколько это минут EMOM
export function blockSize(b) {
  const rounds = Math.max(0, ...b.items.map(it => itemSets(b, it)));
  return { rounds, minutes: rounds === b.rounds ? b.minutes || rounds * b.items.length : rounds * b.items.length };
}
// где используется вес: ключ → список дней
let usageCache = null, usageFor = null, usagePlan = null;
export function usage() {
  const plan = store.db.state.plan;
  if (usageFor === P() && usagePlan === plan) return usageCache;
  const u = {};
  for (const [dayId] of Object.entries(P().days)) {
    for (const b of dayBlocks(dayId)) for (const it of b.items || []) {
      if (!it.load || itemSets(b, it) === 0) continue;
      (u[it.load] ||= new Set()).add(dayId);
    }
  }
  usageCache = Object.fromEntries(Object.entries(u).map(([k, v]) => [k, [...v]]));
  usageFor = P(); usagePlan = plan;
  return usageCache;
}
const DAY_SHORT = { TUE: 'Вт', WED: 'Ср', STRETCH: 'Растяжка', W1D1: 'W1 Пн', W1D3: 'W1 Чт', W1D4: 'W1 Пт', W2D1: 'W2 Пн', W2D3: 'W2 Чт', W2D4: 'W2 Пт' };
export const dayShort = id => DAY_SHORT[id] || id;
export function loadTitle(key) {
  const L = P().loads[key];
  if (L.label) return L.label;
  const ex = P().exercises[L.ex];
  const name = (ex?.name || key) + (L.own && L.gear && P().exercises[L.ex]?.gear !== L.gear ? ` · ${GEARS[L.gear].name.toLowerCase()}` : '');
  // если одно упражнение с разными весами в разные дни — добавить день
  const twins = Object.entries(P().loads).filter(([k, l]) => l.ex === L.ex && k !== key);
  if (twins.length && usage()[key]) return `${name} · ${usage()[key].map(dayShort).join(', ')}`;
  return name;
}

// ---------- текущий вес ----------
// Снаряд с весом (жилет / пояс / без): значение {gear, kg, mod}
export function parseGear(s) {
  if (s && typeof s === 'object') return { gear: s.gear || 'без', kg: Number(s.kg) || 0, mod: s.mod || 0 };
  const t = String(s ?? '').toLowerCase();
  const kg = num((t.match(/\d+([.,]\d+)?/) || [''])[0]) || 0;
  const gear = t.includes('без') || (!kg && !t.includes('пояс') && !t.includes('жилет')) ? 'без' : t.includes('пояс') ? 'пояс' : 'жилет';
  return { gear, kg: gear === 'без' ? 0 : kg, mod: 0 };
}
export function gearStr(v) {
  const g = parseGear(v);
  return g.gear === 'без' ? 'без веса' : `${g.gear} ${fmtNum(g.kg)} кг`;
}
export function gearOptions() {
  return ['без веса', ...(P().vestSteps || []).map(k => `жилет ${fmtNum(k)} кг`)];
}
export function loadValue(key) {
  const L = P().loads[key];
  const st = store.db.state.loads[key];
  let v = st && st.value !== undefined ? st.value : (L.value ?? null);
  if (L.kind === 'gear') return v === null ? null : parseGear(v);
  if (L.kind === 'num' && v !== null && !(Number(v) > 0)) return null; // 0 и меньше — вес не задан
  return v;
}
export function fmtLoadVal(key, v) {
  const L = P().loads[key];
  if (v === null || v === undefined || v === '') return '—';
  if (L.kind === 'gear') {
    const g = parseGear(v);
    const mod = L.mods && g.mod ? ` · ${L.mods[g.mod]}` : '';
    return gearStr(g) + mod;
  }
  if (L.kind === 'num') return `${fmtNum(v)} ${L.unit || 'кг'}`;
  return String(v);
}
export function loadDisplay(key, intro = false) {
  const L = P().loads[key];
  if (!L) return '';
  if (intro && L.intro) return typeof L.intro === 'object' ? fmtLoadVal(key, L.intro) : L.intro;
  const v = loadValue(key);
  if (L.kind === 'bw') return 'BW';
  if (L.kind === 'text') return v || '';
  if (v === null || v === '') return L.range ? `подобрать: ${L.range}` : 'записать';
  return fmtLoadVal(key, v);
}
// что показать серым в поле «вес» (и что запишется, если ничего не вводить)
export function prefillWeight(key, intro) {
  const L = P().loads[key];
  if (!L || L.kind === 'bw') return '';
  if (L.kind === 'text') return loadValue(key) || '';
  if (intro && L.intro) {
    if (L.kind === 'gear') return gearStr(L.intro);
    // конкретное облегчённое значение подставляем, общее правило («на 1–2 кг легче») — нет
    if (L.kind === 'ladder' && (L.ladder.includes(L.intro) || /^\d/.test(L.intro))) return L.intro;
    return '';
  }
  const v = loadValue(key);
  if (v === null || v === '') return '';
  if (L.kind === 'gear') return gearStr(v);
  return L.kind === 'num' ? `${fmtNum(v)} кг` : String(v);
}
export function sameLoad(key, w, e) {
  const L = P().loads[key];
  if (L.kind === 'bw' || L.kind === 'text') return true;
  const v = loadValue(key);
  if (v === null || v === '') return false;
  if (L.kind === 'gear') {
    const g = parseGear(w);
    if (g.gear !== v.gear || g.kg !== v.kg) return false;
    return !L.mods || (e?.mod ?? 0) === (v.mod || 0);
  }
  if (L.kind === 'num') return num(normW(w)) === Number(v);
  return normW(w) === normW(v);
}
function ladderIdx(key) {
  const L = P().loads[key];
  return L.ladder.findIndex(x => normW(x) === normW(loadValue(key)));
}
// вес, который меняется руками (высота ног, пояс): правило подсказывает, значение вписываешь сам
export function isManual(key) {
  const L = P().loads[key];
  return L.kind === 'level' || (L.kind === 'gear' && loadValue(key)?.gear === 'пояс');
}
function manualText(key, dir) {
  const L = P().loads[key];
  if (L.kind === 'level') return dir > 0 ? L.next : 'на ступень легче';
  return dir > 0 ? 'пояс: +1–1,5 кг' : 'пояс: −1–1,5 кг';
}
// короткая цель для прибавки
export function goalText(key, it = {}, n = null) {
  const L = P().loads[key];
  const r = L?.rule;
  if (!r) return '';
  if (r.type === 'cap') return 'Потолок веса — растёт только качество.';
  if (r.type === 'pullups') return n && n < 4 ? `Для прибавки: ${n} × 5 при RPE ≤8, две тренировки подряд.` : 'Для прибавки: 4 × 5 при RPE ≤8, две тренировки подряд.';
  if (r.type === 'quiet') return '';
  let rr = ruleFor(key);
  const top = it.time || it.r?.[1];
  if (top && (rr.top || (it.mod?.reps && !rr.sum && rr.minEach))) rr = { ...rr, minEach: top };
  if (rr.sum && n && n < 4) rr = { ...rr, sum: Math.ceil(rr.sum * n / 4) };
  const parts = [];
  if (rr.sum) parts.push(`сумма ≥${rr.sum}`);
  if (rr.minEach) parts.push(rr.sum ? `каждый ≥${rr.minEach}` : it.time ? `все подходы по ${rr.minEach} с` : `все подходы по ${rr.minEach}+`);
  else if (rr.allDone) parts.push('все подходы');
  if (rr.rpeMax) parts.push(`RPE ≤${fmtNum(rr.rpeMax)}`);
  if (rr.quietSignal) parts.push('шея спокойна 2 недели');
  return `Для прибавки: ${parts.join(', ')}${(rr.n || 1) > 1 ? `, ${rr.n} тренировки подряд` : ''}.`;
}
export function lastChange(key) {
  const h = store.db.state.loads[key]?.history;
  return h?.length ? h[h.length - 1].date : null;
}

// ---------- записи по весу ----------
export function sessionsSorted() {
  return Object.values(store.db.sessions).filter(s => !s.deleted).sort((a, b) => (a.date + (a.startedAt || '')).localeCompare(b.date + (b.startedAt || '')));
}
// все записи упражнения с этим весом: [{session, entry}]
export function entriesFor(key, { gateOnly = false } = {}) {
  const rule = P().loads[key]?.rule || {};
  const out = [];
  for (const s of sessionsSorted()) {
    for (const e of Object.values(s.entries || {})) {
      if (e.load !== key) continue;
      if (!e.sets?.some(x => x.done)) continue;
      if (gateOnly) {
        if (!s.completed || s.intro || s.sleepShort || e.noGate) continue;
        if (rule.days && !rule.days.includes(s.dayId)) continue;
      }
      out.push({ s, e });
    }
  }
  return out;
}
export function entryStats(e) {
  const done = e.sets.filter(x => x.done);
  const reps = done.map(x => num(x.r) ?? 0);
  const rpes = done.map(x => num(x.rpe)).filter(x => x !== null);
  return {
    done: done.length, planned: e.planned ?? e.sets.length,
    reps, sum: reps.reduce((a, b) => a + b, 0), min: reps.length ? Math.min(...reps) : 0,
    rpeMax: rpes.length ? Math.max(...rpes) : null, hasRpe: rpes.length > 0,
    weights: [...new Set(done.map(x => x.w || '').filter(Boolean))],
  };
}
export function entryAtCurrent(key, e) {
  return e.sets.filter(x => x.done).every(x => sameLoad(key, x.w ?? '', e));
}
export function entrySummary(key, e) {
  const st = entryStats(e);
  const L = P().loads[key];
  const w = L && L.kind !== 'bw' ? (st.weights.join(' / ') || '—') : '';
  const r = e.sets.filter(x => x.done).map(x => x.r || '?').join('·');
  return `${w ? w + ' × ' : ''}${r}${st.rpeMax !== null ? ` @${fmtNum(st.rpeMax)}` : ''}`;
}

// по каждому подходу: вес, повторы и RPE
export function entryDetail(key, e) {
  const L = P().loads[key];
  const bw = !L || L.kind === 'bw';
  const w = x => { const t = String(x.w || '').trim(); return /^[\d.,+]+$/.test(t) ? `${t} кг` : t; };
  const done = e.sets.filter(x => x.done);
  const ws = [...new Set(done.map(w))];
  const same = bw || ws.length <= 1;
  const list = done.map(x => `${!same && w(x) ? w(x) + ' × ' : ''}${x.r || '?'}${num(x.rpe) !== null ? ' @' + fmtNum(num(x.rpe)) : ''}`).join(' · ');
  return `${same && !bw && ws[0] ? ws[0] + ' × ' : ''}${list}`;
}
// что можно выбрать в поле «вес»
export function loadOptions(key) {
  const L = P().loads[key];
  return L.options ? [...L.options, ...L.ladder.filter(x => !L.options.includes(x))] : [...L.ladder];
}

// ---------- проверка правила ----------
function ruleFor(key) {
  const L = P().loads[key];
  let r = { ...(L.rule || {}) };
  if (L.kind === 'ladder' && r.fromIdx) {
    const i = ladderIdx(key);
    for (const o of r.fromIdx) if (i >= o.idx) r = { ...r, ...o };
  }
  return r;
}
function checkEntry(r, e) {
  const st = entryStats(e);
  const why = [];
  // правило привязано к дозе: изменили повторы или число подходов — порог пересчитывается
  if (e.top && (r.top || (e.edited && !r.sum && r.minEach))) r = { ...r, minEach: e.top };
  if (r.sum && st.planned < 4) r = { ...r, sum: Math.ceil(r.sum * st.planned / 4) };
  if (r.allDone && st.done < st.planned) why.push(`сделано ${st.done} из ${st.planned}`);
  if (r.minEach && st.min < r.minEach) why.push(`есть подход меньше ${r.minEach}`);
  if (r.sum && st.sum < r.sum) why.push(`сумма ${st.sum} < ${r.sum}`);
  if (r.rpeMax) {
    if (!st.hasRpe) why.push('не указан RPE');
    else if (st.rpeMax > r.rpeMax) why.push(`RPE ${fmtNum(st.rpeMax)} > ${fmtNum(r.rpeMax)}`);
  }
  return { ok: why.length === 0, why, st };
}
function signals(id) { return store.db.state.issues[id]?.signals || []; }

// Шаги по весу: вверх / вниз
export function stepValue(key, dir, n = 1) {
  const L = P().loads[key];
  const v = loadValue(key);
  if (L.kind === 'num') {
    if (v === null) return null;
    const nv = Math.round((Number(v) + dir * n * (L.step || 1)) * 10) / 10;
    if (nv < 1 || (L.max && nv > L.max)) return null;
    return nv;
  }
  if (L.kind === 'ladder') {
    const i = ladderIdx(key);
    if (i < 0) return null;
    const j = i + dir * n;
    if (j < 0 || j >= L.ladder.length) return null;
    return L.ladder[j];
  }
  if (L.kind === 'gear') {
    if (!v || v.gear === 'пояс') return null; // пояс: вписывается руками
    const steps = P().vestSteps || [];
    if (dir > 0 && L.mods && n === 1 && v.gear !== 'без' && (v.mod || 0) < L.mods.length - 1) return { ...v, mod: (v.mod || 0) + 1 };
    const ladder = [0, ...steps];
    const i = v.gear === 'без' ? 0 : ladder.indexOf(v.kg);
    if (i < 0) return null;
    const j = i + dir * n;
    if (j < 0 || j >= ladder.length) return null;
    return ladder[j] === 0 ? { gear: 'без', kg: 0, mod: 0 } : { gear: 'жилет', kg: ladder[j], mod: 0 };
  }
  return null; // level: новое значение вводится руками
}

// Главная функция: что сейчас говорит правило по этому весу.
// status: up | down | wait | cap | none
export function evaluate(key) {
  const L = P().loads[key];
  if (!L || !L.rule) return { status: 'none' };
  const r = ruleFor(key);
  if (r.type === 'cap') return { status: 'cap', text: r.text };
  const today = todayStr();

  if (r.type === 'quiet') {
    const sig = signals(r.signal);
    const since = [lastChange(key), sig[sig.length - 1], settings().startDate].filter(Boolean).sort().pop();
    const passed = daysBetween(since, today);
    const next = stepValue(key, 1);
    if (next && passed >= r.days) return { status: 'up', to: next, title: `${r.days / 7} недели без сигнала шеи`, detail: `Спокойно с ${fmtDate(since)}.` };
    return { status: 'wait', detail: next ? `Спокойных дней: ${Math.max(0, passed)} из ${r.days}` : 'Последняя ступень' };
  }

  const all = entriesFor(key, { gateOnly: true });
  const cur = all.filter(x => entryAtCurrent(key, x.e));
  const v = loadValue(key);

  // вес ещё не выбран
  if (v === null || v === '') return { status: 'wait', detail: 'Вес ещё не записан — первая запись станет текущим весом.' };

  if (r.type === 'pullups') return evalPullups(key, cur);

  // сигнал шеи после последнего изменения → шаг назад (переноски)
  if (r.quietSignal) {
    const sig = signals(r.quietSignal);
    const lastSig = sig[sig.length - 1];
    if (lastSig && (!lastChange(key) || lastSig > lastChange(key)) && daysBetween(lastSig, today) < 14) {
      const down = stepValue(key, -1);
      if (down) return { status: 'down', to: down, title: 'Сигнал шеи', detail: `Сигнал ${fmtDate(lastSig)} → на ступень назад, вверх — через две спокойные недели.` };
    }
  }

  // первый подход ниже порога → вниз (дипы)
  if (r.down?.firstSetBelow && cur.length) {
    const e = cur[cur.length - 1].e;
    const first = e.sets.find(x => x.done);
    if (first && (num(first.r) ?? 99) < r.down.firstSetBelow) {
      const down = stepValue(key, -1);
      if (down) return { status: 'down', to: down, title: `Первый подход < ${r.down.firstSetBelow}`, detail: `${fmtDate(cur[cur.length - 1].s.date)}: ${first.r} повт.` };
    }
  }

  const checks = cur.map(x => ({ ...x, c: checkEntry(r, x.e) }));
  const lastN = checks.slice(-(r.n || 1));
  const recent = checks.slice(-3).map(x => ({ date: x.s.date, ok: x.c.ok, why: x.c.why, sum: entrySummary(key, x.e) }));

  let quietOk = true;
  if (r.quietSignal) {
    const sig = signals(r.quietSignal);
    const lastSig = sig[sig.length - 1];
    quietOk = !lastSig || daysBetween(lastSig, today) >= (r.quietDays || 14);
  }

  if (lastN.length === (r.n || 1) && lastN.every(x => x.c.ok) && quietOk) {
    const up = stepValue(key, 1);
    const upText = isManual(key) ? manualText(key, 1) : null;
    if (up !== null || upText) {
      return { status: 'up', to: up, toText: upText, title: 'Условие прибавки выполнено', detail: lastN.map(x => fmtDate(x.s.date)).join(', '), recent };
    }
    return { status: 'wait', detail: 'Условие выполнено, но это последняя ступень.', recent };
  }

  // застой: три тренировки подряд без прироста
  if (r.stall && checks.length >= 4) {
    const metric = x => [x.c.st.sum, -(x.c.st.rpeMax ?? 10)];
    const better = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
    let best = metric(checks[0]);
    const improved = [];
    for (let i = 1; i < checks.length; i++) {
      const m = metric(checks[i]);
      improved.push(better(m, best));
      if (better(m, best)) best = m;
    }
    if (improved.slice(-3).every(x => !x)) {
      const down = stepValue(key, -1);
      if (down !== null || isManual(key)) {
        return { status: 'down', to: down, toText: isManual(key) ? manualText(key, -1) : null, title: 'Застой: три тренировки без прироста', detail: 'Шаг назад, без продавливания.', recent };
      }
    }
  }

  if (!quietOk) return { status: 'wait', detail: 'Ждём две спокойные недели после сигнала шеи.', recent };
  const need = r.n || 1;
  const okInRow = (() => { let c = 0; for (let i = checks.length - 1; i >= 0 && checks[i].c.ok; i--) c++; return c; })();
  return { status: 'wait', detail: checks.length ? `Подряд выполнено: ${Math.min(okInRow, need)} из ${need}` : 'Ещё нет зачётных тренировок на этом весе.', recent };
}

function evalPullups(key, cur) {
  const today = todayStr();
  const checks = cur.map(x => {
    const st = entryStats(x.e);
    const ok = st.done >= 4 && st.min >= 5 && st.hasRpe && st.rpeMax <= 8;
    const why = [];
    const need = Math.min(4, st.planned);
    if (st.done < need) why.push(`сделано ${st.done} из ${need}`);
    if (st.min < 5) why.push('не все по 5');
    if (!st.hasRpe) why.push('не указан RPE'); else if (st.rpeMax > 8) why.push(`RPE ${fmtNum(st.rpeMax)} > 8`);
    const late = x.e.sets.slice(2, 4).some(s => s.done && (num(s.r) ?? 0) < 5) || x.e.sets.slice(2, 4).some(s => !s.done);
    return { ...x, ok, why, st, late };
  });
  const recent = checks.slice(-3).map(x => ({ date: x.s.date, ok: x.ok, why: x.why, sum: entrySummary(key, x.e) }));
  const last2 = checks.slice(-2);
  if (last2.length === 2 && last2.every(x => x.ok)) {
    const skip = last2.every(x => x.st.rpeMax <= 7);
    const up = stepValue(key, 1, skip ? 2 : 1) ?? stepValue(key, 1);
    if (up || isManual(key)) return { status: 'up', to: up, toText: isManual(key) ? manualText(key, 1) : null, title: skip ? 'Две тренировки при RPE ≤7 — через ступень' : 'Две тренировки подряд 4 × 5 при RPE ≤8', detail: last2.map(x => fmtDate(x.s.date)).join(', '), recent };
  }
  if (last2.length === 2 && last2.every(x => x.late)) {
    const down = stepValue(key, -2) ?? stepValue(key, -1);
    if (down || isManual(key)) return { status: 'down', to: down, toText: isManual(key) ? 'пояс: −2–3 кг' : null, title: 'Застой: в раундах 3–4 не выходит 5 повторов', detail: 'Две тренировки подряд → жилет на две ступени вниз.', recent };
  }
  if (checks.length) {
    const since = [lastChange(key), checks[0].s.date].filter(Boolean).sort().pop();
    if (daysBetween(since, today) >= 21 && !checks.some(x => x.ok && x.s.date >= addDays(today, -21))) {
      const down = stepValue(key, -2) ?? stepValue(key, -1);
      if (down || isManual(key)) return { status: 'down', to: down, toText: isManual(key) ? 'пояс: −2–3 кг' : null, title: 'Застой: гейт не закрывается три недели', detail: 'Жилет на две ступени вниз, дальше заново.', recent };
    }
  }
  const okInRow = (() => { let c = 0; for (let i = checks.length - 1; i >= 0 && checks[i].ok; i--) c++; return c; })();
  return { status: 'wait', detail: checks.length ? `Подряд выполнено: ${Math.min(okInRow, 2)} из 2` : 'Ещё нет зачётных тренировок на этом весе.', recent };
}

// все решения, которые ждут
export function pendingDecisions() {
  const out = [];
  for (const key of Object.keys(P().loads)) {
    const ev = evaluate(key);
    if (ev.status === 'up' || ev.status === 'down') out.push({ key, ev });
  }
  return out;
}

// ---------- откаты ----------
export function activeIssueSteps() {
  const out = [];
  for (const iss of P().issues || []) {
    const st = store.db.state.issues[iss.id];
    if (st?.step > 0) out.push({ iss, step: st.step, since: st.since });
  }
  return out;
}

// ---------- замеры ----------
export function measureStatus(m) {
  const recs = Object.values(store.db.measures).filter(x => x.type === m.id && !x.deleted).sort((a, b) => a.date.localeCompare(b.date));
  const last = recs[recs.length - 1];
  const today = todayStr();
  if (m.every === 'cycle') {
    const { startDate } = settings();
    const inCycle = last && last.date >= startDate;
    return { recs, last, due: !inCycle, text: inCycle ? `в этом цикле: ${fmtDate(last.date)}` : 'в этом цикле ещё нет' };
  }
  if (!last) return { recs, last, due: true, text: 'ещё не было' };
  const next = addDays(last.date, m.every);
  return { recs, last, due: next <= today, text: next <= today ? `пора (последний ${fmtDate(last.date)})` : `следующий ${fmtDate(next)}` };
}
