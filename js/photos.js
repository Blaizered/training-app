// Фото к замерам: уменьшаются на устройстве, хранятся в браузере (IndexedDB) и в закрытом репозитории (photos/…)
import { store, gh, errText, hooks, queuePhotos, hasRemote } from './store.js';
import { uid } from './util.js';

const MAX_SIDE = 1600;
let dbp = null;
function idb() {
  dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('tr-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await idb();
  return new Promise((ok, no) => {
    const t = db.transaction('p', mode), rq = fn(t.objectStore('p'));
    t.oncomplete = () => ok(rq.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const getBlob = path => tx('readonly', s => s.get(path));
const putBlob = (path, b) => tx('readwrite', s => s.put(b, path));
const delBlob = path => tx('readwrite', s => s.delete(path));

// перерисовка в JPEG заодно убирает из файла место и время съёмки
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('браузер не открыл этот формат. Сохрани фото как JPEG или PNG'); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('не удалось обработать фото'))), 'image/jpeg', 0.85));
}
export async function addPhoto(file, type) {
  const blob = await shrink(file);
  const path = `photos/${type}/${uid()}.jpg`;
  await putBlob(path, blob);
  navigator.storage?.persist?.().catch(() => {});
  return path;
}
export function savePhotos(added, removed) { queuePhotos(added, removed); removed.forEach(forget); }
export function forget(path) {
  if (urls.has(path)) { URL.revokeObjectURL(urls.get(path)); urls.delete(path); }
  return delBlob(path).catch(() => {});
}

// ---------- показ ----------
const urls = new Map();
async function photoUrl(path) {
  if (urls.has(path)) return urls.get(path);
  let blob = await getBlob(path).catch(() => null);
  if (!blob) {
    if (!hasRemote()) throw new Error('фото появится после подключения к GitHub');
    const res = await gh(`${path}?ref=${encodeURIComponent(store.cfg.branch)}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (!res.ok) throw new Error(res.status === 404 ? 'фото ещё не загружено с другого устройства' : errText(res.status));
    blob = new Blob([await res.arrayBuffer()], { type: 'image/jpeg' });
    await putBlob(path, blob).catch(() => {});
  }
  const u = URL.createObjectURL(blob);
  urls.set(path, u);
  return u;
}
export function hydrate(root = document) {
  root.querySelectorAll('img[data-photo]:not([src])').forEach(img => {
    photoUrl(img.dataset.photo).then(u => { img.src = u; }).catch(e => { img.alt = e.message; img.classList.add('ph-err'); });
  });
}

// ---------- отправка ----------
async function toB64(blob) {
  const a = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(s);
}
hooks.photos = async () => {
  const q = store.meta.photos;
  for (const path of [...q.up]) {
    const blob = await getBlob(path);
    if (blob) {
      const res = await gh(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'app: фото', content: await toB64(blob), branch: store.cfg.branch }) });
      if (!res.ok && res.status !== 422) throw new Error(errText(res.status)); // 422 — уже загружено
    }
    q.up = q.up.filter(x => x !== path);
  }
  for (const path of [...q.del]) {
    const res = await gh(`${path}?ref=${encodeURIComponent(store.cfg.branch)}`);
    if (res.ok) {
      const { sha } = await res.json();
      const d = await gh(path, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'app: удалено фото', sha, branch: store.cfg.branch }) });
      if (!d.ok && d.status !== 404) throw new Error(errText(d.status));
    } else if (res.status !== 404) throw new Error(errText(res.status));
    q.del = q.del.filter(x => x !== path);
  }
};
