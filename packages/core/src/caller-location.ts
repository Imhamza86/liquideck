/** Diagnostic names for unnamed definitions: the author's file and line. */

/**
 * Locate the caller outside both this helper and the definition's module.
 *
 * @param definerUrl - The module defining the value.
 * @param fallback - The name to use when the stack has no usable call site.
 * @returns A compact file and line, without its absolute directory.
 *
 * @internal
 */
export function callerLocation(definerUrl: string, fallback: string): string {
  const excluded = [new URL(import.meta.url).pathname, new URL(definerUrl).pathname];
  const outside = (new Error().stack ?? "").split("\n").slice(1).find(line => !excluded.some(file => line.includes(file)));
  const match = outside?.match(/\(?([^()\s]+:\d+):\d+\)?\s*$/);
  return match?.[1]?.split("/").slice(-2).join("/") ?? fallback;
}
