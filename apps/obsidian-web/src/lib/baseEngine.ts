import { parse as parseYaml } from 'yaml';
import type { CachedNote, TreeEntry } from '../types';
import { formatDateISO } from './dates';
import { normalizeDateValue } from './frontmatter';
import { parseWikilinkInner } from './wikilink';

export type BaseFilterNode =
  | string
  | { and: BaseFilterNode[] }
  | { or: BaseFilterNode[] }
  | { not: BaseFilterNode[] };

export interface BaseSortRule {
  property: string;
  direction?: 'ASC' | 'DESC' | string;
}

export interface BaseViewConfig {
  type: string;
  name: string;
  filters?: BaseFilterNode;
  groupBy?: { property: string; direction?: string };
  groupOrder?: string[];
  groupProperty?: string;
  subGroupProperty?: string;
  columnOrder?: string[];
  rowOrder?: string[];
  subGroupLabels?: string[];
  hiddenGroups?: string[];
  hideEmptySubGroups?: boolean;
  collapsedSubGroups?: string[];
  order?: string[];
  sort?: BaseSortRule[];
  startDate?: string;
  range?: string;
  showDone?: boolean;
  showTasks?: boolean;
  focus?: boolean;
  newNoteFolder?: string;
  newNoteTemplate?: string;
}

export interface ParsedBaseFile {
  filters?: BaseFilterNode;
  formulas: Record<string, string>;
  properties: Record<string, { displayName?: string }>;
  views: BaseViewConfig[];
}

export interface BaseContextNote {
  path: string;
  frontmatter: Record<string, unknown>;
}

export interface EvaluatedBaseRow {
  note: CachedNote;
  basename: string;
  folder: string;
  ext: string;
  formulas: Record<string, unknown>;
  /** Extracted numeric progress 0..100 if available */
  progressPct: number | null;
}

export function parseBaseYaml(raw: string): ParsedBaseFile {
  try {
    const doc = parseYaml(raw) as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') {
      return { formulas: {}, properties: {}, views: [] };
    }
    const formulas: Record<string, string> = {};
    if (doc.formulas && typeof doc.formulas === 'object') {
      for (const [k, v] of Object.entries(doc.formulas as Record<string, unknown>)) {
        if (typeof v === 'string') formulas[k] = v;
      }
    }
    const properties: Record<string, { displayName?: string }> = {};
    if (doc.properties && typeof doc.properties === 'object') {
      for (const [k, v] of Object.entries(doc.properties as Record<string, unknown>)) {
        if (v && typeof v === 'object') {
          const dn = (v as Record<string, unknown>).displayName;
          properties[k] = { displayName: typeof dn === 'string' ? dn : undefined };
        }
      }
    }
    const views: BaseViewConfig[] = Array.isArray(doc.views)
      ? (doc.views as BaseViewConfig[]).filter((v) => v && typeof v === 'object' && typeof v.name === 'string')
      : [];

    return {
      filters: doc.filters as BaseFilterNode | undefined,
      formulas,
      properties,
      views,
    };
  } catch {
    return { formulas: {}, properties: {}, views: [] };
  }
}

/** Extract positive `file.inFolder("...")` folders from filter tree to avoid scanning all 6,600 files. */
export function extractBaseCandidateFolders(
  base: ParsedBaseFile,
  view?: BaseViewConfig,
): string[] {
  const folders = new Set<string>();
  const walk = (node?: BaseFilterNode) => {
    if (!node) return;
    if (typeof node === 'string') {
      // Ignore negated `!file.inFolder(...)`
      const cleaned = node.replace(/!\s*file\.inFolder\([^)]*\)/g, '');
      for (const m of cleaned.matchAll(/file\.inFolder\(\s*["']([^"']+)["']\s*\)/g)) {
        folders.add(m[1].replace(/\/+$/, ''));
      }
      return;
    }
    if ('and' in node && Array.isArray(node.and)) node.and.forEach(walk);
    if ('or' in node && Array.isArray(node.or)) node.or.forEach(walk);
  };
  walk(base.filters);
  walk(view?.filters);
  return [...folders];
}

