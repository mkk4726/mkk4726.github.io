export type CalloutFold = 'none' | 'open' | 'collapsed';

export interface ParsedCalloutHeader {
  kind: string;
  fold: CalloutFold;
  title: string;
}

const CALLOUT_HEADER_RE = /^\[!([\w-]+)\]([+-])?(?:\s+(.*))?$/i;

export function parseCalloutHeader(firstLine: string): ParsedCalloutHeader | null {
  const match = firstLine.trim().match(CALLOUT_HEADER_RE);
  if (!match) return null;
  const foldMark = match[2];
  return {
    kind: match[1].toLowerCase(),
    fold: foldMark === '-' ? 'collapsed' : foldMark === '+' ? 'open' : 'none',
    title: (match[3] ?? '').trim() || match[1].toUpperCase(),
  };
}

export function calloutTone(kind: string): 'warning' | 'tip' | 'info' | 'note' {
  if (kind === 'warning' || kind === 'caution' || kind === 'danger' || kind === 'error' || kind === 'bug') {
    return 'warning';
  }
  if (kind === 'tip' || kind === 'success' || kind === 'check' || kind === 'done') {
    return 'tip';
  }
  if (kind === 'note' || kind === 'quote' || kind === 'cite' || kind === 'abstract' || kind === 'summary' || kind === 'tldr') {
    return 'note';
  }
  return 'info';
}
