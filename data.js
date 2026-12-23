// 非公開リポジトリ shogi-data の読み書き（ポーカーと同じ形：鍵は iPhone の中に保存）
const API = 'https://api.github.com/repos/kodama708/shogi-data/contents/';
export const LS = {
  token: 'shogiDataToken',
  books: 'shogiBooks',
  recCache: 'shogiRecordCache',
  pending: 'shogiPending',
  settings: 'shogiSettings',
  game: 'shogiGame',          // 指しかけの対局
  lastGame: 'shogiLastGame',  // 最後に終わった対局（振り返り用）
  gameSetup: 'shogiGameSetup',
};

export function lsGet(k, def = null) {
  try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; }
}
export function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できなくても続ける */ }
}

export const hasToken = () => !!lsGet(LS.token);
export const setToken = (t) => lsSet(LS.token, t);

async function gh(path, { raw = false, method = 'GET', body } = {}) {
  const token = lsGet(LS.token);
  const r = await fetch(API + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return raw ? r.text() : r.json();
}

// 章の一覧（books/vol1/01.json → キー "vol1/01"）
export async function loadBooks() {
  if (!hasToken()) return { books: lsGet(LS.books, {}), note: '鍵がまだ入っていません' };
  try {
    const books = {};
    for (const vol of ['vol1', 'vol2']) {
      const list = await gh(`books/${vol}`);
      for (const f of list || []) {
        if (!f.name.endsWith('.json')) continue;
        const text = await gh(`books/${vol}/${f.name}`, { raw: true });
        books[`${vol}/${f.name.replace(/\.json$/, '')}`] = JSON.parse(text);
      }
    }
    lsSet(LS.books, books);
    return { books, note: null };
  } catch (e) {
    return { books: lsGet(LS.books, {}), note: `shogi-data から読めなかったので、前に読んだ分を使っています（${e.message}）` };
  }
}

export async function loadSettings() {
  const def = lsGet(LS.settings, { learnedAfter: 3 });
  if (!hasToken()) return def;
  try {
    const text = await gh('settings.json', { raw: true });
    const s = text ? { ...def, ...JSON.parse(text) } : def;
    lsSet(LS.settings, s);
    return s;
  } catch { return def; }
}

// この iPhone にある分（通信しない）
export const cachedBooks = () => lsGet(LS.books, {});
export const cachedRecords = () => [...Object.values(lsGet(LS.recCache, {})), ...pendingRecords()];

// 解いた記録：送った分（records/）＋まだ送っていない分
export async function loadRecords() {
  const cache = lsGet(LS.recCache, {});
  let note = null;
  if (hasToken()) {
    try {
      const list = await gh('records');
      for (const f of list || []) {
        if (!f.name.endsWith('.json') || cache[f.name]) continue;
        cache[f.name] = JSON.parse(await gh(`records/${f.name}`, { raw: true }));
      }
      lsSet(LS.recCache, cache);
    } catch (e) { note = `記録を読めなかったので、この iPhone にある分で数えています（${e.message}）`; }
  }
  return { records: [...Object.values(cache), ...pendingRecords()], note };
}

// まだ送っていない分のうち、本の復習の記録（対局の結果は dir が 'games'）
const pendingRecords = () => lsGet(LS.pending, []).filter((p) => !p.dir).map((p) => p.rec);

function recName(rec) {
  const t = rec.at.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${t}-${Math.random().toString(36).slice(2, 6)}.json`;
}

export function saveRecord(rec) {
  lsSet(LS.pending, [...lsGet(LS.pending, []), { name: recName(rec), rec }]);
}

// 対局の結果。復習の記録とは別に games/ へ送る
export function saveGame(rec) {
  lsSet(LS.pending, [...lsGet(LS.pending, []), { name: recName(rec), rec, dir: 'games' }]);
}

export const pendingCount = () => lsGet(LS.pending, []).length;

const toB64 = (s) => btoa(unescape(encodeURIComponent(s)));

let sending = false;
export async function sendPending() {
  if (sending || !hasToken()) return { sent: 0 };
  sending = true;
  let sent = 0;
  try {
    for (const p of lsGet(LS.pending, [])) {
      const text = JSON.stringify(p.rec, null, 2) + '\n';
      await gh(`${p.dir || 'records'}/${p.name}`, {
        method: 'PUT',
        body: { message: `${p.dir ? '対局' : `記録 ${p.rec.chapter}`} ${p.rec.at}`, content: toB64(text) },
      });
      if (!p.dir) {
        const cache = lsGet(LS.recCache, {});
        cache[p.name] = p.rec;
        lsSet(LS.recCache, cache);
      }
      lsSet(LS.pending, lsGet(LS.pending, []).filter((q) => q.name !== p.name));
      sent++;
    }
    return { sent };
  } catch (e) {
    return { sent, error: e.message };
  } finally { sending = false; }
}
