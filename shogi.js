// 将棋のルール（盤・駒の動き・禁じ手・棋譜表記）
// 画面からも、テスト（node）からも使えるようにしてある。

export const SENTE = 0; // ▲ 先手（画面の下）
export const GOTE = 1;  // △ 後手（画面の上）

export const KANJI_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const ZEN_NUM = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];

export const PIECE_NAME = {
  P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉',
  '+P': 'と', '+L': '成香', '+N': '成桂', '+S': '成銀', '+B': '馬', '+R': '竜',
};
// 盤に1文字で出すとき用
export const PIECE_CHAR = {
  P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉',
  '+P': 'と', '+L': '杏', '+N': '圭', '+S': '全', '+B': '馬', '+R': '竜',
};
const PROMOTE = { P: '+P', L: '+L', N: '+N', S: '+S', B: '+B', R: '+R' };
const UNPROMOTE = { '+P': 'P', '+L': 'L', '+N': 'N', '+S': 'S', '+B': 'B', '+R': 'R' };
export const HAND_ORDER = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];

// マスの番号：x = 0..8（左→右、x=0 が 9筋）、y = 0..8（上→下、y=0 が 一段目）
export const idx = (file, rank) => (rank - 1) * 9 + (9 - file);
export const fileOf = (i) => 9 - (i % 9);
export const rankOf = (i) => Math.floor(i / 9) + 1;
const X = (i) => i % 9;
const Y = (i) => Math.floor(i / 9);

