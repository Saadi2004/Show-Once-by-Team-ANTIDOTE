import { useRef, useState } from 'react';
import { AlertCircle, FileVideo, Upload } from 'lucide-react';
import { formatTime } from '../utils/format.ts';

interface DropZoneProps {
  promptText: string;
  tipText: string;
  primaryButtonLabel: string;
  maxSeconds?: number;
  maxMb?: number;
  disabled?: boolean;
  onSubmitFile: (file: File) => void;
  externalError?: string | null;
  onClearExternalError?: () => void;
}

export function DropZone({
  promptText,
  tipText,
  primaryButtonLabel,
  maxSeconds = 30,
  maxMb = 100,
  disabled = false,
  onSubmitFile,
  externalError,
  onClearExternalError,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const errorMessage = localError || externalError || null;

  function clearSelection() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setDuration(null);
    setLocalError(null);
    onClearExternalError?.();
    if (inputRef.current) inputRef.current.value = '';
  }

  function handleFilePicked(file: File) {
    setLocalError(null);
    onClearExternalError?.();
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isAllowed = ext === 'mp4' || ext === 'mov' || file.type === 'video/mp4' || file.type === 'video/quicktime';
    if (!isAllowed) {
      setSelectedFile(null);
      setPreviewUrl(null);
      setDuration(null);
      setLocalError("We can't read this file type. Please use MP4 or MOV.");
      return;
    }

    if (file.size > maxMb * 1024 * 1024) {
      setSelectedFile(null);
      setPreviewUrl(null);
      setDuration(null);
      setLocalError(`This video is too large. Please use a video under ${maxMb} MB.`);
      return;
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setDuration(null);
  }

  function handleMetadata(dur: number) {
    setDuration(dur);
    if (dur > maxSeconds + 1) {
      setLocalError(
        `This video is ${formatTime(dur)} long. Please use a video under ${maxSeconds} seconds.`
      );
    }
  }

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFilePicked(f);
        }}
      />

      {!selectedFile ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFilePicked(f);
          }}
          className="rounded-[12px] border border-dashed p-8 text-center transition-colors space-y-4"
          style={{
            borderColor: dragOver ? 'var(--accent)' : 'var(--border-subtle)',
            backgroundColor: dragOver ? 'var(--accent-tint)' : 'var(--bg-page)',
          }}
        >
          <div
            className="mx-auto w-12 h-12 rounded-[8px] border flex items-center justify-center"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent)',
            }}
          >
            <Upload className="w-6 h-6" aria-hidden="true" />
          </div>

          <div className="space-y-1">
            <p className="text-[16px] font-semibold" style={{ color: 'var(--text-main)' }}>
              {promptText}
            </p>
            <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
              {tipText}
            </p>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="ui-btn-secondary inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileVideo className="w-4 h-4" aria-hidden="true" />
            Choose video
          </button>
        </div>
      ) : (
        <div
          className="rounded-[12px] border p-4 space-y-4"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-page)',
          }}
        >
          {previewUrl && (
            <video
              src={previewUrl}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => handleMetadata(e.currentTarget.duration)}
              className="w-full max-h-64 rounded-[8px] bg-black object-contain"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5 min-w-0">
              <p
                className="text-[16px] font-semibold truncate"
                style={{ color: 'var(--text-main)' }}
              >
                {selectedFile.name}
              </p>
              <p
                className="text-[14px] tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                {duration !== null ? ` · ${formatTime(duration)}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={disabled}
                onClick={() => clearSelection()}
                className="text-[14px] font-medium underline cursor-pointer px-2 py-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                Choose a different video
              </button>
              <button
                type="button"
                disabled={disabled || Boolean(localError)}
                onClick={() => onSubmitFile(selectedFile)}
                className="ui-btn-primary px-5 py-2.5 text-[16px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {primaryButtonLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-[8px] border text-[14px] font-medium"
          style={{
            backgroundColor: 'var(--status-wrong-bg)',
            borderColor: 'var(--status-wrong-fg)',
            color: 'var(--status-wrong-fg)',
          }}
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
