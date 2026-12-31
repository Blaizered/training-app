// Экраны приложения. Каждая функция возвращает HTML-строку.
import { store, hasRemote, syncStatus } from './store.js';
import { esc, md, fmtDate, todayStr, addDays, weekdayFull, fmtDur, fmtNum, num, daysBetween, normW } from './util.js';
import {
  P, settings, dayBlocks, sessionBlocks, queue, stepSlot, sameSlot, slotBefore, slotSession, slotHref, weekDays, weekType, isIntro, sessionWeek, entryDetail, loadOptions, itemSets, usage, dayShort, loadTitle, loadDisplay, loadValue, prefillWeight,
  evaluate, pendingDecisions, entriesFor, entrySummary, activeIssueSteps, measureStatus, sessionsSorted,
  GEARS, loadGear, formLoad, blockSize, planDiff, slotKeys, sessionMods,
  fmtLoadVal, gearOptions, gearStr, parseGear, isManual, goalText, entryStats,
} from './rules.js';

const KIND_RU = { sets: 'подходы', superset: 'суперсет', circuit: 'круг', emom: 'EMOM', interval: 'интервалы', check: 'отметить', note: '' };

// ---------- общие куски ----------
export function syncPill() {
  const s = syncStatus();
  return `<a href="#/settings" class="pill sync-${s.cls}" title="${esc(s.text)}"><span class="dot"></span><span class="pill-t">${esc(s.text)}</span></a>`;
}
function exName(id) { return P().exercises[id]?.name || id; }
function linkFor(exId) {
  return store.db.state.links?.[exId]?.url || P().exercises[exId]?.link || '';
}
function ytSearch(exId) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(exName(exId) + ' technique')}`;
}
export function decisionBanner(key, ev, compact = false) {
  if (!key || !ev || (ev.status !== 'up' && ev.status !== 'down')) return '';
  const L = P().loads[key];
  const from = loadDisplay(key);
  const to = ev.to !== null && ev.to !== undefined ? fmtLoadVal(key, ev.to) : ev.toText;
  const up = ev.status === 'up';
  const manual = isManual(key) && (ev.to === null || ev.to === undefined);
  const ph = L.kind === 'gear' ? 'кг на поясе' : `новое значение: ${L.range || 'опиши'}`;
  const levelInput = manual ? `<input class="inp sm" data-level-for="${key}" placeholder="${esc(ph)}">` : '';
  return `<div class="decision ${up ? 'up' : 'down'}">
    <div class="dec-main"><div class="dec-title">${up ? '▲' : '▼'} ${esc(ev.title || '')}</div>
    <div class="dec-change">${compact ? `<b>${esc(loadTitle(key))}</b>: ` : ''}${esc(from)} → <b>${esc(to || '')}</b></div>
    ${ev.detail ? `<div class="dec-detail">${esc(ev.detail)}</div>` : ''}</div>
    <div class="dec-act">${levelInput}<button class="btn sm ${up ? 'primary' : 'warn'}" data-act="accept" data-key="${key}">Принять</button></div>
  </div>`;
}
// Техника: исходное положение, выполнение, главное, ошибки, дыхание
export function techHtml(ex) {
  const t = ex?.tech;
  if (!t) return '';
  if (typeof t === 'string') return `<p>${md(t)}</p>`;
  const li = a => `<ul>${a.map(x => `<li>${md(x)}</li>`).join('')}</ul>`;
  return `<div class="tech">
    ${t.setup ? `<div class="t-sec"><div class="t-h">Исходное положение</div><p>${md(t.setup)}</p></div>` : ''}
    ${t.move ? `<div class="t-sec"><div class="t-h">Выполнение</div><p>${md(t.move)}</p></div>` : ''}
    ${t.cues?.length ? `<div class="t-sec t-cues"><div class="t-h">Главное</div>${li(t.cues)}</div>` : ''}
    ${t.mistakes?.length ? `<div class="t-sec t-err"><div class="t-h">Частые ошибки</div>${li(t.mistakes)}</div>` : ''}
    ${t.breath ? `<div class="t-sec"><div class="t-h">Дыхание</div><p>${md(t.breath)}</p></div>` : ''}
    ${t.note ? `<div class="t-sec t-note"><div class="t-h">В этой программе</div><p>${md(t.note)}</p></div>` : ''}
  </div>`;
}
function techShort(ex) {
  const t = ex?.tech;
  if (!t) return '';
  return typeof t === 'string' ? t : (t.cues?.[0] || t.move || '');
}

// ---------- СЕГОДНЯ ----------
const DAY_USUAL = { 1: 'понедельник', 2: 'вторник', 3: 'среда', 4: 'четверг', 5: 'пятница' };
const slotShort = q => `${dayShort(q.dayId)} · ${P().days[q.dayId]?.title || ''}`;
export function viewToday() {
  const p = P();
  const today = todayStr();
  const { weeks } = settings();
  const q = queue();
  const day = p.days[q.dayId];
  const s = slotSession(q);
  const state = s ? (s.completed ? 'done' : 'live') : 'new';
  const intro = isIntro(q.week);
  let cycle = `${p.cycle} · неделя ${q.week}${q.week <= weeks ? ` из ${weeks}` : ''} · дни W${weekType(q.week)}${intro ? ' · <span class="tag intro">вводная</span>' : ''}`;
  if (q.week > weeks) cycle += ' · <span class="tag warn">цикл закончен — разгрузка и новый цикл</span>';

  const blocks = dayBlocks(q.dayId).filter(b => b.kind !== 'note');
  const main = `<div class="card hero">
      <div class="hero-top"><div><div class="eyebrow">Следующая по очереди · обычно ${DAY_USUAL[day.dow] || ''}${day.video ? ' · видео Pat Damiano' : ''}</div>
      <h2>${esc(day.title)}</h2><div class="muted">${esc(day.dur)}</div></div>
      ${state === 'done' ? '<span class="tag ok">✓ сделано</span>' : ''}</div>
      <ol class="hero-blocks">${blocks.map(b => `<li><span>${esc(b.title)}</span>${b.items ? `<span class="muted"> · ${b.items.filter(i => i.sets !== 0).map(i => esc(exName(i.ex))).filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 4).join(', ')}${b.items.length > 4 ? '…' : ''}</span>` : ''}</li>`).join('')}</ol>
      <a class="btn primary big block" href="${slotHref(q)}">${state === 'new' ? 'Начать тренировку' : state === 'live' ? 'Продолжить тренировку' : 'Открыть запись'}</a>
      <div class="row gap wrap mt"><button class="btn ghost sm" data-act="qskip">Пропустить →</button>${stepSlot(q, -1) ? '<button class="btn ghost sm" data-act="qback">← Вернуть предыдущую</button>' : ''}</div>
    </div>`;

  // что сегодня уже сделано
  const doneToday = sessionsSorted().filter(x => x.date === today && x.completed);
  const doneHtml = doneToday.length ? `<div class="card soft">${doneToday.map(x => `<a class="link" href="#/workout/${x.id}">✓ Сегодня: ${esc(p.days[x.dayId]?.title || x.dayId)}</a>`).join('<br>')}</div>` : '';
  // дальше по очереди
  const nextList = [];
  for (let n = stepSlot(q, 1); nextList.length < 4 && n; n = stepSlot(n, 1)) if (!slotSession(n)?.completed) nextList.push(n);
  const nextHtml = `<section><h3>Дальше по очереди</h3><div class="card list">${nextList.map(n => `<a class="ex-row" href="${slotHref(n)}"><div class="ex-n">${esc(slotShort(n))}<div class="muted small">неделя ${n.week}${isIntro(n.week) ? ' · вводная' : ''} · ${esc(p.days[n.dayId].dur)}</div></div></a>`).join('')}</div></section>`;
  // растяжка
  let stretchHtml = '';
  if (p.days.STRETCH) {
    const last = sessionsSorted().filter(x => x.dayId === 'STRETCH' && x.completed).pop();
    stretchHtml = `<div class="card row between gap wrap"><div><b>Растяжка · 10 мин</b><div class="muted small">отдельно от тренировок · ${last ? `последний раз ${fmtDate(last.date)}` : 'ещё не было'}</div></div><a class="btn" href="#/workout/${today}_STRETCH">Открыть</a></div>`;
  }

  // решения по весам
  const dec = pendingDecisions();
  const decHtml = dec.length ? `<section><h3>Ждут решения <span class="count">${dec.length}</span></h3>${dec.map(d => decisionBanner(d.key, d.ev, true)).join('')}</section>` : '';
  // откаты
  const act = activeIssueSteps();
  const actHtml = act.length ? `<section><h3>Действуют откаты</h3>${act.map(a => `<a class="card row-link warnline" href="#/issues"><b>${esc(a.iss.title)}</b> — шаги 1–${a.step}: ${a.iss.steps.slice(0, a.step).map(esc).join(' ')}${a.since ? `<div class="muted small">шаг ${a.step} с ${fmtDate(a.since)}, наблюдение до ${fmtDate(addDays(a.since, 7))}</div>` : ''}</a>`).join('')}</section>` : '';
  // замеры
  const due = (p.measures || []).map(m => ({ m, st: measureStatus(m) })).filter(x => x.st.due && (x.m.every !== 'cycle' || q.week >= weeks));
  const dueHtml = due.length ? `<section><h3>Пора замерить</h3><div class="chips">${due.map(x => `<a class="chip" href="#/measures">${esc(x.m.title)}</a>`).join('')}</div></section>` : '';

  return `<div class="page">
    <div class="datebar"><div class="datebar-mid"><div class="date-big">Сегодня, ${fmtDate(today, { wd: true })}</div><div class="muted small">${cycle}</div></div></div>
    ${doneHtml}${main}${stretchHtml}
    ${intro ? `<details class="card soft"><summary><b>Вводная неделя</b> — веса в тренировке уже облегчены</summary>${listMd(p.ref.intro)}</details>` : ''}
    ${actHtml}${decHtml}${nextHtml}${dueHtml}
    <div class="quick"><a class="btn ghost" href="#/issues">⚠ Отметить сигнал (шея, плечо, локоть…)</a></div>
  </div>`;
}
function listMd(arr) { return `<ul class="md">${(arr || []).map(x => `<li>${md(x)}</li>`).join('')}</ul>`; }

// ---------- ТРЕНИРОВКА ----------
// последняя предыдущая запись этого веса (сначала — в такой же день)
function prevEntry(session, key) {
  const at = s => s.date + (s.startedAt || '9');
  const list = entriesFor(key).filter(x => x.s.id !== session.id && at(x.s) < at(session));
  const same = list.filter(x => x.s.dayId === session.dayId);
  return (same.length ? same : list).pop() || null;
}
const RPE_OPTS = ['6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5', '10'];
export function sessionProgress(session) {
  let planned = 0, done = 0;
  for (const b of sessionBlocks(session)) {
    if (!b.items || b.kind === 'check' || b.kind === 'note') continue;
    b.items.forEach((it, i) => {
      const n = itemSets(b, it);
      planned += n;
      done += (session.entries?.[`b${b.idx}i${i}`]?.sets || []).slice(0, n).filter(x => x.done).length;
    });
  }
  return { planned, done };
}
export function viewWorkout(session) {
  const p = P();
  const day = p.days[session.dayId];
  if (!day) return `<div class="page"><p>День не найден.</p></div>`;
  const blocks = sessionBlocks(session);
  const intro = session.intro;
  const slot = session.week && !day.free ? { week: session.week, dayId: session.dayId } : null;
  const elapsed = session.startedAt ? fmtDur((session.endedAt ? new Date(session.endedAt) : new Date()) - new Date(session.startedAt)) : null;
  const pr = sessionProgress(session);
  const canSave = session.completed && sessionsSorted().filter(x => x.dayId === session.dayId).pop()?.id === session.id && planDiff(session).length;

  const body = blocks.map(b => renderBlock(session, b, intro)).join('');
  return `<div class="page workout">
    <div class="wk-head card">
      <div class="wk-title"><div class="eyebrow">${slot ? `неделя ${slot.week} · ${dayShort(session.dayId)}` : dayShort(session.dayId)}${intro ? ' · <span class="tag intro">вводная</span>' : ''}</div><h2>${esc(day.title)}</h2>
      <div class="muted small">${esc(day.dur)}${elapsed ? ` · <span id="elapsed">${elapsed}</span>` : ''}</div></div>
      <label class="wk-date"><span class="lbl">Дата выполнения</span><input type="date" class="inp" data-sdate value="${esc(session.date)}" max="${todayStr()}"></label>
      ${pr.planned ? `<div class="wk-prog"><progress id="wkprog" max="${pr.planned}" value="${pr.done}"></progress><span id="wkprog-t" class="small muted">${pr.done} из ${pr.planned} подходов</span></div>` : ''}
      ${day.free ? '' : `<div class="wk-flags">
        <label class="toggle"><input type="checkbox" data-sflag="sleepShort" ${session.sleepShort ? 'checked' : ''}><span>Спал меньше 6 ч</span></label>
        <label class="toggle"><input type="checkbox" data-sflag="intro" ${session.intro ? 'checked' : ''}><span>Вводная неделя</span></label>
      </div>`}
      ${session.sleepShort ? '<div class="note warnline">Сегодня все тяжёлые подходы на RPE 7. Тренировка не идёт в счёт правил прибавки.</div>' : ''}
      ${intro ? '<div class="note">Вводная: MAX = RPE 7, всё остальное не тяжелее RPE 7. В счёт прибавки не идёт.</div>' : ''}
      ${!session.startedAt ? `<button class="btn primary big block" data-act="start">Начать</button>` : ''}
      ${slot && !session.completed && !sameSlot(slot, queue()) ? `<div class="note">Это не следующая тренировка по очереди. <button class="btn ghost sm" data-act="qset">Продолжать очередь отсюда</button></div>` : ''}
    </div>
    ${body}
    <div class="card">
      <label class="lbl">Заметка к тренировке</label>
      <textarea class="inp" rows="2" data-snote placeholder="самочувствие, что заметил">${esc(session.note || '')}</textarea>
      <div class="row gap wrap mt">
        ${session.completed ? `<span class="tag ok">✓ завершена${session.endedAt ? ' ' + new Date(session.endedAt).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : ''}</span><button class="btn ghost" data-act="reopen">Открыть снова</button>${canSave ? `<button class="btn" data-act="askchanges">Сохранить изменения на будущее</button>` : ''}` : `<button class="btn primary big grow" data-act="finish">Завершить ${day.free ? 'растяжку' : 'тренировку'}</button>`}
        <button class="btn ghost danger" data-act="delsession">Удалить запись</button>
      </div>
    </div>
  </div>`;
}

function renderBlock(session, b, intro) {
  const size = b.items && b.kind !== 'check' ? blockSize(b) : null;
  const head = `<div class="blk-head"><div><h3>${esc(b.title)}</h3>${b.sub ? `<div class="muted small">${esc(b.sub)}</div>` : ''}</div>
    <div class="blk-tools">${b.rest ? `<span class="tag">отдых ${b.rest} с</span>` : ''}${(b.kind === 'emom' || b.kind === 'interval' || b.items?.some(x => x.segs)) && (!size || size.rounds) ? `<button class="btn sm primary" data-act="blocktimer" data-b="${b.idx}">▶ ${b.kind === 'emom' ? `EMOM ${size.minutes} мин` : b.kind === 'interval' ? 'Интервалы' : 'Вести по таймеру'}</button>` : ''}</div></div>`;
  const note = b.note ? `<div class="note">${md(b.note)}</div>` : '';

  if (b.kind === 'note') return `<section class="card blk">${head}${note}</section>`;

  if (b.kind === 'check') {
    let neck = '';
    if (b.load) {
      const ev = intro ? null : evaluate(b.load);
      neck = `<div class="chip-line"><span class="chip strong">${esc(loadDisplay(b.load, intro))}</span></div>${decisionBanner(b.load, ev)}`;
    }
    const items = b.items.map((it, i) => {
      const k = `b${b.idx}i${i}`;
      const on = session.checks?.[k];
      const ex = P().exercises[it.ex];
      return `${it.group ? `<div class="grp">${esc(it.group)}</div>` : ''}<div class="check ${on ? 'on' : ''}">
        <label class="ck-hit"><input type="checkbox" id="ck-${k}" data-check="${k}" ${on ? 'checked' : ''}><span class="box"></span></label>
        <div class="ck-main"><label class="ck-line" for="ck-${k}"><span class="ck-name">${esc(ex.name)}</span> <span class="muted">${esc(it.dose)}</span></label>
          <button class="ck-info" data-act="cktech" title="Техника" aria-label="Техника">i</button>
          <span class="ck-tech small muted">${esc(techShort(ex))}</span>
          <div class="ck-full" hidden>${techHtml(ex)}</div></div></div>`;
    }).join('');
    const doneN = b.items.filter((_, i) => session.checks?.[`b${b.idx}i${i}`]).length;
    const all = doneN === b.items.length;
    return `<section class="card blk ${all ? 'blk-done collapsed' : ''}">${head}
      ${all ? `<div class="done-line"><span class="tag ok">✓ сделано</span><button class="btn ghost sm" data-act="expand">показать</button></div>` : ''}
      <div class="blk-body">${neck}${note}<div class="checks">${items}</div>
      <button class="btn ghost sm" data-act="checkall" data-b="${b.idx}">${all ? 'Снять отметки' : 'Отметить всё'}</button></div></section>`;
  }

  // какой подход следующий: по раундам, внутри раунда — по порядку упражнений
  let next = null;
  const maxSets = size.rounds;
  outer: for (let s = 0; s < maxSets; s++) {
    for (let i = 0; i < b.items.length; i++) {
      if (s >= itemSets(b, b.items[i])) continue;
      if (!session.entries?.[`b${b.idx}i${i}`]?.sets?.[s]?.done) { next = `${i}:${s}`; break outer; }
    }
  }
  const items = b.items.map((it, i) => renderItem(session, b, it, i, intro, next)).join('');
  return `<section class="card blk" data-blk="${b.idx}">${head}${note}${items}</section>`;
}

const isChanged = (session, k) => planDiff(session).some(d => d.k === k);
function weightControl(it, L, set, s, e, intro, prevE, today) {
  if (!L || L.kind === 'bw') return '<span class="s-w s-bw muted">свой вес</span>';
  const typed = set.w ?? '';
  const cur = it.w || prefillWeight(it.load, intro);
  if (L.kind === 'gear' || L.kind === 'ladder') {
    let opts = L.kind === 'gear' ? gearOptions() : loadOptions(it.load);
    const prevW = prevE?.e.sets?.[s]?.w || prevE?.e.sets?.find(x => x.w)?.w || '';
    let sel = typed || today?.w || cur || prevW || (L.kind === 'ladder' ? '' : 'без веса');
    if (L.kind === 'ladder') sel = opts.find(o => normW(o) === normW(sel)) || sel;
    if (L.kind === 'gear') {
      const g = parseGear(sel);
      if (g.gear === 'пояс') opts.push(gearStr(g));
      opts.push('пояс…');
    }
    if (sel && !opts.includes(sel)) opts.unshift(sel);
    const ph = !sel ? `<option value="" selected>${esc(L.range ? 'выбери' : '—')}</option>` : '';
    return `<select class="inp s-w ${typed ? '' : 'auto'}" data-f="w">${ph}${opts.map(o => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  }
  // число или текст: серым — вес предыдущего подхода, текущий вес или прошлый раз
  const real = today?.w || cur || prevE?.e.sets?.[s]?.w || prevE?.e.sets?.find(x => x.w)?.w || '';
  const ph = real || (L.kind === 'num' ? 'кг' : (L.range || ''));
  return `<input class="inp s-w" data-f="w" value="${esc(typed)}" placeholder="${esc(ph)}" ${real ? '' : 'data-hint="1"'} autocomplete="off" ${L.kind === 'num' ? 'inputmode="decimal"' : ''}>`;
}

