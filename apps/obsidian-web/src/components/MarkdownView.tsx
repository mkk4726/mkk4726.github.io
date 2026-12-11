import React, { useEffect, useMemo, useState } from 'react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { Content, ListItem, Parent, Root } from 'mdast';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Info,
  Lightbulb,
  Paperclip,
} from 'lucide-react';
import type { TreeEntry } from '../types';
import { parseFrontmatter } from '../lib/frontmatter';
import { parseWikilinkInner, resolveVaultTarget, sanitizeExternalUrl } from '../lib/wikilink';
import { useVault } from '../hooks/useVault';
import { BaseView } from './BaseView';

interface MarkdownViewProps {
  path: string;
  markdown: string;
  onToggleCheckbox?: (lineNumber: number) => void;
}

const processor = unified().use(remarkParse).use(remarkGfm);

const WIKILINK_REGEX = /(!)?\[\[([^\]]+)\]\]/g;

function extractPlainText(node: Content | Parent): string {
  if ('value' in node && typeof node.value === 'string') return node.value;
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map((c) => extractPlainText(c as Content)).join('');
  }
  return '';
}

function headingSlug(text: string): string {
  return `sec-${text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')}`;
}

const InlineImageEmbed: React.FC<{ entry: TreeEntry; alt: string }> = ({ entry, alt }) => {
  const { getAsset, openVoucher } = useVault();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    getAsset(entry)
      .then((asset) => {
        if (!active || !asset) return;
        objectUrl = URL.createObjectURL(asset.blob);
        setUrl(objectUrl);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entry, getAsset]);

  if (loading) {
    return (
      <span className="my-2 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--muted)]">
        이미지 불러오는 중: {alt}
      </span>
    );
  }

  if (!url) {
    return (
      <button
        type="button"
        onClick={() => openVoucher(entry)}
        className="my-2 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--accent)]"
      >
        <Paperclip className="h-3.5 w-3.5" />
        {alt} (열기)
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openVoucher(entry)}
      className="my-2 block overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
    >
      <img src={url} alt={alt} className="max-h-96 w-auto max-w-full object-contain" loading="lazy" />
    </button>
  );
};

