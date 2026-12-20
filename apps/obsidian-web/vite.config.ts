import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function formatBuildTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function resolveGitCommitHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

const PDFJS_ASSET_DIRS = ['standard_fonts', 'cmaps', 'wasm'] as const;

function pdfjsAssetsPlugin(): Plugin {
  const srcRoot = path.resolve('node_modules/pdfjs-dist');
  const copyAll = (outDir: string) => {
    for (const dir of PDFJS_ASSET_DIRS) {
      fs.cpSync(path.join(srcRoot, dir), path.join(outDir, 'pdfjs', dir), { recursive: true });
    }
  };
  return {
    name: 'pdfjs-local-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0] ?? '').replace(/^\/+/, '');
        const file = path.resolve(srcRoot, rel);
        if (!file.startsWith(srcRoot + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          next();
          return;
        }
        fs.createReadStream(file).pipe(res);
      });
    },
    writeBundle(options) {
      copyAll(options.dir ?? path.resolve('dist'));
    },
  };
}

function localApiDevPlugin(): Plugin {
  return {
    name: 'local-api-vault-dev',
    configureServer(server) {
      server.middlewares.use('/api/vault', async (req, res, next) => {
        try {
          const mod = (await server.ssrLoadModule('/api/vault.ts')) as {
            GET?: (request: Request) => Promise<Response>;
            PUT?: (request: Request) => Promise<Response>;
          };
          const method = (req.method ?? 'GET').toUpperCase();
          const handler = method === 'PUT' ? mod.PUT : method === 'GET' ? mod.GET : undefined;
          if (!handler) {
            res.statusCode = 405;
            res.end(JSON.stringify({ error: 'Method not allowed' }));
            return;
          }

          const origin = `http://${req.headers.host ?? '127.0.0.1:5173'}`;
          const fullUrl = new URL(req.originalUrl ?? '/api/vault', origin).toString();
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (Array.isArray(v)) headers.set(k, v.join(', '));
            else if (typeof v === 'string') headers.set(k, v);
          }

          let bodyBytes: Buffer | undefined;
          if (method !== 'GET' && method !== 'HEAD') {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
            }
            bodyBytes = Buffer.concat(chunks);
          }

          const webReq = new Request(fullUrl, {
            method,
            headers,
            body: bodyBytes && bodyBytes.length > 0 ? new Uint8Array(bodyBytes) : undefined,
          });
          const webRes = await handler(webReq);

          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => res.setHeader(key, value));
          const buf = Buffer.from(await webRes.arrayBuffer());
          res.end(buf);
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

// Cursor Apps serves this folder at the site root. GitHub Pages still publishes
// vault-pocket/ via `npm run publish-pages`, which sets VAULT_POCKET_BASE.
// VAULT_POCKET_BASE must start and end with '/'.
const APP_BASE = '/';

export default defineConfig(() => {
  const base = process.env.VAULT_POCKET_BASE ?? APP_BASE;
  const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const navigateFallbackDenylist = [
    /^\/api\//,
    ...(base !== '/' ? [new RegExp(`^${escapedBase}api\\/`)] : []),
  ];
  const buildTime = formatBuildTime(new Date());
  const commitHash = resolveGitCommitHash();
  const appVersion = commitHash ? `${buildTime} · ${commitHash}` : buildTime;

  return {
    base,
    define: {
      __APP_BUILD_TIME__: JSON.stringify(buildTime),
      __APP_COMMIT_HASH__: JSON.stringify(commitHash),
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      localApiDevPlugin(),
      pdfjsAssetsPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        useCredentials: true,
        includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'],
        manifest: {
          id: base,
          lang: 'ko',
          name: 'Vault Pocket — 모바일 옵시디언',
          short_name: 'Vault Pocket',
          description:
            '안드로이드 모바일 전용 개인 옵시디언 앱 — Live Preview, Bases, 오프라인 GitHub Vault 동기화',
          theme_color: '#1e1e1e',
          background_color: '#1e1e1e',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: 'icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
          shortcuts: [
            {
              name: '오늘 하루기록',
              short_name: '오늘',
              url: `${base}?action=today`,
              icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: '빠른 메모 추가',
              short_name: '빠른 기록',
              url: `${base}?action=capture`,
              icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: '영국여행 허브',
              short_name: '영국여행',
              url: `${base}?action=trip`,
              icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: '노트 검색',
              short_name: '검색',
              url: `${base}?action=search`,
              icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
          share_target: {
            action: base,
            method: 'GET',
            params: {
              title: 'share_title',
              text: 'share_text',
              url: 'share_url',
            },
          },
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,ttf,pfb,wasm,bcmap}'],
          navigateFallbackDenylist,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            codemirror: [
              '@codemirror/state',
              '@codemirror/view',
              '@codemirror/commands',
              '@codemirror/language',
              '@codemirror/lang-markdown',
              '@codemirror/autocomplete',
              '@codemirror/search',
            ],
            markdown: ['unified', 'remark-parse', 'remark-gfm', 'yaml'],
            storage: ['dexie'],
            icons: ['lucide-react'],
          },
        },
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
    },
  };
});
