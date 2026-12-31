import * as S from './shogi.js';
import * as R from './review.js';
import * as D from './data.js';
import { BoardView, pieceEl } from './board.js?v=5';
import { engineReady, analyze, candidates, dropUnwanted } from './engine.js';
import * as W from './why.js?v=2';
import * as P from './play.js?v=4';
import { lineOf, explain } from './explain.js';
import { drawHomeBoard, SCENE } from './home.js';
import { toUsi } from './memo.js';

const $ = (id) => document.getElementById(id);

// アイコンから開いたとき、画面が時計の分だけ短くなって下が空く（ポーカーと同じ見分け方）。空いた分は style.css で盤に回す
const fitBottom = () => document.body.classList.toggle('short', !!navigator.standalone && screen.height - innerHeight >= 40);
fitBottom();
addEventListener('resize', fitBottom);
const PROMOTED = { P: '+P', L: '+L', N: '+N', S: '+S', B: '+B', R: '+R' };
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const app = {
  mode: null,            // 'home' | 'chapters' | 'setup' | 'free' | 'review' | 'look' | 'why' | 'play'（対局中） | 'over'（対局後） | 'report'（振り返り）
  books: {},
  records: [],
  stats: new Map(),
  settings: { learnedAfter: 3 },
  pos: S.initialPosition(),
  history: [],           // { pos, move, text }
  legal: [],
  selected: null,        // { kind:'board', sq } | { kind:'hand', piece }
  hint: null,
  good: null,            // 正解した手の行き先（次の手が指されるまで緑に光らせる）
  arrows: null,          // 盤に描く矢印 [{ move, kind: 'mine'|'best' }]（振り返り）
  busy: false,           // 相手の手や咎め方を流している間は触れない
  session: null,
  chapterKey: null,
  volume: null,          // 章の画面で開いている巻
  back: 'home',          // 盤から「戻る」先
  startLast: null,       // 問題図の最後の手 { to, text }（初手から始まるときは null）
  pendingPromote: null,
};

const view = new BoardView(
  { board: $('board'), files: $('files'), ranks: $('ranks'), handTop: $('hand-top'), handBottom: $('hand-bottom') },
  { onSquare, onHand },
);

// ================= メニュー =================

function allChapters() {
  return Object.entries(app.books)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, tree]) => ({ key, tree, volume: tree.volume, name: `第${tree.chapter}章`, label: `${tree.volume}巻 第${tree.chapter}章`, title: tree.title }));
}

// 進み具合の帯：覚えた・覚えかけ・前回まちがい（残りの地の色が、まだ）
function progressBar(sum) {
  const bar = el('span', 'ch-bar');
  for (const [k, n] of [['learned', sum.learned], ['learning', sum.learning], ['wrong', sum.lastWrong]]) {
    if (n) bar.append(Object.assign(el('span', k), { style: `width:${(n / sum.total) * 100}%` }));
  }
  return bar;
}

// ホームと章の画面を、今のデータで描き直す
function renderMenus(note) {
  const chs = allChapters().map((c) => ({ ...c, sum: R.chapterSummary(c.tree, c.key, app.stats) }));
  const go = R.continueFrom(chs.map((c) => ({ key: c.key, left: c.sum.total - c.sum.learned })), app.records);
  renderHome(chs, go);
  renderChapters(chs, go);

  const pend = D.pendingCount();
  const notes = [];
  if (!D.hasToken()) notes.push('鍵がまだ入っていないので、本の章は読めません');
  else if (chs.length === 0) notes.push('本の章はまだありません');
  if (note) notes.push(note);
  if (pend) notes.push(`まだ送っていない記録が ${pend} 件あります${D.sendError() ? `（${D.sendError()}）` : ''}`);
  setNote(notes.join('\n'));
}

function setNote(text) {
  document.querySelectorAll('.data-note').forEach((d) => { d.textContent = text; });
}

function renderHome(chs, go) {
  const cont = $('btn-continue');
  cont.hidden = !go;
  if (go) {
    const c = chs.find((x) => x.key === go.key);
    cont.replaceChildren(
      el('span', 'entry-kind', `${go.first ? '本をはじめる' : '本の続き'}　${c.label}`),
      el('span', 'entry-name', c.title || c.label),
      el('span', 'entry-sub', `覚えた ${c.sum.learned}／${c.sum.total}`),
    );
    cont.onclick = () => startReview(c.key, null, 'home');
  }
  const sum = { total: 0, learned: 0, learning: 0, lastWrong: 0 };
  for (const c of chs) for (const k in sum) sum[k] += c.sum[k];
  $('btn-review').disabled = !chs.length;
  const sub = $('review-sub');
  sub.replaceChildren(`覚えた ${sum.learned}／${sum.total}`);
  if (sum.lastWrong) sub.append(el('span', 'ch-wrong', `まちがい ${sum.lastWrong}`));
  $('review-bar').replaceChildren(...progressBar(sum).childNodes);
}

function renderChapters(chs, go) {
  const vols = [...new Set(chs.map((c) => c.volume))];
  // はじめに開くのは、続きの章がある巻
  if (!vols.includes(app.volume)) app.volume = chs.find((c) => c.key === go?.key)?.volume ?? null;
  $('volumes').replaceChildren(...vols.map((v) => {
    const inVol = chs.filter((c) => c.volume === v);
    const n = (k) => inVol.reduce((a, c) => a + c.sum[k], 0);
    const b = Object.assign(el('button', v === app.volume ? 'on' : ''), { type: 'button' });
    b.append(el('span', '', `${v}巻`), el('span', 'vol-sum', `${n('learned')}／${n('total')}`));
    b.addEventListener('click', () => { app.volume = v; renderChapters(chs, go); $('chapters').scrollTop = 0; });
    return b;
  }));
  $('chapters').replaceChildren(...chs.filter((c) => c.volume === app.volume).map((ch) => {
    const { sum } = ch;
    const b = Object.assign(el('button', 'chapter'), { type: 'button' });
    const line = el('span', 'ch-head');
    line.append(el('span', 'ch-no', ch.name), el('span', 'ch-title', ch.title || ''));
    if (sum.lastWrong) line.append(el('span', 'ch-wrong', `まちがい ${sum.lastWrong}`));
    line.append(el('span', 'ch-sum', sum.learned === sum.total ? '覚えた' : `${sum.learned}／${sum.total}`));
    b.append(line, progressBar(sum));
    b.addEventListener('click', () => startReview(ch.key));
    const li = el('li');
    li.append(b);
    return li;
  }));
}

async function loadAll() {
  const inMenu = () => app.mode === 'home' || app.mode === 'chapters';
  if (inMenu()) setNote('読み込み中…');
  const [{ books, note: n1 }, settings] = await Promise.all([D.loadBooks(), D.loadSettings()]);
  app.books = books;
  app.settings = settings;
  await D.sendPending();
  const { records, note: n2 } = await D.loadRecords();
  countRecords(records);
  if (inMenu()) renderMenus(D.hasToken() ? (n1 || n2) : n2);
  if (app.mode === 'setup') renderSetup();
}

function showScreen(name) {
  for (const n of ['home', 'chapters', 'setup', 'game']) $(`screen-${n}`).hidden = n !== name;
}

// ホームか章の画面へ。盤から戻ったときは、データも読み直す
function goMenu(name) {
  const reload = !['home', 'chapters', 'setup'].includes(app.mode);
  app.mode = name;
  app.session = null;
  leaveGame();
  showScreen(name);
  if (name === 'home') renderPlayEntry();
  if (!reload) return;
  renderMenus();
  loadAll();
}

// ================= 盤の画面（共通） =================

function targets() {
  const sel = app.selected;
  if (!sel) return new Set();
  return new Set(app.legal.filter((m) =>
    sel.kind === 'board' ? m.from === sel.sq : (m.drop && m.piece === sel.piece),
  ).map((m) => m.to));
}

function lastMove() {
  if (app.history.length) return app.history[app.history.length - 1].move;
  return app.startLast ? { to: app.startLast.to } : null;
}

