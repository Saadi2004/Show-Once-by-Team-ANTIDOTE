import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-1 min-w-0">
        {typeof title === 'string' ? (
          <h1
            className="text-[28px] font-bold tracking-tight leading-tight"
            style={{ color: 'var(--text-main)' }}
          >
            {title}
          </h1>
        ) : (
          title
        )}
        {subtitle && (
          <div
            className="text-[14px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {subtitle}
          </div>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-3 shrink-0 no-print">
          {actions}
        </div>
      )}
    </div>
  );
}
