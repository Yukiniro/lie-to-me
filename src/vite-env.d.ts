/// <reference types="vite/client" />

interface MediaStreamTrackProcessorInit {
  track: MediaStreamTrack;
  maxBufferSize?: number;
}

interface MediaStreamTrackProcessor {
  readonly readable: ReadableStream<VideoFrame>;
}

declare const MediaStreamTrackProcessor: {
  prototype: MediaStreamTrackProcessor;
  new (init: MediaStreamTrackProcessorInit): MediaStreamTrackProcessor;
};

interface HTMLVideoElement {
  requestVideoFrameCallback?(callback: (now: number, metadata: unknown) => void): number;
  cancelVideoFrameCallback?(handle: number): void;
}