let shown = -1; // 前に描いたときの手数。1手だけ進んだときに駒をすべらせる

function render() {
  const last = lastMove();
  const n = app.history.length;
  const slide = n === shown + 1 && n > 0 ? last : null;
  shown = n;
  view.render(app.pos, {
    selected: app.selected?.kind === 'board' ? app.selected.sq : null,
    handSelected: app.selected?.kind === 'hand' ? { c: app.pos.turn, t: app.selected.piece } : null,
    targets: targets(),
    last: last && !app.arrows ? last.to : null,
    lastFrom: app.arrows ? null : last?.from ?? null,
    arrows: app.arrows,
    names: app.mode === 'report' ? ['自分', '相手'] : null,
    good: app.good,
    slide,
    hint: app.hint,
    showTurn: app.legal.length > 0 && app.mode !== 'over',
  });
  const side = app.pos.turn === S.SENTE ? '▲先手' : '△後手';
  const st = $('status');
  st.classList.remove('check');
  if (app.mode === 'free' && app.legal.length === 0) {
    st.textContent = `まで${app.history.length}手で${app.pos.turn === S.SENTE ? '△後手' : '▲先手'}の勝ち`;
  } else if (app.legal.length && S.inCheck(app.pos)) {
    st.textContent = `${side}の番（王手）`;
    st.classList.add('check');
  } else {
    st.textContent = `${side}の番`;
  }
  if (game && ['play', 'over', 'report'].includes(app.mode)) gameStatus(st);
  const k = $('kifu');
  k.replaceChildren();
  app.history.forEach((h, i) => {
    const li = document.createElement('li');
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = i + 1;
    li.append(no, h.text);
    k.appendChild(li);
  });
  $('btn-undo').disabled = app.history.length === 0;
  $('btn-look').disabled = app.history.length === 0;
  $('btn-why').hidden = !(app.mode === 'review' && app.session?.misses.length);
  renderQuestionFlow();
}

// 盤の下に、本のどの問題の流れにいるかを出す。長いときは最後の3つだけ
function renderQuestionFlow() {
  const trail = app.mode === 'review' && app.session ? app.session.questionTrail : [];
  const el = $('qflow');
  el.replaceChildren();
  if (!trail.length) return;
  const shown = trail.slice(-3);
  if (trail.length > 3) el.append('… → ');
  shown.forEach((q, i) => {
    if (i) el.append(' → ');
    const last = i === shown.length - 1;
    el.append(Object.assign(document.createElement('span'), { className: last ? 'now' : '', textContent: `問${q}` }));
  });
}

function setMessage(text, kind = '') {
  const m = $('message');
  m.className = 'message' + (kind ? ' ' + kind : '');
  m.replaceChildren();
  if (typeof text === 'string') m.textContent = text;
  else m.append(...text);
}

function pushMove(move) {
  app.good = null;
  const text = S.moveToKifu(app.pos, move, lastMove(), app.legal);
  app.history.push({ pos: app.pos, move, text });
  app.pos = S.applyMove(app.pos, move);
  app.legal = S.legalMoves(app.pos);
  app.selected = null;
}

function onSquare(i) {
  if (app.busy || app.pendingPromote || ['home', 'chapters', 'why', 'look', 'over', 'report'].includes(app.mode)) return;
  if (app.mode === 'play' && app.pos.turn !== game.me) return;
  if (app.mode === 'review' && !app.session.myTurn) return;
  const sel = app.selected;
  const p = app.pos.board[i];
  if (sel && targets().has(i)) {
    const cands = app.legal.filter((m) =>
      m.to === i && (sel.kind === 'board' ? m.from === sel.sq : (m.drop && m.piece === sel.piece)),
    );
    if (cands.length === 1) userMove(cands[0]);
    else askPromote(cands);
    return;
  }
  if (p && p.c === app.pos.turn && !(sel?.kind === 'board' && sel.sq === i)) app.selected = { kind: 'board', sq: i };
  else app.selected = null;
  render();
}

function onHand(c, t) {
  if (app.busy || app.pendingPromote || ['why', 'look', 'over', 'report'].includes(app.mode) || c !== app.pos.turn) return;
  if (app.mode === 'play' && c !== game.me) return;
  if (app.mode === 'review' && !app.session.myTurn) return;
  const same = app.selected?.kind === 'hand' && app.selected.piece === t;
  app.selected = same ? null : { kind: 'hand', piece: t };
  render();
}

function askPromote(cands) {
  const yes = cands.find((m) => m.promote);
  const no = cands.find((m) => !m.promote);
  app.pendingPromote = { yes, no };
  $('btn-promote').replaceChildren(pieceEl(PROMOTED[yes.piece], S.SENTE));
  $('btn-nopromote').replaceChildren(pieceEl(no.piece, S.SENTE));
  $('promote').hidden = false;
}

function closePromote(move) {
  $('promote').hidden = true;
  app.pendingPromote = null;
  if (move) userMove(move);
  else { app.selected = null; render(); }
}

function userMove(move) {
  if (app.mode === 'free') {
    pushMove(move);
    researchMoved();
  } else if (app.mode === 'play') {
    playMove(move);
  } else {
    reviewAnswer(move);
  }
}

// 盤の下のボタンの列を切り替える
function showControls(name) {
  for (const n of ['free', 'review', 'look', 'why', 'play', 'over', 'report']) $(`controls-${n}`).hidden = n !== name;
  $('screen-game').classList.toggle('report', name === 'report'); // 振り返りは、盤のまわりの並べ方が違う
  $('report').hidden = name !== 'report';
}

// 見出しの2行目。長いときは、いちばん長い部分（章の名前など）を右へ分けて、真ん中の行灯に重ならないようにする
let titleText = '';
function setTitle(text) {
  titleText = text;
  const parts = text.split('　').filter(Boolean);
  const right = parts.join('　').length > 11 ? parts.filter((p) => !/^\d巻/.test(p)).reduce((a, b) => (b.length > a.length ? b : a), '') : null;
  $('game-title').replaceChildren(
    el('span', '', parts.filter((p) => p !== right).join('　')),
    el('span', '', right || ''),
  );
}

function setBack(name) {
  app.back = name;
  $('btn-back').textContent = name === 'home' ? '‹ ホーム' : '‹ 章を選ぶ';
}

function startBoard(mode, bottom, start = null) {
  app.mode = mode;
  app.pos = start ? start.pos : S.initialPosition();
  app.startLast = start?.name ? { to: start.lastTo, text: start.last } : null;
  app.history = [];
  app.good = null;
  app.arrows = null;
  shown = -1;
  app.legal = S.legalMoves(app.pos);
  app.selected = null;
  app.hint = null;
  app.busy = false;
  view.setBottom(bottom);
  showControls(mode);
  look = null;
  $('btn-again').hidden = true;
  $('btn-first').hidden = true;
  showScreen('game');
}

// ================= 研究（自由に指して、エンジンに聞く） =================

const RESEARCH_MS = 2000;
const DEEP_MS = 10000; // 「じっくり」で調べる時間
let study = null; // { base: 始めの局面, me, names, seen: 調べた局面 → 結果, job, keep: 帰る先 }

function startFree() {
  setBack('home');
  app.session = null;
  setTitle('研究');
  openResearch({ pos: S.initialPosition(), history: [], startLast: null, me: S.SENTE, names: ['先手', '後手'], keep: null });
}

// 見直している局面から始める
function researchFromLook() {
  const s = app.session;
  const at = { pos: app.pos, history: app.history, startLast: app.startLast };
  const keep = { look, back: app.back, title: titleText, again: $('btn-again').hidden, first: $('btn-first').hidden };
  $('btn-back').textContent = '‹ 復習に戻る';
  setTitle(`研究　${keep.title}`);
  openResearch({ ...at, me: s.me, names: ['四間飛車', '居飛車'], keep });
}

function openResearch({ pos, history, startLast, me, names, keep }) {
  study = { base: { pos, history, startLast }, me, names, seen: new Map(), job: 0, keep };
  startBoard('free', me);
  $('research').hidden = false;
  resetResearch();
}

