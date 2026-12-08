// Экраны приложения. Каждая функция возвращает HTML-строку.
import { store, hasRemote, syncStatus } from './store.js';
import { esc, md, fmtDate, todayStr, addDays, weekdayFull, fmtDur, fmtNum, num, daysBetween } from './util.js';
import {
  P, settings, dayInfo, dayBlocks, itemSets, usage, dayShort, loadTitle, loadDisplay, loadValue, prefillWeight,
  evaluate, pendingDecisions, entriesFor, entrySummary, activeIssueSteps, measureStatus, sessionsSorted,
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
  if (!ev || (ev.status !== 'up' && ev.status !== 'down')) return '';
  const L = P().loads[key];
  const from = loadDisplay(key);
  const to = ev.to !== null && ev.to !== undefined ? (L.kind === 'num' ? `${fmtNum(ev.to)} кг` : ev.to) : ev.toText;
  const up = ev.status === 'up';
  const levelInput = L.kind === 'level'
    ? `<input class="inp sm" data-level-for="${key}" placeholder="новое значение: ${esc(L.range || 'опиши')}">` : '';
  return `<div class="decision ${up ? 'up' : 'down'}">
    <div class="dec-main"><div class="dec-title">${up ? '▲' : '▼'} ${esc(ev.title || '')}</div>
    <div class="dec-change">${compact ? `<b>${esc(loadTitle(key))}</b>: ` : ''}${esc(from)} → <b>${esc(to || '')}</b></div>
    ${ev.detail ? `<div class="dec-detail">${esc(ev.detail)}</div>` : ''}</div>
    <div class="dec-act">${levelInput}<button class="btn sm ${up ? 'primary' : 'warn'}" data-act="accept" data-key="${key}">Принять</button></div>
  </div>`;
}

