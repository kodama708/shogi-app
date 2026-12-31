// 振り返りの説明文：エンジンの読み筋をたどって、駒の損得を数え、言葉にする（画面とは別。テストからも使う）
// 書いてよいのは、手順をたどって確かめられることだけ。「狙い」や「感じ」は書かない
import * as S from './shogi.js';
import { moveFromUsi } from './review.js';

const SHOW = 10; // 読み筋を見せる手数
const MORE = 16; // 駒を取り合っている途中なら、ここまで延ばす
const NAME = { R: '飛車', B: '角', G: '金', S: '銀', N: '桂馬', L: '香車', P: '歩' };
const base = (t) => t.replace('+', '');

// 局面 pos からの手の並び（usi）を、盤で見られる手順にする
// sure：ここまでは損得を数えてよい、という手数。手順が駒を取った所で切れていると、取り返しが見えないので、その前まで
export function lineOf(pos, prev, usis) {
  const steps = [];
  let p = pos;
  for (const u of usis) {
    const move = moveFromUsi(p, u);
    if (!move) break;
    const take = !!p.board[move.to];
    if (steps.length >= MORE || (steps.length >= SHOW && !take)) break;
    steps.push({ pos: p, move, take, text: S.moveToKifu(p, move, prev) });
    p = S.applyMove(p, move);
    prev = move;
  }
  let sure = steps.length;
  while (sure > 0 && steps[sure - 1].take) sure--;
  return { steps, end: p, sure };
}

const count = (pos, me) => {
  const n = { up: { R: 0, B: 0, P: 0 }, theirUp: { R: 0, B: 0, P: 0 } };
  for (const t of S.HAND_ORDER) n[t] = pos.hands[me][t] || 0;
  for (const x of pos.board) {
    if (!x || base(x.t) === 'K') continue;
    if (x.c === me) n[base(x.t)]++;
    const up = x.c === me ? n.up : n.theirUp;
    if (x.t !== base(x.t) && base(x.t) in up) up[base(x.t)]++;
  }
  return n;
};

// 手順の始めと終わりの、me の駒の増え減り。lost・gained：[駒, 枚数]、up・theirUp：新しくできた竜・馬・と金
export function balance({ steps, end, sure }, me) {
  if (!steps.length) return { lost: [], gained: [], up: [], theirUp: [] };
  const a = count(steps[0].pos, me);
  const b = count(sure < steps.length ? steps[sure].pos : end, me);
  const diff = (sign) => S.HAND_ORDER.filter((t) => sign * (b[t] - a[t]) > 0).map((t) => [t, sign * (b[t] - a[t])]);
  const ups = (k) => ['R', 'B', 'P'].filter((t) => b[k][t] > a[k][t]);
  return { lost: diff(-1), gained: diff(1), up: ups('up'), theirUp: ups('theirUp') };
}

const list = (xs) => xs.map(([t, n]) => NAME[t] + (n > 1 ? `${n}枚` : '')).join('と');
const UP = { R: '竜', B: '馬', P: 'と金' };
const ups = (xs) => xs.map((t) => UP[t]).join('と');

// 損得を言葉に。何もなければ null
export function balanceText({ lost, gained, up, theirUp }) {
  const parts = [];
  if (lost.length && gained.length) parts.push(`${list(lost)}を渡して${list(gained)}をもらい`);
  else if (lost.length) parts.push(`${list(lost)}を損し`);
  else if (gained.length) parts.push(`${list(gained)}を得し`);
  if (theirUp.length) parts.push(`${ups(theirUp)}を作られ`);
  else if (up.length) parts.push(`${ups(up)}を作れ`);
  if (!parts.length) return null;
  return parts.join('、') + 'ます';
}

const isMate = (n) => Math.abs(n) >= 30000;
const flat = (text) => text.replace('　', '');

// 1つの場面の説明。
// { me, mine: 指した手の手順, good: よい手の手順, after・before: それぞれの点数（me から見て） }
// → { title, mine: 指した手の文, good: よい手の文, both: 損得が同じときの文（違えば false） }
export function explain({ me, prev, mine, good, after, before }) {
  const { pos, move: played } = mine.steps[0];
  const best = good.steps[0].move;
  const target = pos.board[best.to];
  const lose = balance(mine, me);
  const win = balance(good, me);
  const has = (xs, t) => xs.some(([x]) => x === t);
  const onlyLost = !lose.gained.length && lose.lost.find(([t]) => t !== 'P' && !has(win.lost, t));
  const reply = mine.steps[1];

  let title;
  if (isMate(before) && before > 0) title = '相手の玉に詰みがありました';
  else if (isMate(after) && after < 0) title = '自分の玉が詰まされる手でした';
  else if (target && base(target.t) !== 'P') {
    const name = NAME[target.t] || S.PIECE_NAME[target.t];
    if (played.to === best.to) title = `${name}の取り方がちがいました`;
    else if (prev?.to === best.to) title = `${name}を取り返すところでした`;
    else title = `${S.ZEN_NUM[S.fileOf(best.to)]}${S.KANJI_NUM[S.rankOf(best.to)]}の${name}を取れるところでした`;
  } else if (onlyLost) title = `${NAME[onlyLost[0]]}を損する手でした`;
  else if (lose.theirUp.some((t) => !win.theirUp.includes(t))) title = `${ups(lose.theirUp.filter((t) => !win.theirUp.includes(t)))}を作られる手でした`;
  else if (S.inCheck(S.applyMove(pos, best), 1 - pos.turn)) title = '王手をかけるところでした';
  else title = `${flat(good.steps[0].text)}と指すところでした`;

  const say = (bal, score) => {
    if (isMate(score)) return score > 0 ? '相手の玉が詰みます' : '自分の玉が詰まされます';
    return balanceText(bal) || '駒の損得はまだありません';
  };
  // 損得が同じときに同じ文を2つ並べても、違いが伝わらない
  const same = !isMate(after) && !isMate(before) && balanceText(lose) === balanceText(win);
  const both = same && `どちらも${balanceText(lose) ? `${balanceText(lose)}が` : '駒の損得はまだなく'}、そのあとの形に差が出ます。続きを見比べてください。`;
  return {
    title,
    mine: `${flat(mine.steps[0].text)}だと${reply ? flat(reply.text) + (isMate(after) || balanceText(lose) ? 'で、' : '。') : '、'}${say(lose, after)}。`,
    // 取れる駒があっても、あとで取り返されることがある。そのときは、差し引きの話だと分かるようにする
    good: `${flat(good.steps[0].text)}なら、${balanceText(win) && target && !has(win.gained, base(target.t)) && !isMate(before) ? '差し引きで' : ''}${say(win, before)}。`,
    both,
  };
}
