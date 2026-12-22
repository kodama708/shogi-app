import * as S from './shogi.js';
import * as R from './review.js';
import * as D from './data.js';
import { BoardView, pieceEl } from './board.js';
import { engineReady, analyze, dropUnwanted } from './engine.js';
import * as W from './why.js';

const $ = (id) => document.getElementById(id);
const PROMOTED = { P: '+P', L: '+L', N: '+N', S: '+S', B: '+B', R: '+R' };
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const app = {
  mode: null,            // 'home' | 'chapters' | 'free' | 'review' | 'look' | 'why'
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
  if (pend) notes.push(`まだ送っていない記録が ${pend} 件あります`);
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
      el('span', 'entry-kind', go.first ? 'はじめる' : '続きから'),
      el('span', 'entry-name', c.title || c.label),
      el('span', 'entry-sub', `${c.label}　覚えた ${c.sum.learned}／${c.sum.total}`),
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
}

function showScreen(name) {
  for (const n of ['home', 'chapters', 'game']) $(`screen-${n}`).hidden = n !== name;
}

// ホームか章の画面へ。盤から戻ったときは、データも読み直す
function goMenu(name) {
  const reload = app.mode !== 'home' && app.mode !== 'chapters';
  app.mode = name;
  app.session = null;
  showScreen(name);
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
    last: last ? last.to : null,
    lastFrom: last?.from ?? null,
    good: app.good,
    slide,
    hint: app.hint,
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
  if (app.busy || app.pendingPromote || ['home', 'chapters', 'why', 'look'].includes(app.mode)) return;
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
  if (app.busy || app.pendingPromote || ['why', 'look'].includes(app.mode) || c !== app.pos.turn) return;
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
  } else {
    reviewAnswer(move);
  }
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
  shown = -1;
  app.legal = S.legalMoves(app.pos);
  app.selected = null;
  app.hint = null;
  app.busy = false;
  view.setBottom(bottom);
  $('controls-free').hidden = mode !== 'free';
  $('controls-review').hidden = mode !== 'review';
  $('controls-why').hidden = true;
  $('controls-look').hidden = true;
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
  $('game-title').textContent = '研究';
  openResearch({ pos: S.initialPosition(), history: [], startLast: null, me: S.SENTE, names: ['先手', '後手'], keep: null });
}

// 見直している局面から始める
function researchFromLook() {
  const s = app.session;
  const at = { pos: app.pos, history: app.history, startLast: app.startLast };
  const keep = { look, back: app.back, title: $('game-title').textContent, again: $('btn-again').hidden, first: $('btn-first').hidden };
  $('btn-back').textContent = '‹ 復習に戻る';
  $('game-title').textContent = `研究　${keep.title}`;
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

// 研究を終える。復習から来たときは、見直していた所に帰る
function closeResearch() {
  const { keep, base } = study;
  leaveResearch();
  if (!keep) return goMenu('home');
  setBack(keep.back);
  $('game-title').textContent = keep.title;
  $('btn-again').hidden = keep.again;
  $('btn-first').hidden = keep.first;
  $('controls-free').hidden = true;
  $('controls-look').hidden = false;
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
  $('game-title').textContent = [ch.label, ch.title, s.start.name].filter(Boolean).join('　');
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
    n: app.history.length - 1,
    saved: { pos: app.pos, history: app.history, legal: app.legal, good: app.good },
    message: { className: m.className, nodes: [...m.childNodes] },
  };
  app.mode = 'look';
  app.selected = null;
  app.good = null;
  $('controls-review').hidden = true;
  $('controls-look').hidden = false;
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
  const { saved, message } = look;
  look = null;
  Object.assign(app, saved, { mode: 'review' });
  $('controls-look').hidden = true;
  $('controls-review').hidden = false;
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
  const q = miss.q ?? s.start.name?.replace(/^問/, '');
  return q ? s.tree.aims?.[q] : null;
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
    head.append(el('span', 'why-kind', isBook ? '本の手' : 'あなたの手'), el('b', '', S.moveToKifu(miss.pos, m, miss.prev)));
    if (r) head.append(el('span', 'why-score ' + (r.score >= 0 ? 'plus' : 'minus'), W.scoreText(r)));
    card.append(head);
    if (r) {
      card.append(el('div', 'why-side', W.sideText(r)));
      const line = el('div', 'why-line');
      for (const x of r.steps.slice(1)) line.append(el('span', '', x.text.replace('　', '')), ' ');
      card.append(line);
      const b = el('button', 'why-see', '盤で見る');
      b.type = 'button';
      b.addEventListener('click', () => openReplay(r, isBook ? '本の手' : 'あなたの手'));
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
  $('controls-review').hidden = true;
  $('controls-why').hidden = false;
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
  $('controls-why').hidden = true;
  $('controls-review').hidden = false;
  render();
  $('message').className = v.cls;
  $('message').replaceChildren(...v.msg);
  $('why-sheet').hidden = false;
}

$('btn-why').addEventListener('click', () => { if (!app.busy) openWhy(app.session.misses.length - 1); });
$('btn-why-close').addEventListener('click', () => { $('why-sheet').hidden = true; });
$('why-sheet').addEventListener('click', (e) => { if (e.target === $('why-sheet')) $('why-sheet').hidden = true; });
$('btn-why-prev').addEventListener('click', () => { why.replay.n--; showReplay(); });
$('btn-why-next').addEventListener('click', () => { why.replay.n++; showReplay(); });
$('btn-why-back').addEventListener('click', closeReplay);

// ================= ボタン =================

$('btn-free').addEventListener('click', startFree);
$('btn-back').addEventListener('click', () => {
  if (app.mode === 'why') { closeReplay(); return; }
  if (app.mode === 'free') { closeResearch(); return; }
  if (['review', 'look'].includes(app.mode) && !app.session?.done && (look || app.history.length) && !confirm('途中でやめますか？（この回は記録しません）')) return;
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