// ---------- СЕГОДНЯ ----------
export function viewToday(date) {
  const p = P();
  const info = dayInfo(date);
  const isToday = date === todayStr();
  const { weeks } = settings();
  let cycle = info.before ? `Цикл ${p.cycle} начнётся ${fmtDate(settings().startDate)}`
    : `${p.cycle} · неделя ${info.weekNo}${info.weekNo <= weeks ? ` из ${weeks}` : ''} · дни W${info.wtype}${info.intro ? ' · <span class="tag intro">вводная</span>' : ''}`;
  if (info.after) cycle += ' · <span class="tag warn">цикл закончен — разгрузка и новый цикл</span>';

  let main = '';
  if (info.kind === 'train') {
    const day = p.days[info.dayId];
    const sid = `${date}_${info.dayId}`;
    const s = store.db.sessions[sid];
    const live = s && !s.deleted;
    const state = live ? (s.completed ? 'done' : 'live') : 'new';
    const blocks = dayBlocks(info.dayId).filter(b => b.kind !== 'note');
    main = `<div class="card hero">
      <div class="hero-top"><div><div class="eyebrow">${weekdayFull(date)}${day.video ? ' · видео Pat Damiano' : ' · свой день'}</div>
      <h2>${esc(day.title)}</h2><div class="muted">${esc(day.dur)}</div></div>
      ${state === 'done' ? '<span class="tag ok">✓ сделано</span>' : ''}</div>
      <ol class="hero-blocks">${blocks.map(b => `<li><span>${esc(b.title)}</span>${b.items ? `<span class="muted"> · ${b.items.map(i => esc(exName(i.ex))).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4).join(', ')}${b.items.length > 4 ? '…' : ''}</span>` : ''}</li>`).join('')}</ol>
      <a class="btn primary big block" href="#/workout/${sid}">${state === 'new' ? 'Начать тренировку' : state === 'live' ? 'Продолжить тренировку' : 'Открыть запись'}</a>
    </div>`;
  } else if (info.kind === 'coach') {
    main = `<div class="card hero"><div class="eyebrow">${weekdayFull(date)}</div><h2>Тренер</h2>
      <p class="muted">Занятие с тренером: навыки. Без работы до отказа — накануне тяжёлые подтягивания, завтра снова тренировка. При плохом восстановлении — только техника.</p></div>`;
  } else {
    main = `<div class="card hero"><div class="eyebrow">${weekdayFull(date)}</div><h2>Отдых</h2><p class="muted">Полный отдых. Подвижность — по желанию, вне программы.</p></div>`;
  }

  // решения по весам
  const dec = pendingDecisions();
  const decHtml = dec.length ? `<section><h3>Ждут решения <span class="count">${dec.length}</span></h3>${dec.map(d => decisionBanner(d.key, d.ev, true)).join('')}</section>` : '';
  // откаты
  const act = activeIssueSteps();
  const actHtml = act.length ? `<section><h3>Действуют откаты</h3>${act.map(a => `<a class="card row-link warnline" href="#/issues"><b>${esc(a.iss.title)}</b> — шаги 1–${a.step}: ${a.iss.steps.slice(0, a.step).map(esc).join(' ')}${a.since ? `<div class="muted small">шаг ${a.step} с ${fmtDate(a.since)}, наблюдение до ${fmtDate(addDays(a.since, 7))}</div>` : ''}</a>`).join('')}</section>` : '';
  // замеры
  const due = (p.measures || []).map(m => ({ m, st: measureStatus(m) })).filter(x => x.st.due && (x.m.every !== 'cycle' || info.weekNo >= weeks));
  const dueHtml = due.length ? `<section><h3>Пора замерить</h3><div class="chips">${due.map(x => `<a class="chip" href="#/measures">${esc(x.m.title)}</a>`).join('')}</div></section>` : '';

  return `<div class="page">
    <div class="datebar">
      <a class="btn ghost icon" href="#/today/${addDays(date, -1)}" aria-label="Предыдущий день">‹</a>
      <div class="datebar-mid"><div class="date-big">${isToday ? 'Сегодня, ' : ''}${fmtDate(date, { wd: true })}</div><div class="muted small">${cycle}</div></div>
      <a class="btn ghost icon" href="#/today/${addDays(date, 1)}" aria-label="Следующий день">›</a>
    </div>
    ${!isToday ? `<div class="center"><a class="link small" href="#/today">← к сегодняшнему дню</a></div>` : ''}
    ${main}
    ${info.intro ? `<details class="card soft"><summary><b>Вводная неделя</b> — веса в тренировке уже облегчены</summary>${listMd(p.ref.intro)}</details>` : ''}
    ${actHtml}${decHtml}${dueHtml}
    <div class="quick"><a class="btn ghost" href="#/issues">⚠ Отметить сигнал (шея, плечо, локоть…)</a></div>
  </div>`;
}
function listMd(arr) { return `<ul class="md">${(arr || []).map(x => `<li>${md(x)}</li>`).join('')}</ul>`; }