function resetResearch() {
  Object.assign(app, study.base, { history: [...study.base.history], legal: S.legalMoves(study.base.pos), selected: null });
  shown = app.history.length;
  researchMoved();
}

// 局面が変わったら、描き直して調べる
function researchMoved() {
  render();
  setMessage('');
  $('btn-reset').disabled = app.pos === study.base.pos;
  const r = study.seen.get(S.toSfen(app.pos));
  if (!app.legal.length || !engineReady() || r) {
    study.job++; // 前の局面を調べていたらやめる
    dropUnwanted();
    return showResearch(r);
  }
  return think(RESEARCH_MS);
}

// 今の局面を ms ミリ秒調べて出す。じっくり調べる間は、前の結果を残して残りの秒を出す
async function think(ms) {
  const st = study;
  const job = ++st.job;
  const wanted = () => study === st && st.job === job;
  dropUnwanted();
  const key = S.toSfen(app.pos);
  const deep = ms === DEEP_MS;
  const before = st.seen.get(key);
  showResearch(before);
  $('btn-deep').disabled = deep;
  let timer;
  try {
    const r = await W.studyPosition(app.pos, lastMove(), st.me, (sfen, t) => {
      if (deep && wanted()) {
        const end = Date.now() + t;
        const tick = () => { if (wanted()) $('btn-deep').textContent = `あと${Math.max(1, Math.ceil((end - Date.now()) / 1000))}秒`; };
        tick();
        timer = setInterval(tick, 250);
      }
      return analyze(sfen, t, wanted);
    }, ms);
    if (r) st.seen.set(key, { ...r, deep });
    if (r && wanted()) showResearch(st.seen.get(key));
  } catch (e) { if (wanted()) showResearch(before, e.message); }
  finally { clearInterval(timer); }
}

function showResearch(r, error) {
  const box = $('research');
  const n = app.history.length;
  $('btn-deep').textContent = 'じっくり';
  $('btn-deep').disabled = !app.legal.length || !engineReady() || !!r?.deep;
  const top = el('div', 'rs-top');
  top.append(el('span', 'rs-last', n ? `${n}手目 ${app.history[n - 1].text}` : app.startLast?.text || '開始局面'));
  const next = el('div', 'rs-next');
  if (!app.legal.length) next.append('詰みです');
  else if (!engineReady()) next.append('いまはエンジンを使えません。アプリを開き直すと使えることがあります。');
  else if (error) {
    const b = Object.assign(el('button', 'rs-move', 'もう一度調べる'), { type: 'button' });
    b.addEventListener('click', () => think(RESEARCH_MS));
    next.append(el('span', 'why-error', error), b);
  } else if (!r) next.append(el('span', 'rs-wait', '調べています…'));
  else {
    top.append(el('span', 'rs-side', W.sideText(r, study.names)), el('span', 'why-score ' + (r.score >= 0 ? 'plus' : 'minus'), W.scoreText(r)));
    const [best, ...rest] = r.steps;
    if (best) {
      const b = Object.assign(el('button', 'rs-move', best.text.replace('　', '')), { type: 'button' });
      b.addEventListener('click', () => { pushMove(best.move); researchMoved(); });
      next.append(el('span', 'rs-label' + (r.deep ? ' deep' : ''), r.deep ? '10秒' : 'おすすめ'), b, el('span', 'rs-line', rest.map((x) => x.text.replace('　', '')).join(' ')));
    }
  }
  box.replaceChildren(top, next);
}

// 研究を終える。復習や振り返りから来たときは、見ていた所に帰る
function closeResearch() {
  const { keep, base } = study;
  leaveResearch();
  if (!keep) return goMenu('home');
  if (keep.report) return backToReport(keep.report);
  setBack(keep.back);
  setTitle(keep.title);
  $('btn-again').hidden = keep.again;
  $('btn-first').hidden = keep.first;
  showControls('look');
  Object.assign(app, { mode: 'look', startLast: base.startLast, selected: null });
  look = keep.look;
  showLook();
}

function leaveResearch() {
  study = null;
  $('research').hidden = true;
  dropUnwanted();
}

$('btn-deep').addEventListener('click', () => think(DEEP_MS));
$('btn-research').addEventListener('click', researchFromLook);

// ================= 本の復習 =================

// 記録を数え直す：枝ごとの状態と、覚えた手
function countRecords(records) {
  app.records = records;
  app.stats = R.aggregate(records, app.settings.learnedAfter);
  app.known = R.knownMoves(records, app.books, app.settings.learnedAfter);
}

// leaf を渡すと、その枝を初手から（「初手から」ボタン）
// back：「戻る」で帰る画面
async function startReview(key, leaf = null, back = 'chapters') {
  setBack(back);
  const tree = app.books[key];
  app.chapterKey = key;
  const s = new R.Session(tree, key, app.stats, Math.random, leaf ? { leaf } : { known: app.known });
  app.session = s;
  startBoard('review', s.me, s.start);
  for (const h of s.history) pushMove(h.move); // 覚えていて飛ばした所
  $('btn-first').hidden = !s.skipped;
  const ch = allChapters().find((c) => c.key === key);
  setTitle([ch.label, ch.title, s.start.name].filter(Boolean).join('　'));
  $('btn-again').textContent = s.start.name ? '次の問題' : 'もう一回';
  render();
  if (s.skipped) {
    app.busy = true;
    setMessage(`覚えた${s.skipped}手は飛ばしました`, 'muted');
    await wait(900);
    if (app.session !== s) return;
  }
  await reviewStep(s);
}

// 相手の番なら指して、自分の番まで進める
async function reviewStep(s) {
  while (!s.done && !s.myTurn) {
    app.busy = true;
    if (!s.inMistake) setMessage('相手の番…', 'muted');
    await wait(450);
    if (app.session !== s) return;
    const { move, node, mistake } = s.autoMove();
    pushMove(move);
    render();
    if (mistake) {
      setMessage(`もし ${node.kifu} と指したら…（本の失敗例）`, 'wrong');
      await wait(1400);
      if (app.session !== s) return;
    }
  }
  app.busy = false;
  if (s.done) return finishReview(s);
  if (s.tries > 0) return setMessage('違います。もう一度', 'wrong');
  // 直前の手を添えて聞く
  const n = app.history.length;
  const prev = n ? app.history[n - 1].text : app.startLast?.text;
  const ask = s.quizTurn ? '居飛車番です。次の一手は？' : '次の一手は？';
  setMessage(prev ? [el('span', 'prev', prev), ask] : ask, 'ask');
}

async function reviewAnswer(move) {
  const s = app.session;
  $('btn-first').hidden = true; // 答え始めたら、やり直しの入口は出さない
  const res = s.answer(move);
  if (res.result === 'correct') {
    pushMove(move);
    app.good = move.to;
    render();
    if (!s.done) {
      app.busy = true;
      setMessage('正解！', 'good');
      await wait(500);
    }
    return reviewStep(s);
  }
  app.selected = null;
  app.busy = true;
  render();
  if (res.refute) await showRefutation(res.refute, s);
  if (app.session !== s) return;
  if (res.result === 'retry') {
    app.busy = false;
    render();
    const again = s.quizTurn ? 'もう一度（居飛車番）' : 'もう一度';
    setMessage(`${res.refute ? '本の失敗例です。' : res.other ? '本の別の手順の手です。答えは別の手。' : '違います。'}${again}`, 'wrong');
    return;
  }
  // 2回目も違った：正解を見せて進む
  const node = res.node;
  const m = R.moveFromUsi(app.pos, node.usi);
  app.hint = m.drop ? { to: m.to, drop: m.piece } : { from: m.from, to: m.to };
  render();
  setMessage(`正解は ${node.kifu}`, 'wrong');
  await wait(1500);
  if (app.session !== s) return;
  app.hint = null;
  s.playCorrect();
  pushMove(m);
  render();
  await wait(300);
  return reviewStep(s);
}

