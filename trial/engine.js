// 将棋エンジン（やねうら王のブラウザ版）を動かす係。初めて使うときに読み込む。
export const engineReady = () => window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';

const FILE = '../engine/yaneuraou.k-p.js'; // 今のアプリと同じエンジンを使う
let engine = null;      // 起動したエンジン
let lines = [];
let queue = Promise.resolve();

function loadScript() {
  if (window.YaneuraOu_K_P) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = FILE;
    s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error('エンジンを読み込めませんでした（通信を確かめてください）')); };
    document.head.append(s);
  });
}

const limit = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('エンジンの返事がありません')), ms); })])
    .finally(() => clearTimeout(t));
};

function ask(cmd, until, ms) {
  lines = [];
  engine.postMessage(cmd);
  let stop = false;
  return limit(new Promise((ok) => {
    const look = () => {
      if (stop) return;
      const i = lines.findIndex((l) => until.test(l));
      if (i >= 0) ok(lines.slice(0, i + 1)); else setTimeout(look, 15);
    };
    look();
  }), ms).finally(() => { stop = true; });
}

async function start() {
  if (engine) return;
  await loadScript();
  engine = await limit(window.YaneuraOu_K_P(), 30000);
  engine.addMessageListener((l) => lines.push(l));
  await ask('usi', /^usiok/, 20000);
  const threads = (navigator.hardwareConcurrency || 1) >= 4 ? 2 : 1;
  for (const o of ['USI_Hash value 32', `Threads value ${threads}`, 'PvInterval value 0', 'BookFile value no_book', 'EnteringKingRule value NoEnteringKing']) {
    engine.postMessage('setoption name ' + o);
  }
  await ask('isready', /^readyok/, 20000);
}

// エンジンの返事から、いちばん新しい点数と読み筋を取り出す。点数は手番の側から見たもの
export function parseInfo(out) {
  const l = out.filter((x) => /^info .*\bscore (cp|mate) /.test(x) && / pv /.test(x)).pop();
  if (!l) return null;
  const [, kind, val] = l.match(/\bscore (cp|mate) (\S+)/);
  const mate = kind === 'mate';
  return {
    cp: mate ? null : +val,
    mate: mate ? { win: !val.startsWith('-'), plies: Math.abs(parseInt(val, 10)) || null } : null,
    depth: +(l.match(/\bdepth (\d+)/)?.[1] || 0),
    pv: l.split(' pv ')[1].trim().split(/\s+/),
  };
}

// エンジンの返事から、候補手を点数つきで取り出す（よい順）。全部の候補がそろった、いちばん深い読みを使う
export function parseCandidates(out) {
  const byDepth = new Map();
  for (const l of out) {
    if (!/^info .*\bscore (cp|mate) /.test(l) || !/ pv /.test(l) || /\b(lower|upper)bound\b/.test(l)) continue;
    const { cp, mate, depth, pv } = parseInfo([l]);
    if (!byDepth.has(depth)) byDepth.set(depth, new Map());
    byDepth.get(depth).set(+(l.match(/\bmultipv (\d+)/)?.[1] || 1), { usi: pv[0], cp, mate });
  }
  const most = Math.max(0, ...[...byDepth.values()].map((m) => m.size));
  const deep = [...byDepth.entries()].filter(([, m]) => m.size === most).sort(([a], [b]) => b - a)[0];
  return deep ? [...deep[1].entries()].sort(([a], [b]) => a - b).map(([, c]) => c) : [];
}

let now = null; // 今調べている仕事の wanted

// 仕事を1つ、順番待ちに入れる。position の行と go の行を送って、返事の行をそのまま返す
// wanted：まだ答えが要るか。要らなくなった仕事は飛ばし、dropUnwanted で途中でも切り上げて null を返す
function request(position, go, lines, maxMs, wanted) {
  const job = queue.then(async () => {
    try {
      if (wanted && !wanted()) return null;
      await start();
      if (wanted && !wanted()) return null;
      engine.postMessage('setoption name MultiPV value ' + lines);
      engine.postMessage(position);
      now = wanted;
      const out = await ask(go, /^bestmove/, maxMs).finally(() => { now = null; });
      return wanted && !wanted() ? null : out;
    } catch (e) {
      // 止まったエンジンは捨てて、次は起動からやり直す
      try { engine?.terminate(); } catch { /* 何もしない */ }
      engine = null;
      throw e;
    }
  });
  queue = job.catch(() => {});
  return job;
}

// 局面を ms ミリ秒調べる。同時に頼まれても1つずつ順に調べる
export async function analyze(sfen, ms, wanted = null) {
  const out = await request('position sfen ' + sfen, 'go movetime ' + ms, 1, ms + 12000, wanted);
  if (!out) return null;
  const r = parseInfo(out);
  if (!r) throw new Error('エンジンが答えを出せませんでした');
  return r;
}

// 対局の相手の手を考える。moves：初手からの手（千日手が分かるように、手順ごと渡す）
export async function candidates(moves, { nodes, ms, lines }, wanted = null) {
  const position = 'position startpos' + (moves.length ? ' moves ' + moves.join(' ') : '');
  const out = await request(position, nodes ? 'go nodes ' + nodes : 'go movetime ' + ms, lines, (ms || 0) + 20000, wanted);
  if (!out) return null;
  const list = parseCandidates(out);
  if (list.length) return list;
  const best = out.at(-1).split(' ')[1];
  return /^(resign|win|none)$/.test(best) ? [] : [{ usi: best, cp: 0, mate: null }];
}

// 要らなくなった仕事の途中なら、すぐ切り上げさせる
export function dropUnwanted() {
  if (engine && now && !now()) engine.postMessage('stop');
}
