import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface IncomingLaunchIntent {
  action: 'today' | 'capture' | 'trip' | 'search' | 'share';
  sharedText?: string;
}

export function useAndroidPwa() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [launchIntent, setLaunchIntent] = useState<IncomingLaunchIntent | null>(null);

  // Capture Android Chrome WebAPK install prompt
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Detect Android soft keyboard via VisualViewport height shrink & keep outer window pinned
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let baseline = Math.max(window.innerHeight, vv.height);

    const handleResize = () => {
      if (vv.height > baseline) baseline = vv.height;
      const delta = baseline - vv.height;
      setKeyboardOpen(delta > 120);
      // Prevent Android Chrome from panning the outer document behind the 100dvh app shell
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    const handleViewportScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    const handleOrientation = () => {
      window.setTimeout(() => {
        baseline = Math.max(window.innerHeight, vv.height);
        handleResize();
      }, 250);
    };

    vv.addEventListener('resize', handleResize);
    vv.addEventListener('scroll', handleViewportScroll);
    window.addEventListener('orientationchange', handleOrientation);
    return () => {
      vv.removeEventListener('resize', handleResize);
      vv.removeEventListener('scroll', handleViewportScroll);
      window.removeEventListener('orientationchange', handleOrientation);
    };
  }, []);

  // Parse Android App Shortcuts (`?action=...`) and Web Share Target (`?share_title=...`)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    const shareTitle = params.get('share_title')?.trim() ?? '';
    const shareText = params.get('share_text')?.trim() ?? '';
    const shareUrl = params.get('share_url')?.trim() ?? '';

    if (shareTitle || shareText || shareUrl) {
      const parts = [shareTitle, shareText, shareUrl].filter(Boolean);
      setLaunchIntent({ action: 'share', sharedText: parts.join(' — ') });
      window.history.replaceState(window.history.state, '', window.location.pathname);
      return;
    }

    if (action === 'today' || action === 'capture' || action === 'trip' || action === 'search') {
      setLaunchIntent({ action });
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const consumeLaunchIntent = useCallback(() => {
    setLaunchIntent(null);
  }, []);

  return {
    canInstall: Boolean(deferredPrompt) && !isStandalone,
    isStandalone,
    keyboardOpen,
    launchIntent,
    consumeLaunchIntent,
    promptInstall,
  };
}
