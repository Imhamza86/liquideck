/**
 * The deck viewer drives the running deck through the surface contract as
 * the device would: a key or knob going down and coming up are two inputs
 * the deck times itself, so a short press taps and a long one holds; wheel
 * ticks within one grid interval reach the deck as one turn; a click on a
 * slice is a touch; a page button is the device flipping. It draws each
 * control from the frames the deck hands back, an unchanged control left
 * alone, and comes back on the frame tick only while something moves. The
 * document is a stand-in with the few DOM operations the viewer uses, since
 * the viewer's work is in the wiring, not the browser.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events — the pointer events the viewer listens for
 */
import { describe, expect, it } from "vitest";

import { Breathe, FRAME_MS, HOLD_MS, Lines, STREAM_DECK_PLUS_XL, Words, at, defineDeck, dial, key, page, state, type Message, type World } from "@liquideck/core";

import { mountDeckViewer } from "../src/deck-viewer.js";

/** A world nothing comes back from: runs resolve to nothing, fetches and connections stay open. */
const nowhere: World = {
  perform: () => Promise.resolve(undefined),
  fetch: () => new Promise(() => undefined),
  connect: () => new Promise(() => undefined),
};

/** A listener the stand-in document registers, by event type. */
type Listener = (event: FakeEvent) => void;

/** The event a test delivers: what the viewer reads from a pointer, wheel or click event. */
interface FakeEvent {
  readonly pointerId?: number;
  readonly deltaY?: number;
  preventDefault?: () => void;
}

/**
 * An element of the stand-in document: the attributes, children, data,
 * style and listeners the viewer touches, and nothing else.
 */
class FakeElement {
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Listener[]>();
  className = "";
  textContent = "";
  type = "";
  captured: number | undefined;
  /** The element's laid-out size, which only a browser knows; a test sets it. */
  offsetWidth = 0;
  offsetHeight = 0;
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;

  constructor(tagName: string, ownerDocument: FakeDocument) {
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children.splice(0, this.children.length, ...nodes);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  setPointerCapture(pointerId: number): void {
    this.captured = pointerId;
  }
  /** Deliver an event to this element's listeners, as the browser would. */
  fire(type: string, event: FakeEvent = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ preventDefault: () => undefined, ...event });
  }
  /** Every element under this one, this one first. */
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((child) => child.all())];
  }
}

/** The stand-in document: makes elements, holds a head, finds nothing by selector. */
class FakeDocument {
  readonly head = new FakeElement("head", this);
  /** The window's width, as `documentElement.clientWidth` reports it; a test sets it. */
  readonly documentElement = { clientWidth: 1600 };
  private readonly resizers = new Set<() => void>();
  readonly defaultView = {
    addEventListener: (type: string, listener: () => void): void => {
      if (type === "resize") this.resizers.add(listener);
    },
    removeEventListener: (type: string, listener: () => void): void => {
      if (type === "resize") this.resizers.delete(listener);
    },
  };
  /** Resize the window to a width and tell its listeners, as the browser does. */
  resizeTo(width: number): void {
    this.documentElement.clientWidth = width;
    for (const listener of this.resizers) listener();
  }
  /** How many listeners the window has for `resize`. */
  resizeListeners(): number {
    return this.resizers.size;
  }
  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }
  querySelector(): null {
    return null;
  }
}

/** A key with a counter: shows the count, a tap adds one, a hold resets. */
function counterKey() {
  const count = state({ initial: 0, on: { bump: (n: number) => n + 1, reset: () => 0 } });
  return key({ read: (view) => view.state(count), show: (n) => <Words text={String(n)} />, tap: count.bump(), hold: count.reset() });
}

/** A dial with a counter: shows what it was turned by, a turn adds the ticks, a press adds one, a touch resets. */
function counterDial() {
  const turned = state({ initial: 0, on: { add: (n: number, { payload }: Message<number>) => n + payload, reset: () => 0 } });
  return dial({
    read: (view) => view.state(turned),
    show: (n) => <Lines lines={[String(n)]} />,
    turn: (ticks) => turned.add(ticks),
    press: () => turned.add(1),
    tap: () => turned.reset(),
  });
}

/** A key that is always moving: a label breathing. */
const spinning = key({ show: () => <Breathe period={2000}><Words text="x" /></Breathe> });

/** The pending timers the viewer set, fired by the test. */
function fakeTimers() {
  let next = 0;
  const pending = new Map<number, { readonly fire: () => void; readonly ms: number }>();
  return {
    setTimer: (fire: () => void, ms: number): (() => void) => {
      const id = next++;
      pending.set(id, { fire, ms });
      return () => { pending.delete(id); };
    },
    /** The delays of the timers still pending. */
    delays: () => [...pending.values()].map(({ ms }) => ms),
    /** Fire every pending timer, in the order set. */
    fire: () => {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, { fire }] of due) fire();
    },
  };
}

