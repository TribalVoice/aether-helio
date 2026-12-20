import { useRef, type ChangeEvent, type ReactNode } from "react";
import {
  Aperture,
  Camera,
  Minus,
  Plus,
  RefreshCw,
  SunMedium,
  Usb,
} from "lucide-react";
import { clsx } from "clsx";
import { CC_PRESETS, formatCC, portLabel } from "@/lib/midi";
import { formatTakeTime, parseTake } from "@/lib/take";
import { applyCurve, clamp01, type Curve } from "@/lib/signal";
import { useHelioEngine, type CellLive } from "@/hooks/use-helio-engine";
import {
  useHelio,
  type CellId,
  type CellSettings,
  type SensorMode,
} from "@/store/helio";

const CURVES: { id: Curve; label: string }[] = [
  { id: "linear", label: "Lin" },
  { id: "log", label: "Log" },
  { id: "exp", label: "Exp" },
  { id: "s", label: "S" },
];

function cellName(mode: SensorMode, id: CellId): string {
  if (mode === "camera") return id === 0 ? "Left" : "Right";
  if (mode === "ambient") return id === 0 ? "Level" : "Delta";
  return id === 0 ? "Cell A" : "Cell B";
}

function pct(n: number): string {
  return String(Math.round(clamp01(n) * 100));
}

