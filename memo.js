// 読み取りメモ（本の手順を文字で書いたもの）を、手順の木に変える。
// 1手ずつ「この局面で、この書き方になる手があるか」をルールで確かめる。
//
// メモの書き方：
//   # 1巻 第1章 章の名前
//   四間飛車側: 先手
//   本線 p12: ▲７六歩 △３四歩 ▲６六歩 [第1図 p13] △８四歩 …
//   変化A（本線の4手目から）p14: △６二銀 ▲４八玉 …
//   変化B（変化Aの8手目から）p16: …
//   失敗1（本線の5手目から）p15: ▲５六歩 △８六歩 …
// - [第1図 p13] は直前の手につく図。[p13] だけならそこからページが変わる
// - 「〜の N手目から」の N は、初手から数えた手数。その手が新しい分岐の最初の手になる
// - 失敗の最初の手が本の失敗例、そのあとが咎め方
// - 居飛車番の問題の手は、手のすぐ後ろに {居飛車番} と書く（例：△７七角成{居飛車番}）。木では quiz: true になる
// - 本の問題の答えの手には {問12} と書ける（続けて書ける：△８二飛{居飛車番}{問12}）。木では q: 12 になる
// - 「狙い 問12: …」の行に、その問題の手の理由を自分の言葉で短く書ける（本の文章は写さない）。木では aims になる
//
// 途中の局面から始める章（初手からの手順がないもの）は、問題図ごとに「局面」の行と盤を書く：
//   局面 問212 p250: △２四桂まで
//   後手の持ち駒: 香歩
//   |v香 竜 ・ ・ ・v金 ・v桂v香|   ← 9段。後手の駒は前に v、先手の駒は前に空白、空きマスは「 ・」
//   先手の持ち駒: 角桂歩
//   本線 p251: ▲２二角 …            ← 手数はこの局面から 1手目と数える
// - 「本線」「変化A」「失敗1」の名前は局面ごとに別々（次の「局面」の行でリセットされる）

import * as S from './shogi.js';

const RANK_LETTER = 'abcdefghi';

export function toUsi(m) {
  const sq = (i) => `${S.fileOf(i)}${RANK_LETTER[S.rankOf(i) - 1]}`;
  if (m.drop) return `${m.piece}*${sq(m.to)}`;
  return sq(m.from) + sq(m.to) + (m.promote ? '+' : '');
}

// 書き方の揺れをそろえる
export function normalize(text) {
  return text
    .replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0))
    .replace(/☗/g, '▲').replace(/☖/g, '△')
    .replace(/龍/g, '竜').replace(/王/g, '玉')
    .replace(/仝/g, '同')
    .replace(/[１-９][一二三四五六七八九]同/g, '同') // 本の「７五同歩」の書き方
    .replace(/[\s　]/g, '');
}

// 打・不成・右左などの付け足しを外した形（ゆるく照らし合わせる用）
function loose(text) {
  return normalize(text).replace(/(打|不成|右|左|直|上|引|寄)+$/, '').replace(/(打|右|左|直|上|引|寄)+(?=成$)/, '');
}

export class MemoError extends Error {}

const PIECE_OF = {
  歩: 'P', 香: 'L', 桂: 'N', 銀: 'S', 金: 'G', 角: 'B', 飛: 'R', 玉: 'K', 王: 'K',
  と: '+P', 杏: '+L', 圭: '+N', 全: '+S', 馬: '+B', 竜: '+R', 龍: '+R',
};
const FULL_SET = { P: 18, L: 4, N: 4, S: 4, G: 4, B: 2, R: 2, K: 2 };
const KANJI_COUNT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function parseBoardRow(text, where) {
  const cells = [...text.matchAll(/([ v])([^ v])/g)];
  if (cells.length !== 9 || cells.map((m) => m[0]).join('') !== text) {
    throw new MemoError(`${where}：盤の1段は9マス（「 歩」「v歩」「 ・」の2文字ずつ）で書く「${text}」`);
  }
  return cells.map(([, v, ch]) => {
    if (ch === '・') return null;
    if (!PIECE_OF[ch]) throw new MemoError(`${where}：分からない駒「${ch}」`);
    return { t: PIECE_OF[ch], c: v === 'v' ? S.GOTE : S.SENTE };
  });
}

