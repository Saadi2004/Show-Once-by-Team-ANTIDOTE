import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon: Icon,
  message,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="ui-card p-8 text-center flex flex-col items-center gap-4">
      <div
        className="w-12 h-12 rounded-[12px] flex items-center justify-center border"
        style={{
          backgroundColor: 'var(--bg-page)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <Icon className="w-6 h-6" aria-hidden="true" />
      </div>
      <p
        className="text-[16px] max-w-md"
        style={{ color: 'var(--text-secondary)' }}
      >
        {message}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="ui-btn-primary px-5 py-2.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