export function selectCandidatePaths(
  base: ParsedBaseFile,
  view: BaseViewConfig | undefined,
  treeEntries: TreeEntry[],
  contextNote?: BaseContextNote,
  maxNotes = 180,
): string[] {
  const folders = extractBaseCandidateFolders(base, view);
  const contextDate = normalizeDateValue(contextNote?.frontmatter['날짜']);

  let candidates = treeEntries.filter((e) => e.ext === 'md' && !e.path.startsWith('.obsidian/'));

  if (folders.length > 0) {
    // Narrow monthly task folder when contextNote has a date (e.g., 일상과 목표/할 일/2026-12/)
    const narrowedFolders = folders.map((f) => {
      if (f === '일상과 목표/할 일' && contextDate && contextDate.length >= 7) {
        const ym = contextDate.slice(0, 7);
        const monthlyExists = candidates.some((e) => e.path.startsWith(`${f}/${ym}/`));
        if (monthlyExists) return `${f}/${ym}`;
      }
      return f;
    });

    candidates = candidates.filter((e) =>
      narrowedFolders.some((f) => e.path === f || e.path.startsWith(`${f}/`)),
    );
  }

  // Exclude Templates & 가이드 early
  candidates = candidates.filter(
    (e) => !e.path.startsWith('Templates/') && e.basename !== '가이드' && e.basename !== 'README',
  );

  // Sort descending by path so date-named notes (하루기록 2026-12-11, 주간기록 2026-W50) appear first when capped
  candidates.sort((a, b) => b.path.localeCompare(a.path, 'ko'));

  return candidates.slice(0, maxNotes).map((e) => e.path);
}

// ============================================================================
// Safe Expression Parser & Evaluator (no eval / new Function)
// ============================================================================