// 失敗例の手から、本の咎め方を盤で流して、元に戻す
async function showRefutation(line, s) {
  const saved = { pos: app.pos, history: app.history, legal: app.legal };
  app.history = [...app.history];
  for (let k = 0; k < line.length; k++) {
    if (app.session !== s) return;
    const m = R.moveFromUsi(app.pos, line[k].usi);
    if (!m) break;
    pushMove(m);
    render();
    setMessage(k === 0 ? `${line[k].kifu} は本の失敗例` : `本では ${line[k].kifu}`, 'wrong');
    await wait(k === 0 ? 900 : 800);
  }
  await wait(500);
  Object.assign(app, saved);
}

function finishReview(s) {
  const rec = s.record();
  const pr = R.progressAfter(app.stats, rec, app.settings.learnedAfter);
  D.saveRecord(rec);
  const miss = rec.moves.filter((m) => !m.ok).length;
  const what = s.start.name ? 'この問題' : 'この枝';
  const where = s.missedQ.length ? `：${s.missedQ.map((q) => `問${q}`).join('・')}` : '';
  if (miss) setMessage(`${what}は終わりです（${miss}手まちがえた${where}）`, 'muted');
  else {
    // ●●○：続けてノーミスの回数
    const dots = el('span', 'dots', '●'.repeat(Math.min(pr.streak, app.settings.learnedAfter)) + '○'.repeat(pr.left));
    setMessage(['ノーミス！', dots, pr.justLearned ? `${what}を覚えました` : pr.left ? `あと${pr.left}回で「覚えた」` : '覚えています'], 'good');
  }
  $('btn-again').hidden = false;
  // 記録をすぐ数え直して、送れるなら送る
  D.loadRecords().then(({ records }) => countRecords(records));
  D.sendPending();
}

// ================= 戻って見る（見るだけ。答えや記録は変わらない） =================

let look = null; // { n: 見ている手数, saved: 帰る先 }

function openLook() {
  if (app.mode !== 'review' || app.busy || !app.history.length) return;
  const m = $('message');
  look = {
    mode: app.mode,
    n: app.history.length - 1,
    saved: { pos: app.pos, history: app.history, legal: app.legal, good: app.good },
    message: { className: m.className, nodes: [...m.childNodes] },
  };
  app.mode = 'look';
  app.selected = null;
  app.good = null;
  showControls('look');
  showLook();
}

function moveLook(d) {
  if (!look) return;
  look.n = Math.max(0, look.n + d);
  if (look.n >= look.saved.history.length) closeLook();
  else showLook();
}

function showLook() {
  const all = look.saved.history;
  app.pos = all[look.n].pos;
  app.history = all.slice(0, look.n);
  app.legal = S.legalMoves(app.pos);
  render();
  $('btn-look-prev').disabled = look.n === 0;
  setMessage([el('span', 'no', `見直し中 ${look.n}/${all.length}手`), look.n ? all[look.n - 1].text : app.startLast?.text || '開始局面']);
}

function closeLook() {
  if (!look) return;
  const { saved, message, mode } = look;
  look = null;
  Object.assign(app, saved, { mode });
  showControls(mode);
  render();
  $('message').className = message.className;
  $('message').replaceChildren(...message.nodes);
}

$('btn-look').addEventListener('click', openLook);
$('btn-look-prev').addEventListener('click', () => moveLook(-1));
$('btn-look-next').addEventListener('click', () => moveLook(1));
$('btn-look-back').addEventListener('click', closeLook);

// ================= なぜ？（間違えた手と本の手を比べる） =================

const why = { at: 0, replay: null, saved: null };

function openWhy(i) {
  const s = app.session;
  if (!s?.misses.length) return;
  why.at = i;
  $('why-sheet').hidden = false;
  renderWhy(s);
  const miss = s.misses[i];
  if (!engineReady()) return;
  if (!miss.result && !miss.running) runWhy(s, miss);
}

async function runWhy(s, miss) {
  miss.running = true;
  miss.error = null;
  miss.rows = [];
  const show = () => { if (app.session === s && !$('why-sheet').hidden && s.misses[why.at] === miss) renderWhy(s); };
  show();
  try {
    for (const m of [...miss.wrong, miss.book]) {
      miss.rows.push(await W.studyMove(miss.pos, miss.prev, m, s.me, analyze));
      show();
    }
    miss.result = miss.rows;
  } catch (e) { miss.error = e.message; }
  miss.running = false;
  show();
}

// その問題の「本の狙い」（ある章だけ）
function aimOf(s, miss) {
  const q = miss.q ?? s.start?.name?.replace(/^問/, '');
  return q ? s.tree?.aims?.[q] : null;
}

const missName = (m) => (m.q ? `問${m.q}` : `${m.no}手目`);

function renderWhy(s) {
  const miss = s.misses[why.at];
  const tabs = $('why-tabs');
  tabs.replaceChildren();
  if (s.misses.length > 1) {
    s.misses.forEach((m, i) => {
      const b = el('button', i === why.at ? 'on' : '', missName(m));
      b.type = 'button';
      b.addEventListener('click', () => openWhy(i));
      tabs.append(b);
    });
  }
  const body = $('why-body');
  body.replaceChildren();
  const moves = [...miss.wrong, miss.book];
  const aim = aimOf(s, miss);
  const best = '本の手';
  if (aim) {
    const box = el('div', 'why-aim');
    box.append(el('div', 'why-kind', `本の狙い${miss.q ? `（問${miss.q}）` : ''}`), el('p', '', aim));
    body.append(box);
  }
  if (!engineReady()) {
    body.append(el('p', 'why-note', 'いまはエンジンを使えないので、手の比較は出せません。アプリを開き直すと使えることがあります。'));
    return;
  }
  if (miss.result) {
    const book = miss.result[miss.result.length - 1];
    const texts = miss.wrong.map((_, k) => W.verdict(miss.result[k], book, miss.mine));
    body.append(el('p', 'why-verdict', texts[texts.length - 1]));
  }
  moves.forEach((m, k) => {
    const isBook = k === moves.length - 1;
    const r = miss.rows?.[k];
    const card = el('div', 'why-card' + (isBook ? ' book' : ''));
    const head = el('div', 'why-head');
    head.append(el('span', 'why-kind', isBook ? best : 'あなたの手'), el('b', '', S.moveToKifu(miss.pos, m, miss.prev)));
    if (r) head.append(el('span', 'why-score ' + (r.score >= 0 ? 'plus' : 'minus'), W.scoreText(r)));
    card.append(head);
    if (r) {
      card.append(el('div', 'why-side', W.sideText(r)));
      const line = el('div', 'why-line');
      for (const x of r.steps.slice(1)) line.append(el('span', '', x.text.replace('　', '')), ' ');
      card.append(line);
      const b = el('button', 'why-see', '盤で見る');
      b.type = 'button';
      b.addEventListener('click', () => openReplay(r, isBook ? best : 'あなたの手'));
      card.append(b);
    } else if (!miss.error) card.append(el('div', 'why-side', '調べています…'));
    body.append(card);
  });
  if (miss.error) {
    body.append(el('p', 'why-error', miss.error));
    const b = el('button', 'why-see', 'もう一度調べる');
    b.type = 'button';
    b.addEventListener('click', () => runWhy(s, miss));
    body.append(b);
  }
  body.append(el('p', 'why-note', '点数は四間飛車から見た形勢です（＋なら四間飛車がよい）。短い時間で調べた目安です。正解は本で決めています。'));
}

// 読み筋を盤で1手ずつ見る。終わったら元の問題の局面に戻す
function openReplay(r, label) {
  why.saved = { mode: app.mode, pos: app.pos, history: app.history, legal: app.legal, startLast: app.startLast, selected: null, msg: [...$('message').childNodes], cls: $('message').className };
  why.replay = { r, label, n: 1 };
  app.mode = 'why';
  app.selected = null;
  $('why-sheet').hidden = true;
  showControls('why');
  showReplay();
}

