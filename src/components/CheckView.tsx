import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileDown,
  HelpCircle,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CheckResult,
  CheckStepResult,
  Guide,
  StepStatus,
} from '../types.ts';
import { apiFetchJson, createClientJobId, startJobPolling } from '../utils/api.ts';
import { formatShortDate, formatTime } from '../utils/format.ts';
import { ComparePhotos } from './ComparePhotos.tsx';
import { CriticalBadge } from './CriticalBadge.tsx';
import { DropZone } from './DropZone.tsx';
import { PageHeader } from './PageHeader.tsx';
import { ProgressStepper, type ProgressStage } from './ProgressStepper.tsx';
import { ResultSummary } from './ResultSummary.tsx';
import { StatusChip } from './StatusChip.tsx';
import { VideoPlayer, type VideoPlayerHandle } from './VideoPlayer.tsx';

interface CheckViewProps {
  guide: Guide;
  checks: CheckResult[];
  activeCheck: CheckResult | null;
  onSelectCheck: (check: CheckResult | null) => void;
  onCheckCreated: (check: CheckResult) => void;
  onCheckUpdated: (check: CheckResult) => void;
  onCheckDeleted: (checkId: string) => void;
  onSwitchGuide?: () => void;
  onShowToast: (text: string, tone?: 'success' | 'error') => void;
}

const CHECK_STAGES = [
  'Uploading video',
  'Finding each step',
  'Confirming with photos',
  'Preparing feedback',
];

type StepFilter = 'all' | 'attention' | 'done';

function statusPriority(status: StepStatus): number {
  if (status === 'wrong') return 0;
  if (status === 'missed') return 1;
  if (status === 'not_sure') return 2;
  return 3;
}