export const MarkdownView: React.FC<MarkdownViewProps> = ({
  path,
  markdown,
  onToggleCheckbox,
}) => {
  const { treeEntries, openTab, openVoucher } = useVault();

  const parsed = useMemo(() => parseFrontmatter(markdown), [markdown]);
  const ast = useMemo(() => processor.parse(parsed.body) as Root, [parsed.body]);

  const handleWikilinkClick = (targetPath: string, newTab = false) => {
    const resolved = resolveVaultTarget(targetPath, treeEntries, path);
    if (!resolved) return;
    if (resolved.ext === 'md' || resolved.ext === 'base') {
      openTab(resolved.path, { newTab });
    } else if (['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(resolved.ext)) {
      openVoucher(resolved);
    }
  };

  const renderPlainWithHighlights = (chunk: string, keyBase: string): React.ReactNode => {
    if (!chunk.includes('==')) return chunk;
    const parts = chunk.split(/(==[^=\n]+==)/g);
    return parts.map((part, idx) =>
      part.startsWith('==') && part.endsWith('==') && part.length > 4 ? (
        <mark key={`${keyBase}-hl-${idx}`}>{part.slice(2, -2)}</mark>
      ) : (
        part
      ),
    );
  };

  const renderTextWithWikilinks = (text: string, keyPrefix: string): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    WIKILINK_REGEX.lastIndex = 0;

    while ((match = WIKILINK_REGEX.exec(text)) !== null) {
      if (match.index > lastIndex) {
        out.push(
          <React.Fragment key={`${keyPrefix}-txt-${lastIndex}`}>
            {renderPlainWithHighlights(text.slice(lastIndex, match.index), `${keyPrefix}-${lastIndex}`)}
          </React.Fragment>,
        );
      }
      const isEmbed = Boolean(match[1]);
      const info = parseWikilinkInner(match[2], isEmbed);
      const resolved = resolveVaultTarget(info.targetPath, treeEntries, path);
      const key = `${keyPrefix}-wl-${match.index}`;

      if (isEmbed) {
        if (info.targetPath.toLowerCase().endsWith('.base')) {
          out.push(
            <BaseView
              key={key}
              basePath={info.targetPath}
              initialViewName={info.subpath}
              contextNote={{ path, frontmatter: parsed.frontmatter }}
              embedded
            />,
          );
        } else if (
          resolved &&
          ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(resolved.ext)
        ) {
          out.push(<InlineImageEmbed key={key} entry={resolved} alt={info.alias} />);
        } else if (resolved && resolved.ext === 'pdf') {
          out.push(
            <button
              key={key}
              type="button"
              onClick={() => openVoucher(resolved)}
              className="my-2 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]"
            >
              <FileText className="h-4 w-4 shrink-0" />
              {info.alias} (PDF 열기)
            </button>,
          );
        } else {
          out.push(
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-xs text-[var(--muted)]"
            >
              <Paperclip className="h-3 w-3" />
              {info.alias}
            </span>,
          );
        }
      } else if (resolved) {
        out.push(
          <button
            key={key}
            type="button"
            onClick={(e) => handleWikilinkClick(info.targetPath, e.metaKey || e.ctrlKey)}
            className="inline cursor-pointer rounded px-0.5 font-medium text-[var(--accent)] underline decoration-[var(--accent)]/35 underline-offset-2 hover:bg-[var(--accent-soft)] hover:decoration-[var(--accent)]"
          >
            {info.alias}
          </button>,
        );
      } else {
        out.push(
          <span
            key={key}
            className="rounded bg-[var(--surface-subtle)] px-1 text-[var(--muted)]"
            title={`노트를 찾을 수 없음: ${info.targetPath}`}
          >
            {info.alias}
          </span>,
        );
      }

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
      out.push(
        <React.Fragment key={`${keyPrefix}-tail-${lastIndex}`}>
          {renderPlainWithHighlights(text.slice(lastIndex), `${keyPrefix}-tail`)}
        </React.Fragment>,
      );
    }

    return out;
  };

  const renderNode = (node: Content, key: string): React.ReactNode => {
    switch (node.type) {
      case 'heading': {
        const text = extractPlainText(node);
        const id = headingSlug(text);
        const children = node.children.map((c, i) => renderNode(c, `${key}-${i}`));
        const Tag = `h${node.depth}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
        return (
          <Tag key={key} id={id} className="scroll-mt-20">
            {children}
          </Tag>
        );
      }

      case 'paragraph': {
        // If paragraph contains only a single `.base` embed, avoid wrapping a block <div> inside <p>
        if (
          node.children.length === 1 &&
          node.children[0].type === 'text' &&
          /^!\[\[[^\]]+\]\]$/.test(node.children[0].value.trim())
        ) {
          return (
            <div key={key} className="my-2">
              {renderTextWithWikilinks(node.children[0].value.trim(), key)}
            </div>
          );
        }
        return <p key={key}>{node.children.map((c, i) => renderNode(c, `${key}-${i}`))}</p>;
      }

      case 'text':
        return <React.Fragment key={key}>{renderTextWithWikilinks(node.value, key)}</React.Fragment>;

      case 'strong':
        return <strong key={key}>{node.children.map((c, i) => renderNode(c, `${key}-${i}`))}</strong>;

      case 'emphasis':
        return <em key={key}>{node.children.map((c, i) => renderNode(c, `${key}-${i}`))}</em>;

      case 'delete':
        return <del key={key}>{node.children.map((c, i) => renderNode(c, `${key}-${i}`))}</del>;

      case 'inlineCode':
        return <code key={key}>{node.value}</code>;

      case 'code':
        return (
          <pre key={key}>
            <code>{node.value}</code>
          </pre>
        );

      case 'thematicBreak':
        return <hr key={key} />;

      case 'break':
        return <br key={key} />;

      case 'link': {
        const safeHref = sanitizeExternalUrl(node.url);
        const children = node.children.map((c, i) => renderNode(c, `${key}-${i}`));
        if (!safeHref) {
          return <span key={key}>{children}</span>;
        }
        return (
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="md-ext-link inline-flex items-baseline gap-0.5 underline decoration-current/40 underline-offset-2 hover:decoration-current"
          >
            <span>{children}</span>
            <ExternalLink className="inline h-3 w-3 shrink-0 opacity-70" />
          </a>
        );
      }

      case 'image': {
        const safeSrc = sanitizeExternalUrl(node.url);
        if (!safeSrc) return null;
        return (
          <img
            key={key}
            src={safeSrc}
            alt={node.alt ?? ''}
            className="my-3 max-h-96 rounded-xl border border-[var(--border)]"
            loading="lazy"
          />
        );
      }

      case 'blockquote': {
        const firstChild = node.children[0];
        const firstText = firstChild ? extractPlainText(firstChild) : '';
        const calloutMatch = firstText.match(/^\[!(\w+)\]\s*([^\n]*)/i);

        if (calloutMatch) {
          const kind = calloutMatch[1].toLowerCase();
          const title = calloutMatch[2].trim() || kind.toUpperCase();
          const toneClass =
            kind === 'warning' || kind === 'caution' || kind === 'danger'
              ? 'border-amber-500/40 bg-amber-500/8 text-[var(--ink)]'
              : kind === 'tip' || kind === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/8 text-[var(--ink)]'
                : 'border-blue-500/35 bg-blue-500/8 text-[var(--ink)]';
          const Icon =
            kind === 'warning' || kind === 'caution' || kind === 'danger'
              ? AlertTriangle
              : kind === 'tip' || kind === 'success'
                ? Lightbulb
                : Info;

          // Strip the first [!type] title line from the first paragraph while keeping remaining lines
          const bodyNodes: React.ReactNode[] = [];
          if (firstChild && firstChild.type === 'paragraph') {
            const newlineIdx = firstText.indexOf('\n');
            if (newlineIdx >= 0) {
              const remainder = firstText.slice(newlineIdx + 1).trim();
              if (remainder) {
                bodyNodes.push(
                  <p key={`${key}-co-0`} className="mt-1.5">
                    {renderTextWithWikilinks(remainder, `${key}-co-0`)}
                  </p>,
                );
              }
            }
          }
          node.children.slice(1).forEach((child, idx) => {
            bodyNodes.push(renderNode(child, `${key}-co-${idx + 1}`));
          });

          return (
            <div key={key} className={`my-3 rounded-xl border px-3.5 py-2.5 text-sm ${toneClass}`}>
              <div className="flex items-center gap-1.5 font-semibold">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{title}</span>
              </div>
              {bodyNodes.length > 0 && <div className="mt-1 space-y-1 text-[13.5px]">{bodyNodes}</div>}
            </div>
          );
        }

        return (
          <blockquote key={key}>
            {node.children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </blockquote>
        );
      }

      case 'list': {
        const Tag = node.ordered ? 'ol' : 'ul';
        const isTaskList = node.children.some((item) => item.checked !== null && item.checked !== undefined);
        return (
          <Tag key={key} className={isTaskList ? 'task-list' : undefined}>
            {node.children.map((item, i) => renderListItem(item, `${key}-${i}`))}
          </Tag>
        );
      }

      case 'table': {
        const [headerRow, ...bodyRows] = node.children;
        const aligns = node.align ?? [];
        return (
          <div
            key={key}
            onTouchStart={(e) => e.stopPropagation()}
            className="my-3 w-full max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[var(--border)] bg-[var(--bg)]"
          >
            <table className="w-full border-collapse text-[13px] leading-relaxed">
              {headerRow && (
                <thead style={{ backgroundColor: 'var(--table-header-bg)' }}>
                  <tr>
                    {headerRow.children.map((cell, ci) => (
                      <th
                        key={`${key}-h-${ci}`}
                        style={{ textAlign: aligns[ci] ?? 'left' }}
                        className="whitespace-nowrap border-b border-[var(--border)] px-3 py-2 text-xs font-bold text-[var(--ink)]"
                      >
                        {cell.children.map((c, j) => renderNode(c, `${key}-h-${ci}-${j}`))}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr
                    key={`${key}-r-${ri}`}
                    style={ri % 2 === 1 ? { backgroundColor: 'var(--table-row-alt-bg)' } : undefined}
                    className="border-b border-[var(--border)]/80 last:border-b-0"
                  >
                    {row.children.map((cell, ci) => (
                      <td
                        key={`${key}-c-${ri}-${ci}`}
                        style={{ textAlign: aligns[ci] ?? 'left' }}
                        className="min-w-[76px] px-3 py-2 align-top"
                      >
                        {cell.children.map((c, j) => renderNode(c, `${key}-c-${ri}-${ci}-${j}`))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const renderListItem = (item: ListItem, key: string): React.ReactNode => {
    const isTask = item.checked !== null && item.checked !== undefined;
    const relLine = item.position?.start.line;
    const absLine = relLine ? parsed.bodyStartLine + relLine - 1 : null;

    if (isTask) {
      return (
        <li key={key} className="task-item">
          <button
            type="button"
            onClick={() => {
              if (absLine && onToggleCheckbox) onToggleCheckbox(absLine);
            }}
            aria-pressed={Boolean(item.checked)}
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
              item.checked
                ? 'border-[var(--success)] bg-[var(--success)] text-white'
                : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]'
            }`}
          >
            {item.checked ? (
              <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M2.2 6.3L4.9 9L9.8 3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : null}
          </button>
          <div className={`min-w-0 flex-1 ${item.checked ? 'text-[var(--muted)] line-through decoration-[var(--muted)]/60' : ''}`}>
            {item.children.map((c, i) => renderNode(c, `${key}-${i}`))}
          </div>
        </li>
      );
    }

    return (
      <li key={key}>
        {item.children.map((c, i) => renderNode(c, `${key}-${i}`))}
      </li>
    );
  };

  return (
    <article className="md-prose">
      {ast.children.map((node, idx) => renderNode(node, `root-${idx}`))}
    </article>
  );
};
