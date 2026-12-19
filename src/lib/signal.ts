export type Curve = "linear" | "log" | "exp" | "s";

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function clamp01(n: number): number {
  return clamp(n, 0, 1);
}

/** Log-scaled lux so a dark room and daylight both sit on 0–1 before calibration. */
export function luxToRaw(lux: number): number {
  const l = Math.log10(Math.max(lux, 0.1));
  return clamp01((l + 1) / 6);
}

export function applyCurve(t: number, curve: Curve): number {
  const x = clamp01(t);
  if (curve === "log") return Math.log10(1 + x * 9);
  if (curve === "exp") return (Math.pow(10, x) - 1) / 9;
  if (curve === "s") return x * x * (3 - 2 * x);
  return x;
}

export function calibrate(
  raw: number,
  calMin: number,
  calMax: number,
  invert: boolean,
): number {
  const span = Math.max(0.001, calMax - calMin);
  let n = clamp01((raw - calMin) / span);
  if (invert) n = 1 - n;
  return n;
}

export function toCc(scaled: number, ccMin: number, ccMax: number): number {
  const lo = clamp(Math.round(ccMin), 0, 127);
  const hi = clamp(Math.round(ccMax), 0, 127);
  const cc = Math.round(lo + clamp01(scaled) * (hi - lo));
  return clamp(cc, 0, 127);
}

export class Smoother {
  private y = 0;
  private primed = false;

  reset(): void {
    this.primed = false;
  }

  step(target: number, dt: number, tauMs: number): number {
    if (!this.primed || tauMs <= 0) {
      this.y = target;
      this.primed = true;
      return this.y;
    }
    const a = 1 - Math.exp(-dt / (tauMs / 1000));
    this.y += (target - this.y) * a;
    return this.y;
  }
}
