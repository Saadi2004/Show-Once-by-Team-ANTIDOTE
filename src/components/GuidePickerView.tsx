import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { GuideSummary } from '../types.ts';
import { formatTime } from '../utils/format.ts';
import { MediaImage } from './MediaImage.tsx';

export type PickerMode = 'guide' | 'learn' | 'check';

interface GuidePickerViewProps {
  mode: PickerMode;
  guides: GuideSummary[];
  learningProgress?: Record<string, number[]>;
  onSelectGuide: (guideId: string) => void;
  onGoHome: () => void;
}

const MODE_COPY: Record<
  PickerMode,
  { heading: string; subtitle: string; actionLabel: string }
> = {
  guide: {
    heading: 'Guides',
    subtitle: 'Select a guide to review steps, edit details, or export a PDF.',
    actionLabel: 'Open guide',
  },
  learn: {
    heading: 'Learn a procedure',
    subtitle: 'Pick a topic below to follow step-by-step training.',
    actionLabel: 'Start learning',
  },
  check: {
    heading: 'Check worker performance',
    subtitle: 'Choose a guide to compare a worker recording against the standard steps.',
    actionLabel: 'Check workers',
  },
};

export function GuidePickerView({
  mode,
  guides,
  learningProgress = {},
  onSelectGuide,
  onGoHome,
}: GuidePickerViewProps) {
  const [query, setQuery] = useState('');
  const copy = MODE_COPY[mode];

  const filteredGuides = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return guides;
    return guides.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q)
    );
  }, [guides, query]);

  return (
    <main
      className="mx-auto px-6 py-8 space-y-6 w-full"
      style={{ maxWidth: 'var(--page-max-width)' }}
    >
      {/* Compact editorial header */}
      <div
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <h1
            className="text-[24px] sm:text-[26px] font-bold tracking-tight"
            style={{ color: 'var(--text-main)' }}
          >
            {copy.heading}
          </h1>
          <p
            className="text-[15px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {copy.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {guides.length > 2 && (
            <div className="relative w-full sm:w-64">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-hint)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search guides..."
                aria-label="Search guides"
                className="w-full pl-9 pr-3 py-2 text-[14px] rounded-[6px] border outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-main)',
                }}
              />
            </div>
          )}
          <span
            className="text-[14px] font-medium tabular-nums whitespace-nowrap"
            style={{ color: 'var(--text-secondary)' }}
          >
            {filteredGuides.length}{' '}
            {filteredGuides.length === 1 ? 'guide' : 'guides'}
          </span>
        </div>
      </div>

      {guides.length === 0 ? (
        <div className="ui-card p-8 text-center space-y-4">
          <p
            className="text-[16px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            No guides available yet. Upload a demonstration video from Home to create your first guide.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="ui-btn-primary px-5 py-2.5 text-[14px] cursor-pointer"
          >
            Go to Home
          </button>
        </div>
      ) : filteredGuides.length === 0 ? (
        <div className="ui-card p-8 text-center space-y-3">
          <p
            className="text-[16px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            No guides match &ldquo;{query}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="ui-btn-secondary px-4 py-2 text-[14px] cursor-pointer"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredGuides.map((g) => {
            const doneSteps = learningProgress[g.id]?.length ?? 0;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => onSelectGuide(g.id)}
                className="ui-card overflow-hidden flex flex-col justify-between text-left cursor-pointer group hover:border-[var(--accent)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <div className="w-full">
                  <div
                    className="aspect-[16/9] border-b overflow-hidden"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--video-bg)',
                    }}
                  >
                    <MediaImage
                      src={g.cover_frame_url}
                      alt={g.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      fallbackLabel="Training guide"
                    />
                  </div>

                  <div className="p-5 pb-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h2
                        className="text-[17px] font-semibold leading-snug line-clamp-1 group-hover:underline"
                        style={{ color: 'var(--text-main)' }}
                      >
                        {g.title}
                      </h2>
                      {g.is_demo && (
                        <span
                          className="text-[12px] font-semibold shrink-0 pt-0.5"
                          style={{ color: 'var(--accent)' }}
                        >
                          Demo
                        </span>
                      )}
                    </div>

                    <p
                      className="text-[14px] line-clamp-2 leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {g.description || 'Step-by-step procedure guide.'}
                    </p>
                  </div>
                </div>

                <div
                  className="w-full px-5 py-3.5 border-t flex items-center justify-between gap-2 text-[13px]"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-soft)',
                  }}
                >
                  <span
                    className="tabular-nums truncate"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {g.step_count} steps · {formatTime(g.duration_seconds)}
                    {mode === 'learn' && doneSteps > 0
                      ? ` · ${doneSteps}/${g.step_count} done`
                      : ''}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    {copy.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
