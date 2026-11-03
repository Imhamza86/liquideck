/**
 * The secret store: where the live world reads the secrets a deck's
 * sources and action groups declare. A leaf, so the live world and the
 * polled-source machinery it drives share one contract.
 */

/**
 * Where the live world reads the secrets a source or action group declares.
 *
 * `liveWorld` reads it before each fetch, connection or run that declares
 * secrets, so a secret stored while the deck runs is used from the next
 * one. Deck code never reads a store; it is handed the values it declared.
 * The user's own store (`userSecrets` from `@liquideck/secrets`) lives
 * outside every project, so a secret is never under version control and
 * never packed into the plugin. A test hands in values of its own.
 *
 * @public
 */
export interface SecretStore {
  /**
   * The value stored under a name.
   *
   * @param name - A secret's name, as a source or group declares it: 1 to
   * 64 letters and digits starting with a letter.
   * @returns The value, or `undefined` when nothing is stored under the
   * name; the live world treats an empty value as missing. Rejects when the
   * store cannot be read. A store may reject a name that is not a secret's
   * name, as `userSecrets` does.
   */
  read(name: string): Promise<string | undefined>;

  /**
   * How a person stores a secret in this store, as a sentence for the
   * failure a missing one causes: the command to run, never a value.
   *
   * @param name - The missing secret's name.
   * @returns One sentence a person can follow to store the secret, such as
   * the command to pipe it into; it never contains a value. The live world
   * appends it to the failure for a missing secret.
   */
  howToStore(name: string): string;
}
