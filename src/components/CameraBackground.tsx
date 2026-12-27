import type { RefObject } from 'react';

export function CameraBackground({ video, live }: { video: RefObject<HTMLVideoElement | null>; live: boolean }) {
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden>
      <video ref={video} muted playsInline disablePictureInPicture className="camera" data-live={live} />
      <div className="vignette" data-live={live} />
    </div>
  );
}
