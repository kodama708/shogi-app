// 盤と持ち駒の表示。下に来る側（bottom）を変えられる。
import * as S from './shogi.js';

// 駒の絵（art/pieces.webp）の並び順。上の段が手前の人の駒、下の段が向かいの人の駒
export const ART = ['K', 'R', 'B', 'G', 'S', 'N', 'L', 'P', '+R', '+B', '+S', '+N', '+L', '+P'];

const SVG = 'http://www.w3.org/2000/svg';

export function pieceEl(t, c, bottom = S.SENTE) {
  const d = document.createElement('div');
  const far = c !== bottom;
  d.className = 'piece' + (far ? ' gote' : '') + (t.startsWith('+') ? ' promoted' : '');
  d.style.backgroundPosition = `${(ART.indexOf(t) / (ART.length - 1)) * 100}% ${far ? 100 : 0}%`;
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', (c === S.SENTE ? '▲' : '△') + S.PIECE_NAME[t]);
  return d;
}

export class BoardView {
  constructor({ board, files, ranks, handTop, handBottom }, { onSquare, onHand }) {
    this.el = { board, files, ranks, handTop, handBottom };
    this.onSquare = onSquare;
    this.onHand = onHand;
    this.bottom = S.SENTE;
    this.squares = [];
    for (let d = 0; d < 81; d++) {
      const sq = document.createElement('div');
      sq.className = 'sq';
      const x = d % 9, y = Math.floor(d / 9);
      if ((x === 2 || x === 5) && (y === 2 || y === 5)) sq.classList.add('star');
      sq.addEventListener('click', () => this.onSquare(this.toIdx(d)));
      board.appendChild(sq);
      this.squares.push(sq);
    }
    this.arrows = document.createElementNS(SVG, 'svg');
    this.arrows.setAttribute('class', 'arrows');
    this.arrows.setAttribute('viewBox', '0 0 90 99'); // 1マス 10 × 11
    this.arrows.setAttribute('preserveAspectRatio', 'none');
    this.arrows.setAttribute('aria-hidden', 'true');
    board.appendChild(this.arrows);
    this.setBottom(S.SENTE);
  }

  // 画面の位置 d と盤のマス i の変換
  toIdx(d) { return this.bottom === S.SENTE ? d : 80 - d; }

  setBottom(c) {
    this.bottom = c;
    const fs = [9, 8, 7, 6, 5, 4, 3, 2, 1];
    const rs = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    if (c === S.GOTE) { fs.reverse(); rs.reverse(); }
    this.el.files.replaceChildren(...fs.map((f) => Object.assign(document.createElement('span'), { textContent: f })));
    this.el.ranks.replaceChildren(...rs.map((r) => Object.assign(document.createElement('span'), { textContent: S.KANJI_NUM[r] })));
  }