// 「角桂歩四」「飛 歩2」「なし」
function parseHand(text, where) {
  const h = { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
  const t = text.replace(/[\s　]/g, '').replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  if (t === 'なし') return h;
  const re = /([飛角金銀桂香歩])(十[一二三四五六七八]?|[一二三四五六七八九]|\d+)?/g;
  let m, used = 0;
  while ((m = re.exec(t))) {
    used += m[0].length;
    const n = !m[2] ? 1 : /^\d/.test(m[2]) ? +m[2]
      : m[2][0] === '十' ? 10 + (KANJI_COUNT[m[2][1]] || 0) : KANJI_COUNT[m[2]];
    h[PIECE_OF[m[1]]] += n;
  }
  if (!t || used !== t.length) throw new MemoError(`${where}：持ち駒の書き方が分からない「${text}」`);
  return h;
}

// 書き写した局面がおかしくないかを確かめる
function checkPosition(pos, where, warnings) {
  const count = { P: 0, L: 0, N: 0, S: 0, G: 0, B: 0, R: 0, K: 0 };
  const kings = [0, 0];
  const pawns = new Set();
  pos.board.forEach((p, i) => {
    if (!p) return;
    count[p.t.replace('+', '')]++;
    if (p.t === 'K') kings[p.c]++;
    if (p.t === 'P') {
      const k = `${p.c}-${S.fileOf(i)}`;
      if (pawns.has(k)) throw new MemoError(`${where}：${S.fileOf(i)}筋が二歩になっている`);
      pawns.add(k);
    }
  });
  for (const h of pos.hands) for (const t of S.HAND_ORDER) count[t] += h[t];
  if (kings[0] !== 1 || kings[1] !== 1) throw new MemoError(`${where}：玉が1枚ずつない（先手${kings[0]}・後手${kings[1]}）`);
  const diff = Object.keys(FULL_SET).filter((t) => count[t] !== FULL_SET[t])
    .map((t) => `${S.PIECE_NAME[t]}が${count[t]}枚（正しくは${FULL_SET[t]}枚）`);
  if (diff.length) warnings.push(`${where}：駒の合計が合わない。${diff.join('、')}`);
  if (S.inCheck(pos, 1 - pos.turn)) throw new MemoError(`${where}：手番でない側の玉に王手がかかっている`);
}

function parseHeader(line, meta) {
  let m;
  if ((m = line.match(/^#\s*(\d+)巻\s*第(\d+)章\s*(.*)$/))) {
    meta.volume = +m[1]; meta.chapter = +m[2]; meta.title = m[3].trim();
    return true;
  }
  if ((m = line.match(/^四間飛車側\s*[:：]\s*(先手|後手)/))) {
    meta.side = m[1] === '先手' ? 'sente' : 'gote';
    return true;
  }
  return false;
}

// 1行の手順部分を、手と注釈に分ける
function tokenize(body) {
  const out = [];
  const re = /\[([^\]]*)\]|([▲△☗☖][^▲△☗☖\[\]]+)/g;
  let m;
  while ((m = re.exec(body))) {
    if (m[1] !== undefined) {
      const a = m[1].trim();
      const fig = a.match(/^(\S+図)/); // 第1図、問7B図、問8解答図 など
      const page = a.match(/p\s*(\d+)/);
      out.push({ note: true, fig: fig ? fig[1] : null, page: page ? +page[1] : null });
    } else {
      let t = m[2].trim();
      let quiz = false, badMark = null, qNo = null, q;
      while ((q = t.match(/[{｛]\s*([^{}｛｝]*?)\s*[}｝]\s*$/))) {
        const no = q[1].match(/^問\s*(\d+)$/);
        if (q[1] === '居飛車番') quiz = true; else if (no) qNo = +no[1]; else badMark = q[0];
        t = t.slice(0, q.index).trim();
      }
      out.push({ move: t, quiz, qNo, badMark });
    }
  }
  return out;
}

function findMove(pos, text, prevMove, where) {
  const legal = S.legalMoves(pos);
  const want = normalize(text);
  const mark = want[0];
  const myMark = pos.turn === S.SENTE ? '▲' : '△';
  if (mark !== myMark) {
    throw new MemoError(`${where} ${text}：この手は${myMark === '▲' ? '先手(▲)' : '後手(△)'}の番のはず`);
  }
  const named = legal.map((m) => ({ m, k: normalize(S.moveToKifu(pos, m, prevMove, legal)) }));
  const exact = named.filter((x) => x.k === want);
  if (exact.length === 1) return { move: exact[0].m, warning: null };
  // ゆるく照らし合わせて、1つに決まれば受け入れて注意を出す
  const lw = loose(text);
  const near = named.filter((x) => loose(x.k) === lw);
  if (near.length === 1) {
    return { move: near[0].m, warning: `${where} ${text}：正式な書き方は ${near[0].k}（このまま受け入れた）` };
  }
  // 「同」を使わず座標で書いた場合など
  if (prevMove) {
    const alt = named.filter((x) => loose(x.k.replace('同', S.ZEN_NUM[S.fileOf(prevMove.to)] + S.KANJI_NUM[S.rankOf(prevMove.to)])) === lw);
    if (alt.length === 1) {
      return { move: alt[0].m, warning: `${where} ${text}：正式な書き方は ${alt[0].k}（このまま受け入れた）` };
    }
  }
  const sameDest = named.filter((x) => x.k.slice(1, 3) === want.slice(1, 3) || x.k.includes(want.slice(1, 3))).map((x) => x.k);
  const hint = sameDest.length ? `（同じマスへ行ける手：${sameDest.slice(0, 6).join(' ')}）` : '';
  // 本の「直」（まっすぐ1マス前に進む）で決める
  if (near.length > 1 && /直/.test(normalize(text))) {
    const fwd = pos.turn === S.SENTE ? -1 : 1;
    const st = near.filter((x) => !x.m.drop && S.fileOf(x.m.from) === S.fileOf(x.m.to) && S.rankOf(x.m.to) - S.rankOf(x.m.from) === fwd);
    if (st.length === 1) return { move: st[0].m, warning: null };
  }
  if (near.length > 1) throw new MemoError(`${where} ${text}：どの駒か決まらない${hint}`);
  throw new MemoError(`${where} ${text}：この局面では指せない${hint}`);
}

// メモの文字 → 手順の木。old（前に作った木）があれば、同じ手には同じ番号をつけ直す
export function memoToTree(memoText, old = null) {
  const aims = {};       // 問題番号 → 本の狙い（自分の言葉の要点）
  const meta = { book: '四間飛車を指しこなす本', volume: null, chapter: null, title: '', side: null };
  let lines = {};        // 手順の名前 → その手順の各手のノード（1手目から）
  let root = [];
  const starts = [];     // 途中の局面から始める章：問題図ごとの { name, page, sfen, last, lastTo, root }
  let start = null;      // いま読んでいる局面（初手から始まる章では null）
  let hadPlain = false;  // 初手からの手順が書かれているか
  const warnings = [];
  const oldIndex = new Map(); // 初手からの usi の並び → id
  let nextId = old?.nextId || 1;
  if (old) {
    const walk = (nodes, path) => {
      for (const n of nodes) {
        const p = path + '/' + n.usi;
        oldIndex.set(p, n.id);
        walk(n.children || [], p);
      }
    };
    walk(old.root, '');
    for (const st of old.starts || []) walk(st.root, st.name);
  }

  // 局面の盤と持ち駒を読み終えたら、始まりの局面にする
  const closeStart = () => {
    if (!start || start.pos) return;
    const w = start.where;
    if (start.rows.length !== 9) throw new MemoError(`${w}：盤が${start.rows.length}段しかない（9段要る）`);
    if (!start.hands[0] || !start.hands[1]) throw new MemoError(`${w}：「先手の持ち駒」と「後手の持ち駒」の両方の行が要る（なければ「なし」）`);
    start.pos = { board: start.rows.flat(), hands: start.hands, turn: start.turn };
    checkPosition(start.pos, w, warnings);
    const p = start.pos.board[start.lastTo];
    if (!p || p.c === start.turn) throw new MemoError(`${w}：「${start.last}まで」なのに、そのマスに指した側の駒がない`);
    start.out.sfen = S.toSfen(start.pos);
  };
  const endStart = () => {
    if (!start) return;
    closeStart();
    if (!lines['本線']) throw new MemoError(`${start.where}：本線の行がない`);
  };

  const textLines = memoText.split(/\r?\n/);
  textLines.forEach((raw, li) => {
    const line = raw.trim();
    const lineNo = `メモ ${li + 1}行目`;
    if (!line || line.startsWith('//')) return;
    if (parseHeader(line, meta)) return;
    const aim = line.match(/^狙い\s*問\s*(\d+)\s*[:：]\s*(.*)$/);
    if (aim) {
      if (!aim[2]) throw new MemoError(`${lineNo}：狙いの文がない`);
      if (aims[aim[1]]) throw new MemoError(`${lineNo}：問${aim[1]}の狙いがもう一つある`);
      aims[aim[1]] = aim[2];
      return;
    }
    let name, base = null, startAt = 1, page = null, body;
    let m;
    if ((m = line.match(/^局面\s+(\S+)\s*(?:p\s*(\d+))?\s*[:：]\s*([▲△☗☖]\S+?)\s*まで$/))) {
      if (hadPlain) throw new MemoError(`${lineNo}：初手からの手順と「局面」は同じ章に書けない`);
      endStart();
      if (starts.some((s) => s.name === m[1])) throw new MemoError(`${lineNo}：局面「${m[1]}」がもう一つある`);
      // 「△７三同銀」のような図の書き方は、マスが分かるようにそのまま残す
      const last = m[3].replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0)).replace(/☗/g, '▲').replace(/☖/g, '△');
      const sq = last.match(/^([▲△])([１-９])([一二三四五六七八九])/);
      if (!sq) throw new MemoError(`${lineNo}：最後の手はマスの名前で書く（例：△２四桂まで）`);
      const lastTo = S.idx(S.ZEN_NUM.indexOf(sq[2]), S.KANJI_NUM.indexOf(sq[3]));
      lines = {};
      root = [];
      const out = { name: m[1], page: m[2] ? +m[2] : null, sfen: null, last, lastTo, root };
      starts.push(out);
      start = { where: `${lineNo}（局面 ${m[1]}）`, rows: [], hands: [null, null], turn: sq[1] === '▲' ? S.GOTE : S.SENTE, last, lastTo, out, pos: null };
      return;
    }
    if ((m = line.match(/^(先手|後手)の持ち駒\s*[:：]\s*(.*)$/))) {
      if (!start || start.pos) throw new MemoError(`${lineNo}：持ち駒は「局面」の行のすぐ下に書く`);
      start.hands[m[1] === '先手' ? S.SENTE : S.GOTE] = parseHand(m[2], lineNo);
      return;
    }
    if ((m = line.match(/^\|([^|]*)\|/))) {
      if (!start || start.pos) throw new MemoError(`${lineNo}：盤は「局面」の行のすぐ下に書く`);
      start.rows.push(parseBoardRow(m[1], lineNo));
      return;
    }
    if ((m = line.match(/^本線\s*(?:p\s*(\d+))?\s*[:：]\s*(.*)$/))) {
      name = '本線'; page = m[1] ? +m[1] : null; body = m[2];
    } else if ((m = line.match(/^((?:変化|失敗)\S*?)\s*[（(]\s*(\S+?)の\s*(\d+)\s*手目から\s*[）)]\s*(?:p\s*(\d+))?\s*[:：]\s*(.*)$/))) {
      name = m[1]; base = m[2]; startAt = +m[3]; page = m[4] ? +m[4] : null; body = m[5];
    } else {
      throw new MemoError(`${lineNo}：書き方が分からない行です「${line}」`);
    }
    if (lines[name]) throw new MemoError(`${lineNo}：「${name}」という名前の手順がもう一つある`);
    const isMistake = name.startsWith('失敗');

    if (start) closeStart(); else hadPlain = true;

    // 分岐のもとになる局面まで進める
    let pos = start ? start.pos : S.initialPosition();
    let prev = start ? { to: start.lastTo } : null;
    const nodes = [];
    let siblings = root;
    let path = start ? start.out.name : '';
    if (base) {
      const bl = lines[base];
      if (!bl) throw new MemoError(`${lineNo}：もとの手順「${base}」がまだ出てきていない（先に書く）`);
      if (startAt < 1 || startAt > bl.length + 1) {
        throw new MemoError(`${lineNo}：「${base}」は${bl.length}手しかないので、${startAt}手目からは分かれられない`);
      }
      for (let k = 0; k < startAt - 1; k++) {
        const n = bl[k];
        nodes.push(n);
        pos = S.applyMove(pos, n._move);
        prev = n._move;
        path += '/' + n.usi;
        siblings = n.children;
      }
    }

    let moveNo = startAt;
    let first = true;
    for (const tok of tokenize(body)) {
      if (tok.note) {
        if (tok.fig) {
          const last = nodes[nodes.length - 1];
          if (!last) throw new MemoError(`${lineNo}：図の前に手がない`);
          last.fig = tok.fig;
          if (tok.page) { last.page = tok.page; page = tok.page; }
        } else if (tok.page) {
          page = tok.page;
        }
        continue;
      }
      const where = `${lineNo}（${start ? start.out.name + ' ' : ''}${name} ${moveNo}手目）`;
      if (tok.badMark) throw new MemoError(`${where} ${tok.move}：「${tok.badMark}」は分からない印（使えるのは {居飛車番} と {問12} の形だけ）`);
      if (tok.quiz) {
        const sideTurn = meta.side === 'sente' ? S.SENTE : S.GOTE;
        if (!meta.side) throw new MemoError(`${lineNo}：{居飛車番} より前に「四間飛車側: 先手/後手」の行が要る`);
        if (pos.turn === sideTurn) throw new MemoError(`${where} ${tok.move}：{居飛車番} は居飛車側の手にだけつける（これは四間飛車側の手）`);
      }
      const { move, warning } = findMove(pos, tok.move, prev, where);
      if (warning) warnings.push(warning);
      const usi = toUsi(move);
      path += '/' + usi;
      let node = siblings.find((n) => n.usi === usi);
      if (!node) {
        let kind = 'main';
        if (name !== '本線') kind = (first && isMistake) ? 'mistake' : 'variation';
        const id = oldIndex.get(path) || `n${nextId++}`;
        node = { id, usi, kifu: S.moveToKifu(pos, move, prev), kind };
        if (tok.quiz) node.quiz = true;
        if (tok.qNo) node.q = tok.qNo;
        node.page = page;
        node.children = [];
        Object.defineProperty(node, '_move', { value: move, enumerable: false });
        siblings.push(node);
      } else if (first && base) {
        throw new MemoError(`${where} ${tok.move}：もとの手順と同じ手なので、分岐になっていない`);
      }
      nodes.push(node);
      pos = S.applyMove(pos, move);
      prev = move;
      siblings = node.children;
      moveNo++;
      first = false;
    }
    if (nodes.length === startAt - 1) throw new MemoError(`${lineNo}：手が1つも書かれていない`);
    lines[name] = nodes;
  });

  if (start) endStart();
  else if (!lines['本線']) throw new MemoError('本線の行がない');
  if (!meta.side) throw new MemoError('「四間飛車側: 先手」または「後手」の行がない');
  // 本線を先頭に並べる
  const sortKids = (ns) => {
    ns.sort((a, b) => (a.kind === 'main' ? -1 : 0) - (b.kind === 'main' ? -1 : 0));
    ns.forEach((n) => sortKids(n.children));
  };
  if (starts.length) starts.forEach((s) => sortKids(s.root)); else sortKids(root);

  const tree = {
    book: meta.book, volume: meta.volume, chapter: meta.chapter, title: meta.title,
    side: meta.side, start: starts.length ? 'positions' : 'startpos', nextId,
    ...(Object.keys(aims).length ? { aims } : {}),
    ...(starts.length ? { starts, root: [] } : { root }),
  };
  const known = new Set(starts.map((s) => s.name.replace(/^問/, '')));
  const collect = (ns) => ns.forEach((n) => { if (n.q) known.add(String(n.q)); collect(n.children); });
  collect(root);
  starts.forEach((s) => collect(s.root));
  for (const q of Object.keys(aims)) if (!known.has(q)) throw new MemoError(`狙い 問${q}：この章にその問題がない`);
  return { tree, warnings };
}
