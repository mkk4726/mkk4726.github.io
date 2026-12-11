import type { CachedNote, TreeEntry } from '../types';
import { parseFrontmatter } from './frontmatter';
import { parseWikilinkInner, resolveVaultTarget } from './wikilink';

export interface OutlineHeading {
  level: number;
  text: string;
  /** 1-based line number inside the body (excluding frontmatter) */
  bodyLine: number;
  /** 1-based line number inside the full markdown document */
  fullLine: number;
  slug: string;
}

export interface OutgoingLinkItem {
  targetPath: string;
  alias: string;
  resolved: TreeEntry | null;
  isEmbed: boolean;
}

export interface BacklinkItem {
  sourcePath: string;
  sourceTitle: string;
  snippet: string;
}

export interface ObsidianBookmark {
  type: 'file' | 'folder' | 'group' | string;
  path?: string;
  title?: string;
  ctime?: number;
  items?: ObsidianBookmark[];
}

export function headingSlug(text: string): string {
  return `sec-${text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')}`;
}

export function extractOutline(markdown: string): OutlineHeading[] {
  const parsed = parseFrontmatter(markdown);
  const lines = parsed.body.split(/\r?\n/);
  const headings: OutlineHeading[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (m) {
      const text = m[2].replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t: string, a?: string) =>
        (a ?? t).trim(),
      );
      headings.push({
        level: m[1].length,
        text,
        bodyLine: i + 1,
        fullLine: parsed.bodyStartLine + i,
        slug: headingSlug(text),
      });
    }
  }
  return headings;
}

const WIKILINK_RE = /(!)?\[\[([^\]]+)\]\]/g;

export function extractOutgoingLinks(
  markdown: string,
  treeEntries: TreeEntry[],
  currentPath: string,
): OutgoingLinkItem[] {
  const seen = new Set<string>();
  const out: OutgoingLinkItem[] = [];
  let match: RegExpExecArray | null;
  WIKILINK_RE.lastIndex = 0;

  while ((match = WIKILINK_RE.exec(markdown)) !== null) {
    const isEmbed = Boolean(match[1]);
    const info = parseWikilinkInner(match[2], isEmbed);
    if (!info.targetPath) continue;
    const key = `${isEmbed ? '!' : ''}${info.targetPath}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      targetPath: info.targetPath,
      alias: info.alias,
      resolved: resolveVaultTarget(info.targetPath, treeEntries, currentPath),
      isEmbed,
    });
  }
  return out;
}

export function computeBacklinks(
  targetPath: string,
  cachedNotes: CachedNote[],
): BacklinkItem[] {
  const targetNoExt = targetPath.replace(/\.md$/i, '');
  const targetBase = targetNoExt.split('/').pop() ?? targetNoExt;
  const targetLower = targetNoExt.toLowerCase();
  const baseLower = targetBase.toLowerCase();

  const results: BacklinkItem[] = [];

  for (const note of cachedNotes) {
    if (note.path === targetPath) continue;
    const lines = note.content.split(/\r?\n/);
    for (const line of lines) {
      WIKILINK_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      let matched = false;
      while ((match = WIKILINK_RE.exec(line)) !== null) {
        const info = parseWikilinkInner(match[2], Boolean(match[1]));
        const cleaned = info.targetPath.replace(/\.md$/i, '').toLowerCase();
        if (cleaned === targetLower || cleaned === baseLower || cleaned.endsWith(`/${baseLower}`)) {
          matched = true;
          break;
        }
      }
      if (matched) {
        results.push({
          sourcePath: note.path,
          sourceTitle: note.path.split('/').pop()?.replace(/\.md$/i, '') ?? note.path,
          snippet: line.trim().slice(0, 140),
        });
        break;
      }
    }
  }

  return results.sort((a, b) => a.sourceTitle.localeCompare(b.sourceTitle, 'ko'));
}

export interface TagSummary {
  tag: string;
  count: number;
  paths: string[];
}

export interface BookmarkItem {
  path: string;
  title: string;
}

export function collectTagsFromNotes(cachedNotes: CachedNote[]): TagSummary[] {
  const tagMap = new Map<string, Set<string>>();

  for (const note of cachedNotes) {
    const fmTags = note.frontmatter['tags'];
    const fmList = Array.isArray(fmTags) ? fmTags : fmTags ? [fmTags] : [];
    for (const raw of fmList) {
      const tag = String(raw).replace(/^#/, '').trim();
      if (!tag) continue;
      let set = tagMap.get(tag);
      if (!set) {
        set = new Set();
        tagMap.set(tag, set);
      }
      set.add(note.path);
    }

    // Inline #tags (avoiding markdown headings and URL fragments)
    const body = parseFrontmatter(note.content).body;
    const inlineMatches = body.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu);
    for (const m of inlineMatches) {
      const tag = m[1];
      if (!tag || /^\d+$/.test(tag)) continue;
      let set = tagMap.get(tag);
      if (!set) {
        set = new Set();
        tagMap.set(tag, set);
      }
      set.add(note.path);
    }
  }

  return [...tagMap.entries()]
    .map(([tag, paths]) => {
      const sorted = [...paths].sort();
      return { tag, count: sorted.length, paths: sorted };
    })
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ko'));
}

export function parseBookmarksJson(raw: string): BookmarkItem[] {
  try {
    const data = JSON.parse(raw) as { items?: ObsidianBookmark[] };
    const seen = new Set<string>();
    const results: BookmarkItem[] = [];
    const walk = (items?: ObsidianBookmark[]) => {
      if (!Array.isArray(items)) return;
      for (const item of items) {
        if (item.type === 'file' && typeof item.path === 'string' && item.path.trim()) {
          const p = item.path.trim();
          if (!seen.has(p)) {
            seen.add(p);
            const fallbackTitle = p.split('/').pop()?.replace(/\.(md|base)$/i, '') ?? p;
            results.push({
              path: p,
              title: item.title?.trim() || fallbackTitle,
            });
          }
        }
        if (Array.isArray(item.items)) walk(item.items);
      }
    };
    walk(data.items);
    return results;
  } catch {
    return [];
  }
}

export function countWordsAndChars(markdown: string): { words: number; chars: number } {
  const body = parseFrontmatter(markdown).body.trim();
  if (!body) return { words: 0, chars: 0 };
  const words = body.split(/\s+/).filter(Boolean).length;
  return { words, chars: body.length };
}
