/**
 * The grid with state per column: a column's three keys share one armed
 * state, so arming Tomorrow disarms Done in the same column, and columns
 * are independent.
 */
import { columns } from "@liquideck/core/next";
import type { List } from "../shared/sources/omnifocus.js";
import { LISTS, OPS_IN_ORDER, armedState, opKey } from "./ops.js";

const column = (list: List) => {
  const armed = armedState();
  return OPS_IN_ORDER.map((op) => opKey(list, op, armed));
};

export const perColumn = columns(0, 0, LISTS.map(column));
