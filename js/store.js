// Хранилище: копия данных на устройстве + синхронизация с закрытым репозиторием GitHub.
// Программа (program.json) — только чтение, её правит Claude. Всё остальное пишет приложение.
import { b64encode, b64decode, debounce, todayStr } from './util.js';

const K_DB = 'tr.db', K_CFG = 'tr.cfg', K_META = 'tr.meta';

const emptyState = () => ({ loads: {}, issues: {}, settings: {}, links: {}, custom: {}, plan: {} });

export const store = {
  db: { program: null, state: emptyState(), sessions: {}, measures: {} },
  cfg: { owner: 'Blaizered', repo: 'training-data', branch: 'main', token: '', sound: true, vibrate: true, autoRestVideo: false },
  meta: { shas: {}, dirty: [], photos: { up: [], del: [] }, lastSync: null, lastError: null },
  listeners: new Set(),
  syncing: false,
};

export const hooks = { photos: null }; // отправка фото (photos.js)
const photosWaiting = () => store.meta.photos.up.length + store.meta.photos.del.length;

function readJSON(k, fallback) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
export function load() {
  const db = readJSON(K_DB, null);
  if (db) store.db = { ...store.db, ...db, state: { ...emptyState(), ...(db.state || {}) } };
  store.cfg = { ...store.cfg, ...readJSON(K_CFG, {}) };
  store.meta = { ...store.meta, ...readJSON(K_META, {}) };
}
function persist() {
  try {
    localStorage.setItem(K_DB, JSON.stringify(store.db));
    localStorage.setItem(K_META, JSON.stringify(store.meta));
  } catch (e) { console.error('Не удалось сохранить на устройстве', e); }
}
export function saveCfg() { localStorage.setItem(K_CFG, JSON.stringify(store.cfg)); }
export function onChange(fn) { store.listeners.add(fn); }
function emit(kind) { store.listeners.forEach(fn => fn(kind)); }

export const hasRemote = () => !!(store.cfg.token && store.cfg.owner && store.cfg.repo);
const now = () => new Date().toISOString();

// ---------- пути файлов ----------
const sessionPath = s => `sessions/${s.date.slice(0, 7)}.json`;
function markDirty(path) {
  if (!store.meta.dirty.includes(path)) store.meta.dirty.push(path);
  persist();
  scheduleSync();
}

// ---------- изменения ----------
export function putSession(s) {
  s.updatedAt = now();
  store.db.sessions[s.id] = s;
  markDirty(sessionPath(s));
}
export function deleteSession(id) {
  const s = store.db.sessions[id];
  if (!s) return;
  putSession({ id: s.id, date: s.date, dayId: s.dayId, deleted: true });
}
// перенос записи на другую дату: место в очереди не меняется, файл месяца может смениться
export function moveSession(s, date) {
  const old = sessionPath(s);
  s.date = date;
  putSession(s);
  if (sessionPath(s) !== old) markDirty(old);
}
// своё упражнение (для замен)
export function addCustom(id, rec) {
  store.db.state.custom = { ...store.db.state.custom, [id]: { ...rec, updatedAt: now() } };
  markDirty('state.json');
}
// правки состава, сохранённые на будущее: место в программе → изменение (null — вернуть как в программе)
export function setPlan(changes) {
  const plan = { ...store.db.state.plan };
  for (const [slot, mod] of Object.entries(changes)) plan[slot] = { mod, updatedAt: now() };
  store.db.state.plan = plan;
  markDirty('state.json');
}
export function setLoad(key, value, reason) {
  const st = store.db.state.loads[key] || { history: [] };
  const from = st.value;
  const rec = { value, updatedAt: now(), history: [...(st.history || []), { date: todayStr(), from: from ?? null, to: value, reason: reason || '' }] };
  store.db.state.loads[key] = rec;
  markDirty('state.json');
}
export function setIssue(id, patch) {
  const cur = store.db.state.issues[id] || { step: 0, signals: [] };
  store.db.state.issues[id] = { ...cur, ...patch, updatedAt: now() };
  markDirty('state.json');
}
export function setSettings(patch) {
  store.db.state.settings = { ...store.db.state.settings, ...patch, updatedAt: now() };
  markDirty('state.json');
}
export function setLink(exId, url) {
  store.db.state.links[exId] = { url, updatedAt: now() };
  markDirty('state.json');
}
export function putMeasure(m) {
  m.updatedAt = now();
  store.db.measures[m.id] = m;
  markDirty('measures.json');
}
export function queuePhotos(up, del) {
  const q = store.meta.photos;
  const unsent = del.filter(p => q.up.includes(p)); // ещё не ушло — удалять на GitHub нечего
  q.up = [...q.up.filter(p => !del.includes(p)), ...up];
  q.del = [...q.del, ...del.filter(p => !unsent.includes(p))];
  persist(); scheduleSync();
}
export function setProgram(p, push = false) {
  store.db.program = p;
  if (push) markDirty('program.json'); else persist();
  emit('program');
}
export function replaceAll(db) {
  store.db = { ...store.db, ...db, state: { ...emptyState(), ...(db.state || {}) } };
  ['state.json', 'measures.json', ...new Set(Object.values(store.db.sessions).map(sessionPath))].forEach(p => {
    if (!store.meta.dirty.includes(p)) store.meta.dirty.push(p);
  });
  persist(); emit('all'); scheduleSync();
}
export function resetLocal() {
  localStorage.removeItem(K_DB); localStorage.removeItem(K_META);
  try { indexedDB.deleteDatabase('tr-photos'); } catch { /* нет фото */ }
  location.reload();
}