function showReplay() {
  const { r, label, n } = why.replay;
  const base = r.steps[0];
  const miss = app.session.misses[why.at];
  app.pos = n < r.steps.length ? r.steps[n].pos : r.end;
  if (n === 0) app.pos = base.pos;
  app.history = r.steps.slice(0, n);
  app.startLast = miss.prev ? { to: miss.prev.to, text: '' } : null;
  app.legal = S.legalMoves(app.pos);
  render();
  $('btn-why-prev').disabled = n === 0;
  $('btn-why-next').disabled = n === r.steps.length;
  const no = el('span', 'no', `${label} ${n}/${r.steps.length}`);
  setMessage([no, n ? r.steps[n - 1].text : '問題の局面']);
}

function closeReplay() {
  const v = why.saved;
  if (!v) return;
  why.saved = why.replay = null;
  Object.assign(app, { mode: v.mode, pos: v.pos, history: v.history, legal: v.legal, startLast: v.startLast, selected: null });
  showControls(v.mode);
  render();
  $('message').className = v.cls;
  $('message').replaceChildren(...v.msg);
  $('why-sheet').hidden = false;
}

$('btn-why').addEventListener('click', () => { if (!app.busy) openWhy(app.session.misses.length - 1); });
const closeWhy = () => { $('why-sheet').hidden = true; };
$('btn-why-close').addEventListener('click', closeWhy);
$('why-sheet').addEventListener('click', (e) => { if (e.target === $('why-sheet')) closeWhy(); });
$('btn-why-prev').addEventListener('click', () => { why.replay.n--; showReplay(); });
$('btn-why-next').addEventListener('click', () => { why.replay.n++; showReplay(); });
$('btn-why-back').addEventListener('click', closeReplay);

// ================= 対局 =================

// 対局1つ分。{ level, me, opening: 'book'|'free', pick: 選んだ章（null＝どれか）, key: 相手が使う章,
//   undos, startedAt, end: { winner, reason } | null, review: 振り返りの結果 { scores, picks } }
let game = null;
let indexes = { books: null, map: new Map() };

const bookIndexOf = (key) => {
  if (indexes.books !== app.books) indexes = { books: app.books, map: new Map() };
  if (!indexes.map.has(key)) indexes.map.set(key, P.bookIndex(app.books[key]));
  return indexes.map.get(key);
};
const usis = () => app.history.map((h) => toUsi(h.move));

function leaveGame() {
  game = null;
  dropUnwanted();
}

function renderPlayEntry() {
  const g = D.lsGet(D.LS.game);
  const last = D.lsGet(D.LS.lastGame);
  const how = last?.end && (last.end.winner === null ? 'と引き分け' : last.end.winner === last.me ? 'に勝ち' : 'に負け');
  $('play-sub').textContent = g ? `指しかけの続き\n${g.moves.length}手目まで` : how ? `前回は強さ${last.level}${how}\n${last.moves.length}手` : 'エンジンと指す';
  // 指しかけがあれば、その局面を並べておく
  const at = g && P.replay(g.moves);
  drawHomeBoard($('home-pieces'), at ? at.pos : S.initialPosition(), at ? g.me : S.SENTE);
}

// ---- 設定 ----

const setup = { level: 3, me: S.SENTE, opening: 'book', pick: null, ...D.lsGet(D.LS.gameSetup, {}) };

function openSetup() {
  leaveGame();
  app.session = null;
  app.mode = 'setup';
  showScreen('setup');
  renderSetup();
}

function renderSetup() {
  const chs = P.openingChapters(app.books);
  const canBook = setup.me === S.SENTE && chs.length > 0;
  const book = canBook && setup.opening === 'book';
  if (!chs.some((c) => c.key === setup.pick)) setup.pick = null;
  const button = (on, kids, set, disabled = false) => {
    const b = Object.assign(el('button', on ? 'on' : ''), { type: 'button', disabled });
    b.append(...kids);
    b.setAttribute('aria-pressed', on);
    b.addEventListener('click', () => { Object.assign(setup, set); D.lsSet(D.LS.gameSetup, setup); renderSetup(); });
    return b;
  };
  $('set-level').replaceChildren(...P.LEVELS.map((l) => button(setup.level === l.id, [el('b', '', l.id), el('span', '', l.name)], { level: l.id })));
  $('set-side').replaceChildren(
    button(setup.me === S.SENTE, ['▲ 先手'], { me: S.SENTE }),
    button(setup.me === S.GOTE, ['△ 後手'], { me: S.GOTE }),
  );
  $('set-opening').replaceChildren(
    button(book, ['本の形'], { opening: 'book' }, !canBook),
    button(!book, ['おまかせ'], { opening: 'free' }),
  );
  const list = $('set-chapters');
  const top = list.scrollTop;
  const rows = book ? [{ key: null, title: 'どれかで来る' }, ...chs] : [];
  list.replaceChildren(...rows.map((c) => {
    const li = el('li');
    li.append(button(setup.pick === c.key, [c.title, el('small', '', c.key ? `${c.volume}巻 第${c.chapter}章` : '')], { pick: c.key }));
    return li;
  }));
  list.scrollTop = top;
  const ready = engineReady();
  $('btn-start').disabled = !ready;
  $('btn-last-game').hidden = !D.lsGet(D.LS.lastGame);
  $('set-note').textContent = !ready ? 'いまはエンジンを使えません。アプリを開き直すと使えることがあります。'
    : setup.me === S.GOTE ? '本の形は、あなたが先手（四間飛車）のときだけ選べます。'
      : !chs.length ? '本の章を読み込むと、本の形も選べます。' : '';
}

// ---- 始める・続ける ----

function newGame() {
  const chs = P.openingChapters(app.books);
  const book = setup.me === S.SENTE && setup.opening === 'book' && chs.length > 0;
  const key = !book ? null : setup.pick || chs[Math.floor(Math.random() * chs.length)].key;
  openGame({ level: setup.level, me: setup.me, opening: book ? 'book' : 'free', pick: book ? setup.pick : null, key, undos: 0, ladder: P.LADDER, startedAt: new Date().toISOString(), moves: [] });
}

function resumeGame() {
  const g = D.lsGet(D.LS.game);
  if (!g) return false;
  if (openGame(g)) return true;
  D.lsSet(D.LS.game, null);
  return false;
}

// 指しかけ・新しい対局・終わった対局のどれも、ここから開く
function openGame({ moves, ...g }) {
  const at = P.replay(moves);
  if (!at) return false;
  setBack('home');
  app.session = null;
  game = { ...g, end: g.end || null, review: g.review?.scores ? g.review : null }; // 点数の並びがない前の形の結果は、調べ直す
  startBoard('play', game.me);
  Object.assign(app, { pos: at.pos, history: at.history, legal: S.legalMoves(at.pos) });
  shown = app.history.length;
  gameTitle();
  setMessage('');
  render();
  if (game.end) showOver(game);
  else { saveGame(); gameStep(game); }
  return true;
}

// 指しているあいだは、「どれかで来る」の中身を明かさない
function gameTitle() {
  const g = game;
  const title = app.books[g.key]?.title;
  const how = g.opening !== 'book' ? '' : title && (g.pick || g.end) ? `本の形：${title}` : '本の形';
  setTitle(['対局', `強さ${g.level}`, how].filter(Boolean).join('　'));
}

function gameData() {
  const { history, last: _l, reviewing: _r, progress: _p, error: _e, scores: _s, ...g } = game;
  return { ...g, moves: (history || app.history).map((h) => toUsi(h.move)) };
}
const saveGame = () => D.lsSet(D.LS.game, gameData());

function gameStatus(st) {
  const g = game;
  if (g.end) {
    st.classList.remove('check');
    st.textContent = app.mode === 'report' ? shortResult(g) : resultText(g);
  } else st.textContent = (app.pos.turn === g.me ? 'あなたの番' : '相手の番') + (S.inCheck(app.pos) ? '（王手）' : '');
}

const resultText = (g) => (g.end.winner === null ? '引き分け' : g.end.winner === g.me ? 'あなたの勝ち' : 'あなたの負け');

const shortResult = (g) => `${g.history.length}手で${g.end.winner === null ? '引き分け' : g.end.winner === g.me ? '勝ち' : '負け'}`;

// ---- 指す ----

