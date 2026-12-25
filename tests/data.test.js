// 記録の送信と控え（GitHub の代わりに、手元の偽物とやりとりする）
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const D = await import('../data.js');
let ok = 0, ng = 0;
const check = (name, got, want = true) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { ok++; console.log('OK  ', name); } else { ng++; console.log('NG  ', name, '\n  got ', g, '\n  want', w); }
};
const res = (status, body = {}) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rec = (i) => ({ version: 1, at: `2026-12-25T00:00:${String(i).padStart(2, '0')}.000Z`, chapter: 'vol1/01', leaf: `n${i}`, clean: true, moves: [{ id: 'n1', tries: 1, ok: true }] });
const game = (i) => ({ version: 1, at: `2026-12-25T01:00:${String(i).padStart(2, '0')}.000Z`, result: 'win', moves: ['7g7f'] });
const dec = (b) => Buffer.from(b, 'base64').toString();

// 偽物の GitHub。fail(path, method) が番号を返したらその失敗、'drop' なら書いてから返事だけ途切れる
function server({ fail = () => null, delay = () => 0 } = {}) {
  const files = new Map();
  globalThis.fetch = async (url, o = {}) => {
    const path = url.split('/contents/')[1], method = o.method || 'GET';
    await wait(delay(path, method));
    const f = fail(path, method);
    if (typeof f === 'number') return res(f);
    if (f === 'off') throw new TypeError('Load failed');
    if (path === undefined) return res(200, {});
    if (method === 'PUT') {
      if (files.has(path)) return res(422, {});
      files.set(path, dec(JSON.parse(o.body).content));
      if (f === 'drop') throw new TypeError('Load failed');
      return res(201, {});
    }
    if (files.has(path)) return res(200, files.get(path));
    const kids = [...files.keys()].filter((k) => k.startsWith(path + '/'));
    return kids.length ? res(200, kids.map((k) => ({ name: k.split('/').pop() }))) : res(404);
  };
  return files;
}
const reset = () => { for (const k in store) delete store[k]; D.setToken('x'); };

{ reset(); const files = server();
  D.saveRecord(rec(1)); D.saveGame(game(1));
  check('ふつうに送れる', [await D.sendPending(), D.pendingCount(), files.size, D.cachedRecords().length], [{ sent: 2 }, 0, 2, 1]);
  check('対局は games へ', [...files.keys()].filter((k) => k.startsWith('games/')).length, 1); }
{ reset(); let drop = true; const files = server({ fail: (p, m) => (m === 'PUT' && drop ? (drop = false, 'drop') : null) });
  D.saveRecord(rec(1)); const r = await D.sendPending();
  check('返事が途切れたら、未送信のまま残す', [r.sent, D.pendingCount(), D.sendError()], [0, 1, 'ネットにつながりませんでした']);
  D.saveRecord(rec(2)); D.saveGame(game(3));
  check('次に送ると全部進み、二重にもならない', [await D.sendPending(), D.pendingCount(), files.size, D.cachedRecords().length, D.sendError()], [{ sent: 3 }, 0, 3, 2, null]); }
{ reset(); const files = server();
  D.saveRecord(rec(1)); const { name } = JSON.parse(store.shogiPending)[0]; files.set(`records/${name}`, '{"別の":"記録"}\n');
  const r = await D.sendPending();
  check('同じ名前で別の記録があれば、名前を変えて送る', [r, D.pendingCount(), files.size, files.get(`records/${name}`)], [{ sent: 1 }, 0, 2, '{"別の":"記録"}\n']); }
{ reset(); D.saveRecord(rec(1)); D.saveRecord(rec(2)); const { name } = JSON.parse(store.shogiPending)[0];
  const files = server({ fail: (p, m) => (m === 'PUT' && p.endsWith(name) ? 422 : null) });
  const r = await D.sendPending();
  check('1件が送れなくても、ほかの記録は送る', [r.sent, D.pendingCount(), files.size, JSON.parse(store.shogiPending)[0].name === name], [1, 1, 1, true]); }
for (const [name, code] of [['許可のない鍵', 404], ['読むだけの鍵', 403], ['期限切れの鍵', 401], ['GitHub の不調', 500]]) {
  reset(); store.shogiBooks = '{"vol1/01":{"title":"斜め棒銀"}}'; store.shogiRecordCache = JSON.stringify({ 'a.json': rec(9) });
  server({ fail: (p, m) => (code === 403 ? (m === 'PUT' ? 403 : null) : code) });
  D.saveRecord(rec(1)); D.saveGame(game(1));
  const r = await D.sendPending(), b = await D.loadBooks(), l = await D.loadRecords();
  check(`${name}：記録も対局も残る`, [r.sent, D.pendingCount(), store.shogiPending.includes('7g7f'), l.records.length], [0, 2, true, 2]);
  check(`${name}：本の章が消えない`, [Object.keys(b.books), JSON.parse(store.shogiBooks)['vol1/01'].title, !!b.note], [['vol1/01'], '斜め棒銀', true]);
  check(`${name}：理由が出る`, !!D.sendError());
  const files = server(); await D.sendPending();
  check(`${name}：直ったら送れる`, [D.pendingCount(), files.size, D.sendError()], [0, 2, null]);
}
{ reset(); check('鍵の確かめ', [(server(), await D.checkToken('y')), (server({ fail: () => 404 }), await D.checkToken('y')), (server({ fail: () => 401 }), await D.checkToken('y')), (server({ fail: () => 'off' }), await D.checkToken('y'))],
  [null, 'shogi-data を開く許可が、鍵にありません', '鍵が使えません。期限切れかもしれません', 'ネットにつながりませんでした']); }
{ reset(); const files = server({ delay: (p, m) => (m === 'PUT' ? 10 : 60) }); files.set('records/old.json', JSON.stringify(rec(8)));
  D.saveRecord(rec(1)); const a = D.loadRecords(), b = D.sendPending(); const { records } = await a; await b;
  check('数え直しと送信が重なっても、記録が抜けない', [records.length, D.cachedRecords().length], [2, 2]); }
{ reset(); let drop = 0; const files = server({ fail: (p, m) => (m === 'PUT' && drop++ % 3 === 1 ? 'drop' : m === 'PUT' && drop % 5 === 0 ? 'off' : null) });
  for (let i = 1; i <= 40; i++) { i % 4 ? D.saveRecord(rec(i)) : D.saveGame(game(i)); await D.sendPending(); }
  for (let i = 0; i < 40 && D.pendingCount(); i++) await D.sendPending();
  check('電波が途切れ続けても、40件が1件ずつ届く', [D.pendingCount(), files.size, D.cachedRecords().length], [0, 40, 30]); }

console.log(`\n${ok} 件 OK / ${ng} 件 NG`);
if (ng) process.exit(1);
