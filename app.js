import * as S from './shogi.js';

const boardEl = document.getElementById('board');
const handEls = [document.getElementById('hand-sente'), document.getElementById('hand-gote')];
const statusEl = document.getElementById('status');
const kifuEl = document.getElementById('kifu');
const promoteEl = document.getElementById('promote');

const PROMOTED = { P: '+P', L: '+L', N: '+N', S: '+S', B: '+B', R: '+R' };

const state = {
  pos: S.initialPosition(),
  history: [],     // { pos（指す前）, move, text }
  legal: [],
  selected: null,  // { kind: 'board', sq } | { kind: 'hand', piece }
  pendingPromote: null,
};

// ---- 部品 ----
function pieceEl(t, c) {
  const d = document.createElement('div');
  d.className = 'piece' + (c === S.GOTE ? ' gote' : '') + (t.startsWith('+') ? ' promoted' : '');
  d.textContent = S.PIECE_CHAR[t];
  return d;
}

// ---- 描画 ----
function buildStatic() {
  const files = document.querySelector('.files');
  for (let f = 9; f >= 1; f--) {
    const s = document.createElement('span');
    s.textContent = f;
    files.appendChild(s);
  }
  const ranks = document.querySelector('.ranks');
  for (let r = 1; r <= 9; r++) {
    const s = document.createElement('span');
    s.textContent = S.KANJI_NUM[r];
    ranks.appendChild(s);
  }
  for (let i = 0; i < 81; i++) {
    const sq = document.createElement('div');
    sq.className = 'sq';
    const x = i % 9, y = Math.floor(i / 9);
    if ((x === 2 || x === 5) && (y === 2 || y === 5)) sq.classList.add('star');
    sq.dataset.sq = i;
    sq.addEventListener('click', () => onSquare(i));
    boardEl.appendChild(sq);
  }
}

function targets() {
  const sel = state.selected;
  if (!sel) return new Set();
  return new Set(state.legal.filter((m) =>
    sel.kind === 'board' ? m.from === sel.sq : (m.drop && m.piece === sel.piece),
  ).map((m) => m.to));
}

function render() {
  const { pos } = state;
  const last = state.history.length ? state.history[state.history.length - 1].move : null;
  const tg = targets();
  boardEl.querySelectorAll('.sq').forEach((el, i) => {
    el.replaceChildren();
    const p = pos.board[i];
    if (p) el.appendChild(pieceEl(p.t, p.c));
    el.classList.toggle('last', !!last && last.to === i);
    el.classList.toggle('selected', state.selected?.kind === 'board' && state.selected.sq === i);
    el.classList.toggle('target', tg.has(i));
    el.classList.toggle('has-piece', !!p);
  });

  for (const c of [S.SENTE, S.GOTE]) {
    const el = handEls[c];
    el.replaceChildren();
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = c === S.SENTE ? '▲持駒' : '△持駒';
    el.appendChild(label);
    for (const t of S.HAND_ORDER) {
      const n = pos.hands[c][t];
      if (!n) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      if (state.selected?.kind === 'hand' && state.selected.piece === t && pos.turn === c) b.classList.add('selected');
      b.appendChild(pieceEl(t, c));
      if (n > 1) {
        const k = document.createElement('span');
        k.className = 'count';
        k.textContent = n;
        b.appendChild(k);
      }
      b.addEventListener('click', () => onHand(c, t));
      el.appendChild(b);
    }
  }

  // 手番・王手・詰み
  const side = pos.turn === S.SENTE ? '▲先手' : '△後手';
  statusEl.classList.remove('check');
  if (state.legal.length === 0) {
    const winner = pos.turn === S.SENTE ? '△後手' : '▲先手';
    statusEl.textContent = `まで${state.history.length}手で${winner}の勝ち`;
  } else if (S.inCheck(pos)) {
    statusEl.textContent = `${side}の番（王手）`;
    statusEl.classList.add('check');
  } else {
    statusEl.textContent = `${side}の番`;
  }

  kifuEl.replaceChildren();
  state.history.forEach((h, k) => {
    const li = document.createElement('li');
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = k + 1;
    li.append(no, h.text);
    kifuEl.appendChild(li);
  });
  kifuEl.scrollTop = kifuEl.scrollHeight;

  const lastEl = document.getElementById('last-move');
  lastEl.replaceChildren();
  const n = state.history.length;
  lastEl.classList.toggle('empty', n === 0);
  if (n === 0) {
    lastEl.textContent = '開始局面';
  } else {
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = `${n}手目`;
    lastEl.append(no, state.history[n - 1].text);
  }
  document.getElementById('btn-undo').disabled = state.history.length === 0;
}

