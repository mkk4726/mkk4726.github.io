import type { TreeEntry } from '../types';

export interface ParsedWikilink {
  rawTarget: string;
  targetPath: string;
  subpath: string;
  alias: string;
  isEmbed: boolean;
}

/**
 * Parses an Obsidian wikilink inner payload (handling escaped `\|` inside markdown tables).
 */
export function parseWikilinkInner(inner: string, isEmbed: boolean): ParsedWikilink {
  const unescaped = inner.replace(/\\\|/g, '|');
  const pipeIdx = unescaped.indexOf('|');
  const rawTarget = (pipeIdx >= 0 ? unescaped.slice(0, pipeIdx) : unescaped).trim();
  const explicitAlias = pipeIdx >= 0 ? unescaped.slice(pipeIdx + 1).trim() : '';

  const hashIdx = rawTarget.indexOf('#');
  const targetPath = (hashIdx >= 0 ? rawTarget.slice(0, hashIdx) : rawTarget).trim();
  const subpath = hashIdx >= 0 ? rawTarget.slice(hashIdx + 1).trim() : '';

  const fallbackAlias = targetPath.split('/').pop()?.replace(/\.md$/i, '') || rawTarget;

  return {
    rawTarget,
    targetPath,
    subpath,
    alias: explicitAlias || fallbackAlias,
    isEmbed,
  };
}

/**
 * Resolves an Obsidian target (relative to vault root or basename) against `treeIndex`.
 */
export function resolveVaultTarget(
  targetPath: string,
  treeEntries: TreeEntry[],
  currentNotePath?: string,
): TreeEntry | null {
  const cleaned = targetPath.replace(/^\/+/, '').trim();
  if (!cleaned) return null;

  const hasExt = /\.[a-z0-9]{1,8}$/i.test(cleaned);
  // Dotted note names like `Meeting v1.2` look like they have an extension; still try `.md`.
  const candidates = hasExt ? [cleaned, `${cleaned}.md`] : [`${cleaned}.md`, cleaned];

  // 1. Exact path match from vault root
  for (const cand of candidates) {
    const exact = treeEntries.find((e) => e.path === cand);
    if (exact) return exact;
  }

  // 2. Relative to current note's folder (and `images/` subfolder for attachments)
  if (currentNotePath) {
    const folder = currentNotePath.includes('/')
      ? currentNotePath.slice(0, currentNotePath.lastIndexOf('/'))
      : '';
    if (folder) {
      for (const cand of candidates) {
        const sibling = treeEntries.find((e) => e.path === `${folder}/${cand}`);
        if (sibling) return sibling;
        const inImages = treeEntries.find((e) => e.path === `${folder}/images/${cand}`);
        if (inImages) return inImages;
      }
    }
  }

  // 3. Suffix / basename fallback (Obsidian shortest-path resolution)
  const lowerClean = cleaned.toLowerCase();
  const lowerMd = hasExt ? lowerClean : `${lowerClean}.md`;

  const suffixTargets = hasExt ? [lowerClean, `${lowerClean}.md`] : [lowerMd];
  for (const target of suffixTargets) {
    const suffixMatch = treeEntries.find((e) => {
      const lowerPath = e.path.toLowerCase();
      return lowerPath === target || lowerPath.endsWith(`/${target}`);
    });
    if (suffixMatch) return suffixMatch;
  }

  const baseMatch = treeEntries.find(
    (e) => e.basename.toLowerCase() === lowerClean && (!hasExt ? e.ext === 'md' : true),
  );
  return baseMatch ?? null;
}

/**
 * Sanitizes external URLs to block javascript:, data:, vbscript:, etc.
 */
export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getMimeTypeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'html':
    case 'htm':
      return 'text/html; charset=utf-8';
    case 'pdf':
      return 'application/pdf';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    case 'csv':
      return 'text/csv; charset=utf-8';
    case 'tsv':
      return 'text/tab-separated-values; charset=utf-8';
    case 'json':
    case 'canvas':
      return 'application/json; charset=utf-8';
    case 'txt':
    case 'log':
    case 'yml':
    case 'yaml':
    case 'xml':
    case 'css':
    case 'js':
    case 'ts':
    case 'tsx':
    case 'py':
    case 'sh':
    case 'sql':
      return 'text/plain; charset=utf-8';
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
      return 'audio/mp4';
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    default:
      return 'application/octet-stream';
  }
}
