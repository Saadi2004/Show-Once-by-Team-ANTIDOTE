import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { VideoOff } from 'lucide-react';

export interface VideoPlayerHandle {
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  getCurrentTime: () => number;
}

interface VideoPlayerProps {
  src?: string;
  className?: string;
  title?: string;
  stopAt?: number;
  onTimeUpdate?: (seconds: number) => void;
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  function VideoPlayer(
    {
      src,
      className = 'w-full aspect-video rounded-[8px] bg-black object-contain',
      title,
      stopAt,
      onTimeUpdate,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [failed, setFailed] = useState(false);

    useImperativeHandle(ref, () => ({
      seekTo(seconds: number, autoPlay = true) {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = Math.max(0, seconds);
        if (autoPlay) {
          void video.play().catch(() => {
            // Autoplay may require user interaction
          });
        }
      },
      getCurrentTime() {
        return videoRef.current?.currentTime ?? 0;
      },
    }));

    if (!src || failed) {
      return (
        <div
          className="w-full aspect-video rounded-[8px] flex flex-col items-center justify-center p-6 text-center border"
          style={{
            backgroundColor: 'var(--bg-page)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <VideoOff
            className="w-7 h-7 mb-2"
            style={{ color: 'var(--text-hint)' }}
            aria-hidden="true"
          />
          <p className="text-[14px] font-medium">Video could not be loaded.</p>
        </div>
      );
    }

    return (
      <video
        ref={videoRef}
        src={src}
        controls
        playsInline
        preload="metadata"
        aria-label={title}
        onTimeUpdate={(e) => {
          const current = e.currentTarget.currentTime;
          onTimeUpdate?.(current);
          if (
            typeof stopAt === 'number' &&
            stopAt > 0 &&
            current >= stopAt &&
            !e.currentTarget.paused
          ) {
            e.currentTarget.pause();
          }
        }}
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }
);
