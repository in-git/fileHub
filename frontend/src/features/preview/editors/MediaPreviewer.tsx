import * as React from 'react';
import { Music, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import type { FileNode } from '@/src/types/fileSystem';

interface MediaPreviewerProps {
  node: FileNode;
  src: string;
  kind: 'audio' | 'video';
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const MediaPreviewer: React.FC<MediaPreviewerProps> = ({ node, src, kind }) => {
  const mediaRef = React.useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const [playing, setPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [volume, setVolume] = React.useState(85);
  const [muted, setMuted] = React.useState(false);
  const [rate, setRate] = React.useState(1);

  const togglePlay = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleSeek = (val: number | readonly number[]) => {
    const num = Array.isArray(val) ? val[0] : Number(val);
    if (mediaRef.current) {
      mediaRef.current.currentTime = num;
      setCurrentTime(num);
    }
  };

  const handleVolume = (val: number | readonly number[]) => {
    const num = Array.isArray(val) ? val[0] : Number(val);
    setVolume(num);
    if (mediaRef.current) {
      mediaRef.current.volume = num / 100;
      mediaRef.current.muted = num === 0;
      setMuted(num === 0);
    }
  };

  const cycleRate = () => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(rate) + 1) % rates.length];
    setRate(next);
    if (mediaRef.current) mediaRef.current.playbackRate = next;
  };

  return (
    <div className="flex flex-col items-center justify-center h-full bg-[#F5F5F7] dark:bg-[#161618] p-6">
      {kind === 'video' ? (
        <video
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={src}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onEnded={() => setPlaying(false)}
          className="max-h-[54vh] w-full max-w-3xl rounded-2xl bg-black shadow-lg"
          onClick={togglePlay}
        />
      ) : (
        <div className="w-full max-w-md rounded-3xl bg-card border border-border p-8 shadow-sm text-center">
          <audio
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={src}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onEnded={() => setPlaying(false)}
          />
          <div className="mx-auto mb-5 flex size-24 items-center justify-center rounded-3xl bg-gradient-to-br from-[#007AFF]/15 to-[#AF52DE]/20 border border-border">
            <Music className="size-10 text-[#AF52DE]" />
          </div>
          <h3 className="font-heading text-base font-semibold text-foreground truncate">
            {node.name}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground font-mono tabular-nums">
            {node.mimeType} · {formatClock(duration)}
          </p>

          {/* Minimalist harmonic bar indicator */}
          <div className="mt-6 flex items-end justify-center gap-1.5 h-10">
            {[0.4, 0.75, 0.55, 0.95, 0.65, 0.85, 0.45, 0.8, 0.6].map((h, i) => (
              <span
                key={i}
                className="w-1.5 rounded-full bg-[#007AFF]/70 transition-all duration-200"
                style={{
                  height: playing ? `${Math.round((0.35 + ((Math.sin(currentTime * 6 + i) + 1) / 2) * 0.65) * 38)}px` : `${Math.round(h * 16)}px`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Unified macOS media transport bar */}
      <div className="mt-5 w-full max-w-md rounded-2xl bg-card border border-border px-4 py-3 shadow-xs space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono tabular-nums text-muted-foreground w-10">
            {formatClock(currentTime)}
          </span>
          <Slider
            min={0}
            max={Math.max(1, duration)}
            step={0.1}
            value={[currentTime]}
            onValueChange={handleSeek}
          />
          <span className="text-[11px] font-mono tabular-nums text-muted-foreground w-10 text-right">
            {formatClock(duration)}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 w-28">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                const nextMuted = !muted;
                setMuted(nextMuted);
                if (mediaRef.current) mediaRef.current.muted = nextMuted;
              }}
            >
              {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
            </Button>
            <Slider
              min={0}
              max={100}
              value={[muted ? 0 : volume]}
              onValueChange={handleVolume}
            />
          </div>

          <Button
            type="button"
            size="icon"
            onClick={togglePlay}
            className="rounded-full size-10 shadow-sm"
          >
            {playing ? <Pause className="size-4" /> : <Play className="size-4 ml-0.5" />}
          </Button>

          <div className="w-28 flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={cycleRate}
              className="font-mono tabular-nums"
            >
              {rate}x
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