// ---------- слияние ----------
const newer = (a, b) => (!a ? b : !b ? a : (a.updatedAt || '') >= (b.updatedAt || '') ? a : b);
function mergeMap(local = {}, remote = {}) {
  const out = { ...local };
  for (const k of Object.keys(remote)) out[k] = newer(local[k], remote[k]);
  return out;
}
function mergeState(l, r) {
  l = { ...emptyState(), ...l }; r = { ...emptyState(), ...r };
  const issues = mergeMap(l.issues, r.issues);
  // сигналы — объединение, чтобы ни один не потерялся
  for (const k of Object.keys(issues)) {
    const sig = new Set([...(l.issues[k]?.signals || []), ...(r.issues[k]?.signals || [])]);
    issues[k] = { ...issues[k], signals: [...sig].sort() };
  }
  return { loads: mergeMap(l.loads, r.loads), issues, settings: newer(l.settings, r.settings) || {}, links: mergeMap(l.links, r.links), custom: mergeMap(l.custom, r.custom), plan: mergeMap(l.plan, r.plan) };
}

function buildFile(path) {
  if (path === 'program.json') return store.db.program;
  if (path === 'state.json') return store.db.state;
  if (path === 'measures.json') return store.db.measures;
  if (path.startsWith('sessions/')) {
    const month = path.slice(9, 16), out = {};
    for (const s of Object.values(store.db.sessions)) if (s.date.slice(0, 7) === month) out[s.id] = s;
    return out;
  }
  return null;
}
function absorb(path, data) {
  if (path === 'program.json') {
    if (!store.meta.dirty.includes(path)) store.db.program = data;
  } else if (path === 'state.json') store.db.state = mergeState(store.db.state, data);
  else if (path === 'measures.json') store.db.measures = mergeMap(store.db.measures, data);
  else if (path.startsWith('sessions/')) store.db.sessions = mergeMap(store.db.sessions, data);
}

// ---------- GitHub ----------
export async function gh(path, opts = {}) {
  const { owner, repo, token } = store.cfg;
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
    cache: 'no-store',
    ...opts,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  return res;
}
async function getFile(path) {
  const res = await gh(`${path}?ref=${encodeURIComponent(store.cfg.branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(errText(res.status));
  const j = await res.json();
  if (Array.isArray(j)) return { dir: j };
  let text;
  if (j.content) text = b64decode(j.content);
  else {
    // файл больше 1 МБ: GitHub не кладёт содержимое в ответ — берём сырой вид
    const raw = await gh(`${path}?ref=${encodeURIComponent(store.cfg.branch)}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
    text = await raw.text();
  }
  return { sha: j.sha, data: JSON.parse(text) };
}
async function putFile(path, data) {
  const body = { message: `app: ${path}`, content: b64encode(JSON.stringify(data, null, 1)), branch: store.cfg.branch };
  if (store.meta.shas[path]) body.sha = store.meta.shas[path];
  const res = await gh(path, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (!res.ok) throw new Error(errText(res.status));
  const j = await res.json();
  store.meta.shas[path] = j.content.sha;
  return { ok: true };
}
export function errText(code) {
  if (code === 401) return 'ключ доступа не подходит или истёк';
  if (code === 403) return 'у ключа нет прав на этот репозиторий (или превышен лимит запросов)';
  if (code === 404) return 'репозиторий не найден — проверь имя и права ключа';
  return `GitHub ответил ошибкой ${code}`;
}

export async function sync() {
  if (!hasRemote() || store.syncing) return;
  if (!navigator.onLine) { store.meta.lastError = 'нет сети — записи сохранены на устройстве'; emit('sync'); return; }
  store.syncing = true; emit('sync');
  try {
    // 1. забрать
    const paths = ['program.json', 'state.json', 'measures.json'];
    const dir = await getFile('sessions');
    if (dir?.dir) dir.dir.filter(f => f.name.endsWith('.json')).forEach(f => paths.push(`sessions/${f.name}`));
    for (const p of paths) {
      const f = await getFile(p);
      if (f && !f.dir) { store.meta.shas[p] = f.sha; absorb(p, f.data); }
    }
    // 2. отдать изменённое
    if (photosWaiting()) await hooks.photos?.();
    const dirty = [...store.meta.dirty];
    for (const p of dirty) {
      let r = await putFile(p, buildFile(p));
      if (r.conflict) {
        const f = await getFile(p);
        if (f) { store.meta.shas[p] = f.sha; absorb(p, f.data); }
        r = await putFile(p, buildFile(p));
      }
      if (r.ok) store.meta.dirty = store.meta.dirty.filter(x => x !== p);
    }
    store.meta.lastSync = now();
    store.meta.lastError = null;
  } catch (e) {
    store.meta.lastError = e instanceof TypeError ? 'нет связи с GitHub — записи сохранены на устройстве' : e.message || String(e);
  } finally {
    store.syncing = false;
    persist();
    emit('sync');
    emit('all');
  }
}
const scheduleSync = debounce(() => sync(), 2500);
export function startAutoSync() {
  window.addEventListener('online', () => sync());
  setInterval(() => { if (store.meta.dirty.length || photosWaiting()) sync(); }, 60000);
}
export function syncStatus() {
  if (!hasRemote()) return { cls: 'local', text: 'только на устройстве' };
  if (store.syncing) return { cls: 'busy', text: 'синхронизация…' };
  if (store.meta.lastError) return { cls: 'err', text: store.meta.lastError };
  if (store.meta.dirty.length || photosWaiting()) return { cls: 'busy', text: 'есть неотправленные записи' };
  return { cls: 'ok', text: 'сохранено в GitHub' };
}
