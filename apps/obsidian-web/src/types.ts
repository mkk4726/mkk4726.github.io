export type ViewMode = 'live' | 'read' | 'source';
export type LeftSidebarTab = 'files' | 'search' | 'bookmarks' | 'tags';
export type RightSidebarTab = 'outline' | 'backlinks' | 'links';

export interface WorkspaceTab {
  id: string;
  path: string;
  viewMode: ViewMode;
  history: string[];
  historyIndex: number;
}

export type TimezoneMode = 'auto' | 'Europe/London' | 'Asia/Seoul';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface VaultConfig {
  owner: string;
  repo: string;
  branch: string;
  vaultRoot: string;
  pat: string;
  dailyFolder: string;
  dailyPrefix: string;
  tasksFolder: string;
  tripFolder: string;
  publicScheduleUrl: string;
  timezone: TimezoneMode;
  theme: ThemeMode;
  quickLogTimestamp: boolean;
}

export const DEFAULT_CONFIG: VaultConfig = {
  owner: 'mkk4726',
  repo: 'obsidian-vault',
  branch: 'main',
  vaultRoot: 'posts',
  pat: '',
  dailyFolder: '일상과 목표/작은 걸음들/기록',
  dailyPrefix: '하루기록 ',
  tasksFolder: '일상과 목표/할 일',
  tripFolder: 'Development/여행/영국여행',
  publicScheduleUrl: 'https://mkk4726.github.io/trips/uk-2026/',
  timezone: 'auto',
  theme: 'system',
  quickLogTimestamp: true,
};

export interface TreeEntry {
  /** Path relative to vaultRoot (e.g., "Development/여행/영국여행/영국여행.md") */
  path: string;
  /** Full path in GitHub repo (e.g., "posts/Development/여행/영국여행/영국여행.md") */
  repoPath: string;
  sha: string;
  size: number;
  folder: string;
  basename: string;
  ext: string;
}

export interface CachedNote {
  path: string;
  content: string;
  remoteSha: string;
  syncedAt: number;
  frontmatter: Record<string, unknown>;
}

export interface CachedAsset {
  path: string;
  blob: Blob;
  mimeType: string;
  remoteSha: string;
  size: number;
  syncedAt: number;
}

export type PendingStatus = 'queued' | 'syncing' | 'conflict' | 'error';

export interface PendingOp {
  path: string;
  op: 'upsert';
  content: string;
  baseSha: string | null;
  baseContent: string;
  updatedAt: number;
  status: PendingStatus;
  commitMessage: string;
  conflictRemoteContent?: string;
  conflictRemoteSha?: string;
  errorMessage?: string;
}

export interface TaskNoteItem {
  path: string;
  title: string;
  date: string;
  status: 'Not Started' | 'In Progress' | 'Done' | 'Failed' | string;
  priority: string;
  allocatedMinutes?: number;
  northStars: string[];
  goals: string[];
}

export interface OfflinePackProgress {
  active: boolean;
  phase: string;
  done: number;
  total: number;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}
