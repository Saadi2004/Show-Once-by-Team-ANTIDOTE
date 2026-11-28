import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import type { CheckStepResult, OverallResult } from '../types.ts';
import { StatusChip } from './StatusChip.tsx';

interface ResultSummaryProps {
  overallResult: OverallResult;
  steps: CheckStepResult[];
  inRightOrder: boolean;
  orderNote?: string;
}

export function ResultSummary({
  overallResult,
  steps,
  inRightOrder,
  orderNote,
}: ResultSummaryProps) {
  const doneCount = steps.filter((s) => s.status === 'done').length;
  const wrongCount = steps.filter((s) => s.status === 'wrong').length;
  const missedCount = steps.filter((s) => s.status === 'missed').length;
  const unsureCount = steps.filter((s) => s.status === 'not_sure').length;

  const criticalMissed = steps.filter(
    (s) => s.critical && (s.status === 'missed' || s.status === 'wrong')
  ).length;

  const isPass = overallResult === 'pass';
  const isReview = overallResult === 'needs_review';

  const bannerColors = isPass
    ? {
        bg: 'var(--status-done-bg)',
        fg: 'var(--status-done-fg)',
        Icon: CheckCircle2,
        title: 'Passed. All critical steps done.',
      }
    : isReview
    ? {
        bg: 'var(--status-unsure-bg)',
        fg: 'var(--status-unsure-fg)',
        Icon: HelpCircle,
        title: `Needs review. ${unsureCount} step${unsureCount === 1 ? '' : 's'} unclear.`,
      }
    : {
        bg: 'var(--status-wrong-bg)',
        fg: 'var(--status-wrong-fg)',
        Icon: AlertTriangle,
        title:
          criticalMissed > 0
            ? `Needs work. ${criticalMissed} critical step${criticalMissed === 1 ? '' : 's'} missed or wrong.`
            : 'Needs work. Review the flagged steps below.',
      };

  const BannerIcon = bannerColors.Icon;

  return (
    <div className="space-y-4">
      <div className="ui-card p-6 space-y-4">
        <div
          className="flex items-center gap-3 p-4 rounded-[8px]"
          style={{ backgroundColor: bannerColors.bg, color: bannerColors.fg }}
        >
          <BannerIcon className="w-7 h-7 shrink-0" aria-hidden="true" />
          <h2 className="text-[20px] font-bold">{bannerColors.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2">
            <StatusChip status="done" />
            <span
              className="text-[16px] font-bold tabular-nums"
              style={{ color: 'var(--text-main)' }}
            >
              {doneCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2">
            <StatusChip status="wrong" />
            <span
              className="text-[16px] font-bold tabular-nums"
              style={{ color: 'var(--text-main)' }}
            >
              {wrongCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2">
            <StatusChip status="missed" />
            <span
              className="text-[16px] font-bold tabular-nums"
              style={{ color: 'var(--text-main)' }}
            >
              {missedCount}
            </span>
          </div>

          <div className="inline-flex items-center gap-2">
            <StatusChip status="not_sure" />
            <span
              className="text-[16px] font-bold tabular-nums"
              style={{ color: 'var(--text-main)' }}
            >
              {unsureCount}
            </span>
          </div>
        </div>
      </div>

      {!inRightOrder && (
        <div
          className="flex items-center gap-2.5 p-4 rounded-[12px] border text-[14px] font-medium"
          style={{
            backgroundColor: 'var(--status-missed-bg)',
            borderColor: 'var(--status-missed-fg)',
            color: 'var(--status-missed-fg)',
          }}
        >
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            Steps were done in a different order.
            {orderNote ? ` ${orderNote}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
