// 将棋エンジン（やねうら王のブラウザ版）を動かす係。初めて使うときに読み込む。
export const engineReady = () => window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';

const FILE = 'engine/yaneuraou.k-p.js';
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
  for (const o of ['USI_Hash value 32', `Threads value ${threads}`, 'PvInterval value 0', 'BookFile value no_book']) {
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

let now = null; // 今調べている仕事の wanted

// 局面を ms ミリ秒調べる。同時に頼まれても1つずつ順に調べる
// wanted：まだ答えが要るか。要らなくなった仕事は飛ばし、dropUnwanted で途中でも切り上げて null を返す
export function analyze(sfen, ms, wanted = null) {
  const job = queue.then(async () => {
    try {
      await start();
      if (wanted && !wanted()) return null;
      engine.postMessage('position sfen ' + sfen);
      now = wanted;
      const out = await ask('go movetime ' + ms, /^bestmove/, ms + 12000).finally(() => { now = null; });
      if (wanted && !wanted()) return null;
      const r = parseInfo(out);
      if (!r) throw new Error('エンジンが答えを出せませんでした');
      return r;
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

// 要らなくなった仕事の途中なら、すぐ切り上げさせる
export function dropUnwanted() {
  if (engine && now && !now()) engine.postMessage('stop');
}
