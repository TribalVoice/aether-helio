import { useEffect, useRef, useState } from "react";
import { formatCC, listOutputs, sendCC, type MidiPortInfo } from "@/lib/midi";
import {
  applyCurve,
  calibrate,
  clamp01,
  luxToRaw,
  Smoother,
  toCc,
} from "@/lib/signal";
import {
  AmbientMeter,
  CameraMeter,
  explainError,
  type Facing,
} from "@/lib/sensors";
import {
  duration,
  MAX_SAMPLES,
  quantizeRaw,
  sampleAt,
  TAKE_RATE,
  type Take,
  type TakeSource,
} from "@/lib/take";
import { loadTake, persistTake } from "@/lib/take-store";
import { useHelio, type CellSettings } from "@/store/helio";

export type CellLive = { raw: number; scaled: number; cc: number };

export type LiveState = {
  cells: [CellLive, CellLive];
  sent: number;
  lastHex: string;
  log: string[];
  lux: number | null;
  takeRec: boolean;
  takePlay: boolean;
  takePos: number;
  takeDur: number;
};

function evalCell(
  raw: number,
  cell: CellSettings,
  smoother: Smoother,
  dt: number,
): CellLive {
  const gained = clamp01(
    calibrate(raw, cell.calMin, cell.calMax, cell.invert) * cell.sensitivity,
  );
  const curved = applyCurve(gained, cell.curve);
  const scaled = smoother.step(curved, dt, cell.slewMs);
  return { raw, scaled, cc: toCc(scaled, cell.ccMin, cell.ccMax) };
}

function seedLive(): LiveState {
  const state = {
    bench: [0.28, 0.66] as [number, number],
    cells: useHelio.getState().cells,
  };
  const smoothers = [new Smoother(), new Smoother()];
  return {
    cells: [
      evalCell(state.bench[0], state.cells[0], smoothers[0], 0),
      evalCell(state.bench[1], state.cells[1], smoothers[1], 0),
    ],
    sent: 0,
    lastHex: "",
    log: [],
    lux: null,
    takeRec: false,
    takePlay: false,
    takePos: 0,
    takeDur: 0,
  };
}