  // 動いた駒を、元のマス（打った手は少し大きい所）からすべらせる
  slide(move) {
    const el = this.squares[this.toIdx(move.to)];
    const piece = el.firstElementChild;
    if (!piece?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let from = { scale: '1.35', opacity: 0.3 };
    if (move.from != null) {
      const a = this.squares[this.toIdx(move.from)].getBoundingClientRect();
      const b = el.getBoundingClientRect();
      from = { translate: `${a.left - b.left}px ${a.top - b.top}px` };
    }
    el.classList.add('moving');
    const end = () => el.classList.remove('moving');
    piece.animate([from, {}], { duration: 220, easing: 'ease-out' }).finished.then(end, end);
  }

  // 矢印。元いたマスの駒の字にかからないように、マスの端の近くから出す。打つ手は、行き先を丸で囲む
  drawArrows(list) {
    const at = (i) => { const d = this.toIdx(i); return [(d % 9) * 10 + 5, Math.floor(d / 9) * 11 + 5.5]; };
    const same = list.length > 1 && list.every((a) => a.move.to === list[0].move.to);
    this.arrows.replaceChildren(...list.map(({ move, kind }, k) => {
      const [bx, by] = at(move.to);
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('class', kind);
      if (move.drop) {
        const r = same && k ? 3.2 : 4.4;
        p.setAttribute('d', `M${bx - r} ${by}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`);
        p.classList.add('ring');
        return p;
      }
      const [ax, ay] = at(move.from);
      const len = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
      const off = same ? (k ? 1.6 : -1.6) : 0; // 行き先が同じときは、少しずらして並べる
      const pt = (along, across) => `${(ax + ux * along - uy * (across + off)).toFixed(2)} ${(ay + uy * along + ux * (across + off)).toFixed(2)}`;
      const start = 4, tip = len + 2.5, neck = tip - 5;
      p.setAttribute('d', `M${pt(start, -1.1)}L${pt(neck, -1.1)}L${pt(neck, -3)}L${pt(tip, 0)}L${pt(neck, 3)}L${pt(neck, 1.1)}L${pt(start, 1.1)}Z`);
      return p;
    }));
  }

  // opt: { selected, targets:Set, last（動いた先）, lastFrom（元いたマス）, slide（すべらせる手）, hint:{from,to}, handSelected:{c,t},
  //        arrows:[{ move, kind }], names:[下の駒台, 上の駒台] の呼び名 }
  render(pos, opt = {}) {
    const tg = opt.targets || new Set();
    this.squares.forEach((el, d) => {
      const i = this.toIdx(d);
      const p = pos.board[i];
      // 変わったマスだけ描き直す（絵の駒を毎回作り直すと、ちらつくことがあるため）
      const key = p ? `${p.t}${p.c}${this.bottom}` : '';
      if (el.dataset.key !== key || opt.slide?.to === i) {
        el.dataset.key = key;
        el.replaceChildren(...(p ? [pieceEl(p.t, p.c, this.bottom)] : []));
      }
      el.classList.toggle('last', opt.last === i);
      el.classList.toggle('good', opt.good === i);
      el.classList.toggle('last-from', opt.lastFrom === i);
      el.classList.toggle('selected', opt.selected === i);
      el.classList.toggle('target', tg.has(i));
      el.classList.toggle('has-piece', !!p);
      for (const kind of ['mine', 'best']) el.classList.toggle('mark-' + kind, !!opt.arrows?.some((a) => a.kind === kind && (a.move.from === i || a.move.to === i)));
      el.classList.toggle('hint', !!opt.hint && (opt.hint.from === i || opt.hint.to === i));
    });
    const arrows = opt.arrows || [];
    this.drawArrows(arrows);
    const sides = [[this.el.handBottom, this.bottom], [this.el.handTop, 1 - this.bottom]];
    for (const [k, [el, c]] of sides.entries()) {
      el.replaceChildren();
      el.classList.toggle('turn', !!opt.showTurn && c === pos.turn); // 番が来た側の駒台を光らせる
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = opt.names?.[k] ?? (c === S.SENTE ? '▲持駒' : '△持駒');
      el.appendChild(label);
      for (const t of S.HAND_ORDER) {
        const n = pos.hands[c][t];
        if (!n) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        if (opt.handSelected && opt.handSelected.c === c && opt.handSelected.t === t) b.classList.add('selected');
        if (opt.hint && opt.hint.drop === t && c === pos.turn) b.classList.add('hint');
        b.appendChild(pieceEl(t, c, this.bottom));
        const from = arrows.find((a) => a.move.drop && a.move.piece === t && c === pos.turn);
        if (from) b.classList.add('mark-' + from.kind);
        if (n > 1) {
          const badge = document.createElement('span');
          badge.className = 'count';
          badge.textContent = n;
          b.appendChild(badge);
        }
        b.addEventListener('click', () => this.onHand(c, t));
        el.appendChild(b);
      }
    }
    if (opt.slide) this.slide(opt.slide);
  }
}
