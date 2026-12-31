// 非公開リポジトリ shogi-data の読み書き（ポーカーと同じ形：鍵は iPhone の中に保存）
const REPO = 'https://api.github.com/repos/kodama708/shogi-data';
const API = REPO + '/contents/';
export const LS = {
  token: 'shogiDataToken',
  books: 'shogiBooks',
  recCache: 'shogiRecordCache',
  pending: 'shogiPending',
  settings: 'shogiSettings',
  game: 'shogiTrialGame',          // 指しかけの対局
  lastGame: 'shogiTrialLastGame',  // 最後に終わった対局（振り返り用）
  gameSetup: 'shogiTrialGameSetup',
};

export function lsGet(k, def = null) {
  try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; }
}
export function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できなくても続ける */ }
}

export const hasToken = () => !!lsGet(LS.token);
export const setToken = (t) => lsSet(LS.token, t);

// GitHub の返事の番号を言葉に。許可のない鍵には、置き場所が「ない」（404）と返ってくる
class GhError extends Error {
  constructor(status) {
    super(status === 401 ? '鍵が使えません。期限切れかもしれません'
      : status === 403 || status === 404 ? 'shogi-data を開く許可が、鍵にありません' : `GitHub ${status}`);
    this.status = status;
  }
}

// 鍵を保存する前に、その鍵で shogi-data を開けるか確かめる。開けなければ理由を返す
export async function checkToken(token) {
  try {
    const r = await fetch(REPO, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    return r.ok ? null : new GhError(r.status).message;
  } catch { return 'ネットにつながりませんでした'; }
}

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
  // 読むときの 404 は「まだない」。書くときの 404 は、許可がなくて書けていない
  if (r.status === 404 && method === 'GET') return null;
  if (!r.ok) throw new GhError(r.status);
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
    // 1章も読めないのは、鍵が合わないとき。前に読んだ分を消さずに残す
    const old = lsGet(LS.books, {});
    if (!Object.keys(books).length && Object.keys(old).length) return { books: old, note: '本の章を読めなかったので、前に読んだ分を使っています（鍵を確かめてください）' };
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
  const got = {};
  let note = null;
  if (hasToken()) {
    try {
      const list = await gh('records');
      for (const f of list || []) {
        if (!f.name.endsWith('.json') || cache[f.name]) continue;
        got[f.name] = JSON.parse(await gh(`records/${f.name}`, { raw: true }));
      }
    } catch (e) { note = `記録を読めなかったので、この iPhone にある分で数えています（${e.message}）`; }
  }
  // 読んでいる間に送り終えた記録があるので、控えは今のものに足す（古い控えで上書きしない）
  const all = { ...got, ...lsGet(LS.recCache, {}) };
  if (Object.keys(got).length) lsSet(LS.recCache, all);
  return { records: [...Object.values(all), ...pendingRecords()], note };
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

// 1件送る。前に届いていて返事だけ途切れた記録は、中身を比べて「送れた」とみなす
async function sendOne(p) {
  const dir = p.dir || 'records';
  const text = JSON.stringify(p.rec, null, 2) + '\n';
  const put = () => gh(`${dir}/${p.name}`, {
    method: 'PUT',
    body: { message: `${p.dir ? '対局' : `記録 ${p.rec.chapter}`} ${p.rec.at}`, content: toB64(text) },
  });
  try { await put(); } catch (e) {
    if (e.status !== 422) throw e;
    const there = await gh(`${dir}/${p.name}`, { raw: true });
    if (there === text) return;
    if (there === null) throw e;
    // 同じ名前で別の記録がある：名前を変えて送り直す
    const old = p.name;
    p.name = recName(p.rec);
    lsSet(LS.pending, lsGet(LS.pending, []).map((q) => (q.name === old ? { ...q, name: p.name } : q)));
    await put();
  }
}

let sending = false;
let lastError = null; // 前に送れなかった理由（送れたら null）
export const sendError = () => lastError;
export async function sendPending() {
  if (sending || !hasToken()) return { sent: 0 };
  sending = true;
  let sent = 0;
  let stuck = null; // 送れなかった記録があっても、ほかの記録は送る
  try {
    for (const p of lsGet(LS.pending, [])) {
      try { await sendOne(p); } catch (e) {
        if (e.status !== 422) throw e; // 電波・鍵の問題は、ほかの記録も送れないのでやめる
        stuck = e.message;
        continue;
      }
      if (!p.dir) {
        const cache = lsGet(LS.recCache, {});
        cache[p.name] = p.rec;
        lsSet(LS.recCache, cache);
      }
      lsSet(LS.pending, lsGet(LS.pending, []).filter((q) => q.name !== p.name));
      sent++;
    }
    lastError = stuck;
    return stuck ? { sent, error: stuck } : { sent };
  } catch (e) {
    lastError = e instanceof GhError ? e.message : 'ネットにつながりませんでした';
    return { sent, error: lastError };
  } finally { sending = false; }
}
