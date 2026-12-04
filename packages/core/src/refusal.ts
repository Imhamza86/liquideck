/** A declined runtime operation carries one reason across errors and log lines. */
import { diagnostic as composeDiagnostic, renderDiagnostic, type Diagnostic } from "./diagnostic.js";
import { diagnosticError, diagnosticOf } from "./diagnostic-error.js";

/** Complete text for callers, with captured value boundaries for the log when available. */
export interface Refusal {
  readonly refused: string;
  readonly diagnostic?: Diagnostic;
}

/** A thrown proxy can reject prototype inspection, so test for an error defensively. */
export function isRefusalError(reason: unknown): reason is Error {
  try { return reason instanceof Error; }
  catch { return false; }
}

/** Capture thrown values as text before they can interrupt reporting or settlement. */
export function refusalMessage(reason: unknown): string {
  try { return String(isRefusalError(reason) ? reason.message : reason); }
  catch { return "<unprintable value>"; }
}

/** Keep a thrown value's own text for callers that use it even when the log has a diagnostic. */
export function thrownRefusal(reason: unknown): Refusal {
  const refused = refusalMessage(reason);
  const diagnostic = diagnosticOf(reason);
  return diagnostic === undefined ? { refused } : { refused, diagnostic };
}

/** Build a refusal from known text, an existing error, or a captured diagnostic. */
export function refusal(reason: string | Error | Diagnostic): Refusal {
  if (typeof reason === "string") return { refused: reason };
  if (reason instanceof Error) return thrownRefusal(reason);
  return { refused: renderDiagnostic(reason, text => text, false), diagnostic: reason };
}

/** An attached diagnostic supplies a log reason without consulting the thrown value's message. */
export function refusalForLog(reason: unknown): Refusal {
  return refusal(diagnosticOf(reason) ?? refusalMessage(reason));
}

/** Add context without collapsing the diagnostic's captured values into plain text. */
export function prefixRefusal(prefix: string, why: Refusal): Refusal {
  const refused = `${prefix}${why.refused}`;
  return why.diagnostic === undefined ? { refused } : { refused, diagnostic: composeDiagnostic(prefix, why.diagnostic) };
}

/** Give the caller the complete message and retain the diagnostic across the error boundary. */
export function refusalError(why: Refusal): Error {
  return why.diagnostic === undefined ? new Error(why.refused) : diagnosticError(why.diagnostic, () => why.refused);
}

/** Let the log sink protect and format captured values before publishing the line. */
export function logRefusal(log: (line: string | Diagnostic) => void, why: Refusal): void {
  log(why.diagnostic ?? why.refused);
}
