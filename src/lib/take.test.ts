import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  duration,
  formatTakeTime,
  parseTake,
  quantizeRaw,
  sampleAt,
  type Take,
} from "./take.ts";

const take: Take = {
  version: 1,
  source: "camera",
  rate: 10,
  samples: [
    [0, 1],
    [1, 0],
  ],
};

describe("take", () => {
  it("lasts one step at the stored rate", () => {
    assert.equal(duration(take), 0.1);
  });

  it("interpolates raw samples between frames", () => {
    const mid = sampleAt(take, 0.05);
    assert.ok(Math.abs(mid[0] - 0.5) < 1e-9);
    assert.ok(Math.abs(mid[1] - 0.5) < 1e-9);
  });

  it("holds the ends", () => {
    assert.deepEqual(sampleAt(take, -1), [0, 1]);
    assert.deepEqual(sampleAt(take, 4), [1, 0]);
  });

  it("quantizes to four decimal places inside 0–1", () => {
    assert.equal(quantizeRaw(0.123456), 0.1235);
    assert.equal(quantizeRaw(-2), 0);
    assert.equal(quantizeRaw(3), 1);
  });

  it("rejects a file that is not a take", () => {
    assert.equal(parseTake({ version: 1, source: "camera", rate: 30, samples: [[0, 0]] }), null);
    assert.equal(parseTake(null), null);
    const parsed = parseTake({
      version: 1,
      source: "bench",
      rate: 30,
      samples: [
        [0.2, 0.4],
        [2, -1],
      ],
    });
    assert.deepEqual(parsed?.samples[1], [1, 0]);
  });

  it("formats a clock", () => {
    assert.equal(formatTakeTime(65.4), "1:05");
  });
});
