/**
 * Object form: as ../../../deck/src/grid/per-column.ts, which this copies.
 */
import { columns } from "@liquideck/core/next";
import type { List } from "../../../model-a-deck-jsx/src/shared/sources/omnifocus.js";
import { LISTS, OPS_IN_ORDER, armedState, opKey } from "./ops.js";

const column = (list: List) => {
  const armed = armedState();
  return OPS_IN_ORDER.map((op) => opKey(list, op, armed));
};

export const perColumn = columns(0, 0, LISTS.map(column));
