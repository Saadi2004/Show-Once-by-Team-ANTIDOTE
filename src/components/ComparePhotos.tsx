import { useEffect, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { MediaImage } from './MediaImage.tsx';

interface ComparePhotosProps {
  expertSrc?: string;
  workerSrc?: string;
  expertCaption?: string;
  workerCaption?: string;
  stepNumber: number;
}

export function ComparePhotos({
  expertSrc,
  workerSrc,
  expertCaption,
  workerCaption,
  stepNumber,
}: ComparePhotosProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomed]);

  const canZoom = Boolean(expertSrc || workerSrc);

  return (
    <>
      <div className="space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[14px] font-semibold"
                style={{ color: 'var(--text-main)' }}
              >
                Expert
              </span>
              {canZoom && (
                <button
                  type="button"
                  onClick={() => setZoomed(true)}
                  className="text-[14px] font-medium inline-flex items-center gap-1 cursor-pointer hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Compare larger
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={!canZoom}
              onClick={() => canZoom && setZoomed(true)}
              className="w-full block aspect-[4/3] rounded-[8px] overflow-hidden border text-left cursor-pointer disabled:cursor-default"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-page)',
              }}
              aria-label={`Zoom expert and worker comparison for step ${stepNumber}`}
            >
              <MediaImage
                src={expertSrc}
                alt={`Expert photo for step ${stepNumber}`}
                className="w-full h-full object-cover"
                fallbackLabel="No expert photo"
              />
            </button>
            {expertCaption && (
              <p
                className="text-[14px] leading-snug"
                style={{ color: 'var(--text-secondary)' }}
              >
                {expertCaption}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div
              className="text-[14px] font-semibold"
              style={{ color: 'var(--text-main)' }}
            >
              Worker
            </div>
            <button
              type="button"
              disabled={!canZoom}
              onClick={() => canZoom && setZoomed(true)}
              className="w-full block aspect-[4/3] rounded-[8px] overflow-hidden border text-left cursor-pointer disabled:cursor-default"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-page)',
              }}
              aria-label={`Zoom worker photo for step ${stepNumber}`}
            >
              <MediaImage
                src={workerSrc}
                alt={`Worker photo for step ${stepNumber}`}
                className="w-full h-full object-cover"
                fallbackLabel="No worker photo"
              />
            </button>
            {workerCaption && (
              <p
                className="text-[14px] leading-snug"
                style={{ color: 'var(--text-secondary)' }}
              >
                {workerCaption}
              </p>
            )}
          </div>
        </div>
      </div>

      {zoomed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Step ${stepNumber} photo comparison`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
          style={{ backgroundColor: 'rgba(17, 24, 39, 0.72)' }}
          onClick={() => setZoomed(false)}
        >
          <div
            className="ui-card w-full max-w-5xl p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h3
                className="text-[20px] font-bold"
                style={{ color: 'var(--text-main)' }}
              >
                Step {stepNumber} — Side-by-side comparison
              </h3>
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="ui-btn-secondary px-3 py-1.5 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <p
                  className="text-[14px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Expert reference
                </p>
                <div
                  className="aspect-[4/3] rounded-[8px] overflow-hidden border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                  }}
                >
                  <MediaImage
                    src={expertSrc}
                    alt={`Enlarged expert photo for step ${stepNumber}`}
                    className="w-full h-full object-contain bg-black"
                    fallbackLabel="No expert photo"
                  />
                </div>
                {expertCaption && (
                  <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                    {expertCaption}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <p
                  className="text-[14px] font-semibold"
                  style={{ color: 'var(--text-main)' }}
                >
                  Worker capture
                </p>
                <div
                  className="aspect-[4/3] rounded-[8px] overflow-hidden border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                  }}
                >
                  <MediaImage
                    src={workerSrc}
                    alt={`Enlarged worker photo for step ${stepNumber}`}
                    className="w-full h-full object-contain bg-black"
                    fallbackLabel="No worker photo"
                  />
                </div>
                {workerCaption && (
                  <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                    {workerCaption}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
