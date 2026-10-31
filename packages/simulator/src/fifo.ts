/**
 * The image FIFO: how the Stream Deck app actually delivers images.
 *
 * Phase 1 (experiment 01) measured that the app pushes images to the device
 * through a single queue that costs about 1.2–1.5 ms per key image, never
 * drops an image, and gives the plugin no signal when it falls behind. A
 * plugin that sends faster than the queue drains builds a silent backlog that
 * every later image waits behind. The simulator routes every description it
 * draws through this model so that behaviour exists on the viewer too.
 *
 * Time is passed in, never read from a clock, so the model is deterministic
 * and a test can drive it with plain numbers.
 */

/**
 * One image waiting to reach the device, and when it will.
 *
 * @typeParam Image - Whatever the surface delivers, opaque to the queue.
 */
interface Queued<Image> {
  readonly image: Image;
  /** The time, in ms on the caller's clock, at which the device shows it. */
  readonly due: number;
}

/**
 * A queue that delivers images in order, one every `serviceMs`, and never
 * drops one.
 *
 * @typeParam Image - Whatever the surface delivers, opaque to the queue.
 */
export interface ImageFifo<Image> {
  /**
   * Add an image to the back of the queue.
   *
   * It is delivered `serviceMs` after the image ahead of it, or `serviceMs`
   * after `now` if the queue is empty: an idle queue still costs one service
   * time, a backlogged one costs the whole backlog.
   *
   * @param image - The image to deliver.
   * @param now - The current time in ms.
   */
  enqueue(image: Image, now: number): void;

  /**
   * Take every image whose delivery time has passed, oldest first.
   *
   * @param now - The current time in ms.
   * @returns The delivered images, in the order they were enqueued.
   */
  drain(now: number): Image[];

  /**
   * When the next image is due, in ms on the caller's clock, or `undefined`
   * when the queue is empty.
   */
  nextDue(): number | undefined;

  /** How many images are still waiting: the backlog. */
  readonly pending: number;
}

/**
 * Create an image FIFO.
 *
 * @param serviceMs - How long the device spends on one image, in ms.
 * @returns An empty queue.
 */
export function createImageFifo<Image>(serviceMs: number): ImageFifo<Image> {
  const queue: Queued<Image>[] = [];
  return {
    enqueue(image, now) {
      const last = queue.at(-1);
      const start = last === undefined ? now : Math.max(now, last.due);
      queue.push({ image, due: start + serviceMs });
    },
    drain(now) {
      let count = 0;
      while (count < queue.length && (queue[count]?.due ?? Infinity) <= now) {
        count += 1;
      }
      return queue.splice(0, count).map((entry) => entry.image);
    },
    nextDue: () => queue[0]?.due,
    get pending() {
      return queue.length;
    },
  };
}