// ---- 操作 ----
function refresh() {
  state.legal = S.legalMoves(state.pos);
  state.selected = null;
  render();
}

function play(move) {
  const prev = state.history.length ? state.history[state.history.length - 1].move : null;
  const text = S.moveToKifu(state.pos, move, prev, state.legal);
  state.history.push({ pos: state.pos, move, text });
  state.pos = S.applyMove(state.pos, move);
  refresh();
}

function onSquare(i) {
  if (state.pendingPromote) return;
  const sel = state.selected;
  const p = state.pos.board[i];
  if (sel && targets().has(i)) {
    const cands = state.legal.filter((m) =>
      m.to === i && (sel.kind === 'board' ? m.from === sel.sq : (m.drop && m.piece === sel.piece)),
    );
    if (cands.length === 1) play(cands[0]);
    else askPromote(cands);
    return;
  }
  if (p && p.c === state.pos.turn && !(sel?.kind === 'board' && sel.sq === i)) {
    state.selected = { kind: 'board', sq: i };
  } else {
    state.selected = null;
  }
  render();
}

function onHand(c, t) {
  if (state.pendingPromote || c !== state.pos.turn) return;
  const same = state.selected?.kind === 'hand' && state.selected.piece === t;
  state.selected = same ? null : { kind: 'hand', piece: t };
  render();
}

function askPromote(cands) {
  const yes = cands.find((m) => m.promote);
  const no = cands.find((m) => !m.promote);
  state.pendingPromote = { yes, no };
  const c = state.pos.turn;
  const by = document.getElementById('btn-promote');
  const bn = document.getElementById('btn-nopromote');
  by.replaceChildren(pieceEl(PROMOTED[yes.piece], S.SENTE));
  bn.replaceChildren(pieceEl(no.piece, S.SENTE));
  by.setAttribute('aria-label', '成る');
  bn.setAttribute('aria-label', '成らない');
  promoteEl.hidden = false;
}

function closePromote(move) {
  promoteEl.hidden = true;
  state.pendingPromote = null;
  if (move) play(move);
  else { state.selected = null; render(); }
}

document.getElementById('btn-promote').addEventListener('click', () => closePromote(state.pendingPromote.yes));
document.getElementById('btn-nopromote').addEventListener('click', () => closePromote(state.pendingPromote.no));
document.getElementById('btn-promote-cancel').addEventListener('click', () => closePromote(null));

document.getElementById('btn-undo').addEventListener('click', () => {
  const h = state.history.pop();
  if (!h) return;
  state.pos = h.pos;
  refresh();
});
document.getElementById('btn-reset').addEventListener('click', () => {
  if (state.history.length && !confirm('最初の局面に戻しますか？')) return;
  state.pos = S.initialPosition();
  state.history = [];
  refresh();
});

const sheetEl = document.getElementById('kifu-sheet');
document.getElementById('btn-kifu').addEventListener('click', () => {
  sheetEl.hidden = false;
  kifuEl.scrollTop = kifuEl.scrollHeight;
});
document.getElementById('btn-kifu-close').addEventListener('click', () => { sheetEl.hidden = true; });
sheetEl.addEventListener('click', (e) => { if (e.target === sheetEl) sheetEl.hidden = true; });

buildStatic();
refresh();
