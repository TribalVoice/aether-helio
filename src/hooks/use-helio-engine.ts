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
import { useHelio, type CellSettings } from "@/store/helio";

export type CellLive = { raw: number; scaled: number; cc: number };

export type LiveState = {
  cells: [CellLive, CellLive];
  sent: number;
  lastHex: string;
  log: string[];
  lux: number | null;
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
  };
}

export function useHelioEngine() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<CameraMeter | null>(null);
  const ambientRef = useRef<AmbientMeter | null>(null);
  const accessRef = useRef<MIDIAccess | null>(null);
  const facingRef = useRef<Facing>("user");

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

      let lux: number | null = null;
      let raws: [number, number] = hold;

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
        setLive({
          cells,
          sent,
          lastHex,
          log: log.slice(),
          lux,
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
  };
}
