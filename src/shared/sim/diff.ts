// Line diff and three-way merge for the practice simulator. Files are tiny, so O(n*m) LCS is fine.

export type DiffOp = { op: ' ' | '+' | '-'; line: string };

export const toLines = (text: string | undefined): string[] => {
  if (text === undefined || text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
};

export const fromLines = (lines: string[]): string => (lines.length ? lines.join('\n') + '\n' : '');

export function lineDiff(a: string | undefined, b: string | undefined): DiffOp[] {
  const x = toLines(a);
  const y = toLines(b);
  const n = x.length;
  const m = y.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ op: ' ', line: x[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ op: '-', line: x[i++] });
    else out.push({ op: '+', line: y[j++] });
  }
  while (i < n) out.push({ op: '-', line: x[i++] });
  while (j < m) out.push({ op: '+', line: y[j++] });
  return out;
}

export function countChanges(a: string | undefined, b: string | undefined) {
  let ins = 0;
  let del = 0;
  for (const d of lineDiff(a, b)) {
    if (d.op === '+') ins++;
    else if (d.op === '-') del++;
  }
  return { ins, del };
}

type Hunk = { start: number; end: number; lines: string[] };

// The single changed region of `side` relative to `base` (common prefix/suffix trimmed).
function hunk(base: string[], side: string[]): Hunk {
  let p = 0;
  while (p < base.length && p < side.length && base[p] === side[p]) p++;
  let s = 0;
  while (s < base.length - p && s < side.length - p && base[base.length - 1 - s] === side[side.length - 1 - s]) s++;
  return { start: p, end: base.length - s, lines: side.slice(p, side.length - s) };
}

export type MergeResult = { text: string | undefined; conflict: boolean };

// ponytail: each side is treated as one changed region, so two far-apart edits in the same file
// by one side plus an edit by the other may conflict where real Git would merge cleanly.
// Good enough for the lab fixtures; swap in a full diff3 if labs need multi-hunk merges.
export function merge3(
  base: string | undefined,
  ours: string | undefined,
  theirs: string | undefined,
  theirsLabel: string,
): MergeResult {
  if (ours === theirs) return { text: ours, conflict: false };
  if (ours === base) return { text: theirs, conflict: false };
  if (theirs === base) return { text: ours, conflict: false };
  if (ours === undefined || theirs === undefined) {
    // modify/delete: keep the surviving version in the working tree and report a conflict
    return { text: ours ?? theirs, conflict: true };
  }
  const b = toLines(base);
  const o = toLines(ours);
  const t = toLines(theirs);
  const h1 = hunk(b, o);
  const h2 = hunk(b, t);
  const apart = h1.end < h2.start || h2.end < h1.start;
  if (apart) {
    const [first, second] = h1.start <= h2.start ? [h1, h2] : [h2, h1];
    return {
      text: fromLines([
        ...b.slice(0, first.start),
        ...first.lines,
        ...b.slice(first.end, second.start),
        ...second.lines,
        ...b.slice(second.end),
      ]),
      conflict: false,
    };
  }
  const lo = Math.min(h1.start, h2.start);
  const hi = Math.max(h1.end, h2.end);
  const tail = b.length - hi;
  return {
    text: fromLines([
      ...b.slice(0, lo),
      '<<<<<<< HEAD',
      ...o.slice(lo, o.length - tail),
      '=======',
      ...t.slice(lo, t.length - tail),
      `>>>>>>> ${theirsLabel}`,
      ...b.slice(hi),
    ]),
    conflict: true,
  };
}

export const hasConflictMarkers = (text: string | undefined): boolean =>
  toLines(text).some((l) => l.startsWith('<<<<<<<') || l.startsWith('>>>>>>>') || l === '=======');
