/**
 * The preview's dynamic import target. Re-export only the deck definition
 * so a user module's named `then` cannot absorb the import promise.
 */
export { default } from "liquideck:deck";
