import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  Edit3,
  Play,
  Trash2,
} from 'lucide-react';
import type { GuideStep } from '../types.ts';
import { formatTimeRange } from '../utils/format.ts';
import { CriticalBadge } from './CriticalBadge.tsx';
import { MediaImage } from './MediaImage.tsx';

interface StepCardProps {
  step: GuideStep;
  saving?: boolean;
  isPlaying?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  capturingFrame?: boolean;
  onSeekTo: (seconds: number) => void;
  onUpdateStep: (updated: GuideStep) => Promise<void>;
  onToggleCritical: () => Promise<void>;
  onMoveStep: (direction: 'up' | 'down') => Promise<void>;
  onCaptureFrame: () => Promise<void>;
  onDeleteStep: () => Promise<void>;
}

export function StepCard({
  step,
  saving = false,
  isPlaying = false,
  canMoveUp = false,
  canMoveDown = false,
  capturingFrame = false,
  onSeekTo,
  onUpdateStep,
  onToggleCritical,
  onMoveStep,
  onCaptureFrame,
  onDeleteStep,
}: StepCardProps) {
  const [editingField, setEditingField] = useState<
    'title' | 'description' | 'done' | null
  >(null);
  const [showAdvancedEdit, setShowAdvancedEdit] = useState(false);

  const [draftTitle, setDraftTitle] = useState(step.title);
  const [draftDescription, setDraftDescription] = useState(step.description);
  const [draftDone, setDraftDone] = useState(step.done_looks_like);
  const [draftCheckQ, setDraftCheckQ] = useState(step.yes_no_check);
  const [draftCue, setDraftCue] = useState(step.spoken_cue);
  const [draftTools, setDraftTools] = useState(step.tools.join(', '));
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraftTitle(step.title);
    setDraftDescription(step.description);
    setDraftDone(step.done_looks_like);
    setDraftCheckQ(step.yes_no_check);
    setDraftCue(step.spoken_cue);
    setDraftTools(step.tools.join(', '));
  }, [step]);

  async function commitField(field: 'title' | 'description' | 'done') {
    setEditingField(null);
    const nextTitle = draftTitle.trim() || step.title;
    const nextDesc = draftDescription.trim() || step.description;
    const nextDone = draftDone.trim() || step.done_looks_like;

    if (
      (field === 'title' && nextTitle === step.title) ||
      (field === 'description' && nextDesc === step.description) ||
      (field === 'done' && nextDone === step.done_looks_like)
    ) {
      return;
    }

    await onUpdateStep({
      ...step,
      title: nextTitle,
      description: nextDesc,
      done_looks_like: nextDone,
    });
  }

  async function saveAdvancedDetails() {
    const parsedTools = Array.from(
      new Set(
        draftTools
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    await onUpdateStep({
      ...step,
      yes_no_check: draftCheckQ.trim() || step.yes_no_check,
      spoken_cue: draftCue.trim(),
      tools: parsedTools,
    });
    setShowAdvancedEdit(false);
  }

  return (
    <article
      id={`guide-step-${step.number}`}
      className="ui-card p-6 space-y-4 transition-colors"
      style={{
        borderColor: isPlaying ? 'var(--accent)' : 'var(--border-subtle)',
      }}
    >
      <div className="flex flex-col sm:flex-row gap-4 items-start">
        {/* Left photo with timestamp jump button + frame recapture */}
        <div className="w-full sm:w-48 shrink-0 space-y-2">
          <div
            className="relative aspect-[4/3] rounded-[8px] overflow-hidden border"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-page)',
            }}
          >
            <MediaImage
              src={step.frame_url}
              alt={step.title}
              className="w-full h-full object-cover"
              fallbackLabel="No photo for this step"
            />
            <button
              type="button"
              onClick={() => onSeekTo(step.start_time)}
              className="absolute top-2 left-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[14px] font-semibold tabular-nums cursor-pointer shadow-sm no-print"
              style={{
                backgroundColor: 'rgba(17, 24, 39, 0.85)',
                color: '#FFFFFF',
              }}
            >
              <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {formatTimeRange(step.start_time, step.end_time)}
            </button>
          </div>

          <button
            type="button"
            disabled={saving || capturingFrame}
            onClick={() => void onCaptureFrame()}
            title="Capture step photo from the current video position"
            className="w-full px-2.5 py-1.5 rounded-[8px] border text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 no-print"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-page)',
              color: 'var(--text-secondary)',
            }}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {capturingFrame ? 'Capturing...' : 'Use video frame'}
          </button>
        </div>

        {/* Right content */}
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span
                className="w-9 h-9 rounded-[8px] flex items-center justify-center text-[16px] font-bold tabular-nums shrink-0"
                style={{
                  backgroundColor: isPlaying
                    ? 'var(--accent)'
                    : 'var(--accent-tint)',
                  color: isPlaying ? '#FFFFFF' : 'var(--accent)',
                }}
              >
                {step.number}
              </span>

              {editingField === 'title' ? (
                <input
                  type="text"
                  autoFocus
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={() => void commitField('title')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitField('title');
                    if (e.key === 'Escape') {
                      setDraftTitle(step.title);
                      setEditingField(null);
                    }
                  }}
                  className="w-full px-3 py-1.5 text-[20px] font-semibold rounded-[8px] border focus:outline-none"
                  style={{
                    borderColor: 'var(--accent)',
                    color: 'var(--text-main)',
                    backgroundColor: 'var(--bg-card)',
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(step.title);
                    setEditingField('title');
                  }}
                  title="Click to edit title"
                  className="text-left text-[20px] font-semibold leading-snug cursor-text hover:underline"
                  style={{ color: 'var(--text-main)' }}
                >
                  {step.title}
                </button>
              )}
            </div>

            {/* Reorder controls */}
            <div className="flex items-center gap-1 shrink-0 no-print">
              <button
                type="button"
                disabled={saving || !canMoveUp}
                onClick={() => void onMoveStep('up')}
                title="Move step up"
                aria-label={`Move step ${step.number} up`}
                className="p-1.5 rounded-[6px] border cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={saving || !canMoveDown}
                onClick={() => void onMoveStep('down')}
                title="Move step down"
                aria-label={`Move step ${step.number} down`}
                className="p-1.5 rounded-[6px] border cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ArrowDown className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Description (click to edit in place, save on blur) */}
          {editingField === 'description' ? (
            <textarea
              rows={2}
              autoFocus
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              onBlur={() => void commitField('description')}
              className="w-full px-3 py-2 text-[16px] rounded-[8px] border focus:outline-none"
              style={{
                borderColor: 'var(--accent)',
                color: 'var(--text-main)',
                backgroundColor: 'var(--bg-card)',
              }}
            />
          ) : (
            <p
              onClick={() => {
                setDraftDescription(step.description);
                setEditingField('description');
              }}
              title="Click to edit step instructions"
              className="text-[16px] leading-relaxed cursor-text hover:opacity-80"
              style={{ color: 'var(--text-main)' }}
            >
              {step.description}
            </p>
          )}

          {/* What done looks like */}
          {editingField === 'done' ? (
            <input
              type="text"
              autoFocus
              value={draftDone}
              onChange={(e) => setDraftDone(e.target.value)}
              onBlur={() => void commitField('done')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitField('done');
              }}
              className="w-full px-3 py-1.5 text-[14px] rounded-[8px] border focus:outline-none"
              style={{
                borderColor: 'var(--accent)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-card)',
              }}
            />
          ) : (
            <p
              onClick={() => {
                setDraftDone(step.done_looks_like);
                setEditingField('done');
              }}
              title="Click to edit visual check description"
              className="text-[14px] cursor-text"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span className="font-semibold" style={{ color: 'var(--text-main)' }}>
                What done looks like:{' '}
              </span>
              {step.done_looks_like}
            </p>
          )}

          {step.spoken_cue && (
            <p
              className="text-[14px] italic"
              style={{ color: 'var(--text-secondary)' }}
            >
              Spoken tip: “{step.spoken_cue}”
            </p>
          )}

          {/* Tools + Critical badge */}
          {(step.tools.length > 0 || step.critical) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {step.critical && <CriticalBadge />}
              {step.tools.map((tool) => (
                <span
                  key={tool}
                  className="text-[14px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {tool}
                </span>
              ))}
            </div>
          )}

          {/* Extended step details editor */}
          {showAdvancedEdit && (
            <div
              className="p-4 rounded-[8px] border space-y-3 no-print"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-page)',
              }}
            >
              <div className="space-y-1">
                <label
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Visual check question
                </label>
                <input
                  type="text"
                  value={draftCheckQ}
                  onChange={(e) => setDraftCheckQ(e.target.value)}
                  className="w-full px-3 py-1.5 text-[14px] rounded-[6px] border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-main)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Spoken tip (optional)
                </label>
                <input
                  type="text"
                  value={draftCue}
                  onChange={(e) => setDraftCue(e.target.value)}
                  placeholder="Optional spoken reminder for learners"
                  className="w-full px-3 py-1.5 text-[14px] rounded-[6px] border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-main)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label
                  className="block text-[13px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Tools for this step (comma-separated)
                </label>
                <input
                  type="text"
                  value={draftTools}
                  onChange={(e) => setDraftTools(e.target.value)}
                  placeholder="Mug, Spoon, Kettle"
                  className="w-full px-3 py-1.5 text-[14px] rounded-[6px] border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-main)',
                  }}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveAdvancedDetails()}
                  className="ui-btn-primary px-4 py-1.5 text-[14px] font-semibold cursor-pointer"
                >
                  Save details
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdvancedEdit(false)}
                  className="px-3 py-1.5 text-[14px] font-medium cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Low confidence amber note */}
          {(step.confidence === 'low' || step.uncertainty_note) && (
            <div
              className="flex items-start gap-2 p-3 rounded-[8px] text-[14px]"
              style={{
                backgroundColor: 'var(--status-missed-bg)',
                color: 'var(--status-missed-fg)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-semibold">Needs review: </span>
                <span>
                  {step.uncertainty_note ||
                    'This moment was unclear in the video. Please check and edit if needed.'}
                </span>
              </div>
            </div>
          )}

          {/* Step Actions */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t no-print"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowAdvancedEdit((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[14px] font-medium border cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-card)',
                }}
              >
                <Edit3 className="w-4 h-4" aria-hidden="true" />
                {showAdvancedEdit ? 'Close details' : 'Edit details'}
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => void onToggleCritical()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[14px] font-medium border cursor-pointer"
                style={{
                  borderColor: step.critical
                    ? 'var(--critical-fg)'
                    : 'var(--border-subtle)',
                  color: step.critical
                    ? 'var(--critical-fg)'
                    : 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-card)',
                }}
              >
                {step.critical ? 'Critical step' : 'Mark critical'}
              </button>
            </div>

            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setConfirmDelete(false);
                    void onDeleteStep();
                  }}
                  className="ui-btn-danger px-3 py-1.5 text-[14px] font-semibold cursor-pointer"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1.5 text-[14px] font-medium cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[14px] font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Delete step
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
