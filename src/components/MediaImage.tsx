import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';

interface MediaImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function MediaImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel = 'No photo for this step',
}: MediaImageProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    src ? 'loading' : 'error'
  );

  useEffect(() => {
    setStatus(src ? 'loading' : 'error');
  }, [src]);

  if (!src || status === 'error') {
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center p-4 text-center"
        style={{
          backgroundColor: 'var(--bg-page)',
          color: 'var(--text-secondary)',
        }}
        role="img"
        aria-label={alt}
      >
        <Camera
          className="w-6 h-6 mb-2"
          style={{ color: 'var(--text-hint)' }}
          aria-hidden="true"
        />
        <span className="text-[14px] font-medium">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      {status === 'loading' && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{ backgroundColor: 'var(--border-subtle)' }}
          aria-hidden="true"
        />
      )}
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('error')}
        className={`${className} transition-opacity duration-150 ${
          status === 'loaded' ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
