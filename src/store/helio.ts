import { create } from "zustand";
import { persist } from "zustand/middleware";
import { clamp01, type Curve } from "@/lib/signal";

export type CellId = 0 | 1;
export type SensorMode = "bench" | "camera" | "ambient";

export type CellSettings = {
  enabled: boolean;
  channel: number;
  cc: number;
  calMin: number;
  calMax: number;
  invert: boolean;
  sensitivity: number;
  ccMin: number;
  ccMax: number;
  curve: Curve;
  slewMs: number;
};

type HelioState = {
  mode: SensorMode;
  streaming: boolean;
  outputId: string | null;
  focus: CellId;
  bench: [number, number];
  cells: [CellSettings, CellSettings];
  setMode: (mode: SensorMode) => void;
  setStreaming: (streaming: boolean) => void;
  setOutputId: (outputId: string | null) => void;
  setFocus: (focus: CellId) => void;
  setBench: (id: CellId, value: number) => void;
  patchCell: (id: CellId, patch: Partial<CellSettings>) => void;
  captureCal: (id: CellId, edge: "min" | "max", raw: number) => void;
  resetCal: (id: CellId) => void;
};

export const DEFAULT_CELLS: [CellSettings, CellSettings] = [
  {
    enabled: true,
    channel: 1,
    cc: 74,
    calMin: 0,
    calMax: 1,
    invert: false,
    sensitivity: 1,
    ccMin: 0,
    ccMax: 127,
    curve: "log",
    slewMs: 80,
  },
  {
    enabled: true,
    channel: 1,
    cc: 71,
    calMin: 0,
    calMax: 1,
    invert: false,
    sensitivity: 1,
    ccMin: 0,
    ccMax: 127,
    curve: "log",
    slewMs: 80,
  },
];

function withCells(
  cells: [CellSettings, CellSettings],
  id: CellId,
  next: CellSettings,
): [CellSettings, CellSettings] {
  const copy: [CellSettings, CellSettings] = [...cells];
  copy[id] = next;
  return copy;
}

export const useHelio = create<HelioState>()(
  persist(
    (set) => ({
      mode: "bench",
      streaming: false,
      outputId: null,
      focus: 0,
      bench: [0.28, 0.66],
      cells: DEFAULT_CELLS,
      setMode: (mode) => set({ mode }),
      setStreaming: (streaming) => set({ streaming }),
      setOutputId: (outputId) => set({ outputId }),
      setFocus: (focus) => set({ focus }),
      setBench: (id, value) =>
        set((s) => {
          const bench: [number, number] = [...s.bench];
          bench[id] = clamp01(value);
          return { bench };
        }),
      patchCell: (id, patch) =>
        set((s) => ({
          cells: withCells(s.cells, id, { ...s.cells[id], ...patch }),
        })),
      captureCal: (id, edge, raw) =>
        set((s) => {
          const cell = { ...s.cells[id] };
          const v = clamp01(raw);
          if (edge === "min") {
            cell.calMin = v;
            if (cell.calMax <= cell.calMin + 0.02) {
              cell.calMax = Math.min(1, cell.calMin + 0.02);
            }
          } else {
            cell.calMax = v;
            if (cell.calMin >= cell.calMax - 0.02) {
              cell.calMin = Math.max(0, cell.calMax - 0.02);
            }
          }
          return { cells: withCells(s.cells, id, cell) };
        }),
      resetCal: (id) =>
        set((s) => ({
          cells: withCells(s.cells, id, {
            ...s.cells[id],
            calMin: 0,
            calMax: 1,
          }),
        })),
    }),
    {
      name: "helio-settings",
      version: 1,
      skipHydration: true,
      partialize: (s) => ({
        outputId: s.outputId,
        focus: s.focus,
        bench: s.bench,
        cells: s.cells,
      }),
    },
  ),
);
