/** Values read during a mount must not reach its runtime log lines. */
import { readFileSync } from "node:fs";
import { format } from "node:util";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { action, defineActions, defineFeed, defineKeptSource, defineSource, key, liveWorld, mountDeck } from "../../src/index.js";
import { scrubberOf } from "../../src/source-client.js";
import { logSink, recordLogSecret } from "../../src/log-sink.js";
import { MONDAY, flush, later, oneKey, onePage, storeWith } from "./helpers.js";

describe("runtime log protection", () => {
  it("ignores empty values when matching", () => {
    expect(scrubberOf({ empty: "" }).text("ordinary text")).toBe("ordinary text");
  });

  it("scrubs the text rendered when the log callback throws", () => {
    const world = liveWorld();
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sink = logSink(world, { log: () => {
      // A log callback may throw any value, including one the console quotes.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw ["\n"];
    } });
    try {
      recordLogSecret(world, "token", "\\n");
      sink.write("a diagnostic");
      expect(output).toHaveBeenCalled();
      expect(format(...output.mock.calls[0] ?? [])).not.toContain("\\n");
    } finally {
      sink.close();
      output.mockRestore();
    }
  });

  it("reports a late callback error using the values read before stop", () => {
    const world = liveWorld();
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sink = logSink(world, {});
    try {
      recordLogSecret(world, "token", "fixture-token");
      sink.close();
      sink.report(new Error("late failure fixture-token"));
      expect(output).toHaveBeenCalled();
      expect(format(...output.mock.calls[0] ?? [])).toContain("late failure");
      expect(format(...output.mock.calls[0] ?? [])).not.toContain("fixture-token");
    } finally {
      sink.close();
      output.mockRestore();
    }
  });

  it("logs a save failure after stop without exposing the secrets read during the mount", async () => {
    const token = 'fixture-tok"en';
    const save = Promise.withResolvers<undefined>();
    const writes: string[] = [];
    const lines: string[] = [];
    const poll = defineSource({ name: "poll", shape: { n: "integer" }, secrets: ["token"], fetch: () => Promise.resolve({ n: 1 }) });
    const counter = defineKeptSource({ name: "counter", shape: { n: "integer" }, initial: { n: 0 } });
    const { update } = defineActions({ update: action(() => undefined, { expect: () => counter.patch(() => ({ n: 1 })) }) });
    const world = liveWorld({ secrets: storeWith({ token }), kept: {
      read: () => Promise.resolve(undefined),
      write: (name) => { writes.push(name); return save.promise; },
    } });
    const deck = mountDeck(onePage(), { at: MONDAY, world, log: line => lines.push(line) });
    deck.read(poll);
    deck.read(counter);
    await flush();
    deck.perform(update());
    await flush();
    expect(writes).toEqual(["counter"]);
    deck.stop();
    save.reject(new Error(`disk refused ${token} and ${JSON.stringify(token)}`));
    await flush();
    expect(lines.some(line => line.includes("counter: could not be kept: disk refused"))).toBe(true);
    expect(lines.join("\n")).not.toContain(token);
    expect(lines.join("\n")).not.toContain(JSON.stringify(token).slice(1, -1));
  });

  it.each(["stored later", "rotated"] as const)("protects values %s after a refresh", async change => {
    const old = "fixture-old-token";
    const current = "fixture-new-token";
    const values: Record<string, string> = {};
    if (change === "rotated") values["token"] = old;
    const lines: string[] = [];
    let emit: ((event: { n: number }) => void) | undefined;
    const poll = defineSource({ name: "poll", cadenceMs: 1_000, shape: { n: "integer" }, secrets: ["token"], fetch: () => Promise.resolve({ n: 1 }) });
    const push = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: connection => { emit = connection.emit; return new Promise<void>(() => undefined); } });
    const deck = mountDeck(oneKey(key({ read: view => { view.data(poll); return view.data(push); }, show: () => null })), { at: MONDAY, world: liveWorld({ secrets: storeWith(values) }), log: line => lines.push(line) });
    await flush();
    values["token"] = current;
    deck.advanceTo(later(1_000));
    await flush();
    emit?.({ n: current as unknown as number });
    if (change === "rotated") emit?.({ n: old as unknown as number });
    expect(lines.filter(line => line.includes("dropped"))).toHaveLength(change === "rotated" ? 2 : 1);
    expect(lines.join("\n")).not.toContain(current);
    expect(lines.join("\n")).not.toContain(old);
    deck.stop();
  });

  it.each(["polled", "pushed"] as const)("protects a %s callback failure", async kind => {
    const token = 'dummy-tok"en';
    const lines: string[] = [];
    const poll = defineSource({ name: "poll", shape: { n: "integer" }, secrets: ["token"], fetch: ({ secrets }) => { throw new Error(`failure ${secrets.token}`); } });
    const push = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, secrets: ["token"], connect: ({ secrets }) => { throw new Error(`failure ${secrets.token}`); } });
    const deck = mountDeck(oneKey(key({ read: view => kind === "polled" ? view.data(poll) : view.data(push), show: () => null })), { at: MONDAY, world: liveWorld({ secrets: storeWith({ token }) }), log: line => lines.push(line) });
    await flush();
    expect(lines.join("\n")).toContain("failure");
    expect(lines.join("\n")).not.toContain(token);
    deck.stop();
  });

  it.each(["polled", "pushed"] as const)("protects an escaped value in a %s shape violation", async kind => {
    const token = 'dummy-tok"en';
    const lines: string[] = [];
    const poll = defineSource({ name: "poll", shape: { n: "integer" }, secrets: ["token"], fetch: ({ secrets }) => Promise.resolve({ n: secrets.token as unknown as number }) });
    const push = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, secrets: ["token"], connect: ({ secrets, emit }) => { emit({ n: secrets.token as unknown as number }); return new Promise<void>(() => undefined); } });
    const deck = mountDeck(oneKey(key({ read: view => kind === "polled" ? view.data(poll) : view.data(push), show: () => null })), { at: MONDAY, world: liveWorld({ secrets: storeWith({ token }) }), log: line => lines.push(line) });
    await flush();
    expect(lines.join("\n")).toContain("expected an integer");
    expect(lines.join("\n")).not.toContain(token);
    expect(lines.join("\n")).not.toContain(JSON.stringify(token).slice(1, -1));
    deck.stop();
  });

  it("keeps all runtime output behind its log sink", () => {
    const runtime = readFileSync(new URL("../../src/runtime.ts", import.meta.url), "utf8");
    const file = ts.createSourceFile("runtime.ts", runtime, ts.ScriptTarget.Latest, true);
    const directWriters: string[] = [];
    const logAssignments: string[] = [];
    function visit(node: ts.Node): void {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === "console" || (node.expression.text === "options" && node.name.text === "log"))) directWriters.push(node.getText(file));
      if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === "console" || (node.expression.text === "options" && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text === "log"))) directWriters.push(node.getText(file));
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && node.left.getText(file) === "this.log") logAssignments.push(node.right.getText(file));
      ts.forEachChild(node, visit);
    }
    visit(file);
    expect(directWriters).toEqual([]);
    expect(logAssignments).toEqual(["line => { sink.write(line); }"]);
  });
});
