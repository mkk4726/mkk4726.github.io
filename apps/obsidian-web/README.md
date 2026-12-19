# Vault Pocket

안드로이드에서 개인 Obsidian vault를 읽고 고치는 모바일 웹앱입니다. 소스는 `apps/obsidian-web/`에 있고, GitHub Pages에는 빌드 결과만 `vault-pocket/`으로 올립니다.

## 로컬 실행

```bash
npm install
npm run dev
npm test
```

개발 서버: `http://127.0.0.1:5173/`

## Cursor Apps

Cursor Apps는 이 폴더를 사이트 루트(`/`)로 게시합니다. 기본 `npm run build`도 루트 경로를 씁니다. Vault 연결은 서버 시크릿 `OBSIDIAN_VAULT_TOKEN`과 Cursor ID 로그인을 사용합니다.

## Pages용 빌드

```bash
npm run publish-pages
```

`VAULT_POCKET_BASE=/vault-pocket/`로 빌드한 뒤 `dist/`를 저장소 루트의 `vault-pocket/`으로 복사합니다. 배포 URL은 `https://mkk4726.github.io/vault-pocket/` 입니다. 소스 `index.html`을 덮어쓰지 않습니다.

## 참고

- [Obsidian Callouts](https://help.obsidian.md/Editing+and+formatting/Callouts)
- [Mermaid](https://mermaid.js.org/)
- [Vite static deploy](https://vite.dev/guide/static-deploy.html)
- [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)
