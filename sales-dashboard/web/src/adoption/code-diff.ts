// Marks which lines of the "after" example are new compared with "before", for the adoption screen's side-by-side view.
export type DiffLine = { text: string; added: boolean };

/** Lines of `after` that are not in `before` (matched in order, so moved lines don't count as unchanged twice). */
export function addedLines(before: string, after: string): DiffLine[] {
  const old = before.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const now = after.replace(/\r\n/g, '\n').trimEnd().split('\n');
  // Longest common subsequence: the lines kept from `before`, in order.
  const m = old.length;
  const n = now.length;
  const len = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) len[i][j] = old[i] === now[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (j < n) {
    if (i < m && old[i] === now[j]) { out.push({ text: now[j], added: false }); i++; j++; }
    else if (i < m && len[i + 1][j] >= len[i][j + 1]) i++;
    else { out.push({ text: now[j], added: true }); j++; }
  }
  return out;
}