function renderItem(session, b, it, i, intro, next) {
  const k = `b${b.idx}i${i}`;
  const ex = P().exercises[it.ex];
  const L = it.load ? P().loads[it.load] : null;
  const e = session.entries?.[k];
  const sets = itemSets(b, it);
  const ev = L && !intro && !it.noGate ? evaluate(it.load) : null;
  const link = linkFor(it.ex);
  const changed = !session.completed && isChanged(session, k);
  if (!sets) return `<div class="item it-off"><span class="muted"><s>${esc(ex.name)}</s> — убрано</span> ${session.completed ? '' : `<button class="btn ghost sm" data-act="undoitem" data-k="${k}">Вернуть</button>`}</div>`;
  const loadChip = L && L.kind !== 'bw' ? `<span class="chip strong">${esc(it.w || loadDisplay(it.load, intro))}</span>` : '';
  const prevE = it.load ? prevEntry(session, it.load) : null;
  let rows = '';
  for (let s = 0; s < sets; s++) {
    const set = e?.sets?.[s] || {};
    const ps = prevE?.e.sets?.[s];
    const td = (e?.sets || []).slice(0, s).filter(x => x.done).pop(); // последний сделанный сегодня подход — образец
    const fixed = it.r && it.r[0] === it.r[1]; // доза задана точно — показываем её, а не прошлый раз
    const repPh = td?.r ? String(td.r) : it.time ? String(it.time) : fixed ? String(it.r[0]) : (ps?.done && ps.r) ? String(ps.r) : it.max ? 'MAX' : it.r ? String(it.r[0]) : '';
    const typedRpe = num(set.rpe) !== null ? String(num(set.rpe)) : '';
    const autoRpe = !typedRpe && !set.done && num(td?.rpe) !== null ? String(num(td.rpe)) : '';
    const rpeVal = typedRpe || autoRpe;
    const rpePh = ps?.done && num(ps.rpe) !== null ? `было ${fmtNum(num(ps.rpe))}` : 'RPE';
    const isNext = next === `${i}:${s}`;
    rows += `<div class="set ${set.done ? 'done' : ''} ${isNext ? 'next' : ''}" data-k="${k}" data-s="${s}">
      <span class="s-n">${s + 1}</span>
      ${weightControl(it, L, set, s, e, intro, prevE, td)}
      <input class="inp s-r" data-f="r" inputmode="decimal" value="${esc(set.r ?? '')}" placeholder="${esc(repPh)}" autocomplete="off">
      <select class="inp s-rpe ${rpeVal ? (autoRpe ? 'auto' : '') : 'empty'}" data-f="rpe"><option value="">${esc(rpePh)}</option>${RPE_OPTS.map(o => `<option value="${o}" ${o === rpeVal ? 'selected' : ''}>${fmtNum(o)}</option>`).join('')}</select>
      <button class="s-ok" data-done aria-label="Подход сделан">✓</button>
      <button class="s-del" data-act="delset" title="Удалить подход" aria-label="Удалить подход ${s + 1}">×</button>
    </div>`;
  }
  const prevLine = prevE ? `<div class="prev-line">Прошлый раз · ${fmtDate(prevE.s.date)}${prevE.s.dayId !== session.dayId ? ` (${dayShort(prevE.s.dayId)})` : ''}: <b>${esc(entryDetail(it.load, prevE.e))}</b></div>` : '';
  let goal = '';
  if (L?.rule && !it.noGate) {
    if (intro) goal = '<div class="goal muted">Вводная неделя — в счёт прибавки не идёт.</div>';
    else {
      const gt = goalText(it.load, it, sets);
      const st = ev && ev.status === 'wait' && ev.detail ? ` <span class="muted">· ${esc(ev.detail)}</span>` : '';
      if (gt) goal = `<div class="goal">${esc(gt)}${st}</div>`;
    }
  } else if (it.swappedFrom) goal = `<div class="goal muted">${it.mod?.plan ? 'Сохранённая замена' : 'Замена на эту тренировку'} вместо ${esc(exName(it.swappedFrom))}.${L?.rule ? ' В счёт прибавки не идёт.' : ''}</div>`;
  else if (it.noGate) goal = `<div class="goal muted">${L?.rule?.days?.includes('TUE') ? 'Прибавка по этому упражнению — только по вторнику.' : 'Эти подходы в счёт прибавки не идут.'}</div>`;
  return `<div class="item" id="it-${k}">
    <div class="it-head">
      ${it.label ? `<span class="lbl-tag">${esc(it.label)}</span>` : ''}
      <div class="it-name"><a href="#/exercise/${it.ex}${it.load ? `/${it.load}` : ''}">${esc(ex.name)}</a>${it.side ? ` <span class="muted">· ${esc(it.side)}</span>` : ''}
        <div class="it-meta">${loadChip}<span class="chip">${esc(it.reps || '')}</span>${it.perSide ? '<span class="muted small">повторы — на сторону</span>' : ''}</div></div>
      <div class="it-links">${link ? `<a class="btn sm ghost" href="${esc(link)}" target="_blank" rel="noopener">↗ пример</a>` : `<a class="btn sm ghost" href="${ytSearch(it.ex)}" target="_blank" rel="noopener">↗ видео</a>`}<button class="btn sm ghost" data-act="tech" data-k="${k}">техника</button><button class="btn sm ghost" data-act="swap" data-k="${k}">заменить</button></div>
    </div>
    <div class="it-tech" hidden>${techHtml(ex) || '<p class="muted">Описания пока нет. Попроси Claude добавить технику — появится здесь.</p>'}${L?.rule?.text ? `<div class="rule"><b>Правило прибавки:</b> ${md(L.rule.text)}</div>` : ''}</div>
    ${prevLine}${goal}
    ${decisionBanner(it.load, ev)}
    <div class="sets"><div class="set set-h"><span class="s-n">#</span><span class="s-w">${L && L.kind !== 'bw' ? 'вес' : ''}</span><span class="s-r">${it.time ? 'сек' : 'повт'}</span><span class="s-rpe">RPE</span><span></span><span></span></div>${rows}</div>
    ${session.completed ? '' : `<div class="it-foot"><button class="btn ghost sm" data-act="addset" data-k="${k}">+ подход</button><button class="btn ghost sm" data-act="delitem" data-k="${k}">Убрать упражнение</button>${changed ? `<button class="btn ghost sm" data-act="undoitem" data-k="${k}">↺ Как в программе</button>` : ''}</div>`}
  </div>`;
}

