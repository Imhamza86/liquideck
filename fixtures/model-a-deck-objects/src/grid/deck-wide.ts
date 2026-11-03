/**
 * Object form: as ../../../deck/src/grid/deck-wide.ts, which this copies.
 */
import { columns } from "@liquideck/core/next";
import { LISTS, OPS_IN_ORDER, armedState, opKey } from "./ops.js";

const armed = armedState();

export const deckWide = columns(0, 0, LISTS.map((list) => OPS_IN_ORDER.map((op) => opKey(list, op, armed))));