const GOLD = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [0, 1]];
const STEPS = {
  P: [[0, -1]],
  N: [[-1, -2], [1, -2]],
  S: [[-1, -1], [0, -1], [1, -1], [-1, 1], [1, 1]],
  G: GOLD, '+P': GOLD, '+L': GOLD, '+N': GOLD, '+S': GOLD,
  K: [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
  '+B': [[0, -1], [-1, 0], [1, 0], [0, 1]],
  '+R': [[-1, -1], [1, -1], [-1, 1], [1, 1]],
};
const SLIDES = {
  L: [[0, -1]],
  B: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  R: [[0, -1], [-1, 0], [1, 0], [0, 1]],
  '+B': [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  '+R': [[0, -1], [-1, 0], [1, 0], [0, 1]],
};

export function initialPosition() {
  const board = new Array(81).fill(null);
  const back = ['L', 'N', 'S', 'G', 'K', 'G', 'S', 'N', 'L'];
  for (let x = 0; x < 9; x++) {
    board[x] = { t: back[x], c: GOTE };
    board[2 * 9 + x] = { t: 'P', c: GOTE };
    board[6 * 9 + x] = { t: 'P', c: SENTE };
    board[8 * 9 + x] = { t: back[x], c: SENTE };
  }
  board[idx(8, 2)] = { t: 'R', c: GOTE };
  board[idx(2, 2)] = { t: 'B', c: GOTE };
  board[idx(8, 8)] = { t: 'B', c: SENTE };
  board[idx(2, 8)] = { t: 'R', c: SENTE };
  return { board, hands: [emptyHand(), emptyHand()], turn: SENTE };
}

function emptyHand() {
  return { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
}

export function clonePosition(pos) {
  return {
    board: pos.board.slice(),
    hands: [{ ...pos.hands[0] }, { ...pos.hands[1] }],
    turn: pos.turn,
  };
}

// 先手から見て y が小さいほど前。後手は逆。
const forward = (c) => (c === SENTE ? -1 : 1);
const inZone = (c, y) => (c === SENTE ? y <= 2 : y >= 6);
// 前から何段目か（1 = 敵陣のいちばん奥）
const depth = (c, y) => (c === SENTE ? y + 1 : 9 - y);

function mustPromote(t, c, toY) {
  if (t === 'P' || t === 'L') return depth(c, toY) === 1;
  if (t === 'N') return depth(c, toY) <= 2;
  return false;
}

// 駒が from から利いているマス（成りは考えない）
function targetsFrom(pos, from) {
  const p = pos.board[from];
  // STEPS/SLIDES は先手から見た向き（dy=-1 が前）。後手は上下を反転する。
  const f = p.c === SENTE ? 1 : -1;
  const x0 = X(from), y0 = Y(from);
  const out = [];
  for (const [dx, dy] of STEPS[p.t] || []) {
    const x = x0 + dx, y = y0 + dy * f;
    if (x < 0 || x > 8 || y < 0 || y > 8) continue;
    const q = pos.board[y * 9 + x];
    if (!q || q.c !== p.c) out.push(y * 9 + x);
  }
  for (const [dx, dy] of SLIDES[p.t] || []) {
    let x = x0 + dx, y = y0 + dy * f;
    while (x >= 0 && x <= 8 && y >= 0 && y <= 8) {
      const q = pos.board[y * 9 + x];
      if (!q) out.push(y * 9 + x);
      else { if (q.c !== p.c) out.push(y * 9 + x); break; }
      x += dx; y += dy * f;
    }
  }
  return out;
}

export function isAttacked(pos, sq, byColor) {
  for (let i = 0; i < 81; i++) {
    const p = pos.board[i];
    if (p && p.c === byColor && targetsFrom(pos, i).includes(sq)) return true;
  }
  return false;
}

function kingSquare(pos, c) {
  for (let i = 0; i < 81; i++) {
    const p = pos.board[i];
    if (p && p.c === c && p.t === 'K') return i;
  }
  return -1;
}

export function inCheck(pos, c = pos.turn) {
  const k = kingSquare(pos, c);
  return k >= 0 && isAttacked(pos, k, 1 - c);
}

// ルール上の動きを全部（自玉が取られる手もまだ含む）
function pseudoMoves(pos) {
  const c = pos.turn;
  const moves = [];
  for (let from = 0; from < 81; from++) {
    const p = pos.board[from];
    if (!p || p.c !== c) continue;
    for (const to of targetsFrom(pos, from)) {
      const can = PROMOTE[p.t] && (inZone(c, Y(from)) || inZone(c, Y(to)));
      if (mustPromote(p.t, c, Y(to))) {
        moves.push({ from, to, piece: p.t, promote: true, canPromote: true });
      } else {
        if (can) moves.push({ from, to, piece: p.t, promote: true, canPromote: true });
        moves.push({ from, to, piece: p.t, promote: false, canPromote: !!can });
      }
    }
  }
  const hand = pos.hands[c];
  // 二歩チェック用：自分の歩（成っていない）がある筋
  const pawnFiles = new Set();
  for (let i = 0; i < 81; i++) {
    const p = pos.board[i];
    if (p && p.c === c && p.t === 'P') pawnFiles.add(X(i));
  }
  for (const t of HAND_ORDER) {
    if (!hand[t]) continue;
    for (let to = 0; to < 81; to++) {
      if (pos.board[to]) continue;
      if (mustPromote(t, c, Y(to))) continue; // 行き所のない駒
      if (t === 'P' && pawnFiles.has(X(to))) continue; // 二歩
      moves.push({ from: null, to, piece: t, drop: true, promote: false, canPromote: false });
    }
  }
  return moves;
}

export function applyMove(pos, m) {
  const n = clonePosition(pos);
  const c = pos.turn;
  if (m.drop) {
    n.hands[c][m.piece]--;
    n.board[m.to] = { t: m.piece, c };
  } else {
    const cap = n.board[m.to];
    if (cap) n.hands[c][UNPROMOTE[cap.t] || cap.t]++;
    n.board[m.from] = null;
    n.board[m.to] = { t: m.promote ? PROMOTE[m.piece] : m.piece, c };
  }
  n.turn = 1 - c;
  return n;
}

// 打ち歩詰めの判定をするかどうか（打ち歩詰めの中でさらに調べるときは false）
export function legalMoves(pos, checkPawnDropMate = true) {
  const c = pos.turn;
  const out = [];
  for (const m of pseudoMoves(pos)) {
    const n = applyMove(pos, m);
    if (inCheck(n, c)) continue; // 王手放置・自殺手
    if (checkPawnDropMate && m.drop && m.piece === 'P' && inCheck(n, 1 - c)) {
      if (legalMoves(n, false).length === 0) continue; // 打ち歩詰め
    }
    out.push(m);
  }
  return out;
}

export function sameMove(a, b) {
  return a.from === b.from && a.to === b.to && a.piece === b.piece &&
    !!a.drop === !!b.drop && !!a.promote === !!b.promote;
}

// ---- 棋譜の表記（▲７六歩、△同　歩、▲５八金右、▲５五角打 など） ----

function moveWord(c, from, to) {
  const dy = (Y(to) - Y(from)) * forward(c);
  return dy > 0 ? '上' : dy < 0 ? '引' : '寄';
}

// 指す人から見て右にあるほど大きい値
const rightness = (c, i) => (c === SENTE ? X(i) : 8 - X(i));

function posWord(c, piece, from, to, allFroms) {
  const dy = (Y(to) - Y(from)) * forward(c);
  if (piece !== '+B' && piece !== '+R' && X(from) === X(to) && dy > 0) return '直';
  const rs = allFroms.map((f) => rightness(c, f));
  const max = Math.max(...rs), min = Math.min(...rs);
  if (max === min) return '';
  const r = rightness(c, from);
  if (r === max) return '右';
  if (r === min) return '左';
  return '';
}

function disambiguate(pos, m, legal) {
  const c = pos.turn;
  const others = [...new Set(
    legal.filter((o) => !o.drop && o.to === m.to && o.piece === m.piece && o.from !== m.from)
      .map((o) => o.from),
  )];
  if (others.length === 0) return '';
  const all = [m.from, ...others];
  const desc = (from, kind) => {
    const mw = moveWord(c, from, m.to);
    const pw = posWord(c, m.piece, from, m.to, all);
    if (kind === 'M') return mw;
    if (kind === 'P') return pw;
    return pw ? pw + (pw === '直' ? '' : mw) : '';
  };
  for (const kind of ['M', 'P', 'PM']) {
    const mine = desc(m.from, kind);
    if (!mine) continue;
    if (others.every((o) => desc(o, kind) !== mine)) return mine;
  }
  return '';
}

export function moveToKifu(pos, m, prevMove = null, legal = null) {
  const c = pos.turn;
  const mark = c === SENTE ? '▲' : '△';
  const sq = prevMove && prevMove.to === m.to
    ? '同'
    : ZEN_NUM[fileOf(m.to)] + KANJI_NUM[rankOf(m.to)];
  let name = PIECE_NAME[m.piece];
  if (sq === '同' && name.length === 1) name = '　' + name;
  const lm = legal || legalMoves(pos);
  let suffix = '';
  if (m.drop) {
    if (lm.some((o) => !o.drop && o.to === m.to && o.piece === m.piece)) suffix = '打';
  } else {
    suffix = disambiguate(pos, m, lm);
    if (m.promote) suffix += '成';
    else if (m.canPromote) suffix += '不成';
  }
  return mark + sq + name + suffix;
}

export function perft(pos, depth) {
  if (depth === 0) return 1;
  const ms = legalMoves(pos);
  if (depth === 1) return ms.length;
  let n = 0;
  for (const m of ms) n += perft(applyMove(pos, m), depth - 1);
  return n;
}

// ---- 局面を1行の文字にする・戻す（SFEN 形式） ----

export function toSfen(pos) {
  const rows = [];
  for (let y = 0; y < 9; y++) {
    let row = '', empty = 0;
    for (let x = 0; x < 9; x++) {
      const p = pos.board[y * 9 + x];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p.c === SENTE ? p.t : p.t.toLowerCase();
    }
    rows.push(row + (empty || ''));
  }
  let hand = '';
  for (const c of [SENTE, GOTE]) {
    for (const t of HAND_ORDER) {
      const n = pos.hands[c][t];
      if (n) hand += (n > 1 ? n : '') + (c === SENTE ? t : t.toLowerCase());
    }
  }
  return `${rows.join('/')} ${pos.turn === SENTE ? 'b' : 'w'} ${hand || '-'} 1`;
}

export function fromSfen(sfen) {
  const [b, turn, hand] = sfen.trim().split(/\s+/);
  const board = [];
  for (const m of b.replace(/\//g, '').matchAll(/(\d)|(\+?)([a-zA-Z])/g)) {
    if (m[1]) for (let k = 0; k < +m[1]; k++) board.push(null);
    else board.push({ t: m[2] + m[3].toUpperCase(), c: m[3] === m[3].toUpperCase() ? SENTE : GOTE });
  }
  if (board.length !== 81) throw new Error('局面の書き方が正しくない: ' + sfen);
  const hands = [emptyHand(), emptyHand()];
  if (hand && hand !== '-') {
    for (const m of hand.matchAll(/(\d*)([a-zA-Z])/g)) {
      hands[m[2] === m[2].toUpperCase() ? SENTE : GOTE][m[2].toUpperCase()] += +(m[1] || 1);
    }
  }
  return { board, hands, turn: turn === 'w' ? GOTE : SENTE };
}