// ---------- ТРЕНИРОВКА ----------
function prevFor(session, key, setIdx) {
  // последняя предыдущая запись этого веса (сначала — в такой же день)
  const list = entriesFor(key).filter(x => x.s.id !== session.id && x.s.date <= session.date);
  const same = list.filter(x => x.s.dayId === session.dayId);
  const src = (same.length ? same : list).pop();
  if (!src) return null;
  const set = src.e.sets[setIdx] || src.e.sets.filter(x => x.done).pop();
  if (!set || !set.done) return null;
  return set;
}
function setPlaceholderReps(item, prev) {
  if (item.time) return String(item.time);
  if (prev?.r) return String(prev.r);
  if (item.r) return String(item.r[0]);
  return '';
}
export function viewWorkout(session) {
  const p = P();
  const day = p.days[session.dayId];
  if (!day) return `<div class="page"><p>День не найден.</p></div>`;
  const blocks = dayBlocks(session.dayId);
  const intro = session.intro;
  const elapsed = session.startedAt ? fmtDur((session.endedAt ? new Date(session.endedAt) : new Date()) - new Date(session.startedAt)) : null;

  const body = blocks.map(b => renderBlock(session, b, intro)).join('');
  return `<div class="page workout">
    <div class="wk-head card">
      <div class="wk-title"><div class="eyebrow">${fmtDate(session.date, { wd: true })} · ${dayShort(session.dayId)}${intro ? ' · <span class="tag intro">вводная</span>' : ''}</div><h2>${esc(day.title)}</h2>
      <div class="muted small">${esc(day.dur)}${elapsed ? ` · <span id="elapsed">${elapsed}</span>` : ''}</div></div>
      <div class="wk-flags">
        <label class="toggle"><input type="checkbox" data-sflag="sleepShort" ${session.sleepShort ? 'checked' : ''}><span>Спал меньше 6 ч</span></label>
        <label class="toggle"><input type="checkbox" data-sflag="intro" ${session.intro ? 'checked' : ''}><span>Вводная неделя</span></label>
      </div>
      ${session.sleepShort ? '<div class="note warnline">Сегодня все тяжёлые подходы на RPE 7. Тренировка не идёт в счёт правил прибавки.</div>' : ''}
      ${intro ? '<div class="note">Вводная: MAX = RPE 7, всё остальное не тяжелее RPE 7. В счёт прибавки не идёт.</div>' : ''}
      ${!session.startedAt ? `<button class="btn primary big block" data-act="start">Начать</button>` : ''}
    </div>
    ${body}
    <div class="card">
      <label class="lbl">Заметка к тренировке</label>
      <textarea class="inp" rows="2" data-snote placeholder="самочувствие, что заметил">${esc(session.note || '')}</textarea>
      <div class="row gap mt">
        ${session.completed ? `<span class="tag ok">✓ завершена${session.endedAt ? ' ' + new Date(session.endedAt).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : ''}</span><button class="btn ghost" data-act="reopen">Открыть снова</button>` : `<button class="btn primary big grow" data-act="finish">Завершить тренировку</button>`}
        <button class="btn ghost danger" data-act="delsession">Удалить запись</button>
      </div>
    </div>
  </div>`;
}

function renderBlock(session, b, intro) {
  const head = `<div class="blk-head"><div><h3>${esc(b.title)}</h3>${b.sub ? `<div class="muted small">${esc(b.sub)}</div>` : ''}</div>
    <div class="blk-tools">${b.rest ? `<span class="tag">отдых ${b.rest} с</span>` : ''}${(b.kind === 'emom' || b.kind === 'interval') ? `<button class="btn sm primary" data-act="blocktimer" data-b="${b.idx}">▶ ${b.kind === 'emom' ? `EMOM ${b.minutes} мин` : 'Интервалы'}</button>` : ''}</div></div>`;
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
      return `${it.group ? `<div class="grp">${esc(it.group)}</div>` : ''}<label class="check ${on ? 'on' : ''}">
        <input type="checkbox" data-check="${k}" ${on ? 'checked' : ''}><span class="box"></span>
        <span class="ck-main"><span class="ck-name">${esc(ex.name)}</span> <span class="muted">${esc(it.dose)}</span>
        <a class="ck-info" href="#/exercise/${it.ex}" title="Техника">i</a>
        <span class="ck-tech small muted">${esc(ex.tech || '')}</span></span></label>`;
    }).join('');
    const doneN = b.items.filter((_, i) => session.checks?.[`b${b.idx}i${i}`]).length;
    return `<section class="card blk ${doneN === b.items.length ? 'blk-done' : ''}">${head}${neck}${note}<div class="checks">${items}</div>
      <button class="btn ghost sm" data-act="checkall" data-b="${b.idx}">${doneN === b.items.length ? 'Снять отметки' : 'Отметить всё'}</button></section>`;
  }

  const items = b.items.map((it, i) => renderItem(session, b, it, i, intro)).join('');
  return `<section class="card blk">${head}${note}${items}</section>`;
}

