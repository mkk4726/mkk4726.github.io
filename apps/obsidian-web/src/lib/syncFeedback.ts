import type { FlushOutcome } from './syncEngine';

export function describeFlushResult(
  flush: FlushOutcome,
  treeChanged: boolean,
  treeCount: number,
  loginRequired: boolean,
): { text: string; tone: 'info' | 'success' | 'warning' | 'error' } {
  if (flush.errors > 0) {
    if (loginRequired) {
      return {
        text: `로그인이 필요해 미전송 변경을 커밋하지 못했습니다. 기기에 저장된 노트는 유지됩니다.`,
        tone: 'warning',
      };
    }
    return {
      text: `동기화 오류 ${flush.errors}건이 있습니다. 대기 큐의 실패 이유를 확인해 주세요.`,
      tone: 'error',
    };
  }
  if (flush.conflicts > 0) {
    return {
      text: `충돌 ${flush.conflicts}건이 있습니다. 해결해 주세요.`,
      tone: 'warning',
    };
  }
  if (flush.synced > 0) {
    return {
      text: `변경 ${flush.synced}건 커밋 완료${flush.autoMerged > 0 ? ` (자동 병합 ${flush.autoMerged}건)` : ''}`,
      tone: 'success',
    };
  }
  if (treeChanged) {
    return {
      text: `Vault 인덱스 갱신 완료 (${treeCount.toLocaleString()}개 파일)`,
      tone: 'success',
    };
  }
  return { text: '이미 최신 상태입니다.', tone: 'info' };
}