async function playMove(move) {
  pushMove(move);
  render();
  saveGame();
  return gameStep(game);
}

async function gameStep(g) {
  const end = P.gameEnd(app.history, app.pos);
  if (end) return finishGame(end);
  $('btn-takeback').disabled = app.pos.turn !== g.me || !app.history.some((h) => h.pos.turn === g.me);
  $('btn-resign').disabled = false;
  if (app.pos.turn === g.me) {
    app.busy = false;
    const last = app.history.at(-1);
    return setMessage(last ? [el('span', 'prev', last.text), 'あなたの番です'] : 'あなたの番です', 'ask');
  }
  app.busy = true;
  setMessage('相手が考えています…', 'muted');
  const n = app.history.length;
  const wanted = () => game === g && !g.end && app.mode === 'play' && app.history.length === n;
  const since = Date.now();
  let usi;
  try { usi = await thinkMove(g, wanted); }
  catch (e) {
    if (!wanted()) return;
    const b = Object.assign(el('button', '', 'もう一度'), { type: 'button' });
    b.addEventListener('click', () => gameStep(g));
    return setMessage([e.message, b], 'wrong');
  }
  if (!wanted()) return;
  await wait(Math.max(0, 700 - (Date.now() - since))); // すぐ指し返されると、どこを指したか見落とす
  if (!wanted()) return;
  const move = usi && app.legal.find((m) => toUsi(m) === usi);
  if (!move) return finishGame({ winner: g.me, reason: '投了' });
  pushMove(move);
  render();
  saveGame();
  return gameStep(g);
}

const cpOf = (c) => (c.mate ? (c.mate.win ? 30000 : -30000) : c.cp);

async function thinkMove(g, wanted) {
  const moves = usis();
  if (g.opening === 'book' && app.books[g.key]) {
    const others = P.openingChapters(app.books).filter((c) => c.key !== g.key).map((c) => bookIndexOf(c.key));
    const list = P.openingMoves(bookIndexOf(g.key), others, app.pos, app.history).slice(0, 4);
    if (list.length) {
      // 本の変化には、相手が悪くなる手や、手順が違うと成り立たない手もあるので、点数で確かめてから指す
      const quick = { nodes: 50000, lines: 1 };
      const [now] = await candidates(moves, quick, wanted) || [];
      if (!now) return null;
      for (const m of list) {
        const [next] = await candidates([...moves, m.usi], quick, wanted) || [];
        if (!wanted()) return null;
        if (next && cpOf(now) + cpOf(next) <= (m.kind === 'book' ? 400 : 120)) return m.usi;
      }
    }
  }
  const level = P.levelOf(g.level);
  const list = await candidates(moves, level, wanted);
  return list && P.chooseMove(list, level)?.usi;
}

// 待った：自分が最後に指す前の局面まで戻す
function takeBack() {
  const g = game;
  if (app.mode !== 'play' || app.busy || app.pos.turn !== g.me) return;
  let i = app.history.length - 1;
  while (i >= 0 && app.history[i].pos.turn !== g.me) i--;
  if (i < 0) return;
  app.pos = app.history[i].pos;
  app.history = app.history.slice(0, i);
  Object.assign(app, { legal: S.legalMoves(app.pos), selected: null });
  g.undos++;
  render();
  saveGame();
  gameStep(g);
}

function finishGame(end) {
  const g = game;
  g.end = end;
  dropUnwanted();
  app.busy = false;
  app.selected = null;
  D.lsSet(D.LS.game, null);
  saveLast();
  D.saveGame({
    version: 1, at: new Date().toISOString(), startedAt: g.startedAt, level: g.level, ladder: g.ladder ?? null, me: g.me === S.SENTE ? 'sente' : 'gote',
    opening: g.key, result: end.winner === null ? 'draw' : end.winner === g.me ? 'win' : 'lose', reason: end.reason, undos: g.undos, moves: usis(),
  });
  D.sendPending();
  gameTitle();
  showOver(g);
}

const saveLast = () => D.lsSet(D.LS.lastGame, gameData());

function showOver(g) {
  g.history = app.history; // 見直しや研究で盤を動かしても、対局の手順はここに残る
  g.last = app.pos;
  app.mode = 'over';
  showControls('over');
  render();
  setMessage(`まで${app.history.length}手（${g.end.reason}）　${resultText(g)}`, g.end.winner === g.me ? 'good' : 'muted');
  reviewMoved(g);
  if (!g.review) reviewGame(g);
}

// ---- 振り返り：調べる ----

const SCAN_MS = 250;  // 1局面ずつざっと調べる時間
const CHECK_MS = 1200; // 大きく動いた所を調べ直す時間

// 調べ具合が変わったら、ボタンと、開いていれば振り返りの画面に出す
function reviewMoved(g) {
  $('btn-result').textContent = g.review || !g.progress ? '振り返り' : `${g.progress}%`;
  if (app.mode === 'report') renderReport();
}

// 全部の局面をざっと調べ、大きく動いた手だけ長めに調べ直してから、3つまで選ぶ
async function reviewGame(g) {
  if (!engineReady() || g.reviewing) return;
  g.reviewing = true;
  g.error = null;
  const { history } = g;
  const all = [...history.map((h) => h.pos), g.last];
  const wanted = () => game === g;
  const pv = new Map();
  const score = async (i, ms) => {
    const p = all[i];
    const sign = p.turn === g.me ? 1 : -1;
    if (!S.legalMoves(p).length) return -30000 * sign;
    const r = await analyze(S.toSfen(p), ms, wanted);
    if (!r) return null;
    pv.set(i, r.pv);
    return sign * cpOf(r);
  };
  const scores = [];
  g.scores = scores;
  try {
    for (let i = 0; i < all.length; i++) {
      const v = await score(i, SCAN_MS);
      if (!wanted()) return;
      scores.push(v);
      g.progress = Math.max(1, Math.floor(((i + 1) / all.length) * 90));
      reviewMoved(g);
    }
    const checked = P.suspects(history, scores, g.me);
    for (const at of checked) {
      for (const i of [at, at + 1]) {
        const v = await score(i, CHECK_MS);
        if (!wanted()) return;
        scores[i] = v;
      }
      g.progress = Math.min(99, g.progress + Math.ceil(9 / checked.length));
      reviewMoved(g);
    }
    // mine・good：指した手とよい手の、そのあとの読み筋（最初の手を含む）
    const drops = P.bigDrops(history, scores, g.me, 99).filter((d) => checked.includes(d.i) && pv.get(d.i)?.[0] !== toUsi(history[d.i].move));
    const picks = drops.sort((a, b) => b.drop - a.drop).slice(0, 3).sort((a, b) => a.i - b.i)
      .map(({ i, before, after, drop }) => ({ i, before, after, drop, mine: [toUsi(history[i].move), ...(pv.get(i + 1) || [])].slice(0, 16), good: pv.get(i).slice(0, 16) }));
    g.review = { scores, picks };
    saveLast();
  } catch (e) { if (wanted()) g.error = e.message; }
  finally {
    g.reviewing = false;
    g.progress = 0;
    if (wanted()) {
      reviewMoved(g);
      if (app.mode === 'report' && g.review && !rep.touched) showWorst();
    }
  }
}

// ---- 振り返り：見る ----

// at：見ている局面（何手指したあとか）。その次の手が「大事な場面」なら、指す前の局面に矢印を描いて説明する
// line：「指した手」「よい手」の続きを盤で動かしているとき { kind: 'mine'|'good', n: 何手目まで }
// touched：自分で動かしたか（調べ終わったときに、勝手に場面を変えないため）
let rep = null;

function openReport() {
  const g = game;
  rep = { at: g.history.length, line: null, touched: false, timer: 0, spots: [], for: undefined };
  app.mode = 'report';
  setBack('home');
  showControls('report');
  if (g.review) showWorst(); else renderReport();
}

// いちばん響いた場面を開く。なければ、本と別れた所か最後の局面
function showWorst() {
  const spots = reportSpots();
  const worst = spots.filter((x) => x.pick).sort((a, b) => b.pick.drop - a.pick.drop)[0];
  goReport((worst || spots[0])?.i ?? game.history.length, false);
}

