/** A declined runtime operation carries one reason across errors and log lines. */
import { diagnostic as composeDiagnostic, renderDiagnostic, type Diagnostic } from "./diagnostic.js";
import { diagnosticError, diagnosticOf } from "./diagnostic-error.js";

/** Complete text for callers, with captured value boundaries for the log when available. */
export interface Refusal {
  readonly refused: string;
  readonly diagnostic?: Diagnostic;
}

/** Keep plain text on its own path, including messages supplied by untyped JavaScript. */
export function plainRefusal(text: string): Refusal {
  return { refused: text };
}

/** Keep a forwarded error's message and recover any diagnostic it still carries. */
export function refusal(reason: string | Error | Diagnostic): Refusal {
  if (typeof reason === "string") return plainRefusal(reason);
  if (reason instanceof Error) {
    const refused = reason.message;
    const diagnostic = diagnosticOf(reason);
    return diagnostic === undefined ? plainRefusal(refused) : { refused, diagnostic };
  }
  return { refused: renderDiagnostic(reason, text => text, false), diagnostic: reason };
}

/** For logging an existing error, an attached diagnostic supplies the whole message. */
export function refusalForLog(error: Error): Refusal {
  const diagnostic = diagnosticOf(error);
  return diagnostic === undefined ? plainRefusal(error.message) : refusal(diagnostic);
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