// ---------- замена и правка упражнения ----------
const itemAt = (session, k) => { const [, bi, ii] = /^b(\d+)i(\d+)$/.exec(k); const b = sessionBlocks(session)[+bi]; return { b, it: b.items[+ii] }; };
const grpOf = id => P().exercises[id]?.grp || '';
// шаг 1: база с историей + упражнения, которых ещё не было, + своё название
export function swapHtml(session, k) {
  const p = P(), u = usage(), { it } = itemAt(session, k);
  const mine = grpOf(it.ex).split(', ').filter(Boolean);
  const row = (o) => ({ ...o, near: mine.some(g => grpOf(o.ex).split(', ').includes(g)), q: [o.title, grpOf(o.ex), ...(p.exercises[o.ex]?.alias || []), GEARS[o.gear]?.name || ''].join(' ').toLowerCase() });
  const loads = Object.keys(p.loads).filter(key => key !== it.load && p.loads[key].ex && !p.exercises[p.loads[key].ex]?.old && (u[key] || p.loads[key].spare || entriesFor(key).length))
    .map(key => row({ key, ex: p.loads[key].ex, gear: loadGear(key), title: loadTitle(key), last: entriesFor(key).pop() }));
  const have = new Set(Object.values(p.loads).map(l => l.ex));
  const lib = Object.keys(p.exercises).filter(id => p.exercises[id].lib && !have.has(id)).map(id => row({ ex: id, gear: p.exercises[id].gear, title: p.exercises[id].name }));
  const rows = [...loads, ...lib].sort((a, b) => (b.near - a.near) || (!!b.last - !!a.last) || a.title.localeCompare(b.title));
  const html = r => `<button class="ex-row pick" data-act="swappick" data-k="${k}" ${r.key ? `data-key="${r.key}"` : `data-ex="${r.ex}"`} data-q="${esc(r.q)}"><div class="ex-n">${esc(r.title)}<div class="muted small">${esc([GEARS[r.gear]?.name, grpOf(r.ex)].filter(Boolean).join(' · '))}${r.last ? `<br>${fmtDate(r.last.s.date)}: ${esc(entryDetail(r.key, r.last.e))}` : ''}</div></div><div class="ex-w">›</div></button>`;
  const near = rows.filter(r => r.near), rest = rows.filter(r => !r.near);
  return `<h2>Заменить ${esc(exName(it.ex))}</h2>
    <button class="btn ghost block" data-act="swapedit" data-k="${k}">Оставить, поменять вес или повторы</button>
    <input class="inp search mt" id="swapsearch" placeholder="название или мышца: бицепс, спина…" autocomplete="off">
    <div class="card list swaplist" id="swaplist">${near.length ? `<div class="grp pad-x">Те же мышцы</div>${near.map(html).join('')}<div class="grp pad-x">Остальные</div>` : ''}${rest.map(html).join('')}
      <button class="ex-row pick" id="swapown" data-act="swapown" data-k="${k}" hidden><div class="ex-n">＋ Добавить «<span></span>»<div class="muted small">своё упражнение, сохранится в базе</div></div><div class="ex-w">›</div></button></div>
    <button class="btn ghost block" data-act="closemodal">Отмена</button>`;
}
// шаг 2: снаряд, вес, повторы, подходы. f — черновик формы
export function swapFormHtml(session, f) {
  const p = P(), { it } = itemAt(session, f.k);
  const orig = it.base?.ex || it.ex;
  const name = f.name || (f.key ? loadTitle(f.key) : exName(f.ex));
  const same = !f.name && f.ex === it.ex;
  const L = formLoad(f);
  const last = f.key ? entriesFor(f.key).pop() : null;
  let w;
  if (L.kind === 'num') w = `<div class="row gap"><input class="inp sm" name="w" inputmode="decimal" value="${esc(String(f.w || '').replace(/\s*кг$/, ''))}" placeholder="кг"><span class="muted">кг${f.gear === 'db' ? ' на руку' : ''}</span></div>`;
  else if (L.kind === 'ladder' || L.kind === 'gear' || L.kind === 'bw') {
    const opts = L.kind === 'ladder' ? [...(L.options || []), ...L.ladder.filter(x => !(L.options || []).includes(x))] : [...gearOptions()];
    if (f.w && !opts.includes(f.w)) opts.unshift(f.w);
    if (L.kind !== 'ladder') opts.push('пояс…');
    w = `<select class="inp" name="w">${L.kind === 'ladder' && !f.w ? '<option value="">выбери</option>' : ''}${opts.map(o => `<option ${o === f.w ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else w = `<input class="inp" name="w" value="${esc(f.w || '')}" placeholder="${esc(L.range || (f.gear === 'band' ? 'какая лента' : 'вес, высота ног — если нужно'))}">`;
  const units = { reps: 'повторы', sec: 'секунды', max: 'MAX' };
  return `<form id="swapform"><h2>${esc(name)}</h2>
    <p class="muted small">${same ? 'Меняется только доза и снаряд.' : `Вместо ${esc(exName(orig))}.`}${last ? ` Прошлый раз · ${fmtDate(last.s.date)}: <b>${esc(entryDetail(f.key, last.e))}</b>` : ''}</p>
    <div class="lbl mt">Снаряд</div>
    <div class="chips">${Object.entries(GEARS).map(([g, x]) => `<button type="button" class="chip pickchip ${g === f.gear ? 'strong' : ''}" data-act="swapgear" data-gear="${g}">${x.name}</button>`).join('')}</div>
    <div class="lbl mt">Вес</div>${w}
    <div class="lbl mt">Сколько в подходе</div>
    <div class="row gap wrap"><div class="chips">${Object.entries(units).map(([u, t]) => `<button type="button" class="chip pickchip ${u === f.unit ? 'strong' : ''}" data-act="swapunit" data-unit="${u}">${t}</button>`).join('')}</div>
      ${f.unit === 'max' ? '<span class="muted small">до RPE 8–8,5</span>' : `<input class="inp sm" name="reps" value="${esc(f.reps)}" placeholder="${f.unit === 'sec' ? '30' : '8–12'}" inputmode="${f.unit === 'sec' ? 'numeric' : 'text'}" autocomplete="off">`}</div>
    <label class="toggle"><input type="checkbox" name="side" ${f.side ? 'checked' : ''}><span>на каждую сторону</span></label>
    <div class="lbl mt">Подходов</div>
    <div class="row gap"><button type="button" class="btn sm" data-act="swapsets" data-d="-1" aria-label="Меньше">−</button><b class="setsn">${f.sets}</b><button type="button" class="btn sm" data-act="swapsets" data-d="1" aria-label="Больше">+</button></div>
    ${!f.name && p.exercises[f.ex]?.tech ? `<details class="mt"><summary>Техника</summary>${techHtml(p.exercises[f.ex])}<a class="link small" href="${ytSearch(f.ex)}" target="_blank" rel="noopener">↗ видео на YouTube</a></details>` : f.name ? '<p class="muted small mt">Для своего упражнения готовой техники нет — в карточке будет поиск видео. Описание добавит Claude, если попросить.</p>' : ''}
    <div class="row gap mt"><button class="btn primary grow">${same ? 'Применить' : 'Заменить'}</button><button type="button" class="btn ghost" data-act="${same ? 'closemodal' : 'swap'}" data-k="${f.k}">${same ? 'Отмена' : '← К списку'}</button></div>
    <p class="muted small">Сохранить ли это на будущее — спрошу в конце тренировки.</p></form>`;
}
// ---------- изменения против программы: вопрос в конце тренировки ----------
const dose = x => `${x.n} × ${x.reps || (x.time ? x.time + ' с' : '')}`;
const setsWord = n => (n % 10 === 1 && n % 100 !== 11 ? 'подход' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? 'подхода' : 'подходов');
export function diffText(d) {
  const nm = x => (x.load && P().loads[x.load]?.own ? loadTitle(x.load) : exName(x.ex));
  const a = esc(nm(d.was)), b = esc(nm(d.now));
  if (!d.now.n) return `<b>${a}</b> — убрать`;
  if (!d.was.n) return `<b>${b}</b> — вернуть, ${esc(dose(d.now))}`;
  if (d.was.ex !== d.now.ex || d.was.load !== d.now.load) return `<b>${a} → ${b}</b><br><span class="muted small">${esc(dose(d.now))}</span>`;
  const parts = [];
  if (d.was.n !== d.now.n) parts.push(`${d.was.n} → ${d.now.n} ${setsWord(d.now.n)}`);
  if (d.was.reps !== d.now.reps || !!d.was.perSide !== !!d.now.perSide) parts.push(`${esc(d.was.reps || '')} → ${esc(d.now.reps || '')}${d.now.perSide && !d.was.perSide ? ' на сторону' : ''}`);
  return `<b>${b}</b>: ${parts.join(', ')}`;
}
export function changesHtml(session, diffs, after = false) {
  const names = ds => ds.map(dayShort).join(' и ');
  return `<h2>Сохранить изменения на будущее?</h2>
    <p class="muted small">Отмеченное станет программой для следующих тренировок. Вернуть исходное можно в разделе «Программа».</p>
    <div class="difflist">${diffs.map((d, i) => `<div class="diff"><label class="toggle"><input type="checkbox" data-diff="${i}" checked><span>${diffText(d)}</span></label>
      ${d.days.length > 1 ? `<select class="inp" data-diffdays="${i}"><option value="all">везде, где этот блок: ${esc(d.days.map(dayShort).join(', '))}</option><option value="one">только ${esc(dayShort(session.dayId))}</option></select>` : `<div class="muted small diffday">${esc(names(d.days))}</div>`}</div>`).join('')}</div>
    <button class="btn primary big block" data-act="${after ? 'savechanges' : 'finishsave'}">${after ? 'Сохранить отмеченное' : 'Сохранить отмеченное и завершить'}</button>
    <button class="btn block" data-act="${after ? 'closemodal' : 'finishonce'}">${after ? 'Не сохранять' : 'Нет, это только на сегодня'}</button>
    ${after ? '' : '<button class="btn ghost block" data-act="closemodal">← Назад к тренировке</button>'}`;
}

// ---------- ПРОГРАММА ----------
export function viewProgram(tab = '1') {
  const p = P();
  const ids = tab === '2' ? ['W2D1', 'TUE', 'WED', 'W2D3', 'W2D4'] : ['W1D1', 'TUE', 'WED', 'W1D3', 'W1D4'];
  const dow = { W1D1: 'Пн', W2D1: 'Пн', TUE: 'Вт', WED: 'Ср', W1D3: 'Чт', W2D3: 'Чт', W1D4: 'Пт', W2D4: 'Пт' };
  const days = ids.filter(id => p.days[id]).map(id => {
    const d = p.days[id], slots = slotKeys(id);
    const blocks = dayBlocks(id).map(b => {
      if (b.kind === 'note') return `<div class="pb"><div class="pb-t">${esc(b.title)}</div><div class="muted small">${md(b.note)}</div></div>`;
      const rows = (b.items || []).map((it, i) => {
        const back = it.mod ? `<div class="small muted">изменено${it.swappedFrom ? `, было: ${esc(exName(it.swappedFrom))}` : ''} · <button class="linkbtn" data-act="planback" data-slot="${esc(slots[`b${b.idx}i${i}`])}">вернуть</button></div>` : '';
        const L = it.load ? P().loads[it.load] : null;
        const sets = b.kind === 'check' ? '' : itemSets(b, it);
        return `<tr><td>${it.label ? `<span class="lbl-tag">${esc(it.label)}</span> ` : ''}<a href="#/exercise/${it.ex}${it.load ? '/' + it.load : ''}">${esc(exName(it.ex))}</a>${it.side ? ` · ${esc(it.side)}` : ''}${back}</td>
          <td class="muted">${b.kind === 'check' ? esc(it.dose) : sets === 0 ? 'убрано' : `${sets} × ${esc(it.reps || '')}`}</td><td>${L && L.kind !== 'bw' ? esc(loadDisplay(it.load)) : ''}</td></tr>`;
      }).join('');
      return `<div class="pb"><div class="pb-t">${esc(b.title)}${b.sub ? ` <span class="muted small">· ${esc(b.sub)}</span>` : ''}${b.rest ? ` <span class="tag">отдых ${b.rest} с</span>` : ''}</div>
        ${b.load ? `<div class="small">${esc(loadDisplay(b.load))}</div>` : ''}
        <table class="tbl">${rows}</table>${b.note && b.kind !== 'check' ? `<div class="muted small">${md(b.note)}</div>` : ''}</div>`;
    }).join('');
    return `<section class="card"><div class="eyebrow">${dow[id]}${d.video ? ' · видео' : ' · свой день'}</div><h3>${esc(d.title)} <span class="muted small">${esc(d.dur)}</span></h3>${blocks}</section>`;
  }).join('') + (p.days.STRETCH ? `<section class="card"><div class="eyebrow">когда удобно</div><h3>Растяжка <span class="muted small">${esc(p.days.STRETCH.dur)}</span></h3><table class="tbl">${dayBlocks('STRETCH').flatMap(b => b.items || []).map(it => `<tr><td><a href="#/exercise/${it.ex}">${esc(exName(it.ex))}</a></td><td class="muted">${esc(it.dose)}</td></tr>`).join('')}</table></section>` : '');
  return `<div class="page">
    <h1>Программа ${esc(p.cycle)} <span class="muted small">${esc(p.version || '')}</span></h1>
    <div class="tabs"><a class="tab ${tab !== '2' ? 'on' : ''}" href="#/program/1">W1 · нечётные недели</a><a class="tab ${tab === '2' ? 'on' : ''}" href="#/program/2">W2 · чётные недели</a></div>
    ${days}
    <section class="card"><h3>Как читать</h3>${listMd(p.ref.howto)}</section>
  </div>`;
}

// ---------- УПРАЖНЕНИЯ ----------
export function viewExercises() {
  const p = P();
  const u = usage();
  const order = ['W1D1', 'TUE', 'WED', 'W1D3', 'W1D4', 'W2D1', 'W2D3', 'W2D4'];
  const keys = Object.keys(p.loads).filter(k => u[k]).sort((a, b) => {
    const ia = Math.min(...u[a].map(d => order.indexOf(d))), ib = Math.min(...u[b].map(d => order.indexOf(d)));
    return ia - ib;
  });
  const rows = keys.map(k => {
    const L = p.loads[k];
    const ev = evaluate(k);
    const badge = ev.status === 'up' ? '<span class="tag ok">▲ прибавка</span>' : ev.status === 'down' ? '<span class="tag warn">▼ назад</span>' : ev.status === 'cap' ? '<span class="tag">потолок</span>' : '';
    return `<a class="ex-row" href="#/exercise/${L.ex || ''}/${k}"><div class="ex-n">${esc(loadTitle(k))}<div class="muted small">${u[k].map(dayShort).join(' · ')}</div></div>
      <div class="ex-w">${L.kind === 'bw' ? '<span class="muted">BW</span>' : esc(loadDisplay(k))}</div><div class="ex-b">${badge}</div></a>`;
  }).join('');
  const spare = Object.keys(p.loads).filter(k => !u[k] && p.loads[k].ex && !p.exercises[p.loads[k].ex]?.old).map(k => `<a class="ex-row" href="#/exercise/${p.loads[k].ex}/${k}"><div class="ex-n">${esc(loadTitle(k))}</div><div class="ex-w">${esc(loadDisplay(k))}</div><div></div></a>`).join('');
  const lib = Object.entries(p.exercises).filter(([id, e]) => e.lib && !Object.values(p.loads).some(l => l.ex === id)).sort((a, b) => a[1].grp.localeCompare(b[1].grp))
    .map(([id, e]) => `<a class="ex-row" href="#/exercise/${id}"><div class="ex-n">${esc(e.name)}<div class="muted small">${esc(e.grp)}</div></div><div class="ex-w muted small">${esc(e.equip)}</div><div></div></a>`).join('');
  const other = Object.entries(p.exercises).filter(([id, e]) => !e.old && !e.lib && !Object.values(p.loads).some(l => l.ex === id))
    .map(([id, e]) => `<a class="ex-row" href="#/exercise/${id}"><div class="ex-n">${esc(e.name)}</div><div class="ex-w muted small">${esc(e.equip)}</div><div></div></a>`).join('');
  return `<div class="page"><h1>Упражнения и веса</h1>
    <input class="inp search" id="exsearch" placeholder="поиск по названию">
    <div class="card list" id="exlist">${rows}</div>
    ${spare ? `<h3>Сейчас не в программе</h3><div class="card list">${spare}</div>` : ''}
    <h3>Подготовка плеч и растяжка</h3><div class="card list">${other}</div>
    ${lib ? `<h3>База для замен — ещё не делал</h3><div class="card list">${lib}</div>` : ''}</div>`;
}
// график: сумма повторов за тренировку, подписи — вес, где он менялся
function progressChart(key, entries) {
  const pts = entries.map(x => ({ date: x.s.date, st: entryStats(x.e), w: entryStats(x.e).weights.join(' / '), intro: x.s.intro }));
  if (pts.length < 2) return '';
  const W = 640, H = 170, pl = 34, pr = 14, pt = 22, pb = 26;
  const ys = pts.map(p => p.st.sum);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const span = hi - lo || 1;
  const X = i => pl + (i * (W - pl - pr)) / (pts.length - 1);
  const Y = y => pt + (H - pt - pb) * (1 - (y - lo) / span);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.st.sum).toFixed(1)}`).join(' ');
  const L = P().loads[key];
  const showW = L && L.kind !== 'bw';
  const dots = pts.map((p, i) => {
    const change = showW && (i === 0 || p.w !== pts[i - 1].w);
    return `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.st.sum).toFixed(1)}" r="4" class="${p.intro ? 'c-intro' : 'c-dot'}"><title>${esc(fmtDate(p.date))}: ${esc(p.w)} · сумма ${p.st.sum}${p.st.rpeMax !== null ? ' · RPE ' + fmtNum(p.st.rpeMax) : ''}</title></circle>`
      + (change ? `<text x="${X(i).toFixed(1)}" y="${(Y(p.st.sum) - 9).toFixed(1)}" class="c-w" text-anchor="middle">${esc(p.w)}</text>` : '');
  }).join('');
  const xl = [0, pts.length - 1].map(i => `<text x="${X(i).toFixed(1)}" y="${H - 6}" class="c-ax" text-anchor="${i ? 'end' : 'start'}">${esc(fmtDate(pts[i].date))}</text>`).join('');
  return `<div class="chart"><div class="lbl">Сумма повторов за тренировку${showW ? ' · подпись — вес, когда он менялся' : ''}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График прогресса">
      <text x="2" y="${Y(hi) + 4}" class="c-ax">${hi}</text><text x="2" y="${Y(lo) + 4}" class="c-ax">${lo}</text>
      <line x1="${pl}" y1="${Y(hi)}" x2="${W - pr}" y2="${Y(hi)}" class="c-grid"/><line x1="${pl}" y1="${Y(lo)}" x2="${W - pr}" y2="${Y(lo)}" class="c-grid"/>
      <path d="${line}" class="c-line"/>${dots}${xl}</svg></div>`;
}

