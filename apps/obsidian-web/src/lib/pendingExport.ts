import type { PendingOp } from '../types';

export const LOGIN_REQUIRED_QUEUE_LABEL = '기기에 저장됨 · 로그인 필요';

export function isLoginRequiredPendingOp(op: Pick<PendingOp, 'status' | 'errorMessage'>): boolean {
  if (op.status !== 'error') return false;
  const message = op.errorMessage ?? '';
  return /sign_in_required|로그인 필요|unauthorized/i.test(message);
}

export function pendingQueueLabel(op: PendingOp): string {
  if (op.status === 'conflict') return '충돌';
  if (op.status === 'syncing') return '동기화 중';
  if (isLoginRequiredPendingOp(op)) return LOGIN_REQUIRED_QUEUE_LABEL;
  if (op.status === 'error') return op.errorMessage || '동기화 오류';
  return '기기에 저장됨 · 전송 대기';
}

export function formatPendingOpsMarkdown(ops: PendingOp[]): string {
  const lines = [
    '# Vault Pocket 미전송 노트',
    '',
    `미전송 ${ops.length}건`,
    '',
  ];
  for (const op of ops) {
    lines.push(`## ${op.path}`, '');
    lines.push(`- 상태: ${pendingQueueLabel(op)}`);
    lines.push(`- 커밋 메시지: ${op.commitMessage}`);
    lines.push(`- 수정 시각: ${new Date(op.updatedAt).toISOString()}`);
    lines.push('');
    lines.push('```markdown');
    lines.push(op.content.replace(/\n$/, ''));
    lines.push('```');
    lines.push('');
  }
  return lines.join('\n');
}

export function formatPendingOpsJson(ops: PendingOp[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      pendingCount: ops.length,
      ops: ops.map((op) => ({
        path: op.path,
        status: op.status,
        commitMessage: op.commitMessage,
        updatedAt: op.updatedAt,
        baseSha: op.baseSha,
        content: op.content,
        errorMessage: op.errorMessage ?? null,
      })),
    },
    null,
    2,
  );
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

export interface DestructiveResetPrompt {
  pendingCount: number;
  confirm: (message: string) => boolean;
  exportFirst: () => void | Promise<void>;
}

/**
 * Before a reset that can drop pendingOps, name the exact unsent count and offer export first.
 * Returns true only when the caller may proceed with the destructive reset.
 */
export async function confirmDestructiveReset(prompt: DestructiveResetPrompt): Promise<boolean> {
  if (prompt.pendingCount <= 0) {
    return prompt.confirm('로컬 캐시와 대기 큐를 모두 지울까요? 미전송 노트는 없습니다.');
  }

  const exportNow = prompt.confirm(
    `미전송 ${prompt.pendingCount}건이 있습니다. 삭제하기 전에 먼저 내보낼까요?`,
  );
  if (exportNow) {
    await prompt.exportFirst();
  }

  return prompt.confirm(
    `미전송 ${prompt.pendingCount}건이 있습니다. 계속하면 이 변경사항이 삭제됩니다. 계속할까요?`,
  );
}
