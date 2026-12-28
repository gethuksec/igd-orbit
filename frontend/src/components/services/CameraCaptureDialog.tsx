import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface CameraCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (files: File[]) => void;
  multiple?: boolean;
  title?: string;
}

function cameraSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    (typeof window === 'undefined' || window.isSecureContext !== false)
  );
}

/**
 * Direct operator camera dialog. Falls back to the native file camera input
 * when getUserMedia is unavailable, insecure, or denied.
 */
export function CameraCaptureDialog({
  open,
  onOpenChange,
  onCapture,
  multiple = true,
  title = 'Foto Langsung',
}: CameraCaptureDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pendingUrlRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const [captured, setCaptured] = useState<File[]>([]);

  const stopStream = useCallback(() => {
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore detach failures
      }
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore stop failures
      }
    });
  }, []);

  const clearPending = useCallback(() => {
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
      pendingUrlRef.current = null;
    }
    setPending(null);
  }, []);

  const startStream = useCallback(
    async (deviceId?: string) => {
      const requestId = ++requestIdRef.current;
      stopStream();
      setStarting(true);
      setError(null);
      if (!cameraSupported()) {
        setFallback(true);
        setStarting(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId } }
            : { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (requestId !== requestIdRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play?.().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings?.() as MediaTrackSettings | undefined;
        if (settings?.deviceId) setActiveDeviceId(settings.deviceId);
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices?.();
          if (requestId === requestIdRef.current) {
            setDevices(
              (allDevices || []).filter((device) => device.kind === 'videoinput'),
            );
          }
        } catch {
          if (requestId === requestIdRef.current) setDevices([]);
        }
        if (requestId === requestIdRef.current) setFallback(false);
      } catch (err: any) {
        if (requestId === requestIdRef.current) {
          stopStream();
          setFallback(true);
          setError(
            err?.name === 'NotAllowedError'
              ? 'Akses kamera ditolak.'
              : 'Kamera langsung tidak tersedia.',
          );
        }
      } finally {
        if (requestId === requestIdRef.current) setStarting(false);
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!open) {
      requestIdRef.current += 1;
      stopStream();
      clearPending();
      setCaptured([]);
      setDevices([]);
      setActiveDeviceId(null);
      setFallback(false);
      setError(null);
      setStarting(false);
      return;
    }
    setCaptured([]);
    clearPending();
    setDevices([]);
    setActiveDeviceId(null);
    setFallback(false);
    setError(null);
    void startStream();
    return () => {
      requestIdRef.current += 1;
      stopStream();
      if (pendingUrlRef.current) {
        URL.revokeObjectURL(pendingUrlRef.current);
        pendingUrlRef.current = null;
      }
    };
  }, [open, startStream, stopStream, clearPending]);

  const switchCamera = () => {
    if (devices.length < 2) return;
    const currentIdx = devices.findIndex((device) => device.deviceId === activeDeviceId);
    const nextIdx =
      currentIdx >= 0 ? (currentIdx + 1) % devices.length : devices.length > 1 ? 1 : 0;
    const next = devices[nextIdx];
    if (next?.deviceId) void startStream(next.deviceId);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Gagal mengambil foto.');
          return;
        }
        const file = new File(
          [blob],
          `foto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`,
          { type: 'image/jpeg' },
        );
        const url = URL.createObjectURL(blob);
        if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
        pendingUrlRef.current = url;
        setPending({ file, url });
      },
      'image/jpeg',
      0.9,
    );
  };

  const retake = () => {
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
      pendingUrlRef.current = null;
    }
    setPending(null);
  };

  const usePending = () => {
    if (!pending) return;
    const next = [...captured, pending.file];
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
      pendingUrlRef.current = null;
    }
    setPending(null);
    if (multiple) {
      setCaptured(next);
      return;
    }
    onCapture(next);
    onOpenChange(false);
  };

  const finish = () => {
    if (!captured.length) return;
    onCapture(captured);
    onOpenChange(false);
  };

  const handleFallbackFiles = (files: FileList | null) => {
    const picked = Array.from(files || []);
    if (!picked.length) return;
    onCapture(picked);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {fallback ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {error || 'Kamera langsung tidak tersedia.'} Gunakan kamera perangkat.
            </p>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              multiple={multiple}
              className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium"
              onChange={(e) => {
                handleFallbackFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        ) : pending ? (
          <div className="space-y-3">
            <img
              src={pending.url}
              alt="Pratinjau foto"
              className="max-h-[60vh] w-full rounded-md bg-black object-contain"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={retake}>
                <RefreshCw className="h-4 w-4" /> Ulangi
              </Button>
              <Button type="button" onClick={usePending}>
                <Check className="h-4 w-4" /> Gunakan
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-md bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="max-h-[60vh] w-full object-contain"
              />
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white">
                  Membuka kamera…
                </div>
              )}
            </div>
            <canvas ref={canvasRef} className="hidden" />
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {devices.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={switchCamera}
                  disabled={starting}
                >
                  <RefreshCw className="h-4 w-4" /> Ganti kamera
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={capturePhoto}
                disabled={starting}
              >
                <Camera className="h-4 w-4" /> Ambil Foto
              </Button>
              {multiple && captured.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={finish}
                  className="ml-auto"
                >
                  Selesai ({captured.length})
                </Button>
              )}
            </div>
            {multiple && captured.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {captured.length} foto siap digunakan.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default CameraCaptureDialog;
