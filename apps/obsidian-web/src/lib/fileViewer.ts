export type ViewerKind =
  | 'html'
  | 'pdf'
  | 'image'
  | 'csv'
  | 'json'
  | 'text'
  | 'audio'
  | 'video'
  | 'binary';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg']);
const HTML_EXTS = new Set(['html', 'htm']);
const CSV_EXTS = new Set(['csv', 'tsv']);
const JSON_EXTS = new Set(['json', 'canvas']);
const TEXT_EXTS = new Set([
  'txt',
  'log',
  'yml',
  'yaml',
  'xml',
  'css',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'sh',
  'bash',
  'sql',
  'ini',
  'toml',
  'conf',
]);
const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'ogg']);
const VIDEO_EXTS = new Set(['mp4', 'webm']);

export const QUICK_SWITCHER_VIEWABLE_EXTS = new Set([
  'md',
  'base',
  ...HTML_EXTS,
  'pdf',
  ...CSV_EXTS,
  ...JSON_EXTS,
  ...IMAGE_EXTS,
  'txt',
  'yml',
  'yaml',
]);

export function classifyViewerKind(ext: string): ViewerKind {
  const lower = ext.toLowerCase();
  if (HTML_EXTS.has(lower)) return 'html';
  if (lower === 'pdf') return 'pdf';
  if (IMAGE_EXTS.has(lower)) return 'image';
  if (CSV_EXTS.has(lower)) return 'csv';
  if (JSON_EXTS.has(lower)) return 'json';
  if (TEXT_EXTS.has(lower)) return 'text';
  if (AUDIO_EXTS.has(lower)) return 'audio';
  if (VIDEO_EXTS.has(lower)) return 'video';
  return 'binary';
}

const SANDBOX_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:;">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1.0">';

const MOBILE_FALLBACK_STYLE =
  '<style>html,body{max-width:100%;overflow-x:auto;box-sizing:border-box;word-wrap:break-word;}img,table,pre{max-width:100%;}</style>';

/**
 * Prepares an HTML string for rendering inside a strictly sandboxed iframe (`sandbox=""`).
 * Strips any <script> blocks defensively and prepends a strict CSP meta tag so no scripts
 * or external network requests can execute even in older browsers.
 */
export function buildSandboxedHtmlDoc(rawHtml: string): string {
  const withoutScripts = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const trimmed = withoutScripts.trim();

  if (/<head[\s>]/i.test(trimmed)) {
    return trimmed.replace(/<head([^>]*)>/i, `<head$1>${SANDBOX_CSP_META}${MOBILE_FALLBACK_STYLE}`);
  }
  if (/<html[\s>]/i.test(trimmed)) {
    return trimmed.replace(
      /<html([^>]*)>/i,
      `<html$1><head>${SANDBOX_CSP_META}${MOBILE_FALLBACK_STYLE}</head>`,
    );
  }
  return `<!doctype html><html><head><meta charset="utf-8">${SANDBOX_CSP_META}${MOBILE_FALLBACK_STYLE}<style>body{margin:16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#1e2028;background:#ffffff;}</style></head><body>${trimmed}</body></html>`;
}

/**
 * Pure RFC-4180 CSV/TSV parser supporting quoted fields, escaped quotes, and multiline cells.
 */
export function parseDelimitedText(text: string, delimiter: ',' | '\t' = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}
