import type { Options } from "../types";
import createId from "../util/createId";
import toArray from "../util/toArray";

// Normalize the `secrets` option (or the SECRETS env var) into the list of keys
// this server signs and verifies with. The first one signs; all of them verify.
//
// That is what makes rotating a key different from a mass logout: put the new
// key first, deploy, and everything already signed with the old one keeps
// working. Drop the old key once a full token lifetime has passed.
//
// The env var is comma-separated, so a secret cannot contain a comma. Every way
// of generating one is comma-free (base64, base64url, hex, uuid), which is why
// this is a safe split, but a hand-written passphrase must avoid it.
//
// Empty with nothing set at all, when `fallbackSecrets` steps in.
export function resolveSecrets(option: Options["secrets"]): string[] {
  const given = option ?? globalThis.env.SECRETS?.split(",");
  return toArray(given)
    .map((one) => one?.trim())
    .filter(Boolean) as string[];
}

// A random per-process key, so development needs no configuration; `config`
// refuses it for auth in production. Generated on first use because Workers
// forbid random values while the module loads.
export function fallbackSecrets(): () => string[] {
  let list: string[] | undefined;
  return () => (list ??= [`unsafe-${createId()}`]);
}