function renderItem(session, b, it, i, intro) {
  const k = `b${b.idx}i${i}`;
  const ex = P().exercises[it.ex];
  const L = it.load ? P().loads[it.load] : null;
  const e = session.entries?.[k];
  const sets = itemSets(b, it);
  const bw = !L || L.kind === 'bw';
  const ev = L && !intro && !it.noGate ? evaluate(it.load) : null;
  const link = linkFor(it.ex);
  const loadChip = L ? `<span class="chip strong">${esc(loadDisplay(it.load, intro))}</span>` : '';
  let rows = '';
  for (let s = 0; s < sets; s++) {
    const set = e?.sets?.[s] || {};
    const prev = it.load ? prevFor(session, it.load, s) : null;
    const wVal = set.w ?? (it.load ? prefillWeight(it.load, intro) : '');
    const prevTxt = prev ? `${prev.w && !bw ? esc(prev.w) + ' × ' : ''}${esc(prev.r || '?')}${prev.rpe ? ` @${esc(prev.rpe)}` : ''}` : '—';
    rows += `<div class="set ${set.done ? 'done' : ''}" data-k="${k}" data-s="${s}">
      <span class="s-n">${s + 1}</span>
      <span class="s-prev" title="В прошлый раз">${prevTxt}</span>
      ${bw ? '<span class="s-w muted">BW</span>' : `<input class="inp s-w" data-f="w" value="${esc(wVal)}" placeholder="вес" autocomplete="off">`}
      <input class="inp s-r" data-f="r" inputmode="decimal" value="${esc(set.r ?? '')}" placeholder="${esc(it.max ? 'MAX' : setPlaceholderReps(it, prev))}" autocomplete="off">
      <input class="inp s-rpe" data-f="rpe" inputmode="decimal" value="${esc(set.rpe ?? '')}" placeholder="RPE" autocomplete="off">
      <button class="s-ok" data-done aria-label="Подход сделан">✓</button>
    </div>`;
  }
  return `<div class="item" id="it-${k}">
    <div class="it-head">
      ${it.label ? `<span class="lbl-tag">${esc(it.label)}</span>` : ''}
      <div class="it-name"><a href="#/exercise/${it.ex}${it.load ? `/${it.load}` : ''}">${esc(ex.name)}</a>${it.side ? ` <span class="muted">· ${esc(it.side)}</span>` : ''}
        <div class="it-meta">${loadChip}<span class="chip">${esc(it.reps || '')}</span>${it.perSide ? '<span class="muted small">повторы — на сторону</span>' : ''}</div></div>
      <div class="it-links">${link ? `<a class="btn sm ghost" href="${esc(link)}" target="_blank" rel="noopener">↗ пример</a>` : ''}<button class="btn sm ghost" data-act="tech" data-k="${k}">техника</button></div>
    </div>
    <div class="it-tech" hidden>${md(ex.tech || '')}${L?.rule?.text ? `<div class="rule"><b>Правило:</b> ${md(L.rule.text)}</div>` : ''}</div>
    ${decisionBanner(it.load, ev)}
    <div class="sets"><div class="set set-h"><span class="s-n">#</span><span class="s-prev">прошлый раз</span><span class="s-w">${bw ? '' : 'вес'}</span><span class="s-r">${it.time ? 'сек' : 'повт'}</span><span class="s-rpe">RPE</span><span class="s-ok-h"></span></div>${rows}</div>
  </div>`;
}

