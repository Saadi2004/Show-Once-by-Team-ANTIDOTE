import type { JobProgress } from '../types.ts';

export async function apiFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, init);
  const rawText = await res.text();

  let parsed: unknown = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const trimmed = rawText.trim().toLowerCase();
      if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
        throw new Error(
          res.ok
            ? 'Received an unexpected page response instead of data. Please refresh and try again.'
            : `The server could not complete this request (${res.status}). Please try again.`
        );
      }
      throw new Error(
        res.ok
          ? 'Could not read the server response. Please try again.'
          : `Request failed (${res.status}). Please try again.`
      );
    }
  }

  const data = (parsed ?? {}) as T & { error?: string };
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (${res.status}). Please try again.`
    );
  }

  return data;
}

export function createClientJobId(prefix = 'job'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function startJobPolling(
  jobId: string,
  onProgress: (progress: JobProgress) => void
): () => void {
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
      if (!res.ok || stopped) return;
      const text = await res.text();
      if (!text.trim() || stopped) return;
      const data = JSON.parse(text) as { progress?: JobProgress };
      if (data.progress && !stopped) {
        onProgress(data.progress);
      }
    } catch {
      // Ignore transient polling failures
    }
  };

  void tick();
  const interval = window.setInterval(() => {
    void tick();
  }, 500);

  return () => {
    stopped = true;
    window.clearInterval(interval);
  };
}