type TokenType = 'num' | 'str' | 'ident' | 'op' | 'punct' | 'eof';
interface Token {
  type: TokenType;
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let out = '';
      while (i < len && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < len) {
          i++;
          out += input[i];
        } else {
          out += input[i];
        }
        i++;
      }
      if (i < len) i++;
      tokens.push({ type: 'str', value: out });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(input[i + 1]))) {
      let start = i;
      while (i < len && /[0-9.]/.test(input[i])) i++;
      tokens.push({ type: 'num', value: input.slice(start, i) });
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-character operators
    if (['!', '<', '>', '+', '-', '*', '/'].includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    // Punctuation
    if (['(', ')', '[', ']', ',', '.'].includes(ch)) {
      tokens.push({ type: 'punct', value: ch });
      i++;
      continue;
    }

    // Identifier (supports Korean/Unicode characters and underscores)
    let start = i;
    while (i < len && /[\p{L}\p{N}_$]/u.test(input[i])) i++;
    if (i > start) {
      tokens.push({ type: 'ident', value: input.slice(start, i) });
      continue;
    }

    // Skip unexpected char safely
    i++;
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

type ExprNode =
  | { kind: 'lit'; value: unknown }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: string; arg: ExprNode }
  | { kind: 'binary'; op: string; left: ExprNode; right: ExprNode }
  | { kind: 'member'; obj: ExprNode; prop: string }
  | { kind: 'index'; obj: ExprNode; index: ExprNode }
  | { kind: 'call'; callee: ExprNode; args: ExprNode[] };

function parseExpression(src: string): ExprNode | null {
  const tokens = tokenize(src);
  let pos = 0;

  const peek = () => tokens[pos] ?? { type: 'eof', value: '' };
  const consume = () => tokens[pos++] ?? { type: 'eof', value: '' };

  function parseOr(): ExprNode {
    let left = parseAnd();
    while (peek().type === 'op' && peek().value === '||') {
      consume();
      left = { kind: 'binary', op: '||', left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd(): ExprNode {
    let left = parseEq();
    while (peek().type === 'op' && peek().value === '&&') {
      consume();
      left = { kind: 'binary', op: '&&', left, right: parseEq() };
    }
    return left;
  }

  function parseEq(): ExprNode {
    let left = parseRel();
    while (peek().type === 'op' && (peek().value === '==' || peek().value === '!=')) {
      const op = consume().value;
      left = { kind: 'binary', op, left, right: parseRel() };
    }
    return left;
  }

  function parseRel(): ExprNode {
    let left = parseAdd();
    while (peek().type === 'op' && ['<', '<=', '>', '>='].includes(peek().value)) {
      const op = consume().value;
      left = { kind: 'binary', op, left, right: parseAdd() };
    }
    return left;
  }

  function parseAdd(): ExprNode {
    let left = parseMul();
    while (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      left = { kind: 'binary', op, left, right: parseMul() };
    }
    return left;
  }

  function parseMul(): ExprNode {
    let left = parseUnary();
    while (peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      left = { kind: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): ExprNode {
    if (peek().type === 'op' && (peek().value === '!' || peek().value === '-')) {
      const op = consume().value;
      return { kind: 'unary', op, arg: parseUnary() };
    }
    return parsePostfix();
  }

  function parsePostfix(): ExprNode {
    let node = parsePrimary();
    while (true) {
      if (peek().type === 'punct' && peek().value === '.') {
        consume();
        const prop = consume().value;
        node = { kind: 'member', obj: node, prop };
      } else if (peek().type === 'punct' && peek().value === '[') {
        consume();
        const index = parseOr();
        if (peek().type === 'punct' && peek().value === ']') consume();
        node = { kind: 'index', obj: node, index };
      } else if (peek().type === 'punct' && peek().value === '(') {
        consume();
        const args: ExprNode[] = [];
        while (peek().type !== 'eof' && !(peek().type === 'punct' && peek().value === ')')) {
          args.push(parseOr());
          if (peek().type === 'punct' && peek().value === ',') consume();
          else break;
        }
        if (peek().type === 'punct' && peek().value === ')') consume();
        node = { kind: 'call', callee: node, args };
      } else {
        break;
      }
    }
    return node;
  }

  function parsePrimary(): ExprNode {
    const t = peek();
    if (t.type === 'num') {
      consume();
      return { kind: 'lit', value: Number(t.value) };
    }
    if (t.type === 'str') {
      consume();
      return { kind: 'lit', value: t.value };
    }
    if (t.type === 'ident') {
      consume();
      if (t.value === 'true') return { kind: 'lit', value: true };
      if (t.value === 'false') return { kind: 'lit', value: false };
      if (t.value === 'null') return { kind: 'lit', value: null };
      return { kind: 'ident', name: t.value };
    }
    if (t.type === 'punct' && t.value === '(') {
      consume();
      const expr = parseOr();
      if (peek().type === 'punct' && peek().value === ')') consume();
      return expr;
    }
    if (t.type === 'punct' && t.value === '[') {
      consume();
      const items: unknown[] = [];
      while (peek().type !== 'eof' && !(peek().type === 'punct' && peek().value === ']')) {
        const el = parseOr();
        if (el.kind === 'lit') items.push(el.value);
        if (peek().type === 'punct' && peek().value === ',') consume();
        else break;
      }
      if (peek().type === 'punct' && peek().value === ']') consume();
      return { kind: 'lit', value: items };
    }
    return { kind: 'lit', value: null };
  }

  try {
    return parseOr();
  } catch {
    return null;
  }
}

interface EvalEnv {
  note: CachedNote;
  basename: string;
  folder: string;
  ext: string;
  tags: string[];
  formulas: Record<string, unknown>;
  formulaDefs: Record<string, string>;
  contextNote?: BaseContextNote;
  loopValue?: unknown;
  evaluatingFormulas: Set<string>;
}

interface FileObject {
  __isFile: true;
  path: string;
  name: string;
  basename: string;
  folder: string;
  ext: string;
}

interface DateObject {
  __isDate: true;
  iso: string;
  ms: number;
}

function makeDateObj(val: unknown): DateObject | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && '__isDate' in val) {
    return val as DateObject;
  }
  const iso = normalizeDateValue(val);
  if (!iso) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return { __isDate: true, iso, ms };
}

function makeFileObjFromLink(raw: unknown): FileObject | null {
  if (typeof raw === 'object' && raw !== null && '__isFile' in raw) {
    return raw as FileObject;
  }
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const wlMatch = s.match(/^\[\[([^\]]+)\]\]$/);
  const pathRaw = wlMatch ? parseWikilinkInner(wlMatch[1], false).targetPath : s;
  const cleanPath = pathRaw.replace(/\.md$/i, '');
  const parts = cleanPath.split('/');
  const basename = parts[parts.length - 1] ?? cleanPath;
  const folder = parts.slice(0, -1).join('/');
  const extMatch = pathRaw.match(/\.([a-z0-9]+)$/i);
  return {
    __isFile: true,
    path: extMatch ? pathRaw : `${cleanPath}.md`,
    name: basename,
    basename,
    folder,
    ext: extMatch ? extMatch[1].toLowerCase() : 'md',
  };
}

function isEmptyVal(val: unknown): boolean {
  if (val === null || val === undefined || val === '') return true;
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function toList(val: unknown): unknown[] {
  if (val === null || val === undefined || val === '') return [];
  return Array.isArray(val) ? val : [val];
}

function normalizeLinkIdentity(val: unknown): string {
  if (typeof val === 'object' && val !== null && '__isFile' in val) {
    return (val as FileObject).path.replace(/\.md$/i, '').toLowerCase();
  }
  const s = String(val ?? '').trim();
  const wl = s.match(/^\[\[([^\]]+)\]\]$/);
  const inner = wl ? parseWikilinkInner(wl[1], false).targetPath : s;
  return inner.replace(/\.md$/i, '').toLowerCase();
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === 'object' && '__isDate' in (a as object)) {
    const bd = makeDateObj(b);
    return bd ? (a as DateObject).iso === bd.iso : false;
  }
  if (typeof b === 'object' && '__isDate' in (b as object)) {
    const ad = makeDateObj(a);
    return ad ? ad.iso === (b as DateObject).iso : false;
  }
  if (typeof a === 'number' && typeof b === 'string' && b.trim() !== '') {
    return a === Number(b);
  }
  if (typeof b === 'number' && typeof a === 'string' && a.trim() !== '') {
    return Number(a) === b;
  }
  return String(a) === String(b);
}

function compareValues(a: unknown, b: unknown): number {
  const ad = makeDateObj(a);
  const bd = makeDateObj(b);
  if (ad && bd) return ad.iso.localeCompare(bd.iso);
  const an = toFiniteNumber(a);
  const bn = toFiniteNumber(b);
  if (an !== null && bn !== null) return an - bn;
  return String(a ?? '').localeCompare(String(b ?? ''), 'ko');
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(val)) return Number(val);
  return null;
}

function evalFormula(name: string, env: EvalEnv): unknown {
  if (name in env.formulas) return env.formulas[name];
  const src = env.formulaDefs[name];
  if (!src || env.evaluatingFormulas.has(name)) return null;
  env.evaluatingFormulas.add(name);
  const val = evaluateExprString(src, env);
  env.evaluatingFormulas.delete(name);
  env.formulas[name] = val;
  return val;
}

function evalNode(node: ExprNode, env: EvalEnv): unknown {
  switch (node.kind) {
    case 'lit':
      return node.value;

    case 'ident': {
      if (node.name === 'value') return env.loopValue;
      if (node.name === 'file') {
        return {
          __isFile: true,
          path: env.note.path,
          name: env.basename,
          basename: env.basename,
          folder: env.folder,
          ext: env.ext,
        } satisfies FileObject;
      }
      if (node.name === 'note') return { __isNoteProxy: true };
      if (node.name === 'formula') return { __isFormulaProxy: true };
      if (node.name === 'this') return { __isThisProxy: true };
      return env.note.frontmatter[node.name];
    }

    case 'unary': {
      const v = evalNode(node.arg, env);
      if (node.op === '!') return !Boolean(v) || (Array.isArray(v) && v.length === 0);
      if (node.op === '-') return -Number(v);
      return v;
    }

    case 'binary': {
      if (node.op === '&&') {
        const l = evalNode(node.left, env);
        return l ? evalNode(node.right, env) : false;
      }
      if (node.op === '||') {
        const l = evalNode(node.left, env);
        return l ? l : evalNode(node.right, env);
      }
      const l = evalNode(node.left, env);
      const r = evalNode(node.right, env);
      switch (node.op) {
        case '==':
          return valuesEqual(l, r);
        case '!=':
          return !valuesEqual(l, r);
        case '<':
          return compareValues(l, r) < 0;
        case '<=':
          return compareValues(l, r) <= 0;
        case '>':
          return compareValues(l, r) > 0;
        case '>=':
          return compareValues(l, r) >= 0;
        case '+':
          if (typeof l === 'number' && typeof r === 'number') return l + r;
          return `${l ?? ''}${r ?? ''}`;
        case '-': {
          // Date subtraction like `today() - "1M"`
          const ld = makeDateObj(l);
          if (ld && typeof r === 'string') {
            const m = r.trim().match(/^(\d+)([dDwWmMyY])$/);
            if (m) {
              const qty = Number(m[1]);
              const unit = m[2].toLowerCase();
              const d = new Date(ld.ms);
              if (unit === 'd') d.setUTCDate(d.getUTCDate() - qty);
              else if (unit === 'w') d.setUTCDate(d.getUTCDate() - qty * 7);
              else if (unit === 'm') d.setUTCMonth(d.getUTCMonth() - qty);
              else if (unit === 'y') d.setUTCFullYear(d.getUTCFullYear() - qty);
              return makeDateObj(d.toISOString().slice(0, 10));
            }
          }
          return Number(l) - Number(r);
        }
        case '*':
          return Number(l) * Number(r);
        case '/':
          return Number(r) === 0 ? null : Number(l) / Number(r);
        default:
          return null;
      }
    }

    case 'member': {
      const obj = evalNode(node.obj, env);
      if (!obj || typeof obj !== 'object') {
        if (typeof obj === 'string' && node.prop === 'length') return obj.length;
        return null;
      }
      if ('__isNoteProxy' in obj) {
        return env.note.frontmatter[node.prop];
      }
      if ('__isFormulaProxy' in obj) {
        return evalFormula(node.prop, env);
      }
      if ('__isThisProxy' in obj) {
        if (!env.contextNote) return null;
        if (node.prop === 'file') {
          const p = env.contextNote.path;
          const noExt = p.replace(/\.md$/i, '');
          const base = noExt.split('/').pop() ?? noExt;
          return {
            __isFile: true,
            path: p,
            name: base,
            basename: base,
            folder: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '',
            ext: 'md',
          } satisfies FileObject;
        }
        return env.contextNote.frontmatter[node.prop];
      }
      if ('__isFile' in obj) {
        const f = obj as FileObject;
        if (node.prop === 'name') return f.name;
        if (node.prop === 'basename') return f.basename;
        if (node.prop === 'path') return f.path;
        if (node.prop === 'folder') return f.folder;
        if (node.prop === 'ext') return f.ext;
        if (node.prop === 'embeds') {
          const out: string[] = [];
          for (const m of env.note.content.matchAll(/!\[\[([^\]]+)\]\]/g)) {
            out.push(`[[${m[1]}]]`);
          }
          return out;
        }
        return null;
      }
      if (Array.isArray(obj) && node.prop === 'length') return obj.length;
      return (obj as Record<string, unknown>)[node.prop];
    }

    case 'index': {
      const obj = evalNode(node.obj, env);
      const idx = Number(evalNode(node.index, env));
      if (Array.isArray(obj)) return obj[idx] ?? null;
      if (typeof obj === 'string') return obj[idx] ?? null;
      return null;
    }

    case 'call': {
      // Global functions
      if (node.callee.kind === 'ident') {
        const fn = node.callee.name;
        if (fn === 'if') {
          const cond = evalNode(node.args[0], env);
          return cond
            ? node.args[1]
              ? evalNode(node.args[1], env)
              : null
            : node.args[2]
              ? evalNode(node.args[2], env)
              : null;
        }
        if (fn === 'list') {
          return node.args[0] ? toList(evalNode(node.args[0], env)) : [];
        }
        if (fn === 'min') {
          const vals = node.args.map((a) => Number(evalNode(a, env)));
          return Math.min(...vals);
        }
        if (fn === 'max') {
          const vals = node.args.map((a) => Number(evalNode(a, env)));
          return Math.max(...vals);
        }
        if (fn === 'date') {
          return node.args[0] ? makeDateObj(evalNode(node.args[0], env)) : null;
        }
        if (fn === 'today') {
          return makeDateObj(formatDateISO(new Date(), 'auto'));
        }
        if (fn === 'html') {
          // Strip HTML tags safely (never render raw HTML); return clean text
          const raw = String(node.args[0] ? evalNode(node.args[0], env) ?? '' : '');
          return raw.replace(/<[^>]+>/g, '').trim();
        }
        if (fn === 'image') {
          const target = node.args[0] ? evalNode(node.args[0], env) : null;
          if (target && typeof target === 'object' && '__isFile' in target) {
            return `🖼 ${(target as FileObject).basename}`;
          }
          return null;
        }
        return null;
      }

      // Method calls: `obj.method(...)`
      if (node.callee.kind === 'member') {
        const target = evalNode(node.callee.obj, env);
        const method = node.callee.prop;

        // Higher-order array methods: map / filter
        if (Array.isArray(target) && method === 'map' && node.args[0]) {
          return target.map((item) => evalNode(node.args[0], { ...env, loopValue: item }));
        }
        if (Array.isArray(target) && method === 'filter' && node.args[0]) {
          return target.filter((item) =>
            Boolean(evalNode(node.args[0], { ...env, loopValue: item })),
          );
        }

        const args = node.args.map((a) => evalNode(a, env));

        // File object methods
        if (target && typeof target === 'object' && '__isFile' in target) {
          const f = target as FileObject;
          if (method === 'inFolder') {
            const folder = String(args[0] ?? '').replace(/\/+$/, '');
            return f.path.startsWith(`${folder}/`) || f.folder === folder;
          }
          if (method === 'hasTag') {
            const tag = String(args[0] ?? '').replace(/^#/, '').toLowerCase();
            return env.tags.some((t) => t.toLowerCase() === tag);
          }
          if (method === 'asLink') {
            return `[[${f.path.replace(/\.md$/i, '')}|${f.basename}]]`;
          }
        }

        // Date object & date-like string methods
        if (method === 'format') {
          const d = makeDateObj(target);
          return d ? d.iso : '';
        }

        // Common universal methods
        if (method === 'isEmpty') return isEmptyVal(target);
        if (method === 'isType') {
          const want = String(args[0] ?? '');
          if (want === 'number') return typeof target === 'number' && !Number.isNaN(target);
          if (want === 'date') {
            return (
              target instanceof Date ||
              (typeof target === 'object' && target !== null && '__isDate' in target)
            );
          }
          if (want === 'string') return typeof target === 'string';
          return false;
        }
        if (method === 'toString') {
          if (target && typeof target === 'object' && '__isDate' in target) {
            return (target as DateObject).iso;
          }
          return target === null || target === undefined ? '' : String(target);
        }
        if (method === 'asFile') return makeFileObjFromLink(target);
        if (method === 'containsAny') {
          const list = toList(target).map((x) => String(x).toLowerCase());
          return args.some((a) => list.includes(String(a).toLowerCase()));
        }
        if (method === 'contains') {
          const list = toList(target);
          const needle = args[0];
          const needleNorm =
            needle && typeof needle === 'object' && '__isThisProxy' in needle
              ? env.contextNote?.path.replace(/\.md$/i, '').toLowerCase() ?? ''
              : normalizeLinkIdentity(needle);
          return list.some((item) => {
            if (valuesEqual(item, needle)) return true;
            if (needleNorm && normalizeLinkIdentity(item) === needleNorm) return true;
            return false;
          });
        }
        if (method === 'join') {
          return toList(target)
            .filter((x) => !isEmptyVal(x))
            .join(String(args[0] ?? ', '));
        }
        if (method === 'repeat') {
          const count = Math.max(0, Math.min(50, Math.floor(Number(args[0]) || 0)));
          return String(target ?? '').repeat(count);
        }
        if (method === 'lower') return String(target ?? '').toLowerCase();
        if (method === 'floor') return Math.floor(Number(target));
        if (method === 'ceil') return Math.ceil(Number(target));
        if (method === 'round') {
          const digits = Number(args[0] ?? 0);
          const f = 10 ** digits;
          return Math.round(Number(target) * f) / f;
        }
        if (method === 'toFixed') {
          const digits = Number(args[0] ?? 0);
          return Number(target).toFixed(digits);
        }
      }
      return null;
    }
  }
}

export function evaluateExprString(expr: string, env: EvalEnv): unknown {
  const ast = parseExpression(expr);
  if (!ast) return null;
  return evalNode(ast, env);
}

export function evaluateFilterNode(node: BaseFilterNode | undefined, env: EvalEnv): boolean {
  if (!node) return true;
  if (typeof node === 'string') {
    return Boolean(evaluateExprString(node, env));
  }
  if ('and' in node && Array.isArray(node.and)) {
    return node.and.every((child) => evaluateFilterNode(child, env));
  }
  if ('or' in node && Array.isArray(node.or)) {
    return node.or.some((child) => evaluateFilterNode(child, env));
  }
  if ('not' in node && Array.isArray(node.not)) {
    return !node.not.some((child) => evaluateFilterNode(child, env));
  }
  return true;
}

function extractTagsForNote(note: CachedNote): string[] {
  const out = new Set<string>();
  const fmTags = note.frontmatter['tags'];
  for (const raw of toList(fmTags)) {
    const clean = String(raw).replace(/^#/, '').trim();
    if (clean) out.add(clean);
  }
  for (const m of note.content.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
    if (m[1] && !/^\d+$/.test(m[1])) out.add(m[1]);
  }
  return [...out];
}

export function getRowPropertyValue(row: EvaluatedBaseRow, propKey: string): unknown {
  if (propKey === 'file.name' || propKey === 'file.basename') return row.basename;
  if (propKey === 'file.path') return row.note.path;
  if (propKey === 'file.folder') return row.folder;
  if (propKey.startsWith('formula.')) {
    return row.formulas[propKey.slice('formula.'.length)];
  }
  if (propKey.startsWith('note.')) {
    return row.note.frontmatter[propKey.slice('note.'.length)];
  }
  return row.note.frontmatter[propKey];
}

export function getPropertyDisplayName(base: ParsedBaseFile, propKey: string): string {
  const direct = base.properties[propKey]?.displayName;
  if (direct) return direct;
  const withNote = base.properties[`note.${propKey}`]?.displayName;
  if (withNote) return withNote;
  if (propKey === 'file.name') return '이름';
  return propKey.replace(/^(?:note|formula|file)\./, '');
}

export function runBaseQuery(
  base: ParsedBaseFile,
  view: BaseViewConfig | undefined,
  notes: CachedNote[],
  contextNote?: BaseContextNote,
): EvaluatedBaseRow[] {
  const rows: EvaluatedBaseRow[] = [];

  for (const note of notes) {
    const lastSlash = note.path.lastIndexOf('/');
    const folder = lastSlash >= 0 ? note.path.slice(0, lastSlash) : '';
    const fileName = lastSlash >= 0 ? note.path.slice(lastSlash + 1) : note.path;
    const extMatch = fileName.match(/\.([a-z0-9]+)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'md';
    const basename = extMatch ? fileName.slice(0, -(ext.length + 1)) : fileName;

    const env: EvalEnv = {
      note,
      basename,
      folder,
      ext,
      tags: extractTagsForNote(note),
      formulas: {},
      formulaDefs: base.formulas,
      contextNote,
      evaluatingFormulas: new Set(),
    };

    if (!evaluateFilterNode(base.filters, env)) continue;
    if (!evaluateFilterNode(view?.filters, env)) continue;

    // Evaluate all defined formulas for matching rows
    for (const fName of Object.keys(base.formulas)) {
      evalFormula(fName, env);
    }

    const rawPct = env.formulas['달성률'];
    const progressPct =
      typeof rawPct === 'number' && !Number.isNaN(rawPct)
        ? Math.max(0, Math.min(100, rawPct))
        : null;

    rows.push({
      note,
      basename,
      folder,
      ext,
      formulas: env.formulas,
      progressPct,
    });
  }

  // Apply view sorting
  const sortRules = view?.sort ?? [];
  if (sortRules.length > 0) {
    rows.sort((a, b) => {
      for (const rule of sortRules) {
        const av = getRowPropertyValue(a, rule.property);
        const bv = getRowPropertyValue(b, rule.property);
        const dir = String(rule.direction ?? 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
        if (isEmptyVal(av) && isEmptyVal(bv)) continue;
        if (isEmptyVal(av)) return 1;
        if (isEmptyVal(bv)) return -1;
        const cmp = compareValues(av, bv);
        if (cmp !== 0) return cmp * dir;
      }
      return a.basename.localeCompare(b.basename, 'ko');
    });
  }

  return rows;
}
