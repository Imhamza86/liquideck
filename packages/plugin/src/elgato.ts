/**
 * The real deck behind the {@link DeckSdk} seam: `@elgato/streamdeck`.
 *
 * This is the one module in the repository that reads from the Elgato SDK's
 * event stream and sends it commands. It narrows the SDK to what the adapter
 * needs: it forwards appear, disappear, key-down, key-up, dial-rotate,
 * dial-down and dial-up events for the plugin's own action, with the app's
 * context id and coordinates, and it sets a key's image or a dial's
 * strip-slice image by context. Everything else the SDK offers (settings,
 * property inspectors, strip taps, profiles) is out of reach of the adapter
 * on purpose, so the adapter stays provable against the fake.
 */

import type { WillAppearEvent, streamDeck } from "@elgato/streamdeck";

import { SLICE_IMAGE_KEY } from "./manifest.js";
import type { DeckListeners, DeckSdk, SlotController } from "./sdk.js";

/** The SDK's entry object, as `@elgato/streamdeck` exports it by default. */
export type StreamDeck = typeof streamDeck;

/**
 * The one thing the adapter does to a visible key: set its image.
 *
 * The SDK's `KeyAction` satisfies this; keeping only this shape means the
 * registry below never depends on the SDK's settings generics.
 */
interface ImageTarget {
  setImage(image: string): Promise<void>;
}

/**
 * The one thing the adapter does to a visible dial: set its slice's image,
 * through the pixmap item of the slice layout the manifest names.
 *
 * The SDK's `DialAction` satisfies this.
 */
interface FeedbackTarget {
  setFeedback(feedback: Record<string, string>): Promise<void>;
}

/**
 * The controller kinds the adapter knows. The SDK also has an infobar kind
 * on the Stream Deck Neo, which no layout places anything on, so its events
 * are dropped.
 */
function controllerOf(event: WillAppearEvent): SlotController | undefined {
  const kind = event.action.controllerType;
  return kind === "Keypad" || kind === "Encoder" ? kind : undefined;
}

/**
 * The slot position an appear event carries, or `undefined` inside a
 * multi-action, where the payload has no coordinates.
 */
function coordinatesOf(event: WillAppearEvent): { readonly row: number; readonly column: number } | undefined {
  if (!("coordinates" in event.payload)) {
    return undefined;
  }
  const { row, column } = event.payload.coordinates;
  return { row, column };
}

/**
 * Wrap the Elgato SDK as a {@link DeckSdk} for one action.
 *
 * Events for other actions, should the plugin ever have any, are ignored.
 * Listening attaches to the SDK's action service, so it may happen before
 * `streamDeck.connect()`; the SDK replays nothing, so it must happen before.
 *
 * @param sdk - The `@elgato/streamdeck` entry object.
 * @param actionUuid - The manifest UUID of the action whose slots this deck
 * reports.
 * @returns A deck the adapter can mount a layout on.
 */
export function connectElgatoSdk(sdk: StreamDeck, actionUuid: string): DeckSdk {
  /** The SDK's handle for each visible key, by context, for image commands. */
  const keys = new Map<string, ImageTarget>();
  /** The SDK's handle for each visible dial, by context, for feedback commands. */
  const dials = new Map<string, FeedbackTarget>();

  return {
    listen(listeners: DeckListeners) {
      sdk.actions.onWillAppear((event) => {
        if (event.action.manifestId !== actionUuid) {
          return;
        }
        const controller = controllerOf(event);
        if (controller === undefined) {
          return;
        }
        if (event.action.isKey()) {
          keys.set(event.action.id, event.action);
        } else if (event.action.isDial()) {
          dials.set(event.action.id, event.action);
        }
        listeners.slotAppeared({
          context: event.action.id,
          controller,
          deviceType: event.action.device.type,
          coordinates: coordinatesOf(event),
        });
      });
      sdk.actions.onWillDisappear((event) => {
        if (event.action.manifestId !== actionUuid) {
          return;
        }
        keys.delete(event.action.id);
        dials.delete(event.action.id);
        listeners.slotDisappeared(event.action.id);
      });
      sdk.actions.onKeyDown((event) => {
        if (event.action.manifestId === actionUuid) {
          listeners.keyDown(event.action.id);
        }
      });
      sdk.actions.onKeyUp((event) => {
        if (event.action.manifestId === actionUuid) {
          listeners.keyUp(event.action.id);
        }
      });
      sdk.actions.onDialRotate((event) => {
        if (event.action.manifestId === actionUuid) {
          listeners.dialRotated(event.action.id, event.payload.ticks);
        }
      });
      sdk.actions.onDialDown((event) => {
        if (event.action.manifestId === actionUuid) {
          listeners.dialDown(event.action.id);
        }
      });
      sdk.actions.onDialUp((event) => {
        if (event.action.manifestId === actionUuid) {
          listeners.dialUp(event.action.id);
        }
      });
    },
    async setImage(context, image) {
      const key = keys.get(context);
      if (key === undefined) {
        throw new Error(`No visible key has the context ${context}.`);
      }
      await key.setImage(image);
    },
    async setFeedback(context, image) {
      const dial = dials.get(context);
      if (dial === undefined) {
        throw new Error(`No visible dial has the context ${context}.`);
      }
      await dial.setFeedback({ [SLICE_IMAGE_KEY]: image });
    },
  };
}
