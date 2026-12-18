import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(here, '../dist');
const publishDir = resolve(here, '../../../vault-pocket');

if (!existsSync(distDir)) {
  console.error('dist/ 가 없습니다. 먼저 npm run build 를 실행하세요.');
  process.exit(1);
}

rmSync(publishDir, { recursive: true, force: true });
mkdirSync(publishDir, { recursive: true });
cpSync(distDir, publishDir, { recursive: true });
console.log(`Vault Pocket 빌드를 ${publishDir} 에 복사했습니다.`);
