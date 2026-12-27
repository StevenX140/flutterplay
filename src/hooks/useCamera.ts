import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraStatus } from '../types';

const reason = (error: unknown): CameraStatus => {
  switch ((error as DOMException | undefined)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'failed';
  }
};

const RETRIES = 3;

/** Owns the webcam stream and the <video> it plays in. */
export function useCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);
  const retries = useRef(0);
  const fresh = useRef(true);
  const openRef = useRef<() => Promise<void>>(async () => {});
  const [status, setStatus] = useState<CameraStatus>('idle');

  const release = useCallback(() => {
    request.current++; // orphans any request still in flight
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setStatus('idle');
  }, [release]);

  const open = useCallback(async () => {
    release();
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus(window.isSecureContext ? 'failed' : 'insecure');
      return;
    }
    const id = request.current;
    // A stream that drops is asked for again a few times before we say so. Asking
    // also finds out whether the device or the permission has really gone.
    const recover = (status: CameraStatus) => {
      release();
      if (retries.current <= 0) return setStatus(status);
      retries.current--;
      setStatus('requesting');
      const waiting = request.current;
      setTimeout(() => {
        if (waiting === request.current) void openRef.current();
      }, 700);
    };
    setStatus('requesting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      if (id !== request.current || !video.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      if (fresh.current) retries.current = RETRIES;
      fresh.current = false;
      media.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (stream.current !== media) return;
        recover('missing'); // sleep, unplugging or a driver hiccup
      });
      video.current.srcObject = media;
      await video.current.play();
      if (id !== request.current) return;
      setStatus('live');
      setTimeout(() => {
        if (id === request.current) retries.current = RETRIES; // steady again
      }, 10_000);
    } catch (error) {
      if (id !== request.current) return;
      const status = reason(error);
      if (status === 'denied') retries.current = 0;
      recover(status);
    }
  }, [release]);
  openRef.current = open;

  const start = useCallback(() => {
    retries.current = 1; // drivers often fail the first call after sleep
    fresh.current = true;
    return open();
  }, [open]);

  // Returning visitors who already said yes go straight in.
  useEffect(() => {
    let cancelled = false;
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        if (!cancelled && p.state === 'granted') void start();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      release();
    };
  }, [start, release]);

  return { video, status, start, stop };
}
