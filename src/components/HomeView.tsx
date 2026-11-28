import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  Film,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Guide, GuideSummary } from '../types.ts';
import { apiFetchJson, createClientJobId, startJobPolling } from '../utils/api.ts';
import { formatShortDate, formatTime } from '../utils/format.ts';
import { DropZone } from './DropZone.tsx';
import { MediaImage } from './MediaImage.tsx';
import { PageHeader } from './PageHeader.tsx';
import { ProgressStepper, type ProgressStage } from './ProgressStepper.tsx';
import type { AppTab } from './TopNav.tsx';

interface HomeViewProps {
  guides: GuideSummary[];
  loadingGuides: boolean;
  learningProgress: Record<string, number[]>;
  onSelectGuide: (guideId: string, tab?: AppTab) => void;
  onGuideCreated: (guide: Guide) => void;
  onGuideDeleted: (guideId: string) => void;
  onShowToast: (text: string, tone?: 'success' | 'error') => void;
}

const STAGE_LABELS = [
  'Uploading video',
  'Preparing video',
  'Watching and listening',
  'Writing the steps',
  'Taking step photos',
];

type GuideFilter = 'all' | 'reviewed' | 'draft';

export function HomeView({
  guides,
  loadingGuides,
  learningProgress,
  onSelectGuide,
  onGuideCreated,
  onGuideDeleted,
  onShowToast,
}: HomeViewProps) {
  const [creating, setCreating] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [createError, setCreateError] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<GuideFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyGuideId, setBusyGuideId] = useState<string | null>(null);

  const demoGuide = guides.find((g) => g.is_demo) ?? guides[0] ?? null;

  const filteredGuides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return guides.filter((g) => {
      if (filterMode === 'reviewed' && !g.reviewed_by_manager) return false;
      if (filterMode === 'draft' && g.reviewed_by_manager) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q)
      );
    });
  }, [guides, searchQuery, filterMode]);

  // Aggregate training progress across all saved guides
  const totalStepsAllGuides = guides.reduce((sum, g) => sum + g.step_count, 0);
  const perGuideCounts = guides.map((g) => {
    const validCompleted = (learningProgress[g.id] ?? []).filter(
      (n) => n >= 1 && n <= g.step_count
    ).length;
    return {
      guide: g,
      completed: validCompleted,
      total: g.step_count,
    };
  });
  const totalCompletedAllGuides = perGuideCounts.reduce(
    (sum, item) => sum + item.completed,
    0
  );
  const masteredGuidesCount = perGuideCounts.filter(
    (item) => item.total > 0 && item.completed >= item.total
  ).length;
  const overallProgressPercent =
    totalStepsAllGuides > 0
      ? Math.round((totalCompletedAllGuides / totalStepsAllGuides) * 100)
      : 0;

  async function handleCreateGuide(file: File) {
    setLastFile(file);
    setCreating(true);
    setCreateError(null);
    setStageIndex(0);

    const jobId = createClientJobId('guide');
    const stopPolling = startJobPolling(jobId, (progress) => {
      setStageIndex((prev) => Math.max(prev, progress.stageIndex));
    });

    try {
      const formData = new FormData();
      formData.append('jobId', jobId);
      formData.append('video', file);
      const data = await apiFetchJson<{ guide?: Guide; error?: string }>(
        '/api/guides/upload',
        {
          method: 'POST',
          headers: { 'X-Job-Id': jobId },
          body: formData,
        }
      );
      if (!data.guide) {
        throw new Error(
          data.error ||
            'Could not read steps from this video. Please try a clearer recording.'
        );
      }
      setStageIndex(5);
      onGuideCreated(data.guide);
    } catch (err) {
      setCreateError(
        err instanceof Error
          ? err.message
          : 'Something went wrong while building the guide.'
      );
    } finally {
      stopPolling();
      setCreating(false);
    }
  }

  async function handleDuplicateGuide(guideId: string) {
    setBusyGuideId(guideId);
    try {
      const data = await apiFetchJson<{ guide?: Guide }>(
        `/api/guides/${encodeURIComponent(guideId)}/duplicate`,
        { method: 'POST' }
      );
      if (data.guide) {
        onShowToast('Guide duplicated');
        onGuideCreated(data.guide);
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not duplicate guide.',
        'error'
      );
    } finally {
      setBusyGuideId(null);
    }
  }

  async function handleDeleteGuide(guideId: string) {
    setBusyGuideId(guideId);
    try {
      await apiFetchJson(`/api/guides/${encodeURIComponent(guideId)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteId(null);
      onGuideDeleted(guideId);
      onShowToast('Guide deleted');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not delete guide.',
        'error'
      );
    } finally {
      setBusyGuideId(null);
    }
  }

  const stepperStages: ProgressStage[] = STAGE_LABELS.map((label, idx) => {
    if (createError && idx === stageIndex) {
      return { label, state: 'failed' };
    }
    if (idx < stageIndex) {
      return { label, state: 'done' };
    }
    if (idx === stageIndex && creating) {
      return { label, state: 'active' };
    }
    return { label, state: 'waiting' };
  });

  return (
    <main
      className="mx-auto px-6 py-8 space-y-8"
      style={{ maxWidth: 'var(--page-max-width)' }}
    >
      {/* Headline + subline */}
      <div className="space-y-4">
        <PageHeader
          title="Show it once. Train anyone."
          subtitle={
            <span className="text-[16px]" style={{ color: 'var(--text-secondary)' }}>
              Upload a video of a task. We write the guide, then check if a new worker did it right.
            </span>
          }
        />

        {/* 3-step strip under headline */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div className="ui-card px-4 py-3 flex items-center gap-3">
            <span
              className="w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-tint)',
                color: 'var(--accent)',
              }}
            >
              <Film className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-[16px] font-semibold" style={{ color: 'var(--text-main)' }}>
              1. Record
            </span>
          </div>

          <div className="ui-card px-4 py-3 flex items-center gap-3">
            <span
              className="w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-tint)',
                color: 'var(--accent)',
              }}
            >
              <Eye className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-[16px] font-semibold" style={{ color: 'var(--text-main)' }}>
              2. Review the guide
            </span>
          </div>

          <div className="ui-card px-4 py-3 flex items-center gap-3">
            <span
              className="w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-tint)',
                color: 'var(--accent)',
              }}
            >
              <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-[16px] font-semibold" style={{ color: 'var(--text-main)' }}>
              3. Check the worker
            </span>
          </div>
        </div>
      </div>

      {/* Primary card: Create a guide (or progress/error stepper) */}
      <section id="create-guide-section" className="ui-card p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h2
            className="text-[20px] font-semibold"
            style={{ color: 'var(--text-main)' }}
          >
            Create a guide
          </h2>
          <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
            Record a clear demonstration from start to finish.
          </p>
        </div>

        {creating ? (
          <ProgressStepper
            stages={stepperStages}
            estimateText="This usually takes about a minute."
          />
        ) : createError ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="p-6 rounded-[12px] border space-y-3"
              style={{
                backgroundColor: 'var(--status-wrong-bg)',
                borderColor: 'var(--status-wrong-fg)',
                color: 'var(--status-wrong-fg)',
              }}
            >
              <p className="text-[16px] font-semibold">
                We couldn't finish this guide. Try again, or choose a clearer video.
              </p>
              <p className="text-[14px]">{createError}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {lastFile && (
                <button
                  type="button"
                  onClick={() => void handleCreateGuide(lastFile)}
                  className="ui-btn-primary px-5 py-2.5 text-[16px] font-semibold cursor-pointer"
                >
                  Try again
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setLastFile(null);
                }}
                className="ui-btn-secondary px-5 py-2.5 text-[16px] font-semibold cursor-pointer"
              >
                Choose another video
              </button>
            </div>
          </div>
        ) : (
          <DropZone
            promptText="Drop a video here (MP4 or MOV, up to 30 seconds)"
            tipText="Tip: say each step out loud while you film."
            primaryButtonLabel="Create guide"
            maxSeconds={30}
            maxMb={100}
            onSubmitFile={(file) => void handleCreateGuide(file)}
          />
        )}
      </section>

      {/* Secondary card: Try the demo guide */}
      {demoGuide && (
        <section className="ui-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles
                className="w-5 h-5 shrink-0"
                style={{ color: 'var(--accent)' }}
                aria-hidden="true"
              />
              <h2
                className="text-[20px] font-semibold"
                style={{ color: 'var(--text-main)' }}
              >
                Try the demo guide
              </h2>
            </div>
            <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              Pre-generated from a real run of our test video ({demoGuide.title}).
            </p>
          </div>

          <button
            type="button"
            onClick={() => onSelectGuide(demoGuide.id, 'guide')}
            className="ui-btn-secondary px-5 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            Open demo guide
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Visual Training Progress Summary across all guides */}
      {guides.length > 0 && (
        <section className="ui-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Award
                  className="w-5 h-5 shrink-0"
                  style={{ color: 'var(--accent)' }}
                  aria-hidden="true"
                />
                <h2
                  className="text-[20px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Your training progress
                </h2>
              </div>
              <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                Track completed steps across every saved training guide.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 shrink-0">
              <div>
                <div
                  className="text-[24px] font-bold tabular-nums leading-tight"
                  style={{ color: 'var(--text-main)' }}
                >
                  {totalCompletedAllGuides} / {totalStepsAllGuides}
                </div>
                <div className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                  Steps completed
                </div>
              </div>

              <div
                className="h-10 w-px hidden sm:block"
                style={{ backgroundColor: 'var(--border-subtle)' }}
                aria-hidden="true"
              />

              <div>
                <div
                  className="text-[24px] font-bold tabular-nums leading-tight"
                  style={{ color: 'var(--status-done-fg)' }}
                >
                  {masteredGuidesCount} / {guides.length}
                </div>
                <div className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                  Guides finished
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[14px]">
              <span style={{ color: 'var(--text-secondary)' }}>
                Overall completion
              </span>
              <span
                className="font-semibold tabular-nums"
                style={{ color: 'var(--text-main)' }}
              >
                {overallProgressPercent}%
              </span>
            </div>
            <div
              className="h-3 w-full rounded-[8px] overflow-hidden"
              style={{ backgroundColor: 'var(--accent-tint)' }}
              role="progressbar"
              aria-valuenow={overallProgressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${overallProgressPercent}%`,
                  backgroundColor:
                    overallProgressPercent === 100 && totalStepsAllGuides > 0
                      ? 'var(--status-done-fg)'
                      : 'var(--accent)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {perGuideCounts.map(({ guide: g, completed, total }) => {
              const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
              const isDone = total > 0 && completed >= total;
              return (
                <div
                  key={g.id}
                  className="p-4 rounded-[8px] border flex items-center justify-between gap-4"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-[14px] font-semibold truncate"
                        style={{ color: 'var(--text-main)' }}
                      >
                        {g.title}
                      </span>
                      {isDone && (
                        <CheckCircle2
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--status-done-fg)' }}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div
                        className="h-2 flex-1 rounded-[8px] overflow-hidden"
                        style={{ backgroundColor: 'var(--border-subtle)' }}
                      >
                        <div
                          className="h-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: isDone
                              ? 'var(--status-done-fg)'
                              : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span
                        className="text-[14px] font-medium tabular-nums shrink-0"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {completed} / {total}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectGuide(g.id, 'learn')}
                    className="ui-btn-secondary px-3 py-1.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                  >
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    {isDone ? 'Review' : completed > 0 ? 'Continue' : 'Learn'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Saved guides library with search, filter, cover previews, and actions */}
      {!loadingGuides && guides.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2
              className="text-[20px] font-semibold"
              style={{ color: 'var(--text-main)' }}
            >
              Saved guides
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-hint)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search guides..."
                  aria-label="Search guides"
                  className="pl-9 pr-3 py-2 text-[14px] rounded-[8px] border w-56 focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-main)',
                  }}
                />
              </div>

              <div
                className="inline-flex items-center gap-1 p-1 rounded-[8px] border"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
                role="tablist"
                aria-label="Filter guides by review status"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'reviewed', label: 'Reviewed' },
                    { id: 'draft', label: 'Needs review' },
                  ] as const
                ).map((tab) => {
                  const active = filterMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilterMode(tab.id)}
                      className="px-3 py-1.5 text-[14px] font-medium rounded-[6px] cursor-pointer whitespace-nowrap transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--accent-tint)'
                          : 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {filteredGuides.length === 0 ? (
            <div className="ui-card p-8 text-center space-y-3">
              <p className="text-[16px] font-semibold" style={{ color: 'var(--text-main)' }}>
                No guides match your filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterMode('all');
                }}
                className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredGuides.map((g) => {
                const isBusy = busyGuideId === g.id;
                const isConfirmingDelete = confirmDeleteId === g.id;
                const latestLabel =
                  g.latest_check_result === 'pass'
                    ? 'Last check passed'
                    : g.latest_check_result === 'needs_work'
                    ? 'Last check needs work'
                    : g.latest_check_result === 'needs_review'
                    ? 'Last check needs review'
                    : null;

                return (
                  <article
                    key={g.id}
                    className="ui-card overflow-hidden flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectGuide(g.id, 'guide')}
                      className="text-left cursor-pointer group focus:outline-none"
                    >
                      <div
                        className="aspect-[16/9] border-b overflow-hidden"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: 'var(--bg-page)',
                        }}
                      >
                        <MediaImage
                          src={g.cover_frame_url}
                          alt={g.title}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                          fallbackLabel="Training guide"
                        />
                      </div>

                      <div className="p-5 pb-3 space-y-2">
                        <h3
                          className="text-[16px] font-semibold leading-snug group-hover:underline"
                          style={{ color: 'var(--text-main)' }}
                        >
                          {g.title}
                        </h3>

                        <div
                          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] tabular-nums"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <span>
                            {g.step_count} step{g.step_count === 1 ? '' : 's'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTime(g.duration_seconds)}</span>
                          {g.is_demo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span style={{ color: 'var(--accent)' }}>Demo</span>
                            </>
                          )}
                        </div>

                        <div
                          className="text-[14px] font-medium"
                          style={{
                            color: g.reviewed_by_manager
                              ? 'var(--status-done-fg)'
                              : 'var(--status-missed-fg)',
                          }}
                        >
                          {g.reviewed_by_manager ? 'Reviewed' : 'Draft'}
                          {latestLabel && (
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {' · '}
                              {latestLabel}
                            </span>
                          )}
                          {!latestLabel && (
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {' · '}
                              {formatShortDate(g.created_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div
                      className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-page)',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectGuide(g.id, 'learn')}
                          className="px-2.5 py-1.5 rounded-[6px] text-[14px] font-semibold cursor-pointer hover:underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          Learn
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectGuide(g.id, 'check')}
                          className="px-2.5 py-1.5 rounded-[6px] text-[14px] font-semibold cursor-pointer hover:underline"
                          style={{ color: 'var(--text-main)' }}
                        >
                          Check
                        </button>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteGuide(g.id)}
                            className="px-2.5 py-1 rounded-[6px] text-[14px] font-semibold cursor-pointer"
                            style={{
                              backgroundColor: 'var(--status-wrong-bg)',
                              color: 'var(--status-wrong-fg)',
                            }}
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[14px] cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDuplicateGuide(g.id)}
                            title="Make an editable copy"
                            aria-label={`Duplicate ${g.title}`}
                            className="p-2 rounded-[6px] cursor-pointer hover:bg-[var(--surface-soft)] transition-colors"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(g.id)}
                            title="Delete guide"
                            aria-label={`Delete ${g.title}`}
                            className="p-2 rounded-[6px] cursor-pointer hover:bg-[var(--surface-soft)] transition-colors"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Footer line */}
      <p
        className="text-[14px] text-center pt-4"
        style={{ color: 'var(--text-secondary)' }}
      >
        AI drafts the guide. A person reviews it.
      </p>
    </main>
  );
}
