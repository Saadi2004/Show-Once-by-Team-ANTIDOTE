import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { CheckView } from './components/CheckView.tsx';
import { GuidePickerView } from './components/GuidePickerView.tsx';
import { GuideView } from './components/GuideView.tsx';
import { HomeView } from './components/HomeView.tsx';
import { LearningView } from './components/LearningView.tsx';
import { Toast, type ToastMessage } from './components/Toast.tsx';
import { type AppTab, TopNav } from './components/TopNav.tsx';
import type { CheckResult, Guide, GuideSummary } from './types.ts';
import { apiFetchJson } from './utils/api.ts';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('show_once_theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('show_once_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('show_once_theme', 'light');
    }
  }, [isDarkMode]);

  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [loadingGuides, setLoadingGuides] = useState(true);

  const [activeGuide, setActiveGuide] = useState<Guide | null>(null);
  const [checksForGuide, setChecksForGuide] = useState<CheckResult[]>([]);
  const [activeCheck, setActiveCheck] = useState<CheckResult | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [learningProgress, setLearningProgress] = useState<
    Record<string, number[]>
  >({});

  const showToast = useCallback(
    (text: string, tone: 'success' | 'error' = 'success') => {
      setToast({ id: Date.now(), text, tone });
    },
    []
  );

  const refreshGuidesList = useCallback(async () => {
    try {
      const data = await apiFetchJson<{ guides?: GuideSummary[] }>('/api/guides');
      if (data.guides) {
        setGuides(data.guides);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingGuides(false);
    }
  }, []);

  const fetchLearningProgress = useCallback(async () => {
    try {
      const data = await apiFetchJson<{ progress?: Record<string, number[]> }>(
        '/api/learning-progress'
      );
      if (data.progress) {
        setLearningProgress(data.progress);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void refreshGuidesList();
    void fetchLearningProgress();
  }, [refreshGuidesList, fetchLearningProgress]);

  const loadGuideDetail = useCallback(
    async (guideId: string, nextTab: AppTab = 'guide') => {
      setLoadingDetail(true);
      setErrorBanner(null);
      try {
        const data = await apiFetchJson<{
          guide?: Guide;
          checks?: CheckResult[];
          error?: string;
        }>(`/api/guides/${encodeURIComponent(guideId)}`);
        if (!data.guide) {
          throw new Error(data.error || 'Could not load guide.');
        }
        setActiveGuide(data.guide);
        const list = data.checks ?? [];
        setChecksForGuide(list);
        setActiveCheck(list[0] ?? null);
        setActiveTab(nextTab);
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Failed to load guide.'
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    []
  );

  function handleNavigate(tab: AppTab) {
    setActiveTab(tab);
  }

  function handleGuideCreated(guide: Guide) {
    setActiveGuide(guide);
    setChecksForGuide([]);
    setActiveCheck(null);
    setActiveTab('guide');
    void refreshGuidesList();
  }

  function handleGuideUpdated(updated: Guide) {
    setActiveGuide(updated);
    void refreshGuidesList();
  }

  function handleGuideDeleted(deletedId: string) {
    if (activeGuide?.id === deletedId) {
      setActiveGuide(null);
      setChecksForGuide([]);
      setActiveCheck(null);
      setActiveTab('home');
    }
    setLearningProgress((prev) => {
      const next = { ...prev };
      delete next[deletedId];
      return next;
    });
    void refreshGuidesList();
  }

  function persistProgress(guideId: string, nextSteps: number[]) {
    void apiFetchJson(`/api/learning-progress/${encodeURIComponent(guideId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completedSteps: nextSteps }),
    }).catch(() => {
      // Non-fatal
    });
  }

  function handleToggleLearningStep(stepNumber: number) {
    if (!activeGuide) return;
    const guideId = activeGuide.id;
    setLearningProgress((prev) => {
      const current = prev[guideId] ?? [];
      const exists = current.includes(stepNumber);
      const next = exists
        ? current.filter((n) => n !== stepNumber)
        : [...current, stepNumber].sort((a, b) => a - b);
      persistProgress(guideId, next);
      return { ...prev, [guideId]: next };
    });
  }

  function handleResetLearning() {
    if (!activeGuide) return;
    const guideId = activeGuide.id;
    setLearningProgress((prev) => {
      persistProgress(guideId, []);
      return { ...prev, [guideId]: [] };
    });
  }

  function handleCheckCreated(check: CheckResult) {
    setChecksForGuide((prev) => [
      check,
      ...prev.filter((c) => c.id !== check.id),
    ]);
    setActiveCheck(check);
    void refreshGuidesList();
  }

  function handleCheckUpdated(updated: CheckResult) {
    setChecksForGuide((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c))
    );
    setActiveCheck(updated);
    void refreshGuidesList();
  }

  function handleCheckDeleted(deletedCheckId: string) {
    setChecksForGuide((prev) => {
      const next = prev.filter((c) => c.id !== deletedCheckId);
      if (activeCheck?.id === deletedCheckId) {
        setActiveCheck(next[0] ?? null);
      }
      return next;
    });
    void refreshGuidesList();
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--bg-page)',
        color: 'var(--text-main)',
      }}
    >
      <TopNav
        activeTab={activeTab}
        onNavigate={handleNavigate}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      />

      {errorBanner && (
        <div
          className="mx-auto w-full px-6 pt-4"
          style={{ maxWidth: 'var(--page-max-width)' }}
        >
          <div
            role="alert"
            className="p-4 rounded-[8px] border text-[14px] font-medium flex items-center justify-between gap-4"
            style={{
              backgroundColor: 'var(--status-wrong-bg)',
              borderColor: 'var(--status-wrong-fg)',
              color: 'var(--status-wrong-fg)',
            }}
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-[14px] font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loadingDetail ? (
        <div className="flex-1 flex items-center justify-center py-24">
          <div
            className="flex items-center gap-3 text-[16px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Loader2
              className="w-5 h-5 animate-spin"
              style={{ color: 'var(--accent)' }}
              aria-hidden="true"
            />
            <span>Loading guide...</span>
          </div>
        </div>
      ) : (
        <div className="flex-1">
          {activeTab === 'home' && (
            <HomeView
              guides={guides}
              loadingGuides={loadingGuides}
              learningProgress={learningProgress}
              onSelectGuide={(id, tab) => void loadGuideDetail(id, tab ?? 'guide')}
              onGuideCreated={handleGuideCreated}
              onGuideDeleted={handleGuideDeleted}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'guide' && !activeGuide && (
            <GuidePickerView
              mode="guide"
              guides={guides}
              onSelectGuide={(id) => void loadGuideDetail(id, 'guide')}
              onGoHome={() => setActiveTab('home')}
            />
          )}

          {activeTab === 'guide' && activeGuide && (
            <GuideView
              guide={activeGuide}
              onGuideUpdated={handleGuideUpdated}
              onGuideDuplicated={handleGuideCreated}
              onSwitchGuide={() => setActiveGuide(null)}
              onGoLearn={() => setActiveTab('learn')}
              onGoCheck={() => setActiveTab('check')}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'learn' && !activeGuide && (
            <GuidePickerView
              mode="learn"
              guides={guides}
              learningProgress={learningProgress}
              onSelectGuide={(id) => void loadGuideDetail(id, 'learn')}
              onGoHome={() => setActiveTab('home')}
            />
          )}

          {activeTab === 'learn' && activeGuide && (
            <LearningView
              guide={activeGuide}
              onSwitchTopic={() => setActiveGuide(null)}
              completedSteps={learningProgress[activeGuide.id] ?? []}
              onToggleStepComplete={handleToggleLearningStep}
              onResetProgress={handleResetLearning}
              onGoCheck={() => setActiveTab('check')}
            />
          )}

          {activeTab === 'check' && !activeGuide && (
            <GuidePickerView
              mode="check"
              guides={guides}
              onSelectGuide={(id) => void loadGuideDetail(id, 'check')}
              onGoHome={() => setActiveTab('home')}
            />
          )}

          {activeTab === 'check' && activeGuide && (
            <CheckView
              guide={activeGuide}
              checks={checksForGuide}
              activeCheck={activeCheck}
              onSelectCheck={setActiveCheck}
              onCheckCreated={handleCheckCreated}
              onCheckUpdated={handleCheckUpdated}
              onCheckDeleted={handleCheckDeleted}
              onSwitchGuide={() => setActiveGuide(null)}
              onShowToast={showToast}
            />
          )}
        </div>
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