// 大事な場面：本と別れた所と、大きく形勢を損ねた手（手順の早い順）
function reportSpots() {
  const g = game;
  if (rep.for === g.review) return rep.spots;
  rep.for = g.review;
  const { history } = g;
  const left = leftBookAt(g);
  const picks = (g.review?.picks || []).flatMap((pick) => {
    const { pos } = history[pick.i];
    const prev = history[pick.i - 1]?.move ?? null;
    const mine = lineOf(pos, prev, pick.mine);
    const good = lineOf(pos, prev, pick.good);
    if (!mine.steps.length || !good.steps.length) return [];
    return [{ i: pick.i, pick, mine, good, words: explain({ me: g.me, prev, mine, good, after: pick.after, before: pick.before }) }];
  });
  rep.spots = [...(left && !picks.some((x) => x.i === left.at) ? [{ i: left.at, left }] : []), ...picks].sort((a, b) => a.i - b.i);
  return rep.spots;
}

function stopLine() {
  clearInterval(rep?.timer);
}

function goReport(at, byHand = true) {
  stopLine();
  rep.at = Math.max(0, Math.min(game.history.length, at));
  rep.line = null;
  if (byHand) rep.touched = true;
  renderReport();
}

// 続きを、自動で1手ずつ動かす。もう一度押すと、元の局面に戻る
function playLine(kind) {
  stopLine();
  rep.touched = true;
  if (rep.line?.kind === kind) { rep.line = null; return renderReport(); }
  rep.line = { kind, n: 0 };
  stepLine(1);
  rep.timer = setInterval(() => {
    if (app.mode !== 'report' || !stepLine(1)) stopLine();
  }, 1100);
  return undefined;
}

function stepLine(d) {
  const spot = reportSpots().find((x) => x.i === rep.at);
  const n = rep.line.n + d;
  if (n > spot[rep.line.kind].steps.length) return false;
  if (n <= 0) rep.line = null; else rep.line.n = n;
  renderReport();
  return n < spot[rep.line?.kind]?.steps.length;
}

function moveReport(d) {
  stopLine();
  rep.touched = true;
  if (rep.line) stepLine(d); else goReport(rep.at + d);
}

function renderReport() {
  const g = game;
  const { history } = g;
  const spots = reportSpots();
  const spot = spots.find((x) => x.i === rep.at);
  const line = rep.line && spot?.[rep.line.kind];
  // 盤
  const steps = line ? line.steps.slice(0, rep.line.n) : [];
  app.history = [...history.slice(0, rep.at), ...steps];
  app.pos = line ? line.steps[rep.line.n]?.pos ?? line.end : history[rep.at]?.pos ?? g.last;
  app.legal = S.legalMoves(app.pos);
  app.selected = null;
  app.arrows = null;
  if (spot && !line) {
    const h = history[spot.i];
    const best = spot.pick ? [spot.good.steps[0].move] : spot.left.book.map((u) => R.moveFromUsi(h.pos, u)).filter(Boolean).slice(0, 2);
    app.arrows = [{ move: h.move, kind: 'mine' }, ...best.map((move) => ({ move, kind: 'best' }))];
  }
  render();
  // グラフと場面のボタン
  drawGraph(g, spots, spot);
  $('rp-spots').replaceChildren(...spots.map((x) => {
    const b = Object.assign(el('button', [x === spot ? 'on' : '', x.pick ? 'bad' : ''].join(' ').trim()), { type: 'button' });
    b.append(el('b', '', `${x.i + 1}手目`), el('span', '', x.pick ? flat(history[x.i].text) : '本と別れる'));
    b.setAttribute('aria-pressed', x === spot);
    b.addEventListener('click', () => goReport(x.i));
    return b;
  }));
  // 言葉
  const [title, text, retry] = reportWords(g, spot, line);
  $('rp-title').textContent = title;
  $('rp-text').textContent = text;
  if (retry) {
    const b = Object.assign(el('button', '', 'もう一度調べる'), { type: 'button' });
    b.addEventListener('click', () => { reviewGame(g); renderReport(); });
    $('rp-text').append(b);
  }
  $('rp-lines').replaceChildren(...(spot?.pick ? [['mine', '指した手', spot.pick.after], ['good', 'よい手', spot.pick.before]] : []).map(([kind, name, score]) => {
    const on = rep.line?.kind === kind;
    const b = Object.assign(el('button', kind + (on ? ' on' : '')), { type: 'button' });
    const move = el('b', '', flat(spot[kind].steps[0].text));
    move.prepend(el('small', '', on ? '■ 続き ' : `▶ ${name} `));
    b.append(el('span', '', on ? '元の局面に戻る' : `${side(score)}　${point(score)}`), move);
    b.addEventListener('click', () => playLine(kind));
    return b;
  }));
  $('btn-rp-prev').disabled = rep.at === 0;
  $('btn-rp-next').disabled = line ? rep.line.n >= line.steps.length : rep.at >= history.length;
}

const flat = (text) => text.replace('　', '');
const rated = (score) => ({ score, mate: Math.abs(score) >= 30000 });
const point = (score) => W.scoreText(rated(score));
const side = (score) => W.sideText(rated(score), ['自分', '相手']);

// [見出し, 文, もう一度調べるボタンを出すか]
function reportWords(g, spot, line) {
  const { history } = g;
  if (line) {
    const { kind, n } = rep.line;
    return [`${kind === 'mine' ? '指した手' : 'よい手'}の続き ${n}/${line.steps.length}　${flat(line.steps[n - 1].text)}`, spot.words[kind]];
  }
  if (spot?.pick) return [spot.words.title, spot.words.both || spot.words.mine + spot.words.good];
  if (spot) return ['本と別れた所です', bookNote(g)];
  const at = rep.at;
  const scores = g.review?.scores || g.scores || [];
  const now = scores[at] == null ? '' : `形勢は、${side(scores[at])}（${point(scores[at])}）。`;
  const title = at ? `${at}手目　${flat(history[at - 1].text)}` : '開始局面';
  if (!engineReady()) return [title, 'いまはエンジンを使えないので、形勢は出せません。アプリを開き直すと使えることがあります。'];
  if (g.error) return ['調べられませんでした', g.error, true];
  if (!g.review) return [`調べています… ${g.progress || 0}%`, `${title}。${now}調べながら、盤を動かせます。`];
  if (at === history.length) return [`${title}　まで`, `${resultText(g)}（${g.end.reason}）。${g.review.picks.length ? '' : '形勢を大きく損ねた手は、ありませんでした。'}待った ${g.undos}回。`];
  if (at === 0) return [title, `強さ${g.level}（${P.levelOf(g.level).name}）との対局。${bookNote(g) || ''}`];
  return [title, now];
}

// 形勢のグラフ。上が自分、下が相手。指でなぞると、その局面へ動く
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
const EDGE = 12; // グラフの左右の余白