export function viewExercise(exId, key, back = { href: '#/exercises', label: 'все упражнения' }) {
  const p = P();
  if (!key) key = Object.keys(p.loads).find(k => p.loads[k].ex === exId);
  const ex = p.exercises[exId] || p.exercises[p.loads[key]?.ex];
  if (!ex) return `<div class="page"><p>Упражнение не найдено.</p></div>`;
  exId = exId || p.loads[key].ex;
  const L = key ? p.loads[key] : null;
  const link = linkFor(exId);
  const twins = Object.keys(p.loads).filter(k => p.loads[k].ex === exId && k !== key);
  let loadHtml = '';
  if (L) {
    const ev = evaluate(key);
    const hist = (store.db.state.loads[key]?.history || []).slice().reverse();
    const all = entriesFor(key);
    const entries = all.slice().reverse();
    const v = loadValue(key);
    let control = '';
    if (L.kind === 'ladder') control = `<select class="inp" data-setload="${key}">${v === null ? '<option selected disabled>— не выбран —</option>' : ''}${loadOptions(key).map(x => `<option ${v !== null && normW(x) === normW(v) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    else if (L.kind === 'gear') {
      const opts = [...gearOptions(), ...(v?.gear === 'пояс' ? [gearStr(v)] : []), 'пояс…'];
      control = `<div class="row gap wrap"><select class="inp sm" data-setgear="${key}">${opts.map(o => `<option ${v && o === gearStr(v) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
        ${L.mods ? `<select class="inp sm" data-setmod="${key}">${L.mods.map((m, i) => `<option value="${i}" ${(v?.mod || 0) === i ? 'selected' : ''}>${esc(m || 'без темпа')}</option>`).join('')}</select>` : ''}</div>`;
    }
    else if (L.kind === 'num') control = `<div class="row gap"><input class="inp sm" inputmode="decimal" value="${v ?? ''}" data-setnum="${key}" placeholder="кг"><span class="muted">кг · Enter, чтобы сохранить</span></div>`;
    else if (L.kind === 'level' || L.kind === 'text') control = `<input class="inp" value="${esc(v ?? '')}" data-settext="${key}" placeholder="${esc(L.range || '')}">`;
    const recent = ev.recent ? `<div class="recent">${ev.recent.map(r => `<div class="${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '✗'} ${fmtDate(r.date)} — ${esc(r.sum)}${r.why?.length ? ` <span class="muted">(${esc(r.why.join(', '))})</span>` : ''}</div>`).join('')}</div>` : '';
    const introTxt = L.intro ? (typeof L.intro === 'object' ? fmtLoadVal(key, L.intro) : L.intro) : '';
    loadHtml = `<section class="card">
      <div class="eyebrow">Текущий вес · ${(usage()[key] || []).map(dayShort).join(', ')}</div>
      <div class="big-load">${L.kind === 'bw' ? 'Свой вес' : esc(loadDisplay(key))}</div>
      ${introTxt ? `<div class="muted small">На вводных неделях: ${esc(introTxt)}</div>` : ''}
      ${L.kind !== 'bw' ? `<div class="mt"><label class="lbl">Изменить вручную</label>${control}</div>` : ''}
    </section>
    ${L.rule ? `<section class="card"><h3>Правило прибавки</h3><p>${md(L.rule.text || '')}</p>
      ${ev.status === 'up' || ev.status === 'down' ? decisionBanner(key, ev) : `<div class="muted">${ev.status === 'cap' ? 'Потолок — вес не растёт.' : esc(ev.detail || '')}</div>`}
      ${recent}</section>` : ''}
    <section class="card"><h3>История</h3>
      ${progressChart(key, all)}
      ${entries.length ? `<table class="tbl">${entries.map(x => `<tr><td><a href="#/workout/${x.s.id}">${fmtDate(x.s.date)}</a></td><td class="muted">${dayShort(x.s.dayId)}${x.s.intro ? ' · ввод' : ''}${x.s.sleepShort ? ' · &lt;6 ч' : ''}</td><td>${esc(entryDetail(key, x.e))}</td></tr>`).join('')}</table>` : '<p class="muted">Записей пока нет.</p>'}
      ${hist.length ? `<h4>Изменения веса</h4><table class="tbl">${hist.map(h => `<tr><td>${fmtDate(h.date)}</td><td>${esc(fmtLoadVal(key, h.from))} → <b>${esc(fmtLoadVal(key, h.to))}</b></td><td class="muted">${esc(h.reason || '')}</td></tr>`).join('')}</table>` : ''}
    </section>`;
  }
  return `<div class="page">
    <a class="link small back" href="${esc(back.href)}" data-act="back">← ${esc(back.label)}</a>
    <h1>${esc(ex.name)}</h1><div class="muted">${esc(ex.equip || '')}</div>
    ${twins.length ? `<div class="chips mt">${twins.map(k => `<a class="chip" href="#/exercise/${exId}/${k}">${esc(loadTitle(k))}</a>`).join('')}</div>` : ''}
    <section class="card"><h3>Техника</h3>${techHtml(ex) || '<p class="muted">—</p>'}
      <div class="row gap wrap mt">${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">↗ Пример техники</a>` : ''}
      <a class="btn ghost" href="${ytSearch(exId)}" target="_blank" rel="noopener">Поиск на YouTube</a></div>
      <div class="mt"><label class="lbl">Своя ссылка на видео (заменит пример)</label><div class="row gap"><input class="inp grow" data-link="${exId}" value="${esc(store.db.state.links?.[exId]?.url || '')}" placeholder="${esc(P().exercises[exId]?.link || 'https://…')}"></div></div>
    </section>
    ${loadHtml}
  </div>`;
}

// ---------- ЖУРНАЛ ----------
// Сетка цикла (недели × тренировочные дни), список по неделям, выгрузка в таблицу
export function viewLog() {
  const { startDate, weeks } = settings();
  const all = sessionsSorted();
  const q = queue();
  const nWeeks = Math.max(weeks, q.week, ...all.map(sessionWeek));
  const cols = weekDays(1).map(d => ({ W1D1: 'Пн', TUE: 'Вт', WED: 'Ср', W1D3: 'Чт', W1D4: 'Пт' }[d]));
  const dm = d => `${+d.slice(8, 10)}.${d.slice(5, 7)}`;
  let grid = '';
  for (let w = 1; w <= nWeeks; w++) {
    const cells = weekDays(w).map(dayId => {
      const slot = { week: w, dayId };
      const s = slotSession(slot);
      const isQ = sameSlot(slot, q);
      const cls = s ? (s.completed ? 'g-done' : 'g-part') : isQ ? 'g-today' : slotBefore(slot, q) ? 'g-miss' : '';
      return `<a class="g-cell ${cls}" href="${slotHref(slot)}" title="${esc(P().days[dayId]?.title || '')}${s ? ' · ' + esc(fmtDate(s.date, { wd: true })) : ''}">${s ? `<span>${s.completed ? '✓' : '…'}</span><small>${dm(s.date)}</small>` : isQ ? '•' : ''}</a>`;
    }).join('');
    grid += `<div class="g-row ${w === q.week ? 'g-cur' : ''}"><span class="g-w">${w}${w > weeks ? '*' : ''}<span class="muted"> W${weekType(w)}${isIntro(w) ? ' ввод' : ''}</span></span>${cells}</div>`;
  }
  const doneN = all.filter(s => s.completed && s.date >= startDate && !P().days[s.dayId]?.free).length;
  // список по неделям плана
  const byWeek = {};
  for (const s of all.slice().reverse()) (byWeek[sessionWeek(s)] ||= []).push(s);
  const list = Object.keys(byWeek).map(Number).sort((x, y) => byWeek[y][0].date.localeCompare(byWeek[x][0].date) || y - x).map(wn => {
    const rows = byWeek[wn].map(s => {
      const d = P().days[s.dayId];
      const sets = Object.values(s.entries || {}).reduce((n, e) => n + e.sets.filter(x => x.done).length, 0);
      const dur = s.startedAt && s.endedAt ? fmtDur(new Date(s.endedAt) - new Date(s.startedAt)) : '';
      return `<a class="ex-row" href="#/workout/${s.id}"><div class="ex-n">${fmtDate(s.date, { wd: true })} · ${esc(d?.title || s.dayId)}
        <div class="muted small">${[d?.free ? '' : `${sets} подходов`, dur, s.intro ? 'вводная' : '', s.sleepShort ? 'спал &lt;6 ч' : ''].filter(Boolean).join(' · ')}</div>
        ${s.note ? `<div class="small log-note">${esc(s.note)}</div>` : ''}</div>
        <div class="ex-b">${s.completed ? '<span class="tag ok">✓</span>' : '<span class="tag">не завершена</span>'}</div></a>`;
    }).join('');
    return `<h4>${wn >= 1 ? `Неделя ${wn}` : 'Вне очереди'}</h4><div class="card list">${rows}</div>`;
  }).join('');
  return `<div class="page"><h1>Журнал</h1>
    <section class="card">
      <div class="row between"><h3>Цикл ${esc(P().cycle)}</h3><span class="muted small">сделано тренировок: ${doneN}</span></div>
      <div class="g-head"><span class="g-w"></span>${cols.map(c => `<span>${c}</span>`).join('')}</div>
      <div class="grid-cycle">${grid}</div>
      <p class="small muted">Строка — неделя плана, под галочкой — день, когда сделал на самом деле. • — следующая по очереди, бледная клетка — пропущена. Нажми на любую, чтобы открыть или записать; дату можно поправить внутри.</p>
    </section>
    <section class="card"><h3>Выгрузка</h3>
      <p class="small muted">Таблица: одна строка — один подход (дата, день, упражнение, вес, повторы, RPE, заметка). Открывается в Excel и Google Таблицах.</p>
      <div class="row gap wrap"><button class="btn primary" data-act="csv">Скачать таблицу (CSV)</button><button class="btn ghost" data-act="export">Полная копия (JSON)</button></div>
    </section>
    ${list || '<p class="muted">Тренировок пока нет.</p>'}
  </div>`;
}

// ---------- ЗАМЕРЫ ----------
// ui: { draft, chart, cmp } — открытая форма, выбранный показатель графика, выбор для сравнения фото
const mVal = (r, f) => (f.text ? (r.v?.[f.k] ?? '') : num(r.v?.[f.k]));
const poses = m => m.photos || ['фото'];
export function measureRecs(m) {
  return Object.values(store.db.measures).filter(x => x.type === m.id && !x.deleted).sort((a, b) => a.date.localeCompare(b.date) || (a.updatedAt || '').localeCompare(b.updatedAt || ''));
}
const thumb = (p, date) => `<button type="button" class="ph" data-act="photo" data-path="${esc(p.path)}" data-cap="${esc(`${fmtDate(date)} · ${p.pose}`)}"><img data-photo="${esc(p.path)}" alt=""><span>${esc(p.pose)}</span></button>`;

function measureForm(m, recs, d) {
  const prev = f => { const r = recs.filter(x => x.id !== d.id && x.date <= d.date && mVal(x, f) !== null && mVal(x, f) !== '').pop(); return r ? fmtNum(mVal(r, f)) : ''; };
  return `<form class="mform" data-measure="${m.id}">
    <div class="mgrid"><label><span class="lbl">Дата</span><input type="date" class="inp" name="date" value="${esc(d.date)}" max="${todayStr()}"></label>
    ${m.fields.filter(f => !f.text).map(f => `<label><span class="lbl">${esc(f.label)}</span><input class="inp" name="${f.k}" inputmode="${m.id === 'clasp' ? 'text' : 'decimal'}" value="${esc(d.v[f.k] ?? '')}" placeholder="${prev(f) ? `было ${esc(prev(f))}` : ''}" autocomplete="off"></label>`).join('')}</div>
    ${m.fields.filter(f => f.text).map(f => `<label class="mt mblock"><span class="lbl">${esc(f.label)}</span><input class="inp" name="${f.k}" value="${esc(d.v[f.k] ?? '')}" autocomplete="off"></label>`).join('')}
    <div class="lbl mt">Фото</div>
    <div class="phs">${d.photos.map((p, i) => `<div class="ph-wrap">${thumb(p, d.date)}<button type="button" class="ph-x" data-act="phdel" data-i="${i}" aria-label="Убрать фото">✕</button></div>`).join('')}
      ${poses(m).map(p => `<label class="ph ph-add">+<span>${esc(p)}</span><input type="file" accept="image/*" multiple hidden data-phadd="${esc(p)}"></label>`).join('')}</div>
    ${m.photoHint ? `<p class="small muted">${md(m.photoHint)}</p>` : ''}
    <div class="row gap mt"><button class="btn primary">${d.id ? 'Сохранить изменения' : 'Записать'}</button><button type="button" class="btn ghost" data-act="mcancel">Отмена</button></div></form>`;
}
// таблица: строки — показатели, столбцы — даты (новые слева), под числом — изменение к прошлому замеру
function measureTable(m, recs) {
  const cols = recs.slice().reverse();
  const nums = m.fields.filter(f => !f.text), texts = m.fields.filter(f => f.text);
  const cell = (r, f) => {
    const val = mVal(r, f);
    if (val === null) return '<td class="muted">—</td>';
    const before = recs.slice(0, recs.indexOf(r)).filter(x => mVal(x, f) !== null).pop();
    const diff = before ? Math.round((val - mVal(before, f)) * 10) / 10 : null;
    return `<td><b>${esc(fmtNum(val))}</b>${diff === null ? '' : `<small>${diff > 0 ? '+' : diff < 0 ? '−' : ''}${diff ? fmtNum(Math.abs(diff)) : '='}</small>`}</td>`;
  };
  const used = nums.filter(f => recs.some(r => mVal(r, f) !== null));
  return `<div class="mscroll"><table class="tbl mtable"><tr><th></th>${cols.map(r => `<th>${esc(fmtDate(r.date))}<div class="mact"><button class="btn xs ghost" data-act="editmeasure" data-id="${r.id}" title="Изменить">✎</button><button class="btn xs ghost" data-act="delmeasure" data-id="${r.id}" title="Удалить">✕</button></div></th>`).join('')}</tr>
    ${used.map(f => `<tr><th>${esc(f.label)}</th>${cols.map(r => cell(r, f)).join('')}</tr>`).join('')}
    ${texts.filter(f => recs.some(r => mVal(r, f))).map(f => `<tr><th>${esc(f.label)}</th>${cols.map(r => `<td class="small">${esc(mVal(r, f))}</td>`).join('')}</tr>`).join('')}
    ${recs.some(r => r.photos?.length) ? `<tr><th>Фото</th>${cols.map(r => `<td><div class="phs sm">${(r.photos || []).map(p => thumb(p, r.date)).join('') || '—'}</div></td>`).join('')}</tr>` : ''}</table></div>`;
}
function measureChart(m, recs, k) {
  const fs = m.fields.filter(f => !f.text && recs.filter(r => mVal(r, f) !== null).length > 1);
  if (!fs.length) return '';
  const f = fs.find(x => x.k === k) || fs[0];
  const pts = recs.filter(r => mVal(r, f) !== null).map(r => ({ date: r.date, y: mVal(r, f) }));
  const W = 640, H = 170, pl = 40, pr = 24, pt = 24, pb = 26;
  const lo = Math.min(...pts.map(p => p.y)), hi = Math.max(...pts.map(p => p.y)), span = hi - lo || 1;
  const days = daysBetween(pts[0].date, pts[pts.length - 1].date) || 1;
  const X = p => pl + 10 + (daysBetween(pts[0].date, p.date) / days) * (W - pl - pr - 10);
  const Y = y => pt + (H - pt - pb) * (1 - (y - lo) / span);
  return `<div class="chart"><div class="row gap"><span class="lbl">График</span><select class="inp sm" data-mchart="${m.id}">${fs.map(x => `<option value="${x.k}" ${x === f ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(f.label)}"><line x1="${pl}" y1="${Y(hi)}" x2="${W - pr}" y2="${Y(hi)}" class="c-grid"/><line x1="${pl}" y1="${Y(lo)}" x2="${W - pr}" y2="${Y(lo)}" class="c-grid"/>
    <path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')}" class="c-line"/>
    ${pts.map(p => `<circle cx="${X(p).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="4" class="c-dot"><title>${esc(fmtDate(p.date))}: ${fmtNum(p.y)}</title></circle><text x="${X(p).toFixed(1)}" y="${(Y(p.y) - 9).toFixed(1)}" class="c-w" text-anchor="middle">${fmtNum(p.y)}</text>`).join('')}
    <text x="${pl}" y="${H - 6}" class="c-ax">${esc(fmtDate(pts[0].date))}</text><text x="${W - pr}" y="${H - 6}" class="c-ax" text-anchor="end">${esc(fmtDate(pts[pts.length - 1].date))}</text></svg></div>`;
}
// два снимка в одном ракурсе рядом
function photoCompare(m, recs, sel) {
  const by = {};
  recs.forEach(r => (r.photos || []).forEach(p => (by[p.pose] ||= []).push({ ...p, date: r.date })));
  const ok = Object.keys(by).filter(p => by[p].length > 1);
  if (!ok.length) return '';
  const pose = ok.includes(sel?.pose) ? sel.pose : ok[0], list = by[pose];
  const a = list.find(p => p.path === sel?.a) || list[0], b = list.find(p => p.path === sel?.b) || list[list.length - 1];
  const pick = (side, cur) => `<select class="inp" data-cmp="${side}" data-m="${m.id}">${list.map(p => `<option value="${esc(p.path)}" ${p === cur ? 'selected' : ''}>${esc(fmtDate(p.date))}</option>`).join('')}</select>`;
  return `<h4>Сравнить фото</h4><div class="chips">${ok.map(p => `<button class="chip ${p === pose ? 'strong' : ''}" data-act="cmppose" data-m="${m.id}" data-pose="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <div class="cmp"><div>${pick('a', a)}${thumb(a, a.date)}</div><div>${pick('b', b)}${thumb(b, b.date)}</div></div>`;
}
export function viewMeasures(ui = {}) {
  const ms = (P().measures || []).slice().sort((a, b) => (b.id === 'body') - (a.id === 'body'));
  const cards = ms.map(m => {
    const st = measureStatus(m), recs = measureRecs(m);
    const d = ui.draft?.type === m.id ? ui.draft : null;
    return `<section class="card" id="m-${m.id}">
      <div class="row between"><h3>${esc(m.title)}</h3><span class="tag ${st.due ? 'warn' : 'ok'}">${esc(st.text)}</span></div>
      <div class="muted small">${m.every === 'cycle' ? 'раз в цикл' : `раз в ${m.every} дней`}</div>
      <details><summary class="small">Как мерить</summary><p class="small">${md(m.how)}</p>${m.trigger ? `<p class="small"><b>Если:</b> ${md(m.trigger)}</p>` : ''}</details>
      ${d ? measureForm(m, recs, d) : `<button class="btn ${m.id === 'body' ? 'primary' : ''} sm mt" data-act="mnew" data-type="${m.id}">+ Новый замер</button>`}
      ${recs.length ? `<div class="mt">${measureTable(m, recs)}</div>${measureChart(m, recs, ui.chart?.[m.id])}${photoCompare(m, recs, ui.cmp?.[m.id])}` : ''}
    </section>`;
  }).join('');
  return `<div class="page"><h1>Замеры</h1>${cards}
    <button class="btn ghost" data-act="mcsv">Скачать замеры таблицей (CSV)</button></div>`;
}

// ---------- ЕСЛИ ЧТО-ТО НЕ ТАК ----------
export function viewIssues() {
  const p = P();
  const cards = (p.issues || []).map(iss => {
    const st = store.db.state.issues[iss.id] || { step: 0, signals: [] };
    const sig = (st.signals || []).slice().reverse();
    const steps = iss.steps.map((s, i) => `<li class="${i < st.step ? 'active' : ''}">${md(s)}</li>`).join('');
    const watchEnd = st.since ? addDays(st.since, 7) : null;
    const canNext = st.step < iss.steps.length;
    const watching = watchEnd && watchEnd > todayStr();
    return `<section class="card issue ${st.step ? 'on' : ''}">
      <div class="row between"><h3>${esc(iss.title)}</h3>${st.step ? `<span class="tag warn">шаги 1–${st.step}</span>` : '<span class="tag ok">спокойно</span>'}</div>
      <p class="small"><b>Сигнал:</b> ${md(iss.signal)}</p>
      ${iss.onSignal ? `<p class="small"><b>В день сигнала:</b> ${md(iss.onSignal)}</p>` : ''}
      <div class="row gap wrap"><button class="btn warn sm" data-act="signal" data-id="${iss.id}">Отметить сигнал сегодня</button>
      ${sig.length ? `<span class="muted small">сигналы: ${sig.slice(0, 6).map(d => fmtDate(d)).join(', ')}${sig.length > 6 ? '…' : ''}</span>` : ''}</div>
      <p class="small mt"><b>Снимать строго по одному шагу, после каждого — неделя наблюдения.</b></p>
      <ol class="steps">${steps}</ol>
      ${st.step ? `<div class="muted small">Шаг ${st.step} включён ${fmtDate(st.since)} · наблюдение до ${fmtDate(watchEnd)}</div>` : ''}
      <div class="row gap wrap mt">
        ${canNext ? `<button class="btn ${watching ? 'ghost' : 'primary'} sm" data-act="stepnext" data-id="${iss.id}">${st.step ? `Включить шаг ${st.step + 1}` : 'Включить шаг 1'}${watching ? ' (неделя ещё не прошла)' : ''}</button>` : ''}
        ${st.step ? `<button class="btn ghost sm" data-act="stepback" data-id="${iss.id}">Вернуть шаг ${st.step}</button><button class="btn ghost sm" data-act="stepclear" data-id="${iss.id}">Всё вернуть</button>` : ''}
      </div>
      ${iss.stop ? `<p class="small mt warnline">${md(iss.stop)}</p>` : ''}
    </section>`;
  }).join('');
  return `<div class="page"><h1>Если что-то пошло не так</h1>${cards}
    <section class="card"><p>${md(p.ref.deload)}</p></section>
    <section class="card"><h3>Выносливость</h3><p>${md(p.ref.endurance)}</p></section></div>`;
}

// ---------- СПРАВОЧНИК ----------
export function viewRef() {
  const r = P().ref;
  return `<div class="page"><h1>Справочник</h1>
    <section class="card"><h3>Как читать программу</h3>${listMd(r.howto)}</section>
    <section class="card"><h3>Вводные недели</h3>${listMd(r.intro)}</section>
    <section class="card"><h3>Правила прибавки — общие</h3>${listMd(r.progression)}<p class="muted small">Правило каждого упражнения — в его карточке.</p></section>
    <section class="card"><h3>Ступени жилета</h3><p class="small muted">${md(r.vestNote)}</p>
      <table class="tbl"><tr class="muted"><td>вес, кг</td><td>спереди</td><td>сзади</td></tr>${r.vest.map(v => `<tr><td><b>${esc(v[0])}</b></td><td>${esc(v[1])}</td><td>${esc(v[2])}</td></tr>`).join('')}</table></section>
    <section class="card"><p>${md(r.deload)}</p></section>
  </div>`;
}

// ---------- ЕЩЁ (телефон) ----------
export function viewMore() {
  return `<div class="page"><h1>Ещё</h1><div class="card list">
    <a class="ex-row" href="#/workout/${todayStr()}_STRETCH"><div class="ex-n">Растяжка</div></a>
    <a class="ex-row" href="#/measures"><div class="ex-n">Замеры</div></a>
    <a class="ex-row" href="#/issues"><div class="ex-n">Если что-то пошло не так</div></a>
    <a class="ex-row" href="#/ref"><div class="ex-n">Справочник</div></a>
    <a class="ex-row" href="#/settings"><div class="ex-n">Настройки и синхронизация</div></a></div></div>`;
}

// ---------- НАСТРОЙКИ ----------
export function viewSettings() {
  const c = store.cfg;
  const s = settings();
  const st = syncStatus();
  const hasProg = !!P();
  return `<div class="page"><h1>Настройки</h1>
    <section class="card"><h3>Хранилище — закрытый репозиторий GitHub</h3>
      <p class="small muted">Программа, веса и журнал лежат в твоём закрытом репозитории. Ключ доступа хранится только в этом браузере и никуда больше не отправляется, кроме GitHub.</p>
      <form id="ghform" class="grid2">
        <label><span class="lbl">Владелец</span><input class="inp" name="owner" value="${esc(c.owner)}"></label>
        <label><span class="lbl">Репозиторий</span><input class="inp" name="repo" value="${esc(c.repo)}"></label>
        <label class="span2"><span class="lbl">Ключ доступа (fine-grained token)</span><input class="inp" name="token" type="password" value="${esc(c.token)}" placeholder="github_pat_…" autocomplete="off"></label>
        <div class="span2 row gap wrap"><button class="btn primary">Сохранить и синхронизировать</button><span class="pill sync-${st.cls}"><span class="dot"></span>${esc(st.text)}</span></div>
      </form>
      ${store.meta.lastSync ? `<p class="muted small">Последняя синхронизация: ${new Date(store.meta.lastSync).toLocaleString('ru')}</p>` : ''}
    </section>
    ${hasProg ? `<section class="card"><h3>Цикл</h3><form id="cycleform" class="grid2">
      <label><span class="lbl">Первый день цикла (понедельник)</span><input class="inp" type="date" name="startDate" value="${esc(s.startDate)}"></label>
      <label><span class="lbl">Вводных недель</span><input class="inp" type="number" min="0" max="4" name="introWeeks" value="${s.introWeeks}"></label>
      <div class="span2"><button class="btn primary">Сохранить</button></div></form></section>` : ''}
    <section class="card"><h3>Таймер</h3>
      <label class="toggle"><input type="checkbox" data-cfg="sound" ${c.sound ? 'checked' : ''}><span>Звук</span></label>
      <label class="toggle"><input type="checkbox" data-cfg="vibrate" ${c.vibrate ? 'checked' : ''}><span>Вибрация (телефон)</span></label>
      <label class="toggle"><input type="checkbox" data-cfg="autoRestVideo" ${c.autoRestVideo ? 'checked' : ''}><span>Таймер отдыха и в дни с видео (там отдых задаёт Pat)</span></label>
      <div class="mt"><button class="btn ghost sm" data-act="testsound">Проверить звук</button></div>
    </section>
    <section class="card"><h3>Данные</h3>
      <div class="row gap wrap"><button class="btn ghost" data-act="export">Выгрузить всё в файл</button>
      <label class="btn ghost">Загрузить из файла<input type="file" accept=".json,application/json" id="importfile" hidden></label></div>
      <p class="small muted">Фото к замерам в эту выгрузку не входят: они лежат в закрытом репозитории, папка photos. Загрузка принимает либо полную выгрузку, либо файл программы (program.json).</p>
      <button class="btn ghost danger sm mt" data-act="reset">Стереть данные на этом устройстве</button>
    </section>
    <p class="muted small center">Версия приложения: 8 · 31 дек</p>
  </div>`;
}

export function viewSetup() {
  return `<div class="page"><h1>Подключение</h1>
    <section class="card"><p>Чтобы начать, впиши ключ доступа к закрытому репозиторию с программой. Инструкция — в чате с Claude.</p></section>
    ${viewSettings().replace('<div class="page"><h1>Настройки</h1>', '').replace(/<\/div>$/, '')}
  </div>`;
}

export { daysBetween, num };
