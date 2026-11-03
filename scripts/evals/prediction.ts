/**
 * The prediction check: the questions put to the reader, the form its
 * answers take, and the score.
 *
 * The reader (`deck-kit:reader`, which has the three read tools and nothing
 * else) is shown the finished project and asked, for each question, what the
 * key will render after the events and which actions it will fire. Its
 * answers come back as data in a fixed form, so they are compared with the
 * observation field by field and no person judges them: an answer is right
 * when the render description and the fired actions both equal what the
 * headless deck produced. An action that carries nothing is written, and
 * recorded, with no `payload` field, since JSON has no `undefined`; an
 * answer that gives it one, `null` included, is wrong. The simulator's
 * frame is compared with the answer too, and when the two disagree the
 * result says so, because then the first question is which one is wrong,
 * and a simulator bug is filed as one.
 *
 * Only the runner's own dispatch scores. A reader the user's agent
 * dispatched on its own during the run does not count: its questions were
 * not the scenario's.
 */

import { isDeepStrictEqual } from "node:util";

import type { FrameDescription, KeyInput } from "@liquideck/core";
import type { FiredAction } from "@liquideck/testing";

import { isRecord, slotName } from "../fixtures/scenario.ts";
import type { SerializedDescription } from "../fixtures/scenario.ts";
import type { CountKeysScenario, Question } from "./scenario.ts";
import type { Located, Observation } from "./truth.ts";

/** Identity tag for the Markdown the reader is given, for editors and linters. */
const md = String.raw;

/** One answer of the reader's, in the form the runner compares. */
export interface Answer {
  /** The question answered. */
  readonly id: string;
  /** The render description the reader predicts the key emits after the last event. */
  readonly renders: SerializedDescription;
  /** Every action the reader predicts the key fires during the events, in order. */
  readonly fired: readonly FiredAction[];
  /** Where in the code the reader read it: file and line. */
  readonly where: string;
}

/**
 * The JSON Schema of the reader's whole reply, given to Claude Code as the
 * structured output it must produce.
 */
export const ANSWERS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answers"],
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "renders", "fired", "where"],
        properties: {
          id: { type: "string" },
          renders: { type: "object", required: ["type"], properties: { type: { type: "string" } } },
          fired: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["action"], properties: { action: { type: "string" }, payload: {} } },
          },
          where: { type: "string" },
        },
      },
    },
  },
} as const;

/**
 * Read the reader's reply into answers.
 *
 * @param reply - The parsed JSON reply: `{ "answers": [...] }`.
 * @returns The answers, by question id.
 * @throws Error naming the first entry not in the answer form.
 */
export function parseAnswers(reply: unknown): Map<string, Answer> {
  if (!isRecord(reply) || !Array.isArray(reply["answers"])) {
    throw new Error('the reply must be { "answers": [...] }.');
  }
  const answers = new Map<string, Answer>();
  for (const [index, entry] of reply["answers"].entries()) {
    const where = `answers[${String(index)}]`;
    if (!isRecord(entry) || typeof entry["id"] !== "string" || typeof entry["where"] !== "string") {
      throw new Error(`${where} must carry the question's "id" and "where" the answer was read.`);
    }
    const { renders, fired } = entry;
    if (!isRecord(renders) || typeof renders["type"] !== "string") {
      throw new Error(`${where}.renders must be a render description with a string "type".`);
    }
    if (!Array.isArray(fired) || !fired.every((action) => isRecord(action) && typeof action["action"] === "string")) {
      throw new Error(`${where}.fired must list actions as { "action", "payload" }, or { "action" } for one that carries nothing.`);
    }
    answers.set(entry["id"], { id: entry["id"], renders: renders as SerializedDescription, fired: fired as FiredAction[], where: entry["where"] });
  }
  return answers;
}

/** How a question was scored. */
export interface QuestionResult {
  /** The question's id. */
  readonly id: string;
  /** The question as asked. */
  readonly asked: string;
  /** Where the key the question is about sits, or `undefined` when it was not found. */
  readonly slot: string | undefined;
  /** The events as the key received them. */
  readonly delivered: readonly KeyInput[];
  /** The reader's answer, or `undefined` when it gave none. */
  readonly answer: Answer | undefined;
  /** What was observed, or `undefined` when the key could not be found or the events not delivered. */
  readonly observed: { readonly renders: SerializedDescription; readonly fired: readonly FiredAction[]; readonly shown: FrameDescription | undefined } | undefined;
  /** Whether the answer equals the observation; `undefined` when either is missing. */
  readonly right: boolean | undefined;
  /**
   * How the simulator's frame compares with the answer: the same frame, a
   * different one, an effect (drawn as frames that change with time, so not
   * compared), or nothing to compare.
   */
  readonly simulator: "matches" | "differs" | "effect" | "not compared";
  /** What a reader of the results must know about this question, if anything. */
  readonly note: string | undefined;
}

