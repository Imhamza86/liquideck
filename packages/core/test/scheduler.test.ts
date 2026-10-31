/**
 * The render scheduler holds the whole deck's frame budget
 * (`findings/01-animation-stress.md`: about one key image per 1.35 ms, never
 * dropped, overload becomes a silent backlog). These tests drive it with
 * plain numbers for time and count what reaches the sink: an overload
 * coalesces to the budget with nothing queued behind it, static frames
 * replace each other instead of piling up, and effects are paced.
 */
import { describe, expect, it } from "vitest";

import { KEY_IMAGE_MS, MAX_BACKLOG_MS, createRenderScheduler, defineEffect } from "../src/index.js";
import type { FrameDescription } from "../src/index.js";

/** An effect whose frame changes every millisecond, so it always wants more. */
const ticker = defineEffect({
  name: "ticker",
  frame: (_params: Record<string, never>, timeMs) => ({ type: "text", text: String(Math.floor(timeMs)) }),
});

function recordingSink(): { frames: { key: string; frame: FrameDescription }[]; sink: (key: string, frame: FrameDescription) => void } {
  const frames: { key: string; frame: FrameDescription }[] = [];
  return {
    frames,
    sink: (key, frame) => {
      frames.push({ key, frame });
    },
  };
}

describe("createRenderScheduler", () => {
  it("sends a wanted frame on the next tick, and nothing from show itself", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink });
    scheduler.show("a", { type: "text", text: "0" });
    expect(frames).toEqual([]);
    expect(scheduler.pending).toBe(1);
    scheduler.tick(0);
    expect(frames).toEqual([{ key: "a", frame: { type: "text", text: "0" } }]);
    expect(scheduler.pending).toBe(0);
  });

  it("coalesces many frames shown between ticks into the newest one", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink });
    for (let count = 0; count < 100; count += 1) {
      scheduler.show("a", { type: "text", text: String(count) });
    }
    expect(scheduler.pending).toBe(1);
    scheduler.tick(0);
    expect(frames).toEqual([{ key: "a", frame: { type: "text", text: "99" } }]);
  });

  it("never sends a frame equal to the one the key already shows", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink });
    scheduler.show("a", { type: "icon", icon: "bell", color: "red", glow: 0 });
    scheduler.tick(0);
    scheduler.show("a", { type: "icon", icon: "bell", color: "red", glow: 0 });
    expect(scheduler.pending).toBe(0);
    expect(scheduler.tick(10)).toBeUndefined();
    expect(frames).toHaveLength(1);
  });

  it("coalesces an overload to the budget with nothing queued behind it", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink });
    const keys = Array.from({ length: 36 }, (_, index) => `key-${String(index)}`);
    for (const key of keys) {
      scheduler.show(key, { type: "effect", effect: ticker, params: {} });
    }

    const stepMs = 5;
    let now = 0;
    for (; now <= 1000; now += stepMs) {
      scheduler.tick(now);
    }
    const lastTick = now - stepMs;

    // The budget: one image per KEY_IMAGE_MS over the second, plus the burst
    // the scheduler may hold at the start (one frame interval's worth).
    const budget = 1000 / KEY_IMAGE_MS + MAX_BACKLOG_MS / KEY_IMAGE_MS;
    expect(frames.length).toBeLessThanOrEqual(budget);
    expect(frames.length).toBeGreaterThan(36 * 10);

    // Nothing queued: every key's latest frame is for the tick that produced
    // it, and no key is waiting with a stale frame.
    expect(scheduler.pending).toBe(0);
    for (const key of keys) {
      const last = frames.findLast((entry) => entry.key === key);
      expect(last?.frame).toEqual({ type: "text", text: String(lastTick) });
    }

    // Every image in any window of one frame interval fits that window.
    const times: number[] = [];
    const counting = createRenderScheduler({
      sink: () => {
        times.push(now);
      },
    });
    for (const key of keys) {
      counting.show(key, { type: "effect", effect: ticker, params: {} });
    }
    for (now = 0; now <= 1000; now += stepMs) {
      counting.tick(now);
    }
    for (let start = 0; start <= 1000; start += stepMs) {
      const inWindow = times.filter((time) => time >= start && time < start + MAX_BACKLOG_MS).length;
      expect(inWindow).toBeLessThanOrEqual(Math.ceil(MAX_BACKLOG_MS / KEY_IMAGE_MS) + 36);
    }
  });

  it("paces an animating key at the frame interval, not every tick", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink, frameIntervalMs: 50 });
    scheduler.show("a", { type: "effect", effect: ticker, params: {} });
    for (let now = 0; now <= 1000; now += 1) {
      scheduler.tick(now);
    }
    expect(frames).toHaveLength(21);
    expect(frames.map((entry) => entry.frame)).toContainEqual({ type: "text", text: "50" });
  });

  it("starts an effect's time at its first tick and continues it when the same description is shown again", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink, frameIntervalMs: 10 });
    scheduler.show("a", { type: "effect", effect: ticker, params: {} });
    scheduler.tick(500);
    expect(frames.at(-1)?.frame).toEqual({ type: "text", text: "0" });
    scheduler.show("a", { type: "effect", effect: ticker, params: {} });
    scheduler.tick(510);
    expect(frames.at(-1)?.frame).toEqual({ type: "text", text: "10" });
    expect(scheduler.isAnimating("a")).toBe(true);
  });

  it("restarts an effect when its parameters change", () => {
    const { frames, sink } = recordingSink();
    const blink = defineEffect({
      name: "blink",
      frame: (params: { readonly text: string }, timeMs) => ({ type: "text", text: `${params.text}@${String(timeMs)}` }),
    });
    const scheduler = createRenderScheduler({ sink, frameIntervalMs: 10 });
    scheduler.show("a", { type: "effect", effect: blink, params: { text: "x" } });
    scheduler.tick(0);
    scheduler.tick(10);
    scheduler.show("a", { type: "effect", effect: blink, params: { text: "y" } });
    scheduler.tick(20);
    expect(frames.map((entry) => entry.frame.type === "text" && entry.frame.text)).toEqual(["x@0", "x@10", "y@0"]);
  });

  it("stops animating when a still frame is shown, and after forget", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink });
    scheduler.show("a", { type: "effect", effect: ticker, params: {} });
    scheduler.tick(0);
    scheduler.show("a", { type: "text", text: "still" });
    expect(scheduler.isAnimating("a")).toBe(false);
    expect(scheduler.tick(1)).toBeUndefined();
    expect(frames.at(-1)?.frame).toEqual({ type: "text", text: "still" });

    scheduler.show("b", { type: "effect", effect: ticker, params: {} });
    scheduler.forget("b");
    expect(scheduler.isAnimating("b")).toBe(false);
    expect(scheduler.tick(2)).toBeUndefined();
  });

  it("reports when it next has something to do", () => {
    const scheduler = createRenderScheduler({ sink: () => undefined, frameIntervalMs: 50 });
    expect(scheduler.tick(0)).toBeUndefined();
    scheduler.show("a", { type: "effect", effect: ticker, params: {} });
    expect(scheduler.tick(100)).toBe(50);
    expect(scheduler.tick(120)).toBe(30);
  });

  it("throws RangeError for an imageMs or frameIntervalMs that is not positive", () => {
    const sink = (): void => undefined;
    for (const bad of [0, -1, Number.NaN]) {
      expect(() => createRenderScheduler({ sink, imageMs: bad })).toThrow(RangeError);
      expect(() => createRenderScheduler({ sink, frameIntervalMs: bad })).toThrow(RangeError);
    }
    expect(() => createRenderScheduler({ sink })).not.toThrow();
  });

  it("treats a clock that went backwards as no time passed", () => {
    const { frames, sink } = recordingSink();
    const scheduler = createRenderScheduler({ sink, imageMs: 10, frameIntervalMs: 10 });
    scheduler.show("a", { type: "text", text: "1" });
    scheduler.tick(100);
    scheduler.show("a", { type: "text", text: "2" });
    scheduler.tick(50);
    expect(frames).toHaveLength(1);
    expect(scheduler.pending).toBe(1);
  });
});
