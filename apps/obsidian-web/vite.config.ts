import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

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

export default defineConfig({
  plugins: [
    localApiDevPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Vault Pocket — Web Obsidian',
        short_name: 'Vault Pocket',
        description:
          'Mobile-first Web Obsidian client for daily logs, travel plans, and offline GitHub vault sync.',
        theme_color: '#171c26',
        background_color: '#f7f6f3',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
