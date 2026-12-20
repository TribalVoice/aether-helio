function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export const TAKE_RATE = 30;
export const MAX_TAKE_SECONDS = 15 * 60;
export const MAX_SAMPLES = TAKE_RATE * MAX_TAKE_SECONDS;

export type TakeSource = "bench" | "camera" | "ambient";

export type Take = {
  version: 1;
  source: TakeSource;
  rate: number;
  samples: [number, number][];
};

export function quantizeRaw(n: number): number {
  return Math.round(clamp01(n) * 10000) / 10000;
}

export function duration(take: Take): number {
  if (take.samples.length < 2 || take.rate <= 0) return 0;
  return (take.samples.length - 1) / take.rate;
}

export function sampleAt(take: Take, time: number): [number, number] {
  const n = take.samples.length;
  if (n === 0) return [0, 0];
  const first = take.samples[0] ?? [0, 0];
  if (n === 1) return [first[0], first[1]];
  const dur = duration(take);
  const t = Math.min(dur, Math.max(0, time));
  const x = t * take.rate;
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const a = take.samples[i] ?? first;
  const b = take.samples[i + 1] ?? a;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export function formatTakeTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function parseTake(value: unknown): Take | null {
  if (!value || typeof value !== "object") return null;
  const v = value as {
    version?: unknown;
    source?: unknown;
    rate?: unknown;
    samples?: unknown;
  };
  if (v.version !== 1) return null;
  if (v.source !== "bench" && v.source !== "camera" && v.source !== "ambient") {
    return null;
  }
  if (typeof v.rate !== "number" || v.rate < 1 || v.rate > 120) return null;
  if (!Array.isArray(v.samples) || v.samples.length < 2) return null;
  if (v.samples.length > MAX_SAMPLES) return null;
  const samples: [number, number][] = [];
  for (const row of v.samples) {
    if (!Array.isArray(row) || row.length < 2) return null;
    const a = Number(row[0]);
    const b = Number(row[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    samples.push([clamp01(a), clamp01(b)]);
  }
  return { version: 1, source: v.source, rate: v.rate, samples };
}