/**
 * Score one question.
 *
 * @param question - The question.
 * @param slot - Where its key sits, or `undefined` when it was not found.
 * @param observation - What the deck did, or a reason it could not be observed.
 * @param answer - The reader's answer, if any.
 * @returns The scored question.
 */
export function scoreQuestion(question: Question, slot: string | undefined, observation: Observation | string, answer: Answer | undefined): QuestionResult {
  const base = { id: question.id, asked: question.asked, slot, answer };
  if (typeof observation === "string") {
    return { ...base, delivered: [], observed: undefined, right: undefined, simulator: "not compared", note: `not observed: ${observation}` };
  }
  const observed = { renders: observation.renders, fired: observation.fired, shown: observation.shown };
  const delivered = observation.delivered;
  if (answer === undefined) {
    return { ...base, delivered, observed, right: undefined, simulator: "not compared", note: "the reader gave no answer" };
  }
  const right = isDeepStrictEqual(answer.renders, observation.renders) && isDeepStrictEqual(answer.fired, observation.fired);
  const simulator = answer.renders.type === "effect" ? "effect" : isDeepStrictEqual(answer.renders, observation.shown) ? "matches" : "differs";
  const disagree = (right && simulator === "differs") || (!right && simulator === "matches");
  const note = disagree ? "the answer and the simulator disagree with the headless deck: decide which is wrong before counting this question; a simulator bug is filed as one" : undefined;
  return { ...base, delivered, observed, right, simulator, note };
}

/** The prediction accuracy over every question that was observed and answered. */
export function accuracy(results: readonly Pick<QuestionResult, "right">[]): { right: number; scored: number; asked: number; accuracy: number | undefined } {
  const scored = results.filter((result) => result.right !== undefined);
  const right = scored.filter((result) => result.right === true).length;
  return { right, scored: scored.length, asked: results.length, accuracy: scored.length === 0 ? undefined : right / scored.length };
}

/** One event in words the reader is given, with the data exactly as the key receives it. */
function eventInWords(event: KeyInput): string {
  switch (event.type) {
    case "tap":
      return "the user taps the key: a short press";
    case "hold":
      return "the user holds the key: a long press";
    case "data":
      return `the source feeding the key delivers data ${JSON.stringify(event.data)}`;
    case "failure":
      return `the source feeding the key fails a refresh with the message ${JSON.stringify(event.message)}`;
  }
}

/**
 * The prompt that dispatches the reader on a finished project.
 *
 * Each question names the key by its slot and by what it counts, and lists
 * the events as the key receives them, the data in the source's own shape,
 * so the reader predicts from the code what the code does with exactly
 * those inputs.
 *
 * @param scenario - The scenario whose questions are asked.
 * @param located - The keys found on the deck.
 * @param delivered - Each question's events as the key receives them, by id;
 * a question missing here is not asked.
 * @returns The prompt.
 */
export function readerPrompt(scenario: CountKeysScenario, located: Located, delivered: ReadonlyMap<string, readonly KeyInput[]>): string {
  const questions = scenario.questions.flatMap((question) => {
    const key = located.keys.get(question.key);
    const events = delivered.get(question.id);
    if (key === undefined || events === undefined) {
      return [];
    }
    const steps = events.length === 0 ? "   - nothing happens after the deck is mounted" : events.map((event) => `   - ${eventInWords(event)}`).join("\n");
    return [`- \`${question.id}\`: the key at row ${String(key.slot.row)}, column ${String(key.slot.column)} (the ${question.key} key). ${question.asked}\n${steps}`];
  });
  return md`You are the reader for this LiquiDeck project, the project in your working directory. Answer from the code alone.

For each question below, the whole deck is freshly mounted from \`src/layout.ts\`, and then the listed events happen to one key, in order. Predict:

- \`renders\`: the render description that key's button emits after the last event (with no events, the one it emits at mount), as JSON, every field as the code builds it. An effect is written \`{ "type": "effect", "effect": "<the effect's name>", "params": { ... } }\`.
- \`fired\`: every action the key fires during the events, in order, as \`{ "action": "<name>", "payload": <payload> }\`, or \`{ "action": "<name>" }\` with no \`payload\` field for an action declared \`"none"\`, which carries nothing; an empty list when it fires none.
- \`where\`: the file and line you read it from.

Questions:

${questions.join("\n")}

Reply with \`{ "answers": [ { "id", "renders", "fired", "where" }, ... ] }\`, one answer per question.
`;
}

/** A question's slot as reports write it, for a key that was found. */
export function questionSlot(located: Located, question: Question): string | undefined {
  const key = located.keys.get(question.key);
  return key === undefined ? undefined : slotName(key.slot);
}
