import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileDown,
  Loader2,
  Plus,
  Share2,
  Wrench,
} from 'lucide-react';
import type { Guide, GuideStep } from '../types.ts';
import { apiFetchJson } from '../utils/api.ts';
import { PageHeader } from './PageHeader.tsx';
import { StepCard } from './StepCard.tsx';
import { VideoPlayer, type VideoPlayerHandle } from './VideoPlayer.tsx';

interface GuideViewProps {
  guide: Guide;
  onGuideUpdated: (updated: Guide) => void;
  onGuideDuplicated: (duplicated: Guide) => void;
  onSwitchGuide?: () => void;
  onGoLearn: () => void;
  onGoCheck: () => void;
  onShowToast: (text: string, tone?: 'success' | 'error') => void;
}

export function GuideView({
  guide,
  onGuideUpdated,
  onGuideDuplicated,
  onSwitchGuide,
  onGoLearn,
  onGoCheck,
  onShowToast,
}: GuideViewProps) {
  const playerRef = useRef<VideoPlayerHandle | null>(null);
  const [activeStepNumber, setActiveStepNumber] = useState<number>(
    guide.steps[0]?.number ?? 1
  );
  const [videoTime, setVideoTime] = useState<number>(0);

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(guide.title);

  const [editingDesc, setEditingDesc] = useState(false);
  const [draftDesc, setDraftDesc] = useState(guide.description);

  const [editingTools, setEditingTools] = useState(false);
  const [draftTools, setDraftTools] = useState(guide.tools.join(', '));

  const [saving, setSaving] = useState(false);
  const [capturingStep, setCapturingStep] = useState<number | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  useEffect(() => {
    setDraftTitle(guide.title);
    setDraftDesc(guide.description);
    setDraftTools(guide.tools.join(', '));
    setActiveStepNumber(guide.steps[0]?.number ?? 1);
  }, [guide.id]);

  const needsReviewCount = guide.steps.filter(
    (s) => s.confidence === 'low' || Boolean(s.uncertainty_note)
  ).length;

  const currentStep =
    guide.steps.find((s) => s.number === activeStepNumber) ?? guide.steps[0];

  async function saveGuideChanges(nextGuide: Guide) {
    setSaving(true);
    try {
      const data = await apiFetchJson<{ guide?: Guide; error?: string }>(
        `/api/guides/${encodeURIComponent(guide.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextGuide),
        }
      );
      if (!data.guide) {
        throw new Error(data.error || 'Could not save your changes.');
      }
      onGuideUpdated(data.guide);
      onShowToast('Saved');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not save changes.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  }

  async function commitTitle() {
    setEditingTitle(false);
    const trimmed = draftTitle.trim() || guide.title;
    if (trimmed === guide.title) return;
    await saveGuideChanges({ ...guide, title: trimmed });
  }

  async function commitDescription() {
    setEditingDesc(false);
    const trimmed = draftDesc.trim();
    if (trimmed === guide.description) return;
    await saveGuideChanges({ ...guide, description: trimmed });
  }

  async function commitTools() {
    setEditingTools(false);
    const parsed = Array.from(
      new Set(
        draftTools
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    await saveGuideChanges({ ...guide, tools: parsed });
  }

  async function handleUpdateStep(updatedStep: GuideStep) {
    const nextSteps = guide.steps.map((s) =>
      s.number === updatedStep.number ? updatedStep : s
    );
    await saveGuideChanges({ ...guide, steps: nextSteps });
  }

  async function handleToggleCritical(stepNumber: number) {
    const nextSteps = guide.steps.map((s) =>
      s.number === stepNumber ? { ...s, critical: !s.critical } : s
    );
    await saveGuideChanges({ ...guide, steps: nextSteps });
  }

  async function handleMoveStep(stepNumber: number, direction: 'up' | 'down') {
    const idx = guide.steps.findIndex((s) => s.number === stepNumber);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= guide.steps.length) return;

    const reordered = [...guide.steps];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, item);
    const renumbered = reordered.map((s, i) => ({ ...s, number: i + 1 }));
    setActiveStepNumber(swapIdx + 1);
    await saveGuideChanges({ ...guide, steps: renumbered });
  }

  async function handleAddStep() {
    const lastStep = guide.steps[guide.steps.length - 1];
    const start = Number(
      (videoTime > 0 ? videoTime : lastStep?.end_time ?? 0).toFixed(2)
    );
    const end = Number(
      Math.min(guide.duration_seconds || start + 5, start + 5).toFixed(2)
    );
    const nextNum = guide.steps.length + 1;
    const newStep: GuideStep = {
      number: nextNum,
      title: `New step ${nextNum}`,
      description: 'Describe clearly what the worker should do here.',
      start_time: start,
      end_time: Math.max(start, end),
      frame_timestamp: start,
      tools: [],
      spoken_cue: '',
      done_looks_like: 'Describe what this step looks like when finished properly.',
      yes_no_check: `Was step ${nextNum} completed properly?`,
      critical: false,
      confidence: 'high',
      uncertainty_note: '',
    };
    const nextSteps = [...guide.steps, newStep];
    setActiveStepNumber(nextNum);
    await saveGuideChanges({ ...guide, steps: nextSteps });
  }

  async function handleCaptureFrame(stepNumber: number) {
    const ts = playerRef.current?.getCurrentTime() ?? videoTime;
    setCapturingStep(stepNumber);
    try {
      const data = await apiFetchJson<{ guide?: Guide; error?: string }>(
        `/api/guides/${encodeURIComponent(guide.id)}/steps/${stepNumber}/frame`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ timestamp: ts }),
        }
      );
      if (data.guide) {
        onGuideUpdated(data.guide);
        onShowToast(`Step ${stepNumber} photo updated`);
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not update step photo.',
        'error'
      );
    } finally {
      setCapturingStep(null);
    }
  }

  async function handleDeleteStep(stepNumber: number) {
    if (guide.steps.length <= 1) {
      onShowToast('A guide needs at least one step.', 'error');
      return;
    }
    const nextSteps = guide.steps
      .filter((s) => s.number !== stepNumber)
      .map((s, idx) => ({ ...s, number: idx + 1 }));
    await saveGuideChanges({ ...guide, steps: nextSteps });
  }

  async function handleToggleApproved() {
    await saveGuideChanges({
      ...guide,
      reviewed_by_manager: !guide.reviewed_by_manager,
    });
  }

  async function handleDuplicate() {
    setDuplicating(true);
    try {
      const data = await apiFetchJson<{ guide?: Guide }>(
        `/api/guides/${encodeURIComponent(guide.id)}/duplicate`,
        { method: 'POST' }
      );
      if (data.guide) {
        onShowToast('Created editable copy');
        onGuideDuplicated(data.guide);
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Could not duplicate guide.',
        'error'
      );
    } finally {
      setDuplicating(false);
    }
  }

  async function handleCopyChecklist() {
    const lines = [
      guide.title,
      guide.description,
      guide.tools.length > 0 ? `Tools: ${guide.tools.join(', ')}` : '',
      '',
      ...guide.steps.map(
        (s) =>
          `${s.number}. ${s.title}${s.critical ? ' [CRITICAL]' : ''}\n   ${s.description}\n   Done looks like: ${s.done_looks_like}`
      ),
    ].filter((line) => line !== undefined);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onShowToast('SOP checklist copied to clipboard');
    } catch {
      onShowToast('Could not copy checklist.', 'error');
    }
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      const res = await fetch(`/api/guides/${encodeURIComponent(guide.id)}/pdf`);
      if (!res.ok) {
        throw new Error('Could not create the printable PDF.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeSlug = guide.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.download = `${safeSlug || 'show-once-guide'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onShowToast('PDF downloaded');
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'PDF export failed.',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  function handleSeekStep(step: GuideStep) {
    setActiveStepNumber(step.number);
    playerRef.current?.seekTo(step.start_time);
  }

  function handleVideoTimeUpdate(seconds: number) {
    setVideoTime(seconds);
    const matching = guide.steps.find(
      (s) => seconds >= s.start_time && seconds <= s.end_time
    );
    if (matching && matching.number !== activeStepNumber) {
      setActiveStepNumber(matching.number);
    }
  }

  const reviewSummary =
    needsReviewCount > 0
      ? `${guide.steps.length} steps · ${needsReviewCount} need review`
      : `${guide.steps.length} steps`;

  return (
    <main
      className="mx-auto px-6 py-8 space-y-6"
      style={{ maxWidth: 'var(--page-max-width)' }}
    >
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

      {/* Header Row */}
      <PageHeader
        title={
          editingTitle ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitTitle();
                if (e.key === 'Escape') {
                  setDraftTitle(guide.title);
                  setEditingTitle(false);
                }
              }}
              className="w-full max-w-xl px-3 py-1.5 text-[28px] font-bold rounded-[8px] border focus:outline-none"
              style={{
                borderColor: 'var(--accent)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftTitle(guide.title);
                setEditingTitle(true);
              }}
              title="Click to edit title"
              className="text-left text-[28px] font-bold tracking-tight leading-tight cursor-text hover:underline"
              style={{ color: 'var(--text-main)' }}
            >
              {guide.title}
            </button>
          )
        }
        subtitle={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <span>{reviewSummary}</span>
            {guide.is_demo && (
              <>
                <span aria-hidden="true">·</span>
                <span style={{ color: 'var(--accent)' }} className="font-semibold">
                  Pre-generated demo guide
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            {guide.reviewed_by_manager ? (
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: 'var(--status-done-fg)' }}
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Reviewed
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: 'var(--status-missed-fg)' }}
              >
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                Draft written by AI. Please review before using.
              </span>
            )}
          </div>
        }
        actions={
          <>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPdf()}
              className="ui-btn-secondary px-4 py-2.5 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {exportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileDown className="w-4 h-4" aria-hidden="true" />
              )}
              Export PDF
            </button>

            <button
              type="button"
              onClick={onGoLearn}
              className="ui-btn-secondary px-4 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              Start learning
            </button>

            <button
              type="button"
              onClick={onGoCheck}
              className="ui-btn-primary px-5 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
              Check a worker
            </button>
          </>
        }
      />

      {/* Manager approval + utility bar */}
      <div className="ui-card px-5 py-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
          Click any title, instruction, or photo frame to edit. Changes save right away.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyChecklist()}
            className="ui-btn-secondary px-3.5 py-2 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            Copy checklist
          </button>

          <button
            type="button"
            disabled={duplicating}
            onClick={() => void handleDuplicate()}
            className="ui-btn-secondary px-3.5 py-2 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
            {duplicating ? 'Copying...' : 'Duplicate'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleToggleApproved()}
            className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            style={
              guide.reviewed_by_manager
                ? {
                    backgroundColor: 'var(--status-done-bg)',
                    borderColor: 'var(--status-done-fg)',
                    color: 'var(--status-done-fg)',
                  }
                : undefined
            }
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {guide.reviewed_by_manager ? 'Guide approved' : 'Mark as reviewed'}
          </button>
        </div>
      </div>

      {/* AI Sanity issues notice */}
      {guide.sanity_issues.length > 0 && !guide.reviewed_by_manager && (
        <div
          className="p-4 rounded-[12px] border space-y-2 no-print"
          style={{
            backgroundColor: 'var(--status-missed-bg)',
            borderColor: 'var(--status-missed-fg)',
            color: 'var(--status-missed-fg)',
          }}
        >
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Steps flagged for closer review</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {guide.sanity_issues.map((issue, idx) => (
              <button
                key={`${issue.step_number ?? idx}-${idx}`}
                type="button"
                onClick={() => {
                  if (issue.step_number) {
                    const target = guide.steps.find(
                      (s) => s.number === issue.step_number
                    );
                    if (target) handleSeekStep(target);
                    document
                      .getElementById(`guide-step-${issue.step_number}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                }}
                className="px-2.5 py-1 rounded-[6px] text-[13px] font-semibold cursor-pointer underline"
                style={{ backgroundColor: 'rgba(255,255,255,0.65)' }}
              >
                {issue.message}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Desktop Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <div className="ui-card p-4 space-y-3">
            {currentStep && (
              <div className="space-y-0.5">
                <p
                  className="text-[14px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Showing step {currentStep.number}
                </p>
                <h2
                  className="text-[16px] font-semibold truncate"
                  style={{ color: 'var(--text-main)' }}
                >
                  {currentStep.title}
                </h2>
              </div>
            )}

            <VideoPlayer
              ref={playerRef}
              src={guide.video_url}
              title={guide.title}
              onTimeUpdate={handleVideoTimeUpdate}
            />

            {editingDesc ? (
              <textarea
                rows={3}
                autoFocus
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                onBlur={() => void commitDescription()}
                className="w-full px-3 py-2 text-[14px] rounded-[8px] border focus:outline-none"
                style={{
                  borderColor: 'var(--accent)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-main)',
                }}
              />
            ) : (
              <p
                onClick={() => {
                  setDraftDesc(guide.description);
                  setEditingDesc(true);
                }}
                title="Click to edit summary"
                className="text-[14px] leading-relaxed cursor-text hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
              >
                {guide.description || 'Click to add a short description for this guide.'}
              </p>
            )}

            <div
              className="pt-3 border-t space-y-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className="flex items-center gap-1.5 text-[14px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  <Wrench className="w-4 h-4" aria-hidden="true" />
                  Tools used
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDraftTools(guide.tools.join(', '));
                    setEditingTools((v) => !v);
                  }}
                  className="text-[13px] font-medium cursor-pointer hover:underline no-print"
                  style={{ color: 'var(--accent)' }}
                >
                  {editingTools ? 'Cancel' : 'Edit tools'}
                </button>
              </div>

              {editingTools ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={draftTools}
                    onChange={(e) => setDraftTools(e.target.value)}
                    placeholder="Kettle, Mug, Spoon"
                    className="w-full px-3 py-1.5 text-[14px] rounded-[6px] border"
                    style={{
                      borderColor: 'var(--accent)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-main)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void commitTools()}
                    className="ui-btn-primary px-3 py-1.5 text-[13px] font-semibold cursor-pointer"
                  >
                    Save tools
                  </button>
                </div>
              ) : guide.tools.length > 0 ? (
                <p
                  className="text-[14px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {guide.tools.join(' · ')}
                </p>
              ) : (
                <p className="text-[14px]" style={{ color: 'var(--text-hint)' }}>
                  No tools listed yet.
                </p>
              )}
            </div>
          </div>
        </aside>

        {/* Right Column: Step cards + Add step button */}
        <section className="lg:col-span-7 space-y-4">
          {guide.steps.map((step, idx) => (
            <StepCard
              key={`${step.number}-${idx}`}
              step={step}
              saving={saving}
              isPlaying={activeStepNumber === step.number}
              canMoveUp={idx > 0}
              canMoveDown={idx < guide.steps.length - 1}
              capturingFrame={capturingStep === step.number}
              onSeekTo={() => handleSeekStep(step)}
              onUpdateStep={handleUpdateStep}
              onToggleCritical={() => handleToggleCritical(step.number)}
              onMoveStep={(dir) => handleMoveStep(step.number, dir)}
              onCaptureFrame={() => handleCaptureFrame(step.number)}
              onDeleteStep={() => handleDeleteStep(step.number)}
            />
          ))}

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleAddStep()}
            className="w-full ui-btn-secondary py-3 px-4 text-[15px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer border-dashed no-print"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add step
          </button>
        </section>
      </div>
    </main>
  );
}
