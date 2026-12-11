import type { TreeEntry, VaultConfig } from '../types';
import { getMimeTypeFromExt } from './wikilink';

const GITHUB_API = 'https://api.github.com';

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

export function encodeRepoPath(repoPath: string): string {
  return repoPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder('utf-8').decode(base64ToBytes(b64));
}

function buildHeaders(pat: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${pat.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function ghFetch<T>(url: string, pat: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...buildHeaders(pat),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let msg = `GitHub API 오류 (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) msg = body.message;
    } catch {
      // ignore non-json error body
    }
    throw new GitHubError(msg, res.status);
  }

  return (await res.json()) as T;
}

export async function testRepositoryConnection(config: VaultConfig): Promise<{
  fullName: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
}> {
  const data = await ghFetch<{
    full_name: string;
    default_branch: string;
    private: boolean;
    permissions?: { push?: boolean };
  }>(`${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`, config.pat);

  return {
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    private: data.private,
    canPush: data.permissions?.push ?? true,
  };
}

export async function fetchBranchTreeSha(config: VaultConfig): Promise<string> {
  const data = await ghFetch<{
    commit: { commit: { tree: { sha: string } } };
  }>(
    `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/branches/${encodeURIComponent(config.branch)}`,
    config.pat,
  );
  return data.commit.commit.tree.sha;
}

export async function fetchVaultTree(
  config: VaultConfig,
  treeSha: string,
): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const data = await ghFetch<{
    truncated: boolean;
    tree: Array<{ path: string; type: string; sha: string; size?: number }>;
  }>(
    `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`,
    config.pat,
  );

  const rootPrefix = config.vaultRoot.replace(/^\/+|\/+$/g, '');
  const prefixWithSlash = rootPrefix ? `${rootPrefix}/` : '';

  const entries: TreeEntry[] = [];
  for (const item of data.tree) {
    if (item.type !== 'blob') continue;
    if (prefixWithSlash && !item.path.startsWith(prefixWithSlash)) continue;

    const relPath = prefixWithSlash ? item.path.slice(prefixWithSlash.length) : item.path;
    // Skip hidden .obsidian internals from user explorer
    if (relPath.startsWith('.obsidian/') || relPath.startsWith('.trash/')) continue;

    const lastSlash = relPath.lastIndexOf('/');
    const folder = lastSlash >= 0 ? relPath.slice(0, lastSlash) : '';
    const filename = lastSlash >= 0 ? relPath.slice(lastSlash + 1) : relPath;
    const dotIdx = filename.lastIndexOf('.');
    const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';
    const basename = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;

    entries.push({
      path: relPath,
      repoPath: item.path,
      sha: item.sha,
      size: item.size ?? 0,
      folder,
      basename,
      ext,
    });
  }

  return { entries, truncated: Boolean(data.truncated) };
}

/** Fetches UTF-8 text content via Git Blobs API (supports files > 1MB). */
export async function fetchBlobText(config: VaultConfig, sha: string): Promise<string> {
  const data = await ghFetch<{ content: string; encoding: string }>(
    `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/git/blobs/${encodeURIComponent(sha)}`,
    config.pat,
  );
  if (data.encoding === 'base64') {
    return base64ToUtf8(data.content);
  }
  return data.content;
}

/** Fetches binary file (PDF, PNG, JPG, etc.) via Git Blobs API (up to 100MB). */
export async function fetchBlobBinary(
  config: VaultConfig,
  sha: string,
  ext: string,
): Promise<{ blob: Blob; mimeType: string }> {
  const data = await ghFetch<{ content: string; encoding: string }>(
    `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/git/blobs/${encodeURIComponent(sha)}`,
    config.pat,
  );
  const mimeType = getMimeTypeFromExt(ext);
  const bytes = base64ToBytes(data.content);
  return {
    blob: new Blob([bytes], { type: mimeType }),
    mimeType,
  };
}

/** Fetches the latest remote text file & SHA via Contents API (used for 409 refresh or new paths). */
export async function fetchFileContents(
  config: VaultConfig,
  repoPath: string,
): Promise<{ content: string; sha: string } | null> {
  try {
    const data = await ghFetch<{ content?: string; encoding?: string; sha: string }>(
      `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(config.branch)}`,
      config.pat,
    );
    if (typeof data.content === 'string' && data.encoding === 'base64') {
      return { content: base64ToUtf8(data.content), sha: data.sha };
    }
    // Fallback for >1MB files
    const content = await fetchBlobText(config, data.sha);
    return { content, sha: data.sha };
  } catch (err) {
    if (err instanceof GitHubError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function putFileContents(
  config: VaultConfig,
  repoPath: string,
  content: string,
  message: string,
  sha: string | null,
): Promise<{ newSha: string }> {
  const payload: Record<string, string> = {
    message,
    content: utf8ToBase64(content),
    branch: config.branch,
  };
  if (sha) {
    payload.sha = sha;
  }

  const data = await ghFetch<{ content: { sha: string } }>(
    `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodeRepoPath(repoPath)}`,
    config.pat,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );

  return { newSha: data.content.sha };
}
