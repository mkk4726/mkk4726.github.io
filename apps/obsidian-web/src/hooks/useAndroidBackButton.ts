import { useEffect, useRef } from 'react';

interface UseAndroidBackButtonOptions {
  /** Number of currently open overlays (modals, sheets, drawers). */
  overlayCount: number;
  /** Number of steps available in in-app note back history. */
  noteHistoryDepth: number;
  /**
   * Called when Android Back is pressed while there is something to close or go back to.
   * Should return true if an in-app back action was performed, false if already at root.
   */
  onBackAction: () => boolean;
  /** Called on first Back press at root to show the "press back again to exit" toast. */
  onExitPrompt: () => void;
}

interface VpHistoryState {
  vpGuard?: 'root' | 'active';
  vpDepth?: number;
}

const MAX_TRACKED_NOTE_DEPTH = 25;
const EXIT_ARM_DURATION_MS = 2200;

/**
 * Intercepts Android hardware/gesture Back presses in standalone PWA mode:
 * 1. Closes open modals / sheets / drawers first
 * 2. Navigates back through in-app note history
 * 3. Prompts "press back again to exit" at the root screen (native double-back-to-exit)
 */
export function useAndroidBackButton({
  overlayCount,
  noteHistoryDepth,
  onBackAction,
  onExitPrompt,
}: UseAndroidBackButtonOptions) {
  const onBackActionRef = useRef(onBackAction);
  const onExitPromptRef = useRef(onExitPrompt);
  onBackActionRef.current = onBackAction;
  onExitPromptRef.current = onExitPrompt;

  const pushedDepthRef = useRef(0);
  const pendingSyncDepthRef = useRef<number | null>(null);
  const exitArmedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const initializedRef = useRef(false);

  const effectiveDepth = 1 + overlayCount + Math.min(noteHistoryDepth, MAX_TRACKED_NOTE_DEPTH);

  const pushToDepth = (targetDepth: number) => {
    while (pushedDepthRef.current < targetDepth) {
      const nextDepth = pushedDepthRef.current + 1;
      window.history.pushState(
        { vpGuard: 'active', vpDepth: nextDepth } satisfies VpHistoryState,
        '',
        window.location.href,
      );
      pushedDepthRef.current = nextDepth;
    }
  };

  // Initialize [root(0), active(1)] history guard once on mount
  useEffect(() => {
    if (typeof window === 'undefined' || initializedRef.current) return;
    initializedRef.current = true;

    const currentState = window.history.state as VpHistoryState | null;
    if (currentState?.vpGuard === 'active' && typeof currentState.vpDepth === 'number') {
      pushedDepthRef.current = currentState.vpDepth;
    } else {
      window.history.replaceState(
        { vpGuard: 'root', vpDepth: 0 } satisfies VpHistoryState,
        '',
        window.location.href,
      );
      window.history.pushState(
        { vpGuard: 'active', vpDepth: 1 } satisfies VpHistoryState,
        '',
        window.location.href,
      );
      pushedDepthRef.current = 1;
    }

    // Ensure a user-activated history entry exists if the user interacts while at root(0)
    const onUserInteraction = () => {
      if (pushedDepthRef.current === 0 && !exitArmedRef.current) {
        pushToDepth(1);
      }
    };

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as VpHistoryState | null;
      const stateDepth = typeof state?.vpDepth === 'number' ? state.vpDepth : 0;

      // Ignore synthetic history.go() adjustments triggered when closing overlays via UI buttons
      if (pendingSyncDepthRef.current !== null && stateDepth === pendingSyncDepthRef.current) {
        pendingSyncDepthRef.current = null;
        pushedDepthRef.current = stateDepth;
        return;
      }
      pendingSyncDepthRef.current = null;
      pushedDepthRef.current = stateDepth;

      // Cancel any pending exit-arm re-push timer if another back happens
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }

      const handled = onBackActionRef.current();
      if (handled) {
        exitArmedRef.current = false;
        // If user hit back from depth 1 (e.g., deep history > MAX_TRACKED_NOTE_DEPTH), keep depth >= 1
        if (pushedDepthRef.current === 0) {
          pushToDepth(1);
        }
        return;
      }

      // Nothing open & no in-app back history: native Android double-back-to-exit
      if (stateDepth === 0) {
        exitArmedRef.current = true;
        onExitPromptRef.current();
        exitTimerRef.current = window.setTimeout(() => {
          exitTimerRef.current = null;
          exitArmedRef.current = false;
          if (pushedDepthRef.current === 0) {
            pushToDepth(1);
          }
        }, EXIT_ARM_DURATION_MS);
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('pointerdown', onUserInteraction, { passive: true });
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pointerdown', onUserInteraction);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // Keep browser history depth in sync with live overlay + note navigation depth
  useEffect(() => {
    if (!initializedRef.current) return;

    // While double-back exit is armed at root(0), don't immediately re-push depth 1
    if (exitArmedRef.current && pushedDepthRef.current === 0 && effectiveDepth === 1) {
      return;
    }

    if (effectiveDepth > pushedDepthRef.current) {
      exitArmedRef.current = false;
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      pushToDepth(effectiveDepth);
    } else if (effectiveDepth < pushedDepthRef.current) {
      const delta = effectiveDepth - pushedDepthRef.current;
      pendingSyncDepthRef.current = effectiveDepth;
      pushedDepthRef.current = effectiveDepth;
      window.history.go(delta);
    }
  }, [effectiveDepth]);
}