/** Mount a deck into a stand-in page, with the clock and timers in the test's hands. */
function shown(deck: Parameters<typeof mountDeckViewer>[1]) {
  const doc = new FakeDocument();
  const root = doc.createElement("main");
  const clock = { now: 1_700_000_000_000 };
  const timers = fakeTimers();
  const logged: string[] = [];
  const viewer = mountDeckViewer(root as unknown as HTMLElement, deck, {
    world: nowhere,
    now: () => clock.now,
    setTimer: timers.setTimer,
    log: (line) => { logged.push(line); },
  });
  const elements = root.all();
  const find = (match: (element: FakeElement) => boolean): FakeElement => {
    const found = elements.find(match);
    if (found === undefined) throw new Error("no such element");
    return found;
  };
  return {
    viewer,
    clock,
    timers,
    logged,
    key: (row: number, column: number) => find((e) => e.dataset["row"] === String(row) && e.dataset["column"] === String(column)),
    knob: (dial: number) => find((e) => e.dataset["dial"] === String(dial)),
    slice: (dial: number) => find((e) => e.dataset["slice"] === String(dial)),
    pageButton: (name: string) => find((e) => e.dataset["page"] === name),
    /** Press and release a key or knob, with `ms` between, as the pointer would. */
    press: (element: FakeElement, ms = 0) => {
      element.fire("pointerdown", { pointerId: 7 });
      clock.now += ms;
      element.fire("pointerup", { pointerId: 7 });
    },
  };
}

const twoPages = () =>
  defineDeck({
    device: STREAM_DECK_PLUS_XL,
    pages: [page("a", [at(0, 0, counterKey())]), page("b", [at(0, 0, key({ show: () => <Words text="b" /> }))])],
    dials: { 2: counterDial() },
  });

