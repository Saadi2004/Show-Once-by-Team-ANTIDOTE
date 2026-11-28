import { CheckCircle2, HelpCircle, MinusCircle, XCircle } from 'lucide-react';
import type { StepStatus } from '../types.ts';

interface StatusChipProps {
  status: StepStatus;
}

const STATUS_META: Record<
  StepStatus,
  {
    label: string;
    fgVar: string;
    bgVar: string;
    Icon: typeof CheckCircle2;
  }
> = {
  done: {
    label: 'Done',
    fgVar: 'var(--status-done-fg)',
    bgVar: 'var(--status-done-bg)',
    Icon: CheckCircle2,
  },
  wrong: {
    label: 'Wrong',
    fgVar: 'var(--status-wrong-fg)',
    bgVar: 'var(--status-wrong-bg)',
    Icon: XCircle,
  },
  missed: {
    label: 'Missed',
    fgVar: 'var(--status-missed-fg)',
    bgVar: 'var(--status-missed-bg)',
    Icon: MinusCircle,
  },
  not_sure: {
    label: 'Not sure',
    fgVar: 'var(--status-unsure-fg)',
    bgVar: 'var(--status-unsure-bg)',
    Icon: HelpCircle,
  },
};

export function StatusChip({ status }: StatusChipProps) {
  const { label, fgVar, bgVar, Icon } = STATUS_META[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] text-[14px] font-semibold whitespace-nowrap shrink-0"
      style={{ color: fgVar, backgroundColor: bgVar }}
    >
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
