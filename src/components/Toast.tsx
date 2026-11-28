import { useEffect } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'success' | 'error';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onDismiss, 2600);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const isError = toast.tone === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-[8px] border shadow-sm text-[14px] font-medium transition-opacity duration-200 no-print"
      style={{
        backgroundColor: isError ? 'var(--status-wrong-bg)' : 'var(--bg-card)',
        borderColor: isError ? 'var(--status-wrong-fg)' : 'var(--border-subtle)',
        color: isError ? 'var(--status-wrong-fg)' : 'var(--text-main)',
      }}
    >
      {isError ? (
        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2
          className="w-4 h-4 shrink-0"
          style={{ color: 'var(--status-done-fg)' }}
          aria-hidden="true"
        />
      )}
      <span>{toast.text}</span>
    </div>
  );
}
