/**
 * The display control: the action that sets the screen brightness.
 *
 * An action in the sources layer, like the audio control: a sink a flow
 * fires into, bound at the layout. The sink here is a stand-in that logs the
 * value it was given, until a client for the real display replaces it.
 */

/**
 * Set the screen brightness.
 *
 * @param value - The brightness, from 0 to 100.
 */
export function setBrightness(value: number): void {
  console.log(`display: brightness ${String(value)}`);
}
