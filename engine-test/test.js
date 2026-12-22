// エンジンの動作確認。やねうら王に初期局面から自分どうしで指させて、速さを測る。
const $ = (id) => document.getElementById(id);
const say = (t) => { $('log').textContent += t + '\n'; };
const state = (t, kind = '') => { $('state').textContent = t; $('state').className = kind; };
const lines = [];
let engine = null;

window.addEventListener('error', (e) => say('エラー：' + (e.message || e.type)));
window.addEventListener('unhandledrejection', (e) => say('エラー：' + (e.reason?.message || e.reason)));

const limit = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}が${ms / 1000}秒たっても終わりません`)), ms))]);

function ask(cmd, until, ms, what) {
  const from = lines.length;
  engine.postMessage(cmd);
  return limit(new Promise((ok) => {
    const look = () => {
      for (let i = from; i < lines.length; i++) if (until.test(lines[i])) return ok(lines.slice(from, i + 1));
      setTimeout(look, 10);
    };
    look();
  }), ms, what);
}

const num = (l, k) => +(l?.match(new RegExp(`\\b${k} (\\d+)`))?.[1] || 0);
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function measure(threads, moves, count) {
  engine.postMessage(`setoption name Threads value ${threads}`);
  await ask('isready', /^readyok/, 20000, '準備');
  const nps = [], depth = [];
  for (let k = 0; k < count; k++) {
    engine.postMessage('position startpos' + (moves.length ? ' moves ' + moves.join(' ') : ''));
    const out = await ask('go movetime 1000', /^bestmove/, 15000, '考える処理');
    const info = out.filter((l) => / nps /.test(l)).pop();
    nps.push(num(info, 'nps')); depth.push(num(info, 'depth'));
    moves.push(out[out.length - 1].split(' ')[1]);
    state(`測っています…（${threads}本で ${k + 1}/${count}）`);
  }
  say(`${threads}本で考えたとき：毎秒 ${Math.round(mid(nps) / 1000)}千局面、${mid(depth)}手先まで`);
}

$('run').addEventListener('click', async () => {
  $('run').disabled = true;
  $('log').textContent = '';
  say('端末：' + navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''));
  say(`特別な設定：${window.crossOriginIsolated ? '効いている' : '効いていない'}／CPU ${navigator.hardwareConcurrency || '?'}本`);
  try {
    if (typeof SharedArrayBuffer === 'undefined') throw new Error('このブラウザでは、エンジンに必要な部品（SharedArrayBuffer）が使えません');
    state('エンジンを起動しています…');
    const t = performance.now();
    engine = await limit(YaneuraOu_K_P(), 30000, '起動');
    engine.addMessageListener((l) => lines.push(l));
    await ask('usi', /^usiok/, 20000, 'あいさつ');
    for (const o of ['USI_Hash value 32', 'PvInterval value 0', 'BookFile value no_book']) engine.postMessage('setoption name ' + o);
    await ask('isready', /^readyok/, 20000, '準備');
    say(`起動：${((performance.now() - t) / 1000).toFixed(1)}秒`);
    const moves = [];
    await measure(1, moves, 8);
    await measure(2, moves, 8);
    state('動きました', 'good');
  } catch (e) {
    say('止まったところ：' + (e?.message || e));
    state('動きませんでした', 'bad');
  }
  say('この画面を写真に撮って、チャットに送ってください');
});
