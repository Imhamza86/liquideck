/**
 * The audio control: the action that sets the system volume.
 *
 * This is an action, the other kind of thing in the sources layer that
 * reaches the outside world: a sink a flow fires into. It knows nothing
 * about dials; the layout binds it to the flow that drives it. The sink
 * here is a stand-in that logs the value it was given, until a client for
 * the real audio device replaces it.
 */

/**
 * Set the system volume.
 *
 * @param value - The volume, from 0 to 100.
 */
export function setVolume(value: number): void {
  console.log(`audio: volume ${String(value)}`);
}
