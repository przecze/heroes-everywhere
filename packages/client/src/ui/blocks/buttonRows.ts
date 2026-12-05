// Buttons in rows, a shorter last row centred: the main menu's buttons held upright, Mass Recruit's columns. One
// geometry for both the layout and any estimate of it (the main menu's picture is sized by the room the rows leave),
// so the two can't drift apart. Pure: sizes in, boxes out.

/** Where the i-th of `n` things goes in rows of `perRow`: its row, its column, and how many share its row. */
export function rowOf(i: number, n: number, perRow: number): { row: number; col: number; inRow: number } {
  const row = Math.floor(i / perRow);
  return { row, col: i % perRow, inRow: Math.min(perRow, n - row * perRow) };
}

export interface ButtonRows {
  /** The scale every button takes. */
  k: number;
  rows: number;
  /** The block's height: the rows, with a gap above, between and below them. */
  height: number;
  /** The i-th button's top left, scaled; y from the top of the first row (a gap under the block's top). */
  at(i: number): { x: number; y: number };
}

/**
 * `sizes` (unscaled) in rows of `perRow` across `width`, each cell as big as the biggest button, scaled up to `most`
 * but no more than `room` (the block's height, its gaps included) and the width allow; the buttons centred in
 * their cells, the cells spread evenly, a shorter last row centred.
 */
export function buttonRows(sizes: readonly { w: number; h: number }[], o: { perRow: number; gap: number; most: number; width: number; room: number }): ButtonRows {
  const rows = Math.ceil(sizes.length / o.perRow);
  const w = Math.max(...sizes.map((s) => s.w));
  const h = Math.max(...sizes.map((s) => s.h));
  const k = Math.min(o.most, (o.room - (rows + 1) * o.gap) / rows / h, (o.width - (o.perRow + 1) * o.gap) / o.perRow / w);
  const [cw, ch] = [w * k, h * k];
  const gap = (o.width - o.perRow * cw) / (o.perRow + 1);
  return {
    k,
    rows,
    height: rows * ch + (rows + 1) * o.gap,
    at(i) {
      const { row, col, inRow } = rowOf(i, sizes.length, o.perRow);
      const left = (o.width - inRow * cw - (inRow - 1) * gap) / 2;
      return { x: left + col * (cw + gap) + (cw - sizes[i].w * k) / 2, y: row * (ch + o.gap) + (ch - sizes[i].h * k) / 2 };
    },
  };
}
