import { parse as parseYaml } from 'yaml';

export interface ParsedDocument {
  frontmatter: Record<string, unknown>;
  body: string;
  /** 1-based line number where `body` starts in the original markdown file */
  bodyStartLine: number;
  hasFrontmatter: boolean;
}

const FM_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export function parseFrontmatter(markdown: string): ParsedDocument {
  const match = markdown.match(FM_REGEX);
  if (!match) {
    return {
      frontmatter: {},
      body: markdown,
      bodyStartLine: 1,
      hasFrontmatter: false,
    };
  }

  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed = parseYaml(match[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  } catch {
    frontmatter = {};
  }

  const matchedText = match[0];
  const consumedLines = matchedText.split(/\r?\n/).length - 1;
  const body = markdown.slice(matchedText.length);
  return {
    frontmatter,
    body,
    bodyStartLine: consumedLines + 1,
    hasFrontmatter: true,
  };
}

/**
 * Updates a single scalar property in YAML frontmatter in place,
 * preserving all other frontmatter formatting, ordering, and body bytes.
 */
export function updateFrontmatterScalar(
  markdown: string,
  key: string,
  value: string,
): string {
  const match = markdown.match(FM_REGEX);
  const formattedValue = /[:#[\]{}&*!|>'"%@`\n]/.test(value)
    ? JSON.stringify(value)
    : value;

  if (!match) {
    return `---\n${key}: ${formattedValue}\n---\n\n${markdown}`;
  }

  const fmBlock = match[1];
  const lines = fmBlock.split(/\r?\n/);
  const keyPrefix = `${key}:`;
  let replaced = false;

  const updatedLines = lines.map((line) => {
    if (!replaced && line.startsWith(keyPrefix)) {
      replaced = true;
      return `${key}: ${formattedValue}`;
    }
    return line;
  });

  if (!replaced) {
    updatedLines.push(`${key}: ${formattedValue}`);
  }

  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const rest = markdown.slice(match[0].length);
  return `---${eol}${updatedLines.join(eol)}${eol}---${eol}${rest}`;
}

export function normalizeDateValue(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value).trim();
  const m = str.match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : '';
}

export function extractWikilinkLabels(value: unknown): string[] {
  const arr = Array.isArray(value) ? value : value ? [value] : [];
  return arr
    .map((item) => {
      const s = String(item).trim();
      const m = s.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
      if (m) {
        return (m[2] ?? m[1].split('/').pop() ?? m[1]).trim();
      }
      return s;
    })
    .filter(Boolean);
}
