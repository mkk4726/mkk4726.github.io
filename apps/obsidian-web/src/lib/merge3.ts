export interface Merge3Result {
  ok: boolean;
  merged: string;
}

interface DiffOp {
  type: 'equal' | 'replace';
  baseStart: number;
  baseEnd: number;
  otherLines: string[];
}

/**
 * Computes line-level diff blocks transforming `base` into `other` using LCS.
 */
function diffLines(base: string[], other: string[]): DiffOp[] {
  const n = base.length;
  const m = other.length;

  // Trim shared prefix and suffix to keep DP matrix small for long notes
  let prefix = 0;
  while (prefix < n && prefix < m && base[prefix] === other[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    base[n - 1 - suffix] === other[m - 1 - suffix]
  ) {
    suffix++;
  }

  const bMid = base.slice(prefix, n - suffix);
  const oMid = other.slice(prefix, m - suffix);
  const bn = bMid.length;
  const om = oMid.length;

  const ops: DiffOp[] = [];
  if (prefix > 0) {
    ops.push({ type: 'equal', baseStart: 0, baseEnd: prefix, otherLines: base.slice(0, prefix) });
  }

  // Guard against extreme pathological files: treat whole middle as one replace block
  if (bn * om > 1_500_000) {
    if (bn > 0 || om > 0) {
      ops.push({
        type: 'replace',
        baseStart: prefix,
        baseEnd: n - suffix,
        otherLines: oMid,
      });
    }
  } else {
    const dp = new Uint32Array((bn + 1) * (om + 1));
    const stride = om + 1;
    for (let i = bn - 1; i >= 0; i--) {
      for (let j = om - 1; j >= 0; j--) {
        if (bMid[i] === oMid[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    let repBaseStart = -1;
    let repOther: string[] = [];

    const flushReplace = (baseEndRel: number) => {
      if (repBaseStart !== -1 || repOther.length > 0) {
        const startAbs = prefix + (repBaseStart === -1 ? baseEndRel : repBaseStart);
        ops.push({
          type: 'replace',
          baseStart: startAbs,
          baseEnd: prefix + baseEndRel,
          otherLines: repOther,
        });
        repBaseStart = -1;
        repOther = [];
      }
    };

    while (i < bn || j < om) {
      if (i < bn && j < om && bMid[i] === oMid[j]) {
        flushReplace(i);
        const eqStart = i;
        while (i < bn && j < om && bMid[i] === oMid[j]) {
          i++;
          j++;
        }
        ops.push({
          type: 'equal',
          baseStart: prefix + eqStart,
          baseEnd: prefix + i,
          otherLines: bMid.slice(eqStart, i),
        });
      } else if (
        i < bn &&
        (j === om || dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)])
      ) {
        if (repBaseStart === -1) repBaseStart = i;
        i++;
      } else {
        if (repBaseStart === -1) repBaseStart = i;
        repOther.push(oMid[j]);
        j++;
      }
    }
    flushReplace(bn);
  }

  if (suffix > 0) {
    ops.push({
      type: 'equal',
      baseStart: n - suffix,
      baseEnd: n,
      otherLines: base.slice(n - suffix),
    });
  }

  return ops;
}

/**
 * Clean line-level 3-way merge.
 * Returns `{ ok: true, merged }` when local and remote edited non-overlapping regions
 * (or made identical edits). Returns `{ ok: false }` on overlapping conflicts.
 */
export function merge3Way(base: string, local: string, remote: string): Merge3Result {
  if (local === remote) return { ok: true, merged: local };
  if (local === base) return { ok: true, merged: remote };
  if (remote === base) return { ok: true, merged: local };

  const eol = remote.includes('\r\n') ? '\r\n' : '\n';
  const bLines = base.split(/\r?\n/);
  const lLines = local.split(/\r?\n/);
  const rLines = remote.split(/\r?\n/);

  const lChanges = diffLines(bLines, lLines).filter((op) => op.type === 'replace');
  const rChanges = diffLines(bLines, rLines).filter((op) => op.type === 'replace');

  const out: string[] = [];
  let cursor = 0;
  let li = 0;
  let ri = 0;

  while (li < lChanges.length || ri < rChanges.length) {
    const lc = lChanges[li];
    const rc = rChanges[ri];

    if (lc && (!rc || lc.baseEnd < rc.baseStart || (lc.baseEnd === rc.baseStart && lc.baseStart < rc.baseStart))) {
      out.push(...bLines.slice(cursor, lc.baseStart));
      out.push(...lc.otherLines);
      cursor = lc.baseEnd;
      li++;
      continue;
    }

    if (rc && (!lc || rc.baseEnd < lc.baseStart || (rc.baseEnd === lc.baseStart && rc.baseStart < lc.baseStart))) {
      out.push(...bLines.slice(cursor, rc.baseStart));
      out.push(...rc.otherLines);
      cursor = rc.baseEnd;
      ri++;
      continue;
    }

    // Overlapping or same-point edits
    if (
      lc &&
      rc &&
      lc.baseStart === rc.baseStart &&
      lc.baseEnd === rc.baseEnd &&
      lc.otherLines.length === rc.otherLines.length &&
      lc.otherLines.every((v, idx) => v === rc.otherLines[idx])
    ) {
      out.push(...bLines.slice(cursor, lc.baseStart));
      out.push(...lc.otherLines);
      cursor = lc.baseEnd;
      li++;
      ri++;
      continue;
    }

    return { ok: false, merged: local };
  }

  out.push(...bLines.slice(cursor));
  return { ok: true, merged: out.join(eol) };
}
