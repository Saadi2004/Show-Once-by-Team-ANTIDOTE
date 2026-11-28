import { AlertTriangle } from 'lucide-react';

export function CriticalBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[8px] border text-[14px] font-semibold whitespace-nowrap shrink-0"
      style={{
        color: 'var(--critical-fg)',
        borderColor: 'var(--critical-fg)',
        backgroundColor: 'var(--bg-card)',
      }}
    >
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Critical
    </span>
  );
}