// ---------- ПРОГРАММА ----------
export function viewProgram(tab = '1') {
  const p = P();
  const ids = tab === '2' ? ['W2D1', 'TUE', 'W2D3', 'W2D4'] : ['W1D1', 'TUE', 'W1D3', 'W1D4'];
  const dow = { W1D1: 'Пн', W2D1: 'Пн', TUE: 'Вт', W1D3: 'Чт', W2D3: 'Чт', W1D4: 'Пт', W2D4: 'Пт' };
  const days = ids.map(id => {
    const d = p.days[id];
    const blocks = dayBlocks(id).map(b => {
      if (b.kind === 'note') return `<div class="pb"><div class="pb-t">${esc(b.title)}</div><div class="muted small">${md(b.note)}</div></div>`;
      const rows = (b.items || []).map(it => {
        const L = it.load ? P().loads[it.load] : null;
        const sets = b.kind === 'check' ? '' : itemSets(b, it);
        return `<tr><td>${it.label ? `<span class="lbl-tag">${esc(it.label)}</span> ` : ''}<a href="#/exercise/${it.ex}${it.load ? '/' + it.load : ''}">${esc(exName(it.ex))}</a>${it.side ? ` · ${esc(it.side)}` : ''}</td>
          <td class="muted">${b.kind === 'check' ? esc(it.dose) : `${sets} × ${esc(it.reps || '')}`}</td><td>${L && L.kind !== 'bw' ? esc(loadDisplay(it.load)) : ''}</td></tr>`;
      }).join('');
      return `<div class="pb"><div class="pb-t">${esc(b.title)}${b.sub ? ` <span class="muted small">· ${esc(b.sub)}</span>` : ''}${b.rest ? ` <span class="tag">отдых ${b.rest} с</span>` : ''}</div>
        ${b.load ? `<div class="small">${esc(loadDisplay(b.load))}</div>` : ''}
        <table class="tbl">${rows}</table>${b.note && b.kind !== 'check' ? `<div class="muted small">${md(b.note)}</div>` : ''}</div>`;
    }).join('');
    return `<section class="card"><div class="eyebrow">${dow[id]}${d.video ? ' · видео' : ' · свой день'}</div><h3>${esc(d.title)} <span class="muted small">${esc(d.dur)}</span></h3>${blocks}</section>`;
  }).join('');
  return `<div class="page">
    <h1>Программа ${esc(p.cycle)} <span class="muted small">${esc(p.version || '')}</span></h1>
    <div class="tabs"><a class="tab ${tab !== '2' ? 'on' : ''}" href="#/program/1">Неделя 1 · недели 1, 3, 5</a><a class="tab ${tab === '2' ? 'on' : ''}" href="#/program/2">Неделя 2 · недели 2, 4, 6</a></div>
    ${days}
    <section class="card"><h3>Как читать</h3>${listMd(p.ref.howto)}</section>
  </div>`;
}

