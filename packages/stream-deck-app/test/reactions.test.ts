/** Hosting passes the commitment lifecycle through without changing entry rules. */
import { setImmediate } from "node:timers/promises";
import { STREAM_DECK_PLUS_XL, action, at, key, defineActions, defineDeck, liveWorld, page, reaction, type Do, mountDeck } from "@liquideck/core";
import { expect, it, vi } from "vitest";
import { hostDeck, type StreamDeckApp } from "../src/index.js";
import { fakeTime } from "./fake-time.js";

/** Observe the seam while leaving real core behavior and all host getters intact. */
vi.mock("@liquideck/core", async importOriginal => {
  const actual = await importOriginal<typeof import("@liquideck/core")>();
  return { ...actual, mountDeck: vi.fn((...args: Parameters<typeof actual.mountDeck>) => {
    const mounted = actual.mountDeck(...args);
    vi.spyOn(mounted, "commitWithoutHistory"); vi.spyOn(mounted, "commit"); vi.spyOn(mounted, "detach");
    return mounted;
  }) };
});

it("draws before commitment, takes commitment's state as its baseline, and stops all later reactions", async () => {
  let on = false;
  const fired: string[] = [];
  const { light } = defineActions({ light: action(() => { fired.push("light"); }) });
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, key({ show: () => ({ type: "text", x: 72, y: 72, children: ["uncommitted picture"] }) }))])],
    reactions: [reaction({ read: (view) => { return view.now.getTime() >= 0 && on ? "on" : undefined; }, enter: light() })],
  });
  const images: string[] = [];
  let appeared: (() => void) | undefined;
  const app: StreamDeckApp = {
    listen: listeners => { appeared = () => { listeners.slotAppeared({ slot: "key", kind: "key", deviceId: "sentinel", pageIndex: 0, coordinates: { row: 0, column: 0 } }); }; },
    setKeyImage: (_slot, image) => { images.push(image); return Promise.resolve(); }, setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const time = fakeTime();
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: time.now, setTimer: time.setTimer, committed: false });
  try {
    appeared?.(); time.flush();
    expect(Buffer.from((images.at(-1) ?? "").split(",")[1] ?? "", "base64").toString("utf8")).toContain("uncommitted picture");
    on = true; time.advance(1_000); await setImmediate();
    expect(fired).toEqual([]);
    hosted.commit();
    expect(fired).toEqual([]);
    on = false; time.advance(125); await setImmediate();
    on = true; time.advance(125); await setImmediate();
    expect(fired).toEqual(["light"]);
    hosted.commit(); hosted.stop(); hosted.commit();
    on = false; time.advance(125); on = true; time.advance(125); await setImmediate();
    expect(fired).toEqual(["light"]);
  } finally { hosted.stop(); }
});


it("does not move the clock or perform work when an already-committed host is committed again", async () => {
  let now = 0;
  const fired: string[] = [];
  const { mark } = defineActions({ mark: action(() => { fired.push("mark"); }) });
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL, pages: [page("home", [])],
    reactions: [reaction({ read: view => view.now.getTime() > 0 ? "later" : undefined, enter: mark() })],
  });
  const app: StreamDeckApp = {
    listen: () => undefined, setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: () => now, setTimer: () => () => undefined });
  try {
    now = 125;
    hosted.commit(); await setImmediate();
    expect(fired).toEqual([]);
  } finally { hosted.stop(); }
});