function drawGraph(g, spots, spot) {
  const box = $('rp-graph');
  const w = box.clientWidth, h = box.clientHeight;
  const n = g.history.length || 1;
  const scores = g.review?.scores || g.scores || [];
  const x = (i) => +(EDGE + (i / n) * (w - 2 * EDGE)).toFixed(1);
  const y = (s) => +(6 + (1 - P.winRate(s)) * (h - 12)).toFixed(1);
  const mid = h / 2;
  const pts = scores.flatMap((s, i) => (s == null ? [] : [[x(i), y(s)]]));
  const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': '形勢のグラフ。上が自分、下が相手' });
  if (pts.length > 1) {
    const d = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a} ${b}`).join('');
    const area = `${d}L${pts.at(-1)[0]} ${mid}L${pts[0][0]} ${mid}Z`;
    root.append(
      svg('clipPath', { id: 'rp-up' }, svg('rect', { x: 0, y: 0, width: w, height: mid })),
      svg('clipPath', { id: 'rp-down' }, svg('rect', { x: 0, y: mid, width: w, height: mid })),
      svg('path', { d: area, class: 'up', 'clip-path': 'url(#rp-up)' }),
      svg('path', { d: area, class: 'down', 'clip-path': 'url(#rp-down)' }),
    );
    root.append(svg('path', { d: `M${EDGE} ${mid}H${w - EDGE}`, class: 'mid' }), svg('path', { d, class: 'line' }));
  } else root.append(svg('path', { d: `M${EDGE} ${mid}H${w - EDGE}`, class: 'mid' }));
  const at = spot ? spot.i + 1 : rep.at; // 大事な場面では、その手を指したあとの点（下がった先）に印を置く
  root.append(svg('path', { d: `M${x(at)} 3V${h - 3}`, class: spot?.pick ? 'now bad' : 'now' }));
  for (const s of spots) {
    if (scores[s.i + 1] == null) continue;
    root.append(svg('circle', { cx: x(s.i + 1), cy: y(scores[s.i + 1]), r: s === spot ? 6.5 : 5, class: `${s.pick ? 'bad' : 'book'}${s === spot ? ' on' : ''}` }));
  }
  if (!spot && scores[at] != null) root.append(svg('circle', { cx: x(at), cy: y(scores[at]), r: 4.5, class: 'dot' }));
  box.replaceChildren(root, el('span', 'me', '自分がよい'), el('span', 'foe', '相手がよい'));
}

function touchGraph(e) {
  if (!rep || app.mode !== 'report') return;
  const box = $('rp-graph').getBoundingClientRect();
  const n = game.history.length;
  const at = ((e.clientX - box.left - EDGE) / (box.width - 2 * EDGE)) * n;
  const near = reportSpots().map((s) => [s.i, Math.abs(s.i + 1 - at) * (box.width - 2 * EDGE) / (n || 1)]).sort((a, b) => a[1] - b[1])[0];
  const to = near && near[1] <= 12 ? near[0] : Math.max(0, Math.min(n, Math.round(at)));
  if (to !== rep.at || rep.line) goReport(to);
}

$('rp-graph').addEventListener('pointerdown', (e) => { $('rp-graph').setPointerCapture(e.pointerId); touchGraph(e); });
$('rp-graph').addEventListener('pointermove', (e) => { if ($('rp-graph').hasPointerCapture(e.pointerId)) touchGraph(e); });
$('btn-rp-prev').addEventListener('click', () => moveReport(-1));
$('btn-rp-next').addEventListener('click', () => moveReport(1));
$('btn-rp-research').addEventListener('click', () => {
  stopLine();
  rep.touched = true;
  const keep = { report: rep };
  const at = { pos: app.pos, history: app.history, startLast: null };
  $('btn-back').textContent = '‹ 振り返りに戻る';
  setTitle('研究');
  openResearch({ ...at, me: game.me, names: ['自分', '相手'], keep });
});

function backToReport(r) {
  rep = r;
  app.mode = 'report';
  app.startLast = null;
  shown = -1;
  setBack('home');
  gameTitle();
  showControls('report');
  setMessage('');
  renderReport();
}

// 本の形で指したとき、あなたが最初に本から外れた所
function leftBookAt(g) {
  if (g.opening !== 'book' || !app.books[g.key]) return null;
  const keys = [g.key, ...P.openingChapters(app.books).map((c) => c.key).filter((k) => k !== g.key)];
  return P.leftBook(keys.map(bookIndexOf), g.history, g.me);
}

function bookNote(g) {
  if (g.opening !== 'book' || !app.books[g.key]) return null;
  const left = leftBookAt(g);
  const title = `「${app.books[g.key].title}」の形。`;
  if (!left) return `${title}本に載っている局面では、すべて本の手を指せました。`;
  const h = g.history[left.at];
  const prev = g.history[left.at - 1]?.move ?? null;
  const names = left.book.slice(0, 3).map((u) => flat(S.moveToKifu(h.pos, R.moveFromUsi(h.pos, u), prev)));
  return `${title}本の手は ${names.join('、')}。指したのは ${flat(h.text)}${left.bad ? '（本の失敗例の手）' : ''}。`;
}

$('btn-start').addEventListener('click', newGame);
$('btn-last-game').addEventListener('click', () => { const g = D.lsGet(D.LS.lastGame); if (g) openGame(g); });
$('btn-takeback').addEventListener('click', takeBack);
$('btn-resign').addEventListener('click', () => {
  if (app.mode !== 'play' || !confirm('投了しますか？')) return;
  finishGame({ winner: 1 - game.me, reason: '投了' });
});
$('btn-rematch').addEventListener('click', openSetup);
$('btn-result').addEventListener('click', openReport);
$('btn-report-again').addEventListener('click', openSetup);

// ================= ボタン =================

const goPlay = () => { if (!resumeGame()) openSetup(); };
$('btn-play').addEventListener('click', goPlay);
$('home-scene').addEventListener('click', goPlay);
// ホームの盤は、空いている広さに合わせて大きさを変える
new ResizeObserver(([e]) => {
  const { width, height } = e.contentRect;
  if (width) e.target.style.setProperty('--s', Math.min(width / SCENE.w, height / SCENE.h).toFixed(4));
}).observe($('home-scene'));
$('btn-setup-back').addEventListener('click', () => goMenu('home'));
$('btn-free').addEventListener('click', startFree);
$('btn-back').addEventListener('click', () => {
  if (app.mode === 'why') { closeReplay(); return; }
  if (app.mode === 'free') { closeResearch(); return; }
  if (app.session && ['review', 'look'].includes(app.mode) && !app.session.done && (look || app.history.length) && !confirm('途中でやめますか？（この回は記録しません）')) return;
  goMenu(app.back);
});
$('btn-review').addEventListener('click', () => goMenu('chapters'));
$('btn-chapters-back').addEventListener('click', () => goMenu('home'));
$('btn-first').addEventListener('click', () => startReview(app.chapterKey, app.session.target.leaf, app.back));
$('btn-again').addEventListener('click', () => startReview(app.chapterKey, null, app.back));
$('btn-undo').addEventListener('click', () => {
  const h = app.history.pop();
  if (!h) return;
  app.pos = h.pos;
  app.legal = S.legalMoves(app.pos);
  app.selected = null;
  researchMoved();
});
$('btn-reset').addEventListener('click', resetResearch);
$('btn-promote').addEventListener('click', () => closePromote(app.pendingPromote.yes));
$('btn-nopromote').addEventListener('click', () => closePromote(app.pendingPromote.no));
$('btn-promote-cancel').addEventListener('click', () => closePromote(null));

const sheet = $('kifu-sheet');
document.querySelectorAll('.btn-kifu').forEach((b) => b.addEventListener('click', () => {
  sheet.hidden = false;
  $('kifu').scrollTop = $('kifu').scrollHeight;
}));
$('btn-kifu-close').addEventListener('click', () => { sheet.hidden = true; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });

const keySheet = $('key-sheet');
$('btn-key').addEventListener('click', () => {
  $('key-status').textContent = D.hasToken() ? '鍵は保存されています（入れ直すこともできます）' : '';
  keySheet.hidden = false;
});
$('btn-key-close').addEventListener('click', () => { keySheet.hidden = true; });
keySheet.addEventListener('click', (e) => { if (e.target === keySheet) keySheet.hidden = true; });
$('btn-key-save').addEventListener('click', async () => {
  const v = $('key-input').value.trim();
  if (!v) return;
  $('key-status').textContent = '鍵を確かめています…';
  const bad = await D.checkToken(v);
  if (bad) { $('key-status').textContent = `${bad}。この鍵は保存していません`; return; }
  D.setToken(v);
  $('key-input').value = '';
  $('key-status').textContent = '読み込み中…';
  await loadAll();
  const n = Object.keys(app.books).length;
  $('key-status').textContent = `読み込みました（本の章：${n}）`;
});

// テスト用：次の正解の手（usi）
window.__next = () => app.session?.correctNode()?.usi;

// 前に読み込んだ分で、まずメニューを出す（通信は goMenu の中で）
app.books = D.cachedBooks();
countRecords(D.cachedRecords());
goMenu('home');