// ---------- УПРАЖНЕНИЯ ----------
export function viewExercises() {
  const p = P();
  const u = usage();
  const order = ['W1D1', 'TUE', 'W1D3', 'W1D4', 'W2D1', 'W2D3', 'W2D4'];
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
  const other = Object.entries(p.exercises).filter(([id]) => !Object.values(p.loads).some(l => l.ex === id))
    .map(([id, e]) => `<a class="ex-row" href="#/exercise/${id}"><div class="ex-n">${esc(e.name)}</div><div class="ex-w muted small">${esc(e.equip)}</div><div></div></a>`).join('');
  return `<div class="page"><h1>Упражнения и веса</h1>
    <input class="inp search" id="exsearch" placeholder="поиск по названию">
    <div class="card list" id="exlist">${rows}</div>
    <h3>Шея, подготовка плеч, подвижность</h3><div class="card list">${other}</div></div>`;
}
export function viewExercise(exId, key) {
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
    const entries = entriesFor(key).slice().reverse();
    let control = '';
    if (L.kind === 'ladder') control = `<select class="inp" data-setload="${key}">${L.ladder.map(x => `<option ${x === loadValue(key) ? 'selected' : ''}>${esc(x)}</option>`).join('')}${loadValue(key) === null ? '<option selected disabled>— не выбран —</option>' : ''}</select>`;
    else if (L.kind === 'num') control = `<div class="row gap"><input class="inp sm" type="number" step="0.5" value="${loadValue(key) ?? ''}" data-setnum="${key}" placeholder="кг"><span class="muted">кг</span></div>`;
    else if (L.kind === 'level' || L.kind === 'text') control = `<input class="inp" value="${esc(loadValue(key) ?? '')}" data-settext="${key}" placeholder="${esc(L.range || '')}">`;
    const recent = ev.recent ? `<div class="recent">${ev.recent.map(r => `<div class="${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '✗'} ${fmtDate(r.date)} — ${esc(r.sum)}${r.why?.length ? ` <span class="muted">(${esc(r.why.join(', '))})</span>` : ''}</div>`).join('')}</div>` : '';
    loadHtml = `<section class="card">
      <div class="eyebrow">Текущий вес · ${(usage()[key] || []).map(dayShort).join(', ')}</div>
      <div class="big-load">${L.kind === 'bw' ? 'Свой вес' : esc(loadDisplay(key))}</div>
      ${L.intro ? `<div class="muted small">На вводных неделях: ${esc(L.intro)}</div>` : ''}
      ${L.kind !== 'bw' ? `<div class="mt"><label class="lbl">Изменить вручную</label>${control}</div>` : ''}
    </section>
    ${L.rule ? `<section class="card"><h3>Правило</h3><p>${md(L.rule.text || '')}</p>
      ${ev.status === 'up' || ev.status === 'down' ? decisionBanner(key, ev) : `<div class="muted">${ev.status === 'cap' ? 'Потолок — вес не растёт.' : esc(ev.detail || '')}</div>`}
      ${recent}</section>` : ''}
    <section class="card"><h3>История</h3>
      ${entries.length ? `<table class="tbl">${entries.map(x => `<tr><td><a href="#/workout/${x.s.id}">${fmtDate(x.s.date)}</a></td><td class="muted">${dayShort(x.s.dayId)}${x.s.intro ? ' · ввод' : ''}${x.s.sleepShort ? ' · &lt;6 ч' : ''}</td><td>${esc(entrySummary(key, x.e))}</td></tr>`).join('')}</table>` : '<p class="muted">Записей пока нет.</p>'}
      ${hist.length ? `<h4>Изменения веса</h4><table class="tbl">${hist.map(h => `<tr><td>${fmtDate(h.date)}</td><td>${esc(h.from ?? '—')} → <b>${esc(L.kind === 'num' ? fmtNum(h.to) + ' кг' : h.to)}</b></td><td class="muted">${esc(h.reason || '')}</td></tr>`).join('')}</table>` : ''}
    </section>`;
  }
  return `<div class="page">
    <a class="link small" href="#/exercises">← все упражнения</a>
    <h1>${esc(ex.name)}</h1><div class="muted">${esc(ex.equip || '')}</div>
    ${twins.length ? `<div class="chips mt">${twins.map(k => `<a class="chip" href="#/exercise/${exId}/${k}">${esc(loadTitle(k))}</a>`).join('')}</div>` : ''}
    <section class="card"><h3>Техника</h3><p>${md(ex.tech || '—')}</p>
      <div class="row gap wrap mt">${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">↗ Пример техники</a>` : ''}
      <a class="btn ghost" href="${ytSearch(exId)}" target="_blank" rel="noopener">Поиск на YouTube</a></div>
      <div class="mt"><label class="lbl">Своя ссылка на видео (заменит пример)</label><div class="row gap"><input class="inp grow" data-link="${exId}" value="${esc(store.db.state.links?.[exId]?.url || '')}" placeholder="${esc(P().exercises[exId]?.link || 'https://…')}"></div></div>
    </section>
    ${loadHtml}
  </div>`;
}

// ---------- ЖУРНАЛ ----------
export function viewLog() {
  const list = sessionsSorted().slice().reverse();
  const rows = list.map(s => {
    const d = P().days[s.dayId];
    const sets = Object.values(s.entries || {}).reduce((a, e) => a + e.sets.filter(x => x.done).length, 0);
    const dur = s.startedAt && s.endedAt ? fmtDur(new Date(s.endedAt) - new Date(s.startedAt)) : '';
    return `<a class="ex-row" href="#/workout/${s.id}"><div class="ex-n">${fmtDate(s.date, { wd: true })} · ${esc(d?.title || s.dayId)}
      <div class="muted small">${sets} подходов${dur ? ' · ' + dur : ''}${s.intro ? ' · вводная' : ''}${s.sleepShort ? ' · спал &lt;6 ч' : ''}${s.note ? ' · ' + esc(s.note.slice(0, 60)) : ''}</div></div>
      <div class="ex-b">${s.completed ? '<span class="tag ok">✓</span>' : '<span class="tag">не завершена</span>'}</div></a>`;
  }).join('');
  return `<div class="page"><h1>Журнал</h1>
    <div class="card list">${rows || '<p class="muted pad">Тренировок пока нет.</p>'}</div>
    <details class="card soft"><summary>Записать тренировку за другую дату</summary>
      <div class="row gap wrap mt"><input type="date" class="inp" id="pastdate" value="${todayStr()}">
      <select class="inp" id="pastday">${Object.entries(P().days).map(([id, d]) => `<option value="${id}">${dayShort(id)} — ${esc(d.title)}</option>`).join('')}</select>
      <button class="btn primary" data-act="pastopen">Открыть</button></div></details>
  </div>`;
}

// ---------- ЗАМЕРЫ ----------
export function viewMeasures() {
  const ms = P().measures || [];
  const cards = ms.map(m => {
    const st = measureStatus(m);
    const hist = st.recs.slice().reverse().slice(0, 8).map(r => `<tr><td>${fmtDate(r.date)}</td>${m.fields.map(f => `<td>${esc(r.v?.[f.k] ?? '')}</td>`).join('')}<td><button class="btn xs ghost" data-act="delmeasure" data-id="${r.id}">✕</button></td></tr>`).join('');
    return `<section class="card">
      <div class="row between"><h3>${esc(m.title)}</h3><span class="tag ${st.due ? 'warn' : 'ok'}">${esc(st.text)}</span></div>
      <div class="muted small">${m.every === 'cycle' ? 'раз в цикл' : `раз в ${m.every} дней`}</div>
      <details><summary class="small">Как мерить</summary><p class="small">${md(m.how)}</p>${m.trigger ? `<p class="small"><b>Если:</b> ${md(m.trigger)}</p>` : ''}</details>
      <form class="mform row gap wrap" data-measure="${m.id}"><input type="date" class="inp sm" name="date" value="${todayStr()}">
        ${m.fields.map(f => `<input class="inp ${f.text ? 'grow' : 'sm'}" name="${f.k}" placeholder="${esc(f.label)}" ${f.text ? '' : 'inputmode="decimal"'}>`).join('')}
        <button class="btn primary sm">Записать</button></form>
      ${hist ? `<table class="tbl mt"><tr class="muted"><td>дата</td>${m.fields.map(f => `<td>${esc(f.label)}</td>`).join('')}<td></td></tr>${hist}</table>` : ''}
    </section>`;
  }).join('');
  return `<div class="page"><h1>Замеры</h1>${cards}</div>`;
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
      <p class="small muted">Загрузка принимает либо полную выгрузку, либо файл программы (program.json).</p>
      <button class="btn ghost danger sm mt" data-act="reset">Стереть данные на этом устройстве</button>
    </section>
  </div>`;
}

export function viewSetup() {
  return `<div class="page"><h1>Подключение</h1>
    <section class="card"><p>Чтобы начать, впиши ключ доступа к закрытому репозиторию с программой. Инструкция — в чате с Claude.</p></section>
    ${viewSettings().replace('<div class="page"><h1>Настройки</h1>', '').replace(/<\/div>$/, '')}
  </div>`;
}

export { daysBetween, num };