describe("the deck viewer", () => {
  it("lays the device out from the deck and draws every control from the first frame", () => {
    const { viewer, timers, key: keyAt, slice, pageButton } = shown(twoPages());
    expect(timers.delays()).toEqual([0]);
    expect(keyAt(0, 0).style["backgroundImage"]).toBeUndefined();
    timers.fire();
    expect(keyAt(0, 0).style["backgroundImage"]).toMatch(/^url\("data:image\/svg\+xml;base64,/);
    expect(keyAt(3, 8).style["backgroundImage"]).toMatch(/^url\("data:image\/svg\+xml;base64,/);
    expect(slice(2).style["backgroundImage"]).toMatch(/^url\("data:image\/svg\+xml;base64,/);
    expect(pageButton("a").getAttribute("aria-pressed")).toBe("true");
    expect(pageButton("b").getAttribute("aria-pressed")).toBe("false");
    expect(viewer.deck.key(0, 0).texts).toEqual(["0"]);
  });

  it("passes a short press on as a tap and a long one as a hold, the deck timing them, and redraws only the key that changed", () => {
    const { viewer, timers, key: keyAt, press } = shown(twoPages());
    timers.fire();
    const before = keyAt(0, 0).style["backgroundImage"];
    const still = keyAt(3, 8).style["backgroundImage"];
    press(keyAt(0, 0), HOLD_MS - 1);
    expect(keyAt(0, 0).captured).toBe(7);
    expect(viewer.deck.key(0, 0).texts).toEqual(["1"]);
    expect(timers.delays()).toEqual([0]);
    timers.fire();
    expect(keyAt(0, 0).style["backgroundImage"]).not.toBe(before);
    expect(keyAt(3, 8).style["backgroundImage"]).toBe(still);
    press(keyAt(0, 0), HOLD_MS);
    expect(viewer.deck.key(0, 0).texts).toEqual(["0"]);
  });

  it("gathers wheel ticks within one grid interval into one turn, and passes a knob's press and a slice's click on", () => {
    const { viewer, timers, knob, slice } = shown(twoPages());
    timers.fire();
    const wheel = knob(2);
    wheel.fire("wheel", { deltaY: 53 });
    wheel.fire("wheel", { deltaY: 120 });
    wheel.fire("wheel", { deltaY: -4 });
    expect(viewer.deck.dial(2).texts).toEqual(["0"]);
    expect(timers.delays()).toEqual([50]);
    timers.fire();
    expect(viewer.deck.dial(2).texts).toEqual(["1"]);
    wheel.fire("pointerdown", { pointerId: 1 });
    wheel.fire("pointerup", { pointerId: 1 });
    expect(viewer.deck.dial(2).texts).toEqual(["2"]);
    slice(2).fire("click");
    expect(viewer.deck.dial(2).texts).toEqual(["0"]);
  });

  it("flips the deck's page from a page button and marks the page showing", () => {
    const { viewer, timers, pageButton, key: keyAt } = shown(twoPages());
    timers.fire();
    pageButton("b").fire("click");
    expect(viewer.deck.page).toBe("b");
    timers.fire();
    expect(pageButton("b").getAttribute("aria-pressed")).toBe("true");
    expect(pageButton("a").getAttribute("aria-pressed")).toBe("false");
    expect(viewer.deck.key(0, 0).texts).toEqual(["b"]);
    expect(keyAt(0, 0).style["backgroundImage"]).toMatch(/^url\("data:/);
  });

  it("comes back on the frame tick while something moves, and waits for what is next due while nothing does", () => {
    const moving = shown(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("a", [at(1, 1, spinning)])] }));
    moving.timers.fire();
    expect(moving.timers.delays()).toEqual([FRAME_MS]);
    const stillDeck = shown(twoPages());
    stillDeck.timers.fire();
    expect(stillDeck.timers.delays()).toEqual([]);
  });

  it("logs what the deck refuses at a press and goes on, and stops drawing once stopped", () => {
    const refusing = key({ show: () => <Words text="x" />, tap: () => { throw new Error("no"); } });
    const { viewer, timers, logged, key: keyAt, press } = shown(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("a", [at(0, 0, refusing)])] }));
    timers.fire();
    press(keyAt(0, 0));
    expect(logged).toEqual(["A key coming up was refused"]);
    viewer.stop();
    expect(timers.delays()).toEqual([]);
    press(keyAt(0, 0));
    expect(timers.delays()).toEqual([]);
  });
});

describe("the deck viewer in a window narrower than the device", () => {
  /**
   * Mount in a window `width` px wide, then lay the frame out `natural` px by
   * `height` px, as a browser does once the frame is in the page, and tell
   * the viewer the window resized so it measures.
   */
  function inWindow(width: number, natural = 1500, height = 700) {
    const doc = new FakeDocument();
    doc.documentElement.clientWidth = width;
    const root = doc.createElement("main");
    const timers = fakeTimers();
    const viewer = mountDeckViewer(root as unknown as HTMLElement, twoPages(), { world: nowhere, setTimer: timers.setTimer });
    const all = root.all();
    const frame = all.find((e) => e.className === "liquideck-deck");
    const fit = all.find((e) => e.className === "liquideck-fit");
    if (frame === undefined || fit === undefined) throw new Error("the frame or its fit box was not drawn");
    frame.offsetWidth = natural;
    frame.offsetHeight = height;
    doc.resizeTo(width);
    return { doc, viewer, frame, fit };
  }

  it("shrinks the whole frame to the window's width, keeping its proportions, and sizes the page to what is drawn", () => {
    const { frame, fit } = inWindow(1000);
    // Window 1000 px, frame 1500 x 700: one scale of 1000/1500 on both axes.
    expect(frame.style["transform"]).toBe(`scale(${String(1000 / 1500)})`);
    expect(Number.parseFloat(fit.style["width"] ?? "")).toBeCloseTo(1000, 6);
    expect(Number.parseFloat(fit.style["height"] ?? "")).toBeCloseTo(700 * (1000 / 1500), 6);
  });

  it("leaves the frame at its natural size when the window is wide enough, and never enlarges it", () => {
    const { doc, frame, fit } = inWindow(1600);
    doc.resizeTo(2400);
    expect(frame.style["transform"]).toBe("");
    expect(fit.style["width"]).toBe("1500px");
    expect(fit.style["height"]).toBe("700px");
  });

  it("follows the window: narrower, then wide again", () => {
    const { doc, frame } = inWindow(1600);
    doc.resizeTo(750);
    expect(frame.style["transform"]).toBe("scale(0.5)");
    doc.resizeTo(1800);
    expect(frame.style["transform"]).toBe("");
  });

  it("draws at natural size where nothing can be measured, as a page not yet laid out", () => {
    const { frame } = inWindow(1000, 0, 0);
    expect(frame.style["transform"]).toBeUndefined();
  });

  it("stops listening for the window's resize once stopped", () => {
    const { doc, viewer } = inWindow(1000);
    expect(doc.resizeListeners()).toBe(1);
    viewer.stop();
    expect(doc.resizeListeners()).toBe(0);
  });
});
