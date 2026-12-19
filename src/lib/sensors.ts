export type Facing = "user" | "environment";

type Caps = MediaTrackCapabilities & {
  exposureMode?: string[];
  iso?: { min: number; max: number };
  exposureTime?: { min: number; max: number };
};

async function lockExposure(track: MediaStreamTrack): Promise<boolean> {
  const caps = (track.getCapabilities?.() ?? {}) as Caps;
  if (!caps.exposureMode?.includes("manual")) return false;

  const full: Record<string, unknown> = { exposureMode: "manual" };
  if (caps.exposureTime) {
    const span = caps.exposureTime.max - caps.exposureTime.min;
    full.exposureTime = Math.round(caps.exposureTime.min + span * 0.2);
  }
  if (caps.iso) {
    const span = caps.iso.max - caps.iso.min;
    full.iso = Math.round(caps.iso.min + span * 0.25);
  }

  const attempts = [
    { advanced: [full] },
    { advanced: [{ exposureMode: "manual" }] },
  ];

  for (const constraints of attempts) {
    try {
      await track.applyConstraints(constraints as MediaTrackConstraints);
      return true;
    } catch {
      // try a looser lock
    }
  }
  return false;
}

export class CameraMeter {
  stream: MediaStream | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = 40;
    this.canvas.height = 30;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not read camera frames.");
    this.ctx = ctx;
  }

  async start(video: HTMLVideoElement, facing: Facing): Promise<boolean> {
    this.stop(video);
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser has no camera. Use the bench faders.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    });
    this.stream = stream;
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    const track = stream.getVideoTracks()[0];
    return track ? lockExposure(track) : false;
  }

  stop(video?: HTMLVideoElement | null): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (video && video.srcObject) video.srcObject = null;
  }

  /** Average luminance of each half. `mirror` swaps halves so a selfie preview matches the labels. */
  sample(
    video: HTMLVideoElement,
    mirror: boolean,
  ): { left: number; right: number } | null {
    if (!this.stream || video.readyState < 2) return null;
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.drawImage(video, 0, 0, w, h);
    const { data } = this.ctx.getImageData(0, 0, w, h);
    let left = 0;
    let right = 0;
    let lc = 0;
    let rc = 0;
    const mid = w / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const lum =
          (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) /
          255;
        if (x < mid) {
          left += lum;
          lc++;
        } else {
          right += lum;
          rc++;
        }
      }
    }
    const l = left / lc;
    const r = right / rc;
    return mirror ? { left: r, right: l } : { left: l, right: r };
  }
}

interface AmbientLightSensor extends EventTarget {
  illuminance: number | null;
  start: () => void;
  stop: () => void;
}

type AmbientLightSensorCtor = new (options?: {
  frequency?: number;
}) => AmbientLightSensor;

function ambientCtor(): AmbientLightSensorCtor | null {
  const w = window as unknown as { AmbientLightSensor?: AmbientLightSensorCtor };
  return w.AmbientLightSensor ?? null;
}

export function ambientSensorAvailable(): boolean {
  return typeof window !== "undefined" && ambientCtor() !== null;
}

export class AmbientMeter {
  lux = 0;
  running = false;
  private sensor: AmbientLightSensor | null = null;

  start(): Promise<void> {
    this.stop();
    const Ctor = ambientCtor();
    if (!Ctor) {
      return Promise.reject(
        new Error(
          "No ambient light sensor in this browser. The camera meter works on any phone.",
        ),
      );
    }
    let sensor: AmbientLightSensor;
    try {
      sensor = new Ctor({ frequency: 10 });
    } catch {
      sensor = new Ctor();
    }
    this.sensor = sensor;
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.stop();
        reject(
          new Error("The light sensor stayed quiet. Use the camera meter."),
        );
      }, 5000);
      sensor.addEventListener(
        "reading",
        () => {
          window.clearTimeout(timer);
          this.lux = sensor.illuminance ?? 0;
          this.running = true;
          resolve();
        },
        { once: true },
      );
      sensor.addEventListener(
        "error",
        (event) => {
          window.clearTimeout(timer);
          this.stop();
          const err = (event as Event & { error?: Error }).error;
          reject(
            err ?? new Error("Light sensor permission was denied."),
          );
        },
        { once: true },
      );
      try {
        sensor.start();
      } catch (err) {
        window.clearTimeout(timer);
        this.stop();
        reject(err instanceof Error ? err : new Error("Light sensor failed."));
      }
    }).then(() => {
      sensor.addEventListener("reading", () => {
        this.lux = sensor.illuminance ?? 0;
      });
    });
  }

  stop(): void {
    this.running = false;
    try {
      this.sensor?.stop();
    } catch {
      // already stopped
    }
    this.sensor = null;
  }
}

function cameraEmbedBlocked(): boolean {
  try {
    const policy = (
      document as Document & {
        permissionsPolicy?: { allowsFeature: (name: string) => boolean };
      }
    ).permissionsPolicy;
    if (policy && !policy.allowsFeature("camera")) return true;
  } catch {
    // policy API missing
  }
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

export function explainError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") {
      if (cameraEmbedBlocked()) {
        return "This view cannot use the camera. Open Aether Helio in Safari or Chrome, outside the Grok app, then tap Camera and Allow. Drag the orbs to keep playing here.";
      }
      return "Camera is blocked for this site. iPhone: Settings, Safari, Camera, Ask — then the AA menu, Website Settings, Camera, Allow. Android: lock icon, Permissions, Camera, Allow. Or drag the orbs.";
    }
    if (err.name === "NotFoundError") {
      return "No camera was found. The bench faders still run.";
    }
    if (err.name === "NotReadableError") {
      return "The camera is busy in another app.";
    }
    if (err.name === "SecurityError" || err.name === "NotSupportedError") {
      return "This browser blocked the device. USB MIDI needs Chrome on Android or a computer.";
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "The device didn't start.";
}