it("detaches reactions and follow-ons while admitted run results and later input still work", async () => {
  const fired: string[] = [];
  const finish = Promise.withResolvers<Do>();
  const { mark, wait } = defineActions({
    mark: action<string>(label => { fired.push(label); }),
    wait: action(() => finish.promise),
  });
  const time = fakeTime();
  let tap = () => undefined;
  const app: StreamDeckApp = {
    listen(listeners) { listeners.slotAppeared({ slot: "key", kind: "key", deviceId: "test", pageIndex: 0, coordinates: { row: 0, column: 0 } }); tap = () => { listeners.keyUp("key"); }; },
    setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(), showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const logs: string[] = [];
  const hosted = hostDeck(app, defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, key({ show: () => null, tap: wait().whenWorked(mark("follow-on")) }))])], reactions: [reaction({ read: view => view.now.getTime(), enter: mark("reaction") })] }), { world: liveWorld(), log: line => { logs.push(line); }, now: time.now, setTimer: time.setTimer });
  try {
    tap();
    hosted.detach();
    time.advance(1_000);
    finish.resolve(mark("result")); await setImmediate();
    tap(); await setImmediate();
    expect(fired).toEqual(["result", "result"]);
    expect(logs).toContain("the follow-on of wait: not performed because the deck detached");
  } finally { hosted.stop(); }
});


it("returns the core's opaque history and forwards the identical token at commitment", async () => {
  let value = 0; const fired: number[] = [];
  const { mark } = defineActions({ mark: action<number>(n => { fired.push(n); }) });
  const read = (view: import("@liquideck/core").View) => { view.now.getTime(); return value; };
  const definition = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], reactions: [reaction({ name: "hosted", read, enter: mark })] });
  const app: StreamDeckApp = { listen: () => undefined, setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(), showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve() };
  const time = fakeTime(); const options = { world: liveWorld(), log: () => undefined, now: time.now, setTimer: time.setTimer };
  const old = hostDeck(app, definition, options);
  value = 1; time.advance(125); await setImmediate();
  const before = vi.mocked(mountDeck).mock.results.at(-1);
  const history = old.detach();
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the spy is inspected, never invoked without its receiver
  expect(before?.type === "return" ? vi.mocked(before.value.detach).mock.results.at(-1)?.value : undefined).toBe(history);
  const candidate = hostDeck(app, definition, { ...options, committed: false });
  const after = vi.mocked(mountDeck).mock.results.at(-1);
  candidate.commit(history);
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the spy is inspected, never invoked without its receiver
  expect(after?.type === "return" ? vi.mocked(after.value.commit).mock.calls.at(-1)?.[0] : undefined).toBe(history);
  // eslint-disable-next-line @typescript-eslint/unbound-method -- inspect the spy without invoking its receiver
  expect(after?.type === "return" ? vi.mocked(after.value.commit).mock.calls.at(-1) : undefined).toHaveLength(1);
  time.advance(125); await setImmediate();
  expect(fired).toEqual([1]);
  value = 2; time.advance(125); await setImmediate(); expect(fired).toEqual([1, 2]);
  old.stop(); candidate.stop();
});

it.each(["failed","timeout"] as const)("forwards an unavailable %s history distinctly",cause=>{
  const time=fakeTime();const logs:string[]=[];
  const app:StreamDeckApp={listen:()=>undefined,setKeyImage:()=>Promise.resolve(),setSliceImage:()=>Promise.resolve(),showDevicePage:()=>Promise.resolve(),alertSlot:()=>Promise.resolve()};
  const hosted=hostDeck(app,defineDeck({device:STREAM_DECK_PLUS_XL,pages:[page("home",[])],reactions:[reaction({name:"mirror",read:()=>1,enter:[]})]}),{world:liveWorld(),committed:false,log:line=>{logs.push(line);},now:time.now,setTimer:time.setTimer});
  const returned=vi.mocked(mountDeck).mock.results.at(-1);
  hosted.commitWithoutHistory(cause);
  // eslint-disable-next-line @typescript-eslint/unbound-method -- inspect arguments without invoking a detached method
  expect(returned?.type==="return"?vi.mocked(returned.value.commitWithoutHistory).mock.calls.at(-1):undefined).toEqual([cause]);
  expect(logs).toEqual([`the reaction mirror: starting fresh on push: ${cause==="failed"?"the predecessor failed":"the predecessor did not reply within its grace"}`]);
  hosted.stop();
});