export function CheckView({
  guide,
  checks,
  activeCheck,
  onSelectCheck,
  onCheckCreated,
  onCheckUpdated,
  onCheckDeleted,
  onSwitchGuide,
  onShowToast,
}: CheckViewProps) {
  const playerRef = useRef<VideoPlayerHandle | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const retryInputRef = useRef<HTMLInputElement | null>(null);

  const [showUpload, setShowUpload] = useState(!activeCheck);
  const [checking, setChecking] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);

  const [workerLabel, setWorkerLabel] = useState('');
  const [forceRerun, setForceRerun] = useState(false);

  const [editingLabel, setEditingLabel] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [confirmDeleteCheck, setConfirmDeleteCheck] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [stepFilter, setStepFilter] = useState<StepFilter>('all');
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>(
    {}
  );
  const [explainOpen, setExplainOpen] = useState<Record<number, boolean>>({});
  const [noteOpenStep, setNoteOpenStep] = useState<number | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<number, string>>({});
  const [overridingStep, setOverridingStep] = useState<number | null>(null);
  const [retryingStep, setRetryingStep] = useState<number | null>(null);
  const [retryTargetStep, setRetryTargetStep] = useState<number | null>(null);

  const isResultView = Boolean(activeCheck) && !showUpload && !checking;

  const sortedSteps = useMemo(() => {
    if (!activeCheck) return [];
    const filtered = activeCheck.steps.filter((s) => {
      if (stepFilter === 'attention') return s.status !== 'done';
      if (stepFilter === 'done') return s.status === 'done';
      return true;
    });
    return filtered.sort((a, b) => {
      const pDiff = statusPriority(a.status) - statusPriority(b.status);
      if (pDiff !== 0) return pDiff;
      return a.step_number - b.step_number;
    });
  }, [activeCheck, stepFilter]);

  function isRowOpen(step: CheckStepResult): boolean {
    if (expandedSteps[step.step_number] !== undefined) {
      return expandedSteps[step.step_number];
    }
    return step.status !== 'done';
  }

  function toggleRow(step: CheckStepResult) {
    const currentlyOpen = isRowOpen(step);
    setExpandedSteps((prev) => ({
      ...prev,
      [step.step_number]: !currentlyOpen,
    }));
  }

  function setAllExpanded(open: boolean) {
    if (!activeCheck) return;
    const next: Record<number, boolean> = {};
    for (const s of activeCheck.steps) {
      next[s.step_number] = open;
    }
    setExpandedSteps(next);
  }

  async function handleRunCheck(file: File) {
    setLastFile(file);
    setChecking(true);
    setCheckError(null);
    setShowUpload(false);
    setStageIndex(0);

    const jobId = createClientJobId('check');
    const stopPolling = startJobPolling(jobId, (progress) => {
      setStageIndex((prev) => Math.max(prev, progress.stageIndex));
    });

    try {
      const formData = new FormData();
      formData.append('jobId', jobId);
      formData.append('guideId', guide.id);
      if (workerLabel.trim()) {
        formData.append('label', workerLabel.trim());
      }
      if (forceRerun) {
        formData.append('force', 'true');
      }
      formData.append('video', file);

      const data = await apiFetchJson<{ result?: CheckResult; error?: string }>(
        '/api/checks/run',
        {
          method: 'POST',
          headers: { 'X-Job-Id': jobId },
          body: formData,
        }
      );
      if (!data.result) {
        throw new Error(
          data.error ||
            'Could not review this worker video. Please try a clearer recording.'
        );
      }
      setStageIndex(4);
      setExpandedSteps({});
      setWorkerLabel('');
      setForceRerun(false);
      onCheckCreated(data.result);
    } catch (err) {
      setCheckError(
        err instanceof Error
          ? err.message
          : 'Could not finish checking the video.'
      );
      setShowUpload(true);
    } finally {
      stopPolling();
      setChecking(false);
    }
  }

  async function handleRenameActiveCheck() {
    if (!activeCheck) return;
    setEditingLabel(false);
    try {
      const data = await apiFetchJson<{ result?: CheckResult }>(
        `/api/checks/${encodeURIComponent(activeCheck.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label: draftLabel.trim() }),
        }
      );
      if (data.result) {
        onCheckUpdated(data.result);
        onShowToast('Check name updated');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not update name.',
        'error'
      );
    }
  }

  async function handleDeleteActiveCheck() {
    if (!activeCheck) return;
    const idToDelete = activeCheck.id;
    try {
      await apiFetchJson(`/api/checks/${encodeURIComponent(idToDelete)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteCheck(false);
      onCheckDeleted(idToDelete);
      if (checks.length <= 1) {
        setShowUpload(true);
      }
      onShowToast('Check deleted');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not delete check.',
        'error'
      );
    }
  }

  async function handleExportCheckPdf() {
    if (!activeCheck) return;
    setExportingPdf(true);
    try {
      const res = await fetch(
        `/api/checks/${encodeURIComponent(activeCheck.id)}/pdf`
      );
      if (!res.ok) {
        throw new Error('Could not generate worker check PDF.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (activeCheck.label || guide.title || 'worker-check')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.download = `${safeName || 'worker-check-report'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onShowToast('Check report PDF downloaded');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'PDF export failed.',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleManagerDecision(
    stepNumber: number,
    decision: 'done' | 'wrong' | 'missed',
    note?: string
  ) {
    if (!activeCheck) return;
    setOverridingStep(stepNumber);
    try {
      const data = await apiFetchJson<{ result?: CheckResult; error?: string }>(
        `/api/checks/${encodeURIComponent(activeCheck.id)}/steps/${stepNumber}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: decision, note }),
        }
      );
      if (!data.result) {
        throw new Error(data.error || 'Could not save review decision.');
      }
      setNoteOpenStep(null);
      onCheckUpdated(data.result);
      onShowToast('Saved');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Update failed.',
        'error'
      );
    } finally {
      setOverridingStep(null);
    }
  }

  async function handleRetryClipSelected(file: File) {
    if (!activeCheck || retryTargetStep === null) return;
    const target = retryTargetStep;
    setRetryTargetStep(null);
    setRetryingStep(target);
    try {
      const formData = new FormData();
      formData.append('video', file);
      const data = await apiFetchJson<{ result?: CheckResult; error?: string }>(
        `/api/checks/${encodeURIComponent(activeCheck.id)}/retry-step/${target}`,
        {
          method: 'POST',
          body: formData,
        }
      );
      if (!data.result) {
        throw new Error(data.error || 'Could not re-check that step.');
      }
      onCheckUpdated(data.result);
      onShowToast(`Step ${target} updated`);
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Step retry failed.',
        'error'
      );
    } finally {
      setRetryingStep(null);
      if (retryInputRef.current) retryInputRef.current.value = '';
    }
  }

  function handleWatchMoment(seconds: number) {
    videoContainerRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
    playerRef.current?.seekTo(seconds);
  }

  const stepperStages: ProgressStage[] = CHECK_STAGES.map((label, idx) => {
    if (checkError && idx === stageIndex) {
      return { label, state: 'failed' };
    }
    if (idx < stageIndex) {
      return { label, state: 'done' };
    }
    if (idx === stageIndex && checking) {
      return { label, state: 'active' };
    }
    return { label, state: 'waiting' };
  });

  const attentionCount = activeCheck
    ? activeCheck.steps.filter((s) => s.status !== 'done').length
    : 0;
  const doneStepCount = activeCheck
    ? activeCheck.steps.filter((s) => s.status === 'done').length
    : 0;

  return (
    <main
      className="mx-auto px-6 py-8 space-y-6"
      style={{ maxWidth: 'var(--page-max-width)' }}
    >
      <input
        ref={retryInputRef}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleRetryClipSelected(f);
        }}
      />

      {onSwitchGuide && (
        <div>
          <button
            type="button"
            onClick={onSwitchGuide}
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Change guide
          </button>
        </div>
      )}

      {/* Page header */}
      <PageHeader
        title="Check a worker"
        subtitle={
          <span>
            Checking against:{' '}
            <strong style={{ color: 'var(--text-main)' }}>{guide.title}</strong>
          </span>
        }
        actions={
          isResultView && activeCheck ? (
            <>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleExportCheckPdf()}
                className="ui-btn-secondary px-4 py-2.5 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {exportingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileDown className="w-4 h-4" aria-hidden="true" />
                )}
                Export Report PDF
              </button>

              <button
                type="button"
                onClick={() => {
                  setCheckError(null);
                  setShowUpload(true);
                }}
                className="ui-btn-primary px-5 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Check another video
              </button>
            </>
          ) : checks.length > 0 && !checking ? (
            <button
              type="button"
              onClick={() => {
                if (!activeCheck && checks[0]) onSelectCheck(checks[0]);
                setShowUpload(false);
              }}
              className="ui-btn-secondary px-4 py-2.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap"
            >
              View saved result
            </button>
          ) : null
        }
      />

      {/* Saved checks selector */}
      {checks.length > 0 && !checking && (
        <div className="flex flex-wrap items-center gap-2">
          {checks.map((c) => {
            const selected = !showUpload && activeCheck?.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onSelectCheck(c);
                  setExpandedSteps({});
                  setEditingLabel(false);
                  setConfirmDeleteCheck(false);
                  setShowUpload(false);
                }}
                className="px-4 py-2 rounded-[8px] border text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                style={{
                  backgroundColor: selected
                    ? 'var(--accent-tint)'
                    : 'var(--bg-card)',
                  borderColor: selected
                    ? 'var(--accent)'
                    : 'var(--border-subtle)',
                  color: selected ? 'var(--accent)' : 'var(--text-main)',
                }}
              >
                {c.is_demo && <Sparkles className="w-4 h-4" aria-hidden="true" />}
                <span>{c.label || formatShortDate(c.created_at)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Progress Stepper */}
      {checking && (
        <section className="space-y-4">
          <ProgressStepper
            stages={stepperStages}
            estimateText="This usually takes about a minute."
          />
        </section>
      )}

      {/* Upload worker video */}
      {!checking && (showUpload || !activeCheck) && (
        <section className="ui-card p-6 sm:p-8 space-y-5">
          {!checkError && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="space-y-1.5">
                <label
                  htmlFor="worker-run-label"
                  className="block text-[14px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Worker name or shift label (optional)
                </label>
                <input
                  id="worker-run-label"
                  type="text"
                  value={workerLabel}
                  onChange={(e) => setWorkerLabel(e.target.value)}
                  placeholder="e.g., Alex — Morning shift"
                  className="w-full px-3.5 py-2 text-[14px] rounded-[8px] border focus:outline-none"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-main)',
                  }}
                />
              </div>

              <label
                className="inline-flex items-center gap-2.5 text-[14px] font-medium pb-2 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={forceRerun}
                  onChange={(e) => setForceRerun(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
                />
                <span>Force fresh AI re-check (ignore previous cache)</span>
              </label>
            </div>
          )}

          {checkError ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="p-6 rounded-[12px] border space-y-2"
                style={{
                  backgroundColor: 'var(--status-wrong-bg)',
                  borderColor: 'var(--status-wrong-fg)',
                  color: 'var(--status-wrong-fg)',
                }}
              >
                <p className="text-[16px] font-semibold">
                  We couldn't finish checking this video. Try again, or use a clearer recording.
                </p>
                <p className="text-[14px]">{checkError}</p>
              </div>
              <div className="flex flex-wrap gap-3">
                {lastFile && (
                  <button
                    type="button"
                    onClick={() => void handleRunCheck(lastFile)}
                    className="ui-btn-primary px-5 py-2.5 text-[16px] font-semibold cursor-pointer"
                  >
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCheckError(null);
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
              promptText="Upload the worker's video"
              tipText="Focus on performing every step clearly. Jump cuts or different pacing are okay."
              primaryButtonLabel="Check a worker"
              maxSeconds={30}
              maxMb={100}
              onSubmitFile={(file) => void handleRunCheck(file)}
            />
          )}
        </section>
      )}

      {/* Result View */}
      {isResultView && activeCheck && (
        <div className="space-y-6">
          <ResultSummary
            overallResult={activeCheck.overall_result}
            steps={activeCheck.steps}
            inRightOrder={activeCheck.in_right_order}
            orderNote={activeCheck.order_note}
          />

          {/* Worker video player + run actions */}
          <div ref={videoContainerRef} className="ui-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {editingLabel ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={draftLabel}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRenameActiveCheck();
                        if (e.key === 'Escape') setEditingLabel(false);
                      }}
                      placeholder="Worker or check run name"
                      className="px-3 py-1 text-[14px] rounded-[6px] border"
                      style={{
                        borderColor: 'var(--accent)',
                        color: 'var(--text-main)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameActiveCheck()}
                      className="ui-btn-primary px-3 py-1 text-[13px] font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <>
                    <h2
                      className="text-[16px] font-semibold"
                      style={{ color: 'var(--text-main)' }}
                    >
                      {activeCheck.label || 'Worker video'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftLabel(activeCheck.label || '');
                        setEditingLabel(true);
                      }}
                      title="Rename check run"
                      className="p-1.5 rounded-[6px] cursor-pointer hover:bg-[var(--surface-soft)]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Edit3 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                )}

                {activeCheck.is_demo && (
                  <span
                    className="text-[14px] font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    · Demo check
                  </span>
                )}
              </div>

              {confirmDeleteCheck ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDeleteActiveCheck()}
                    className="ui-btn-danger px-3 py-1.5 text-[14px] font-semibold cursor-pointer"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCheck(false)}
                    className="px-2.5 py-1.5 text-[14px] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCheck(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[14px] font-medium cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  Delete check
                </button>
              )}
            </div>

            <VideoPlayer
              ref={playerRef}
              src={activeCheck.worker_video_url}
              title={`Worker recording for ${guide.title}`}
            />
          </div>

          {/* Step filter + Expand/Collapse bar */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                className="text-[20px] font-semibold"
                style={{ color: 'var(--text-main)' }}
              >
                Step-by-step results
              </h2>

              <div className="flex flex-wrap items-center gap-3">
                <div
                  className="inline-flex items-center gap-1 p-1 rounded-[8px] border"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(
                    [
                      { id: 'all', label: `All (${activeCheck.steps.length})` },
                      {
                        id: 'attention',
                        label: `Needs attention (${attentionCount})`,
                      },
                      { id: 'done', label: `Done (${doneStepCount})` },
                    ] as const
                  ).map((f) => {
                    const selected = stepFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStepFilter(f.id)}
                        className="px-3 py-1.5 text-[13px] font-semibold rounded-[6px] cursor-pointer whitespace-nowrap"
                        style={{
                          backgroundColor: selected
                            ? 'var(--accent-tint)'
                            : 'transparent',
                          color: selected
                            ? 'var(--accent)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setAllExpanded(
                      sortedSteps.some((s) => !isRowOpen(s))
                    )
                  }
                  className="text-[14px] font-semibold cursor-pointer hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  {sortedSteps.some((s) => !isRowOpen(s))
                    ? 'Expand all'
                    : 'Collapse all'}
                </button>
              </div>
            </div>

            {sortedSteps.length === 0 ? (
              <div className="ui-card p-6 text-center text-[15px]" style={{ color: 'var(--text-secondary)' }}>
                No steps in this filter.
              </div>
            ) : (
              sortedSteps.map((step) => {
                const open = isRowOpen(step);
                const isRetrying = retryingStep === step.step_number;
                const isOverriding = overridingStep === step.step_number;
                const detailVisible = Boolean(explainOpen[step.step_number]);
                const noteOpen = noteOpenStep === step.step_number;
                const currentNote =
                  draftNotes[step.step_number] ?? step.manager_note ?? '';

                return (
                  <article
                    key={step.step_number}
                    className="ui-card overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleRow(step)}
                      className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--surface-soft)] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[14px] font-bold tabular-nums shrink-0"
                          style={{
                            backgroundColor: 'var(--bg-page)',
                            color: 'var(--text-main)',
                          }}
                        >
                          {step.step_number}
                        </span>
                        <span
                          className="text-[16px] font-semibold truncate"
                          style={{ color: 'var(--text-main)' }}
                        >
                          {step.step_title}
                        </span>
                        {step.critical && <CriticalBadge />}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <StatusChip status={step.status} />
                        {open ? (
                          <ChevronUp
                            className="w-5 h-5"
                            style={{ color: 'var(--text-secondary)' }}
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="w-5 h-5"
                            style={{ color: 'var(--text-secondary)' }}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>

                    {open && (
                      <div
                        className="px-5 pb-6 pt-4 border-t space-y-5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <ComparePhotos
                          expertSrc={step.expert_frame_url}
                          workerSrc={step.worker_frame_url}
                          expertCaption={step.done_looks_like}
                          workerCaption={
                            step.pass1_seen
                              ? `Worker moment at ${formatTime(step.timestamp)}`
                              : 'This step was not seen in the video.'
                          }
                          stepNumber={step.step_number}
                        />

                        <div
                          className="p-4 rounded-[8px] space-y-2"
                          style={{ backgroundColor: 'var(--bg-page)' }}
                        >
                          <p
                            className="text-[16px] leading-relaxed"
                            style={{ color: 'var(--text-main)' }}
                          >
                            {step.feedback}
                          </p>

                          {step.manager_note && step.manager_note !== step.feedback && (
                            <p
                              className="text-[14px]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <strong style={{ color: 'var(--text-main)' }}>
                                Manager note:{' '}
                              </strong>
                              {step.manager_note}
                            </p>
                          )}

                          {detailVisible && step.detailed_feedback && (
                            <p
                              className="text-[14px] leading-relaxed pt-2 border-t"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {step.detailed_feedback}
                            </p>
                          )}
                        </div>

                        {step.status === 'not_sure' && (
                          <div
                            className="p-4 rounded-[8px] border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                            style={{
                              backgroundColor: 'var(--status-unsure-bg)',
                              borderColor: 'var(--status-unsure-fg)',
                              color: 'var(--status-unsure-fg)',
                            }}
                          >
                            <div className="flex items-center gap-2 text-[14px] font-semibold">
                              <HelpCircle
                                className="w-5 h-5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                We aren't sure about this step. Please review.
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isOverriding}
                                onClick={() =>
                                  void handleManagerDecision(
                                    step.step_number,
                                    'done'
                                  )
                                }
                                className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Check className="w-4 h-4" aria-hidden="true" />
                                Mark as done
                              </button>
                              <button
                                type="button"
                                disabled={isOverriding}
                                onClick={() =>
                                  void handleManagerDecision(
                                    step.step_number,
                                    'wrong'
                                  )
                                }
                                className="ui-btn-danger px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <X className="w-4 h-4" aria-hidden="true" />
                                Mark as wrong
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Action buttons + Manager Override */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-3">
                            {step.pass1_seen && (
                              <button
                                type="button"
                                onClick={() => handleWatchMoment(step.timestamp)}
                                className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                              >
                                <Play className="w-4 h-4" aria-hidden="true" />
                                Watch moment ({formatTime(step.timestamp)})
                              </button>
                            )}

                            {step.detailed_feedback && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExplainOpen((prev) => ({
                                    ...prev,
                                    [step.step_number]: !detailVisible,
                                  }))
                                }
                                className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold cursor-pointer"
                              >
                                {detailVisible ? 'Show less' : 'Explain more'}
                              </button>
                            )}

                            {step.status !== 'done' && (
                              <button
                                type="button"
                                disabled={isRetrying}
                                onClick={() => {
                                  setRetryTargetStep(step.step_number);
                                  retryInputRef.current?.click();
                                }}
                                className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                              >
                                {isRetrying ? (
                                  <RotateCcw
                                    className="w-4 h-4 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Upload className="w-4 h-4" aria-hidden="true" />
                                )}
                                {isRetrying
                                  ? 'Checking clip...'
                                  : 'Retry this step'}
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setNoteOpenStep(noteOpen ? null : step.step_number)
                            }
                            className="text-[14px] font-semibold cursor-pointer hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {noteOpen ? 'Close override' : 'Manager override'}
                          </button>
                        </div>

                        {noteOpen && (
                          <div
                            className="p-4 rounded-[8px] border space-y-3"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              backgroundColor: 'var(--bg-page)',
                            }}
                          >
                            <label
                              className="block text-[13px] font-semibold"
                              style={{ color: 'var(--text-main)' }}
                            >
                              Optional manager coaching note
                            </label>
                            <input
                              type="text"
                              value={currentNote}
                              onChange={(e) =>
                                setDraftNotes((prev) => ({
                                  ...prev,
                                  [step.step_number]: e.target.value,
                                }))
                              }
                              placeholder="Explain why this step passed or what needs coaching..."
                              className="w-full px-3 py-2 text-[14px] rounded-[6px] border"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                backgroundColor: 'var(--bg-card)',
                                color: 'var(--text-main)',
                              }}
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isOverriding}
                                onClick={() =>
                                  void handleManagerDecision(
                                    step.step_number,
                                    'done',
                                    currentNote
                                  )
                                }
                                className="ui-btn-secondary px-3.5 py-1.5 text-[14px] font-semibold cursor-pointer"
                              >
                                Set Done
                              </button>
                              <button
                                type="button"
                                disabled={isOverriding}
                                onClick={() =>
                                  void handleManagerDecision(
                                    step.step_number,
                                    'wrong',
                                    currentNote
                                  )
                                }
                                className="ui-btn-danger px-3.5 py-1.5 text-[14px] font-semibold cursor-pointer"
                              >
                                Set Wrong
                              </button>
                              <button
                                type="button"
                                disabled={isOverriding}
                                onClick={() =>
                                  void handleManagerDecision(
                                    step.step_number,
                                    'missed',
                                    currentNote
                                  )
                                }
                                className="ui-btn-secondary px-3.5 py-1.5 text-[14px] font-semibold cursor-pointer"
                              >
                                Set Missed
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>
        </div>
      )}
    </main>
  );
}
