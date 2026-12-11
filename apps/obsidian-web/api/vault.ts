import { requireIdentity } from '../cursor/identity.js';

const OWNER = 'mkk4726';
const REPO = 'obsidian-vault';
const BRANCH = 'main';
const VAULT_ROOT = 'posts';
const REPO_API_BASE = `https://api.github.com/repos/${OWNER}/${REPO}`;
const SHA_RE = /^[0-9a-f]{40}$/i;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
    },
  });
}

function getVaultToken(): string {
  return (process.env.OBSIDIAN_VAULT_TOKEN ?? '').trim();
}

function isValidRepoPath(repoPath: string): boolean {
  if (!repoPath || repoPath.length > 500) return false;
  if (repoPath.startsWith('/') || repoPath.includes('\0') || repoPath.includes('\\')) return false;
  const segments = repoPath.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) return false;
  if (segments[0] !== VAULT_ROOT) return false;
  return true;
}

function encodeRepoPath(repoPath: string): string {
  return repoPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function utf8ToBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

function checkSameOriginWrite(request: Request): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite) {
    return secFetchSite === 'same-origin' || secFetchSite === 'none';
  }
  const origin = request.headers.get('origin');
  return Boolean(origin && origin !== 'null');
}

async function authorizeViewer(request: Request): Promise<
  | { ok: true; viewerName: string }
  | { ok: false; response: Response }
> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) {
    return { ok: false, response: identity };
  }
  if (identity.kind !== 'person') {
    return { ok: false, response: jsonResponse({ error: 'Signed-in person required' }, 403) };
  }
  if (identity.appVisibility !== 'private') {
    return {
      ok: false,
      response: jsonResponse({ error: 'Private app access required for vault proxy' }, 403),
    };
  }
  return { ok: true, viewerName: identity.name || '' };
}

async function githubRequest(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<{ status: number; ok: boolean; data: unknown }> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init?.headers ?? {}),
    },
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = { message: `GitHub API 오류 (${res.status})` };
  }
  return { status: res.status, ok: res.ok, data };
}

export async function GET(request: Request): Promise<Response> {
  const auth = await authorizeViewer(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const action = url.searchParams.get('action') ?? 'status';
  const token = getVaultToken();

  if (action === 'status') {
    return jsonResponse({
      configured: Boolean(token),
      owner: OWNER,
      repo: REPO,
      branch: BRANCH,
      vaultRoot: VAULT_ROOT,
      viewerName: auth.viewerName,
    });
  }

  if (!token) {
    return jsonResponse({ error: 'OBSIDIAN_VAULT_TOKEN is not configured' }, 503);
  }

  if (action === 'repo') {
    const res = await githubRequest(REPO_API_BASE, token);
    if (!res.ok) return jsonResponse(res.data, res.status);
    const d = res.data as {
      full_name: string;
      default_branch: string;
      private: boolean;
      permissions?: { push?: boolean };
    };
    return jsonResponse({
      fullName: d.full_name,
      defaultBranch: d.default_branch,
      private: d.private,
      canPush: d.permissions?.push ?? true,
    });
  }

  if (action === 'branch') {
    const res = await githubRequest(`${REPO_API_BASE}/branches/${BRANCH}`, token);
    if (!res.ok) return jsonResponse(res.data, res.status);
    const d = res.data as { commit: { commit: { tree: { sha: string } } } };
    return jsonResponse({ treeSha: d.commit.commit.tree.sha });
  }

  if (action === 'tree') {
    const sha = url.searchParams.get('sha') ?? '';
    if (!SHA_RE.test(sha)) {
      return jsonResponse({ error: 'Invalid tree SHA' }, 400);
    }
    const res = await githubRequest(`${REPO_API_BASE}/git/trees/${sha}?recursive=1`, token);
    return jsonResponse(res.data, res.status);
  }

  if (action === 'blob') {
    const sha = url.searchParams.get('sha') ?? '';
    if (!SHA_RE.test(sha)) {
      return jsonResponse({ error: 'Invalid blob SHA' }, 400);
    }
    const res = await githubRequest(`${REPO_API_BASE}/git/blobs/${sha}`, token);
    return jsonResponse(res.data, res.status);
  }

  if (action === 'contents') {
    const repoPath = url.searchParams.get('path') ?? '';
    if (!isValidRepoPath(repoPath)) {
      return jsonResponse({ error: 'Invalid vault path' }, 400);
    }
    const res = await githubRequest(
      `${REPO_API_BASE}/contents/${encodeRepoPath(repoPath)}?ref=${BRANCH}`,
      token,
    );
    return jsonResponse(res.data, res.status);
  }

  return jsonResponse({ error: 'Unsupported action' }, 400);
}

export async function PUT(request: Request): Promise<Response> {
  const auth = await authorizeViewer(request);
  if (!auth.ok) return auth.response;

  if (!checkSameOriginWrite(request)) {
    return jsonResponse({ error: 'Cross-site write refused' }, 403);
  }

  const token = getVaultToken();
  if (!token) {
    return jsonResponse({ error: 'OBSIDIAN_VAULT_TOKEN is not configured' }, 503);
  }

  let body: {
    path?: unknown;
    content?: unknown;
    message?: unknown;
    sha?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  if (typeof body.path !== 'string' || !isValidRepoPath(body.path)) {
    return jsonResponse({ error: 'Invalid vault path' }, 400);
  }
  if (typeof body.content !== 'string' || body.content.length > 2_000_000) {
    return jsonResponse({ error: 'Invalid content payload' }, 400);
  }
  const message =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim().slice(0, 200)
      : `web: update ${body.path.split('/').pop()}`;

  const payload: Record<string, string> = {
    message,
    content: utf8ToBase64(body.content),
    branch: BRANCH,
  };
  if (typeof body.sha === 'string' && SHA_RE.test(body.sha)) {
    payload.sha = body.sha;
  }

  const res = await githubRequest(
    `${REPO_API_BASE}/contents/${encodeRepoPath(body.path)}`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );

  if (!res.ok) {
    return jsonResponse(res.data, res.status);
  }
  const d = res.data as { content: { sha: string } };
  return jsonResponse({ newSha: d.content.sha }, 200);
}
