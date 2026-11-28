import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';

export type StepperStageState = 'waiting' | 'active' | 'done' | 'failed';

export interface ProgressStage {
  label: string;
  state: StepperStageState;
}

interface ProgressStepperProps {
  stages: ProgressStage[];
  estimateText?: string;
}

export function ProgressStepper({
  stages,
  estimateText = 'This usually takes about a minute.',
}: ProgressStepperProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const isRunning = stages.some((s) => s.state === 'active');

  useEffect(() => {
    if (!isRunning) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  return (
    <div
      className="ui-card p-6 space-y-4"
      role="status"
      aria-live="polite"
    >
      <ol className="space-y-3">
        {stages.map((stage, idx) => (
          <li key={stage.label} className="flex items-center gap-3">
            {stage.state === 'done' ? (
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--status-done-bg)',
                  color: 'var(--status-done-fg)',
                }}
              >
                <Check className="w-4 h-4" aria-hidden="true" />
              </span>
            ) : stage.state === 'active' ? (
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-tint)' }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full animate-pulse"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              </span>
            ) : stage.state === 'failed' ? (
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--status-wrong-bg)',
                  color: 'var(--status-wrong-fg)',
                }}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </span>
            ) : (
              <span
                className="w-7 h-7 rounded-full flex items-center justify-center text-[14px] font-semibold border shrink-0 tabular-nums"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-hint)',
                  backgroundColor: 'var(--bg-card)',
                }}
              >
                {idx + 1}
              </span>
            )}
            <span
              className={`text-[16px] ${
                stage.state === 'active' ? 'font-semibold' : 'font-medium'
              }`}
              style={{
                color:
                  stage.state === 'waiting'
                    ? 'var(--text-hint)'
                    : stage.state === 'failed'
                    ? 'var(--status-wrong-fg)'
                    : 'var(--text-main)',
              }}
            >
              {stage.label}
            </span>
          </li>
        ))}
      </ol>

      <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
        <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
          {estimateText}
        </p>
        {elapsedSeconds >= 30 && (
          <p className="text-[14px] font-medium" style={{ color: 'var(--accent)' }}>
            Still working. Longer videos take more time.
          </p>
        )}
      </div>
    </div>
  );
}
