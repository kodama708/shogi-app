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
      let quiz = false, badMark = null;
      const q = t.match(/[{｛]\s*([^}｝]*?)\s*[}｝]\s*$/);
      if (q) {
        if (q[1] === '居飛車番') quiz = true; else badMark = q[0];
        t = t.slice(0, q.index).trim();
      }
      out.push({ move: t, quiz, badMark });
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
  const meta = { book: '四間飛車を指しこなす本', volume: null, chapter: null, title: '', side: null };
  const lines = {};      // 手順の名前 → その手順の各手のノード（1手目から）
  const root = [];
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
  }

  const textLines = memoText.split(/\r?\n/);
  textLines.forEach((raw, li) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    if (parseHeader(line, meta)) return;
    const lineNo = `メモ ${li + 1}行目`;
    let name, base = null, startAt = 1, page = null, body;
    let m;
    if ((m = line.match(/^本線\s*(?:p\s*(\d+))?\s*[:：]\s*(.*)$/))) {
      name = '本線'; page = m[1] ? +m[1] : null; body = m[2];
    } else if ((m = line.match(/^((?:変化|失敗)\S*?)\s*[（(]\s*(\S+?)の\s*(\d+)\s*手目から\s*[）)]\s*(?:p\s*(\d+))?\s*[:：]\s*(.*)$/))) {
      name = m[1]; base = m[2]; startAt = +m[3]; page = m[4] ? +m[4] : null; body = m[5];
    } else {
      throw new MemoError(`${lineNo}：書き方が分からない行です「${line}」`);
    }
    if (lines[name]) throw new MemoError(`${lineNo}：「${name}」という名前の手順がもう一つある`);
    const isMistake = name.startsWith('失敗');

    // 分岐のもとになる局面まで進める
    let pos = S.initialPosition();
    let prev = null;
    const nodes = [];
    let siblings = root;
    let path = '';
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
      const where = `${lineNo}（${name} ${moveNo}手目）`;
      if (tok.badMark) throw new MemoError(`${where} ${tok.move}：「${tok.badMark}」は分からない印（使えるのは {居飛車番} だけ）`);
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

  if (!lines['本線']) throw new MemoError('本線の行がない');
  if (!meta.side) throw new MemoError('「四間飛車側: 先手」または「後手」の行がない');
  // 本線を先頭に並べる
  const sortKids = (ns) => {
    ns.sort((a, b) => (a.kind === 'main' ? -1 : 0) - (b.kind === 'main' ? -1 : 0));
    ns.forEach((n) => sortKids(n.children));
  };
  sortKids(root);

  const tree = {
    book: meta.book, volume: meta.volume, chapter: meta.chapter, title: meta.title,
    side: meta.side, start: 'startpos', nextId, root,
  };
  return { tree, warnings };
}
