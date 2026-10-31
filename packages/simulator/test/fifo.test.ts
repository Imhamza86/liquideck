/**
 * The image FIFO behaves like the Stream Deck app's image pipe as measured in
 * Phase 1 (`findings/01-animation-stress.md`): one image per service time, in
 * order, never dropped, and a backlog that grows silently when images arrive
 * faster than they drain.
 */
import { describe, expect, it } from "vitest";

import { createImageFifo } from "../src/fifo.js";

describe("createImageFifo", () => {
  it("delivers an image one service time after it is enqueued on an idle queue", () => {
    const fifo = createImageFifo<string>(1.35);
    fifo.enqueue("a", 100);
    expect(fifo.nextDue()).toBe(101.35);
    expect(fifo.drain(101)).toEqual([]);
    expect(fifo.drain(101.35)).toEqual(["a"]);
    expect(fifo.pending).toBe(0);
  });

  it("spaces images enqueued at the same instant one service time apart, in order", () => {
    const fifo = createImageFifo<string>(1);
    fifo.enqueue("a", 0);
    fifo.enqueue("b", 0);
    fifo.enqueue("c", 0);
    expect(fifo.drain(2)).toEqual(["a", "b"]);
    expect(fifo.pending).toBe(1);
    expect(fifo.nextDue()).toBe(3);
  });

  it("builds a backlog instead of dropping when images arrive faster than they drain", () => {
    const fifo = createImageFifo<number>(1.35);
    for (let index = 0; index < 1000; index += 1) {
      fifo.enqueue(index, 0);
    }
    expect(fifo.pending).toBe(1000);
    expect(fifo.drain(500).length).toBe(370);
    expect(fifo.pending).toBe(630);
    expect(fifo.drain(1350)).toHaveLength(630);
    expect(fifo.pending).toBe(0);
  });

  it("starts the service time from now once the queue has drained", () => {
    const fifo = createImageFifo<string>(1);
    fifo.enqueue("a", 0);
    fifo.drain(10);
    fifo.enqueue("b", 10);
    expect(fifo.nextDue()).toBe(11);
  });

  it("reports no due time when empty", () => {
    expect(createImageFifo(1).nextDue()).toBeUndefined();
  });
});
