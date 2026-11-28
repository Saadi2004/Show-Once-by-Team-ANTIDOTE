import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareQuote,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import type { Guide } from '../types.ts';
import { formatTimeRange } from '../utils/format.ts';
import { CriticalBadge } from './CriticalBadge.tsx';
import { MediaImage } from './MediaImage.tsx';
import { VideoPlayer, type VideoPlayerHandle } from './VideoPlayer.tsx';

interface LearningViewProps {
  guide: Guide;
  onSwitchTopic?: () => void;
  completedSteps: number[];
  onToggleStepComplete: (stepNumber: number) => void;
  onResetProgress: () => void;
  onGoCheck: () => void;
}

export function LearningView({
  guide,
  onSwitchTopic,
  completedSteps,
  onToggleStepComplete,
  onResetProgress,
  onGoCheck,
}: LearningViewProps) {
  const clipPlayerRef = useRef<VideoPlayerHandle | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showClip, setShowClip] = useState(false);
  const [showCompletionScreen, setShowCompletionScreen] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const steps = guide.steps;
  const totalSteps = steps.length;
  const currentStep = steps[currentIndex] ?? steps[0];

  function stopSpeaking() {
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }

  useEffect(() => {
    setCurrentIndex(0);
    setShowClip(false);
    setShowCompletionScreen(false);
    stopSpeaking();
    return () => {
      if (speechSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [guide.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!showCompletionScreen) {
          if (currentIndex + 1 < totalSteps) {
            goToStep(currentIndex + 1);
          } else {
            stopSpeaking();
            setShowCompletionScreen(true);
          }
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (showCompletionScreen) {
          setShowCompletionScreen(false);
        } else if (currentIndex > 0) {
          goToStep(currentIndex - 1);
        }
      } else if (
        (e.key === 'd' || e.key === 'D') &&
        !showCompletionScreen &&
        currentStep
      ) {
        e.preventDefault();
        onToggleStepComplete(currentStep.number);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentIndex, showCompletionScreen, totalSteps, currentStep]);

  if (!currentStep) {
    return null;
  }

  const completedCount = steps.filter((s) =>
    completedSteps.includes(s.number)
  ).length;
  const progressPercent =
    totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;
  const isCurrentDone = completedSteps.includes(currentStep.number);

  function goToStep(index: number) {
    stopSpeaking();
    setShowCompletionScreen(false);
    setCurrentIndex(index);
    setShowClip(false);
  }

  function handleNext() {
    if (currentIndex + 1 < totalSteps) {
      goToStep(currentIndex + 1);
    } else {
      stopSpeaking();
      setShowCompletionScreen(true);
    }
  }

  function handleBack() {
    if (showCompletionScreen) {
      setShowCompletionScreen(false);
      return;
    }
    if (currentIndex > 0) {
      goToStep(currentIndex - 1);
    }
  }

  function handleToggleSpeak() {
    if (!speechSupported || !currentStep) return;
    if (speaking) {
      stopSpeaking();
      return;
    }
    window.speechSynthesis.cancel();
    const parts = [
      `Step ${currentStep.number}. ${currentStep.title}.`,
      currentStep.description,
      currentStep.spoken_cue ? `Tip: ${currentStep.spoken_cue}.` : '',
      currentStep.done_looks_like
        ? `What done looks like: ${currentStep.done_looks_like}`
        : '',
    ].filter(Boolean);
    const utterance = new SpeechSynthesisUtterance(parts.join(' '));
    utterance.rate = 0.96;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  const clipEnd =
    currentStep.end_time > currentStep.start_time
      ? currentStep.end_time
      : undefined;

  return (
    <main
      className="mx-auto px-6 py-8 space-y-6"
      style={{ maxWidth: 'var(--page-max-width)' }}
    >
      {onSwitchTopic && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onSwitchTopic}
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Switch topic
          </button>
        </div>
      )}
      {/* Top: progress bar + Step X of Y */}
      <div className="ui-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p
              className="text-[14px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {guide.title}
            </p>
            <h1
              className="text-[20px] font-semibold tabular-nums"
              style={{ color: 'var(--text-main)' }}
            >
              {showCompletionScreen
                ? 'Guide complete'
                : `Step ${currentStep.number} of ${totalSteps}`}
            </h1>
          </div>

          <span
            className="text-[14px] font-semibold tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
          >
            {completedCount} of {totalSteps} done
          </span>
        </div>

        <div
          className="h-3 w-full rounded-[8px] overflow-hidden"
          style={{ backgroundColor: 'var(--accent-tint)' }}
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full transition-all duration-300"
            style={{
              width: `${progressPercent}%`,
              backgroundColor:
                completedCount === totalSteps
                  ? 'var(--status-done-fg)'
                  : 'var(--accent)',
            }}
          />
        </div>
      </div>

      {/* Desktop layout: left clickable step list + focused center step */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 ui-card p-3 space-y-1">
          {steps.map((step, idx) => {
            const done = completedSteps.includes(step.number);
            const active = !showCompletionScreen && idx === currentIndex;
            return (
              <button
                key={step.number}
                type="button"
                onClick={() => goToStep(idx)}
                className="w-full px-3 py-2.5 rounded-[8px] text-left flex items-center gap-3 cursor-pointer transition-colors"
                style={{
                  backgroundColor: active
                    ? 'var(--accent-tint)'
                    : 'transparent',
                }}
              >
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[14px] font-semibold shrink-0 tabular-nums"
                  style={{
                    backgroundColor: done
                      ? 'var(--status-done-bg)'
                      : active
                      ? 'var(--accent)'
                      : 'var(--bg-page)',
                    color: done
                      ? 'var(--status-done-fg)'
                      : active
                      ? '#FFFFFF'
                      : 'var(--text-secondary)',
                  }}
                >
                  {done ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    step.number
                  )}
                </span>

                <span
                  className={`text-[14px] truncate ${
                    active ? 'font-semibold' : 'font-medium'
                  }`}
                  style={{
                    color: active ? 'var(--accent)' : 'var(--text-main)',
                  }}
                >
                  {step.title}
                </span>
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-8 space-y-4">
          {showCompletionScreen ? (
            <div className="ui-card p-8 sm:p-10 text-center space-y-6">
              <div
                className="mx-auto w-14 h-14 rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--status-done-bg)',
                  color: 'var(--status-done-fg)',
                }}
              >
                <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h2
                  className="text-[28px] font-bold"
                  style={{ color: 'var(--text-main)' }}
                >
                  You finished the guide.
                </h2>
                <p
                  className="text-[16px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {completedCount} of {totalSteps} steps marked done. Ready to check your work?
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onGoCheck}
                  className="ui-btn-primary px-6 py-3 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
                  Check my work with a video
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onResetProgress();
                    goToStep(0);
                  }}
                  className="ui-btn-secondary px-5 py-3 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Start over
                </button>
              </div>
            </div>
          ) : (
            <div className="ui-card p-6 sm:p-8 space-y-6">
              {/* Large step photo */}
              <div
                className="aspect-[16/9] rounded-[8px] overflow-hidden border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-page)',
                }}
              >
                <MediaImage
                  src={currentStep.frame_url}
                  alt={currentStep.title}
                  className="w-full h-full object-cover"
                  fallbackLabel="No photo for this step"
                />
              </div>

              {/* Step title + Read aloud + Critical badge */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2
                      className="text-[28px] font-bold tracking-tight leading-tight"
                      style={{ color: 'var(--text-main)' }}
                    >
                      {currentStep.title}
                    </h2>
                    {currentStep.critical && <CriticalBadge />}
                  </div>

                  {speechSupported && (
                    <button
                      type="button"
                      onClick={handleToggleSpeak}
                      className="ui-btn-secondary px-3.5 py-2 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      {speaking ? (
                        <>
                          <VolumeX className="w-4 h-4" aria-hidden="true" />
                          Stop audio
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4" aria-hidden="true" />
                          Read aloud
                        </>
                      )}
                    </button>
                  )}
                </div>

                <p
                  className="text-[18px] leading-relaxed"
                  style={{ color: 'var(--text-main)' }}
                >
                  {currentStep.description}
                </p>

                {currentStep.spoken_cue && (
                  <div
                    className="p-3.5 rounded-[8px] border flex items-start gap-2.5 text-[14px]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-page)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <MessageSquareQuote
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--accent)' }}
                      aria-hidden="true"
                    />
                    <div>
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--text-main)' }}
                      >
                        Tip said aloud:{' '}
                      </span>
                      “{currentStep.spoken_cue}”
                    </div>
                  </div>
                )}

                <p
                  className="text-[14px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="font-semibold" style={{ color: 'var(--text-main)' }}>
                    What done looks like:{' '}
                  </span>
                  {currentStep.done_looks_like}
                </p>

                {currentStep.yes_no_check && (
                  <p
                    className="text-[14px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span className="font-semibold" style={{ color: 'var(--text-main)' }}>
                      Quick check:{' '}
                    </span>
                    {currentStep.yes_no_check}
                  </p>
                )}
              </div>

              {/* Watch this step + tools */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClip((prev) => !prev)}
                  className="ui-btn-secondary px-4 py-2 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  {showClip ? 'Hide video clip' : 'Watch this step'} (
                  {formatTimeRange(currentStep.start_time, currentStep.end_time)})
                </button>

                {showClip && (
                  <button
                    type="button"
                    onClick={() =>
                      clipPlayerRef.current?.seekTo(currentStep.start_time, true)
                    }
                    className="text-[14px] font-semibold cursor-pointer hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Replay clip
                  </button>
                )}

                {currentStep.tools.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Wrench
                      className="w-4 h-4"
                      style={{ color: 'var(--text-secondary)' }}
                      aria-hidden="true"
                    />
                    <span
                      className="text-[14px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {currentStep.tools.join(' · ')}
                    </span>
                  </div>
                )}
              </div>

              {showClip && (
                <div className="pt-2">
                  <VideoPlayer
                    ref={clipPlayerRef}
                    src={`${guide.video_url}#t=${Math.max(0, Math.floor(currentStep.start_time))}`}
                    stopAt={clipEnd}
                    title={`Clip for ${currentStep.title}`}
                  />
                </div>
              )}

              {/* Bottom bar */}
              <div
                className="pt-5 border-t flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={handleBack}
                  className="ui-btn-secondary px-5 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  Back
                </button>

                <button
                  type="button"
                  onClick={() => onToggleStepComplete(currentStep.number)}
                  className="px-6 py-3 rounded-[8px] border text-[16px] font-semibold inline-flex items-center gap-2.5 cursor-pointer transition-colors min-h-[44px]"
                  style={{
                    backgroundColor: isCurrentDone
                      ? 'var(--status-done-bg)'
                      : 'var(--bg-card)',
                    borderColor: isCurrentDone
                      ? 'var(--status-done-fg)'
                      : 'var(--border-subtle)',
                    color: isCurrentDone
                      ? 'var(--status-done-fg)'
                      : 'var(--text-main)',
                  }}
                >
                  <span
                    className="w-5 h-5 rounded-[4px] border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isCurrentDone
                        ? 'var(--status-done-fg)'
                        : 'var(--bg-card)',
                      borderColor: isCurrentDone
                        ? 'var(--status-done-fg)'
                        : 'var(--text-hint)',
                      color: '#FFFFFF',
                    }}
                  >
                    {isCurrentDone && (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </span>
                  I did this
                </button>

                <button
                  type="button"
                  onClick={handleNext}
                  className="ui-btn-primary px-6 py-2.5 text-[16px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {currentIndex + 1 === totalSteps ? 'Finish' : 'Next'}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p
                className="text-[13px] text-center"
                style={{ color: 'var(--text-hint)' }}
              >
                Shortcuts: Left/Right arrows to move between steps · D to mark done
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