export function useHelioEngine() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<CameraMeter | null>(null);
  const ambientRef = useRef<AmbientMeter | null>(null);
  const accessRef = useRef<MIDIAccess | null>(null);
  const facingRef = useRef<Facing>("user");
  const transportRef = useRef<"live" | "record" | "play">("live");
  const loopRef = useRef(true);
  const takeRef = useRef<Take | null>(null);
  const recRef = useRef<{
    next: number;
    source: TakeSource;
    samples: [number, number][];
  } | null>(null);
  const playRef = useRef<{ origin: number; offset: number } | null>(null);
  const cueRef = useRef(0);
  const resetSmoothRef = useRef(false);
  const commitRef = useRef<() => void>(() => {});
  const [takeSource, setTakeSource] = useState<TakeSource | null>(null);
  const [loop, setLoopState] = useState(true);

  const [live, setLive] = useState<LiveState>(seedLive);
  const liveRef = useRef(live);
  liveRef.current = live;

  const [fault, setFault] = useState<string | null>(null);
  const [ports, setPorts] = useState<MidiPortInfo[]>([]);
  const [midiReady, setMidiReady] = useState(false);
  const [midiApi, setMidiApi] = useState(false);
  const [facing, setFacingState] = useState<Facing>("user");
  const [exposureLocked, setExposureLocked] = useState(false);
  const [sensorBusy, setSensorBusy] = useState(false);

  useEffect(() => {
    void useHelio.persist.rehydrate();
    setMidiApi(
      typeof navigator !== "undefined" && "requestMIDIAccess" in navigator,
    );
    void loadTake().then((take) => {
      if (!take) return;
      takeRef.current = take;
      setTakeSource(take.source);
    });
  }, []);

  useEffect(() => {
    facingRef.current = facing;
  }, [facing]);

  useEffect(() => {
    const smoothers: [Smoother, Smoother] = [new Smoother(), new Smoother()];
    const lastSig = ["", ""];
    const lastAt = [0, 0];
    const hold: [number, number] = [...useHelio.getState().bench];
    let follow = hold[0];
    let sent = 0;
    let lastHex = "";
    const log: string[] = [];
    let lastUi = 0;
    let modeSeen = useHelio.getState().mode;
    let raf = 0;
    let prev = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const state = useHelio.getState();
      if (state.mode !== modeSeen) {
        modeSeen = state.mode;
        smoothers[0].reset();
        smoothers[1].reset();
        follow = hold[0];
      }

      if (resetSmoothRef.current) {
        smoothers[0].reset();
        smoothers[1].reset();
        resetSmoothRef.current = false;
      }

      let lux: number | null = null;
      let raws: [number, number] = hold;
      const playing =
        transportRef.current === "play" && takeRef.current !== null;

      if (playing && takeRef.current) {
        const take = takeRef.current;
        const play = playRef.current ?? {
          origin: now,
          offset: cueRef.current,
        };
        playRef.current = play;
        const dur = duration(take);
        let elapsed = play.offset + (now - play.origin) / 1000;
        if (dur <= 0) {
          transportRef.current = "live";
          playRef.current = null;
        } else if (loopRef.current) {
          if (elapsed >= dur) {
            elapsed = elapsed % dur;
            play.origin = now;
            play.offset = elapsed;
          }
        } else if (elapsed >= dur) {
          elapsed = dur;
          cueRef.current = 0;
          transportRef.current = "live";
          playRef.current = null;
        }
        if (transportRef.current === "play") cueRef.current = elapsed;
        raws = sampleAt(take, Math.min(elapsed, Math.max(dur, 0)));
      } else {
        if (state.mode === "bench") {
          raws = [state.bench[0], state.bench[1]];
        } else if (state.mode === "camera") {
          const video = videoRef.current;
          const sample = video
            ? cameraRef.current?.sample(video, facingRef.current === "user")
            : null;
          if (sample) raws = [sample.left, sample.right];
        } else if (ambientRef.current?.running) {
          lux = ambientRef.current.lux;
          const level = luxToRaw(lux);
          follow += (level - follow) * (1 - Math.exp(-dt / 0.45));
          raws = [level, clamp01(Math.abs(level - follow) * 6)];
        }
        hold[0] = raws[0];
        hold[1] = raws[1];
      }

      if (transportRef.current === "record" && recRef.current) {
        const rec = recRef.current;
        if (now >= rec.next) {
          rec.samples.push([quantizeRaw(raws[0]), quantizeRaw(raws[1])]);
          rec.next += 1000 / TAKE_RATE;
          if (now - rec.next > 1000) rec.next = now + 1000 / TAKE_RATE;
          if (rec.samples.length >= MAX_SAMPLES) commitRef.current();
        }
      }

      const cells: [CellLive, CellLive] = [
        evalCell(raws[0], state.cells[0], smoothers[0], dt),
        evalCell(raws[1], state.cells[1], smoothers[1], dt),
      ];

      const access = accessRef.current;
      const output =
        state.streaming && access && state.outputId
          ? access.outputs.get(state.outputId)
          : undefined;

      if (output) {
        cells.forEach((cellLive, i) => {
          const cfg = state.cells[i];
          if (!cfg?.enabled) {
            lastSig[i] = "";
            return;
          }
          const sig = `${cfg.channel}:${cfg.cc}:${cellLive.cc}`;
          if (sig === lastSig[i] || now - (lastAt[i] ?? 0) < 18) return;
          try {
            sendCC(output, cfg.channel, cfg.cc, cellLive.cc);
            lastSig[i] = sig;
            lastAt[i] = now;
            sent += 1;
            lastHex = formatCC(cfg.channel, cfg.cc, cellLive.cc);
            log.unshift(lastHex);
            if (log.length > 4) log.pop();
          } catch {
            // disconnected port — the next connect refreshes the list
          }
        });
      } else {
        lastSig[0] = "";
        lastSig[1] = "";
      }

      if (now - lastUi > 48) {
        lastUi = now;
        const take = takeRef.current;
        const dur = take ? duration(take) : 0;
        const rec = transportRef.current === "record";
        const play = transportRef.current === "play";
        let pos = cueRef.current;
        if (rec && recRef.current && recRef.current.samples.length > 1) {
          pos = (recRef.current.samples.length - 1) / TAKE_RATE;
        }
        setLive({
          cells,
          sent,
          lastHex,
          log: log.slice(),
          lux,
          takeRec: rec,
          takePlay: play,
          takePos: pos,
          takeDur: rec ? pos : dur,
        });
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    return () => {
      cameraRef.current?.stop(videoRef.current);
      ambientRef.current?.stop();
    };
  }, []);

  function camera(): CameraMeter {
    if (!cameraRef.current) cameraRef.current = new CameraMeter();
    return cameraRef.current;
  }

  function ambient(): AmbientMeter {
    if (!ambientRef.current) ambientRef.current = new AmbientMeter();
    return ambientRef.current;
  }

  async function selectMode(mode: "bench" | "camera" | "ambient") {
    setFault(null);
    setExposureLocked(false);
    camera().stop(videoRef.current);
    ambient().stop();
    if (mode === "bench") {
      useHelio.getState().setMode("bench");
      return;
    }
    setSensorBusy(true);
    useHelio.getState().setMode(mode);
    try {
      if (mode === "camera") {
        const video = videoRef.current;
        if (!video) throw new Error("Camera preview is not ready.");
        const locked = await camera().start(video, facingRef.current);
        setExposureLocked(locked);
      } else {
        await ambient().start();
      }
    } catch (err) {
      camera().stop(videoRef.current);
      ambient().stop();
      useHelio.getState().setMode("bench");
      setFault(explainError(err));
    } finally {
      setSensorBusy(false);
    }
  }

  async function selectFacing(next: Facing) {
    setFacingState(next);
    facingRef.current = next;
    if (useHelio.getState().mode !== "camera") return;
    setFault(null);
    setSensorBusy(true);
    setExposureLocked(false);
    try {
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview is not ready.");
      const locked = await camera().start(video, next);
      setExposureLocked(locked);
    } catch (err) {
      camera().stop(videoRef.current);
      useHelio.getState().setMode("bench");
      setFault(explainError(err));
    } finally {
      setSensorBusy(false);
    }
  }

  function syncPorts(access: MIDIAccess) {
    const list = listOutputs(access);
    setPorts(list);
    const wanted = useHelio.getState().outputId;
    if (!list.some((port) => port.id === wanted)) {
      useHelio.getState().setOutputId(list[0]?.id ?? null);
    }
  }

  async function connectMidi(): Promise<boolean> {
    setFault(null);
    if (!("requestMIDIAccess" in navigator)) {
      setFault(
        "This browser can't open USB MIDI. Use Chrome on Android or a computer, then pick the interface.",
      );
      return false;
    }
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      accessRef.current = access;
      access.onstatechange = () => syncPorts(access);
      syncPorts(access);
      setMidiReady(true);
      if (listOutputs(access).length === 0) {
        setFault(
          "MIDI is on, but no USB port is connected. Plug in a class-compliant interface and it will show up here.",
        );
      }
      return true;
    } catch (err) {
      setMidiReady(false);
      setFault(explainError(err));
      return false;
    }
  }

  async function toggleStream() {
    const { streaming, outputId } = useHelio.getState();
    if (streaming) {
      useHelio.getState().setStreaming(false);
      return;
    }
    if (!accessRef.current) {
      const ok = await connectMidi();
      if (!ok) return;
    }
    const id = useHelio.getState().outputId ?? outputId;
    if (!id || !accessRef.current?.outputs.get(id)) {
      setFault("Pick a USB MIDI port before sending. Plug the interface in if the list is empty.");
      return;
    }
    setFault(null);
    useHelio.getState().setStreaming(true);
  }

  commitRef.current = () => {
    const rec = recRef.current;
    recRef.current = null;
    if (transportRef.current === "record") transportRef.current = "live";
    if (!rec || rec.samples.length < 2) {
      setFault("Hold record a little longer.");
      return;
    }
    const take: Take = {
      version: 1,
      source: rec.source,
      rate: TAKE_RATE,
      samples: rec.samples,
    };
    takeRef.current = take;
    cueRef.current = 0;
    setTakeSource(take.source);
    void persistTake(take);
    if (rec.samples.length >= MAX_SAMPLES) {
      setFault("Take stopped at 15 minutes.");
    }
  };

  function toggleRecord() {
    if (transportRef.current === "record") {
      commitRef.current();
      return;
    }
    transportRef.current = "record";
    playRef.current = null;
    recRef.current = {
      next: performance.now(),
      source: useHelio.getState().mode,
      samples: [],
    };
    setFault(null);
  }

  function togglePlay() {
    const take = takeRef.current;
    if (!take || duration(take) <= 0) return;
    if (transportRef.current === "record") commitRef.current();
    if (transportRef.current === "play") {
      transportRef.current = "live";
      playRef.current = null;
      return;
    }
    const start = Math.min(cueRef.current, duration(take));
    playRef.current = { origin: performance.now(), offset: start };
    transportRef.current = "play";
    resetSmoothRef.current = true;
    setFault(null);
  }

  function setLoop(next: boolean) {
    loopRef.current = next;
    setLoopState(next);
  }

  function seek(seconds: number) {
    const take = takeRef.current;
    const dur = take ? duration(take) : 0;
    const t = Math.min(dur, Math.max(0, seconds));
    cueRef.current = t;
    if (playRef.current) {
      playRef.current.origin = performance.now();
      playRef.current.offset = t;
      resetSmoothRef.current = true;
    }
  }

  function getTake(): Take | null {
    return takeRef.current;
  }

  function adoptTake(take: Take) {
    transportRef.current = "live";
    playRef.current = null;
    recRef.current = null;
    takeRef.current = take;
    cueRef.current = 0;
    setTakeSource(take.source);
    void persistTake(take);
    setFault(null);
  }

  function clearTake() {
    transportRef.current = "live";
    playRef.current = null;
    recRef.current = null;
    takeRef.current = null;
    cueRef.current = 0;
    setTakeSource(null);
    void persistTake(null);
  }

  return {
    videoRef,
    live,
    liveRef,
    fault,
    setFault,
    ports,
    midiReady,
    midiApi,
    facing,
    exposureLocked,
    sensorBusy,
    selectMode,
    selectFacing,
    connectMidi,
    toggleStream,
    takeSource,
    loop,
    toggleRecord,
    togglePlay,
    setLoop,
    seek,
    getTake,
    adoptTake,
    clearTake,
  };
}