export function HelioApp() {
  const engine = useHelioEngine();
  const mode = useHelio((s) => s.mode);
  const streaming = useHelio((s) => s.streaming);
  const outputId = useHelio((s) => s.outputId);
  const focus = useHelio((s) => s.focus);
  const bench = useHelio((s) => s.bench);
  const cells = useHelio((s) => s.cells);
  const setFocus = useHelio((s) => s.setFocus);
  const setBench = useHelio((s) => s.setBench);
  const setOutputId = useHelio((s) => s.setOutputId);
  const patchCell = useHelio((s) => s.patchCell);
  const captureCal = useHelio((s) => s.captureCal);
  const resetCal = useHelio((s) => s.resetCal);

  const cell = cells[focus];
  const liveCell = engine.live.cells[focus];
  const drag = useRef<{ id: CellId; y: number; start: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const displayMode =
    engine.live.takePlay && engine.takeSource ? engine.takeSource : mode;

  return (
    <main className="shell mx-auto min-h-dvh w-full max-w-5xl">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-xs tracking-widest text-sun uppercase">
            Photocell · MIDI CC
          </p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-balance">
            Aether Helio
          </h1>
          <p className="mt-2 max-w-md text-sm text-pretty text-muted">
            A phone as a light sensor. Cover it, aim it, and the level rides
            out a USB MIDI port — the same gesture as a photocell on an analog
            module.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-3 py-2">
          <span className={clsx("led", streaming && "led-on")} />
          <span className="font-mono text-xs tracking-widest text-ink">
            {streaming ? "LIVE" : "IDLE"}
          </span>
        </div>
      </header>

      {engine.fault ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-ink"
        >
          {engine.fault}
        </p>
      ) : null}

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <section className="rounded-2xl border border-line bg-panel p-4">
            <div className="grid grid-cols-2 gap-3">
              {([0, 1] as const).map((id) => (
                <CellOrb
                  key={id}
                  id={id}
                  name={cellName(displayMode, id)}
                  settings={cells[id]}
                  live={engine.live.cells[id]}
                  focused={focus === id}
                  draggable={mode === "bench" && !engine.live.takePlay}
                  onFocus={() => setFocus(id)}
                  onDragStart={(y) => {
                    setFocus(id);
                    drag.current = { id, y, start: bench[id] };
                  }}
                  onDrag={(y) => {
                    const d = drag.current;
                    if (!d || d.id !== id) return;
                    setBench(id, d.start + (d.y - y) / 180);
                  }}
                  onDragEnd={() => {
                    drag.current = null;
                  }}
                />
              ))}
            </div>
            {mode === "bench" && !engine.live.takePlay && !engine.live.takeRec ? (
              <div className="mt-4 grid grid-cols-2 gap-3">
                {([0, 1] as const).map((id) => (
                  <label key={id} className="block">
                    <span className="sr-only">{cellName(displayMode, id)} level</span>
                    <input
                      className="fader"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={bench[id]}
                      aria-valuetext={`${pct(bench[id])} percent`}
                      onChange={(e) => setBench(id, Number(e.target.value))}
                      onPointerDown={() => setFocus(id)}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-center font-mono text-xs tracking-widest text-muted uppercase">
                {engine.live.takeRec
                  ? `Rec ${formatTakeTime(engine.live.takePos)}`
                  : engine.live.takePlay
                    ? `Play ${formatTakeTime(engine.live.takePos)} / ${formatTakeTime(engine.live.takeDur)}`
                    : mode === "ambient" && engine.live.lux !== null
                      ? `${Math.round(engine.live.lux)} lx`
                      : mode === "camera"
                        ? "Lens live"
                        : "Waiting"}
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-panel p-4">
            <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
              Source
            </h2>
            <div
              className="mt-3 grid grid-cols-3 gap-2"
              role="group"
              aria-label="Light source"
            >
              <ModeButton
                active={mode === "bench"}
                busy={false}
                label="Bench"
                icon={<SunMedium className="size-4" />}
                onClick={() => void engine.selectMode("bench")}
              />
              <ModeButton
                active={mode === "camera"}
                busy={engine.sensorBusy && mode === "camera"}
                label="Camera"
                icon={<Camera className="size-4" />}
                onClick={() => void engine.selectMode("camera")}
              />
              <ModeButton
                active={mode === "ambient"}
                busy={engine.sensorBusy && mode === "ambient"}
                label="Sensor"
                icon={<Aperture className="size-4" />}
                onClick={() => void engine.selectMode("ambient")}
              />
            </div>

            <div className="mt-4 flex items-center gap-3">
              <div className="relative size-16 shrink-0 overflow-hidden rounded-full border border-line bg-inset">
                <video
                  ref={engine.videoRef}
                  className={clsx(
                    "size-full object-cover",
                    mode === "camera" ? "opacity-100" : "opacity-0",
                    facingClass(engine.facing),
                  )}
                  muted
                  playsInline
                  autoPlay
                />
                {mode !== "camera" ? (
                  <span className="absolute inset-0 grid place-items-center text-muted">
                    <Aperture className="size-5" />
                  </span>
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-pretty text-ink">
                  {sourceCopy(mode, engine.exposureLocked)}
                </p>
                {mode === "camera" ? (
                  <div
                    className="mt-3 grid grid-cols-2 gap-2"
                    role="group"
                    aria-label="Camera facing"
                  >
                    <MiniToggle
                      pressed={engine.facing === "user"}
                      label="Front"
                      onClick={() => void engine.selectFacing("user")}
                    />
                    <MiniToggle
                      pressed={engine.facing === "environment"}
                      label="Rear"
                      onClick={() => void engine.selectFacing("environment")}
                    />
                  </div>
                ) : null}
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">
              The picture stays on this device. Only MIDI leaves.
            </p>
          </section>

          <section className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
                Take
              </h2>
              <span className="font-mono text-xs tabular-nums text-muted">
                {engine.live.takeRec
                  ? formatTakeTime(engine.live.takePos)
                  : `${formatTakeTime(engine.live.takePos)} / ${formatTakeTime(engine.live.takeDur)}`}
              </span>
            </div>
            <p className="mt-2 text-sm text-pretty text-muted">
              Records the raw light, not the MIDI. Playback runs that take
              through the calibration and scaling you have set now.
              {engine.takeSource
                ? ` Recorded from the ${engine.takeSource}.`
                : ""}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => engine.toggleRecord()}
                className={clsx(
                  "min-h-11 rounded-xl border font-mono text-xs tracking-widest uppercase",
                  engine.live.takeRec
                    ? "border-sun bg-sun text-bg"
                    : "border-line bg-inset text-ink",
                )}
              >
                {engine.live.takeRec ? "Stop" : "Record"}
              </button>
              <button
                type="button"
                onClick={() => engine.togglePlay()}
                disabled={!engine.takeSource || engine.live.takeRec}
                className={clsx(
                  "min-h-11 rounded-xl border font-mono text-xs tracking-widest uppercase disabled:opacity-40",
                  engine.live.takePlay
                    ? "border-sun bg-sun text-bg"
                    : "border-line bg-inset text-ink",
                )}
              >
                {engine.live.takePlay ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                aria-pressed={engine.loop}
                onClick={() => engine.setLoop(!engine.loop)}
                className={clsx(
                  "min-h-11 rounded-xl border font-mono text-xs tracking-widest uppercase",
                  engine.loop
                    ? "border-sun bg-sun text-bg"
                    : "border-line bg-inset text-ink",
                )}
              >
                Loop
              </button>
            </div>
            <label className="mt-3 block">
              <span className="sr-only">Playhead</span>
              <input
                className="fader"
                type="range"
                min={0}
                max={Math.max(engine.live.takeDur, 0.001)}
                step={0.01}
                value={Math.min(engine.live.takePos, Math.max(engine.live.takeDur, 0.001))}
                disabled={!engine.takeSource || engine.live.takeRec}
                onChange={(e) => engine.seek(Number(e.target.value))}
              />
            </label>
            <div className="mt-1 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!engine.takeSource}
                onClick={() => {
                  const take = engine.getTake();
                  if (!take) return;
                  const url = URL.createObjectURL(
                    new Blob([JSON.stringify(take)], {
                      type: "application/json",
                    }),
                  );
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = "aether-helio-take.json";
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase disabled:opacity-40"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase"
              >
                Load
              </button>
              <button
                type="button"
                disabled={!engine.takeSource}
                onClick={() => engine.clearTake()}
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase disabled:opacity-40"
              >
                Clear
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void file.text().then((text) => {
                  try {
                    const take = parseTake(JSON.parse(text));
                    if (!take) {
                      engine.setFault("That file is not a Helio take.");
                      return;
                    }
                    engine.adoptTake(take);
                  } catch {
                    engine.setFault("Could not read that take.");
                  }
                });
              }}
            />
          </section>

          <button
            type="button"
            onClick={() => void engine.toggleStream()}
            className={clsx(
              "flex min-h-12 items-center justify-center gap-2 rounded-xl font-mono text-sm tracking-widest uppercase",
              streaming
                ? "bg-sun text-bg"
                : "border border-line bg-inset text-ink",
            )}
          >
            <Usb className="size-4" />
            {streaming ? "Stop sending" : "Send MIDI"}
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <section className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
                MIDI out
              </h2>
              <button
                type="button"
                onClick={() => void engine.connectMidi()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-inset px-3 font-mono text-xs tracking-widest text-ink uppercase"
              >
                <RefreshCw className="size-3.5" />
                {engine.midiReady ? "Rescan" : "Enable"}
              </button>
            </div>

            <label className="mt-4 block">
              <span className="font-mono text-xs tracking-widest text-muted uppercase">
                USB port
              </span>
              <select
                className="mt-2 h-11 w-full rounded-xl border border-line bg-inset px-3 font-mono text-sm text-ink"
                value={outputId ?? ""}
                onChange={(e) => setOutputId(e.target.value || null)}
              >
                {engine.ports.length === 0 ? (
                  <option value="">
                    {engine.midiReady ? "No ports yet" : "Enable USB MIDI"}
                  </option>
                ) : null}
                {engine.ports.map((port) => (
                  <option key={port.id} value={port.id}>
                    {portLabel(port)}
                  </option>
                ))}
              </select>
            </label>

            <p className="mt-2 text-xs text-muted">
              {engine.midiApi
                ? "Class-compliant interfaces appear here once Chrome has MIDI access."
                : "USB MIDI isn't in this browser. Chrome on Android or desktop can open the port."}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2">
              {([0, 1] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFocus(id)}
                  className={clsx(
                    "min-h-11 rounded-xl border px-3 text-left font-mono text-xs tracking-widest uppercase",
                    focus === id
                      ? "border-sun bg-sun text-bg"
                      : "border-line bg-inset text-ink",
                  )}
                >
                  {cellName(displayMode, id)}
                </button>
              ))}
            </div>

            <div className="mt-4 flex flex-col gap-3">
              <Stepper
                label="Channel"
                value={cell.channel}
                min={1}
                max={16}
                onChange={(channel) => patchCell(focus, { channel })}
              />
              <Stepper
                label="CC"
                value={cell.cc}
                min={0}
                max={127}
                onChange={(cc) => patchCell(focus, { cc })}
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {CC_PRESETS.map((preset) => (
                <button
                  key={preset.cc}
                  type="button"
                  onClick={() => patchCell(focus, { cc: preset.cc })}
                  className={clsx(
                    "min-h-11 rounded-full border px-3 font-mono text-xs",
                    cell.cc === preset.cc
                      ? "border-sun bg-sun text-bg"
                      : "border-line text-ink",
                  )}
                >
                  {preset.cc} {preset.name}
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={!cell.enabled}
              onClick={() => patchCell(focus, { enabled: !cell.enabled })}
              className={clsx(
                "mt-4 min-h-11 w-full rounded-xl border font-mono text-xs tracking-widest uppercase",
                cell.enabled
                  ? "border-line bg-inset text-ink"
                  : "border-sun bg-sun text-bg",
              )}
            >
              {cell.enabled ? "Cell on" : "Cell muted"}
            </button>

            <div className="mt-4 rounded-xl bg-inset px-3 py-3">
              <p className="font-mono text-xs tracking-widest text-muted uppercase">
                {streaming ? "Last out" : "Monitor"}
              </p>
              <ul className="mt-2 space-y-1">
                {([0, 1] as const).map((id) => (
                  <li
                    key={id}
                    className={clsx(
                      "flex items-baseline justify-between gap-3 font-mono text-sm tabular-nums",
                      cells[id].enabled ? "text-ink" : "text-muted",
                    )}
                  >
                    <span className="tracking-widest uppercase">
                      {cellName(displayMode, id)}
                    </span>
                    <span>
                      {formatCC(
                        cells[id].channel,
                        cells[id].cc,
                        engine.live.cells[id].cc,
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 font-mono text-xs text-muted tabular-nums">
                {engine.live.sent} sent
                {engine.live.lastHex ? ` · ${engine.live.lastHex}` : ""}
              </p>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-panel p-4">
            <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
              Calibrate · {cellName(displayMode, focus)}
            </h2>
            <p className="mt-2 text-sm text-pretty text-muted">
              Cover the cell and set dark. Point it at the brightest light
              you'll use and set bright. Aether Helio stretches that span across the
              CC range.
            </p>
            <CalTrack cell={cell} raw={liveCell.raw} />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase"
                onClick={() =>
                  captureCal(focus, "min", engine.liveRef.current.cells[focus].raw)
                }
              >
                Set dark
              </button>
              <button
                type="button"
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase"
                onClick={() =>
                  captureCal(focus, "max", engine.liveRef.current.cells[focus].raw)
                }
              >
                Set bright
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={cell.invert}
                onClick={() => patchCell(focus, { invert: !cell.invert })}
                className={clsx(
                  "min-h-11 rounded-xl border font-mono text-xs tracking-widest uppercase",
                  cell.invert
                    ? "border-sun bg-sun text-bg"
                    : "border-line bg-inset text-ink",
                )}
              >
                {cell.invert ? "Inverted" : "Invert"}
              </button>
              <button
                type="button"
                onClick={() => resetCal(focus)}
                className="min-h-11 rounded-xl border border-line bg-inset font-mono text-xs tracking-widest text-ink uppercase"
              >
                Full span
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-panel p-4">
            <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
              Scale · {cellName(displayMode, focus)}
            </h2>
            <div
              className="mt-3 grid grid-cols-4 gap-2"
              role="group"
              aria-label="Response curve"
            >
              {CURVES.map((curve) => (
                <button
                  key={curve.id}
                  type="button"
                  aria-pressed={cell.curve === curve.id}
                  onClick={() => patchCell(focus, { curve: curve.id })}
                  className={clsx(
                    "flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border",
                    cell.curve === curve.id
                      ? "border-sun bg-sun text-bg"
                      : "border-line bg-inset text-ink",
                  )}
                >
                  <CurveIcon curve={curve.id} />
                  <span className="font-mono text-xs tracking-widest uppercase">
                    {curve.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-1">
              <Slider
                label="Sensitivity"
                min={0.5}
                max={4}
                step={0.1}
                value={cell.sensitivity}
                display={`${cell.sensitivity.toFixed(1)}×`}
                onChange={(sensitivity) => patchCell(focus, { sensitivity })}
              />
              <Slider
                label="Slew"
                min={0}
                max={500}
                step={10}
                value={cell.slewMs}
                display={cell.slewMs === 0 ? "Off" : `${cell.slewMs} ms`}
                onChange={(slewMs) => patchCell(focus, { slewMs })}
              />
              <Slider
                label="CC floor"
                min={0}
                max={127}
                step={1}
                value={cell.ccMin}
                display={String(cell.ccMin)}
                onChange={(ccMin) => patchCell(focus, { ccMin })}
              />
              <Slider
                label="CC ceiling"
                min={0}
                max={127}
                step={1}
                value={cell.ccMax}
                display={String(cell.ccMax)}
                onChange={(ccMax) => patchCell(focus, { ccMax })}
              />
            </div>
            <p className="mt-2 text-xs text-pretty text-muted">
              Sensitivity is gain after calibration. Log matches a photocell.
              Floor and ceiling are the CC window — set ceiling below floor to
              flip the scale.
            </p>
          </section>

          <section className="rounded-2xl border border-line bg-panel p-4">
            <h2 className="font-mono text-xs tracking-widest text-muted uppercase">
              USB port
            </h2>
            <p className="mt-2 text-sm text-pretty text-muted">
              Plug a class-compliant MIDI interface into the USB port, enable
              it, and pick it above. Android Chrome can host the cable with a
              USB-C adapter. A computer running Chrome or Edge works the same
              way. iPhone browsers still cannot open USB MIDI — the meter runs,
              the port will not.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

function sourceCopy(mode: SensorMode, locked: boolean): string {
  if (mode === "camera") {
    return locked
      ? "Exposure is locked, so the phone won't brighten the picture back up. Each half of the lens is its own cell."
      : "Each half of the lens is its own cell. Cover one side, then the other.";
  }
  if (mode === "ambient") {
    return "Level is brightness. Delta only moves when the light changes — a hand wave, not a steady lamp.";
  }
  return "Drag a cell or its fader. This stands in for the sensor until you arm the camera.";
}

function facingClass(facing: "user" | "environment"): string {
  return facing === "user" ? "mirror" : "";
}

function CellOrb({
  id,
  name,
  settings,
  live,
  focused,
  draggable,
  onFocus,
  onDragStart,
  onDrag,
  onDragEnd,
}: {
  id: CellId;
  name: string;
  settings: CellSettings;
  live: CellLive;
  focused: boolean;
  draggable: boolean;
  onFocus: () => void;
  onDragStart: (y: number) => void;
  onDrag: (y: number) => void;
  onDragEnd: () => void;
}) {
  const turn = Math.round(clamp01(live.scaled) * 360);
  return (
    <div className={clsx("min-w-0", !settings.enabled && "opacity-40")}>
      <div
        className={clsx(
          "relative mx-auto size-32 rounded-full sm:size-40",
          draggable && "touch-none",
          focused && "ring-2 ring-sun ring-offset-2 ring-offset-panel",
        )}
        onPointerDown={(e) => {
          onFocus();
          if (!draggable) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          onDragStart(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggable || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          onDrag(e.clientY);
        }}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <div
          className="meter-ring absolute inset-0 rounded-full"
          style={{
            background: `conic-gradient(var(--color-sun) ${turn}deg, var(--color-line) 0deg)`,
          }}
          aria-hidden
        />
        <div className="absolute inset-1.5 grid place-items-center rounded-full bg-panel sm:inset-2">
          <div className="text-center">
            <p className="font-mono text-4xl font-medium text-ink tabular-nums sm:text-5xl">
              {live.cc}
            </p>
            <p className="font-mono text-xs tracking-widest text-muted">CC</p>
          </div>
        </div>
      </div>
      <p className="mt-3 text-center font-mono text-xs tracking-widest text-ink uppercase">
        {name}
      </p>
      <p className="text-center font-mono text-xs text-muted tabular-nums">
        CH {settings.channel} · CC {settings.cc}
      </p>
      <p className="text-center font-mono text-xs text-muted tabular-nums">
        Raw {pct(live.raw)} → {pct(live.scaled)}
      </p>
      <span className="sr-only">
        {name} cell {id === 0 ? "one" : "two"} at CC {live.cc}
      </span>
    </div>
  );
}

function CalTrack({ cell, raw }: { cell: CellSettings; raw: number }) {
  const left = cell.calMin * 100;
  const width = Math.max(0, (cell.calMax - cell.calMin) * 100);
  return (
    <div className="mt-4">
      <div className="flex justify-between font-mono text-xs text-muted tabular-nums">
        <span>Dark {pct(cell.calMin)}</span>
        <span>Raw {pct(raw)}</span>
        <span>Bright {pct(cell.calMax)}</span>
      </div>
      <div className="relative mt-2 h-2 rounded-full bg-inset">
        <div
          className="absolute top-0 h-full rounded-full bg-sun"
          style={{ left: `${left}%`, width: `${width}%`, opacity: 0.85 }}
        />
        <div
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-ink"
          style={{ left: `${clamp01(raw) * 100}%` }}
        />
      </div>
    </div>
  );
}

function CurveIcon({ curve }: { curve: Curve }) {
  const pts = Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const y = applyCurve(x, curve);
    return `${(x * 28).toFixed(1)},${(22 - y * 16).toFixed(1)}`;
  }).join(" ");
  return (
    <svg viewBox="0 0 28 24" className="h-6 w-7" aria-hidden>
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={pts}
      />
    </svg>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-mono text-xs tracking-widest text-muted uppercase">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="grid size-11 place-items-center rounded-lg border border-line bg-inset text-ink"
          aria-label={`Decrease ${label}`}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Minus className="size-4" />
        </button>
        <span className="w-8 text-center font-mono text-lg text-ink tabular-nums">
          {value}
        </span>
        <button
          type="button"
          className="grid size-11 place-items-center rounded-lg border border-line bg-inset text-ink"
          aria-label={`Increase ${label}`}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-xs tracking-widest text-muted uppercase">
          {label}
        </span>
        <span className="font-mono text-sm text-ink tabular-nums">{display}</span>
      </span>
      <input
        className="fader"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={display}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ModeButton({
  active,
  busy,
  label,
  icon,
  onClick,
}: {
  active: boolean;
  busy: boolean;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border font-mono text-xs tracking-widest uppercase",
        active ? "border-sun bg-sun text-bg" : "border-line bg-inset text-ink",
      )}
    >
      {icon}
      {busy ? "…" : label}
    </button>
  );
}

function MiniToggle({
  pressed,
  label,
  onClick,
}: {
  pressed: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={clsx(
        "min-h-11 rounded-lg border font-mono text-xs tracking-widest uppercase",
        pressed ? "border-sun bg-sun text-bg" : "border-line text-ink",
      )}
    >
      {label}
    </button>
  );
}
