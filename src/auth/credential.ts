import devLog from "../boot/devLog";
import { clearOnSend } from "../http/createCookies";
import { parse } from "../util/duration";
import { decodeJwt, signJwt, verifyJwt } from "./jwt";
import ServerError from "../errors";
import type {
  AuthConfig,
  AuthMeta,
  AuthProfile,
  AuthUser,
  Context,
  Cookie,
  Strategy,
} from "../types";
import type { AuthContext } from "./types";

export const NAME = "session";

// Two axes, four names: where the credential rides, and what it holds. An
// opaque id needs somewhere to be looked up; signed data needs nowhere.
export const inCookie = (s: Strategy) => s === "session" || s === "cookie";
const isSigned = (s: Strategy) => s === "cookie" || s === "jwt";

// `sub` is the id `getUser` resolves; `user` is the whole record, already
// shaped by `toPublicUser`, for the strategies that carry it
export type Payload = {
  sub?: string;
  user?: any;
  // Signed in so a request can tell which provider it came from
  provider?: string;
  // Stamped by `signJwt` on every credential we issue
  iat: number;
  exp?: number;
};

// The same parser cookies use, so '30d', '12 hours' and '1y' all work
export function seconds(expires: string): number {
  const value = Math.round(parse(expires) ?? 0);
  if (value <= 0) throw new Error(`Invalid \`expires\`: "${expires}"`);
  return value;
}

// Whether a token even claims to be one of ours, without verifying it: three
// parts and an HS256 header. Structure only, so nothing attacker-controlled is
// read out of it.
const looksLikeOurs = (token: string): boolean =>
  decodeJwt(token)?.header?.alg === "HS256";

// The shape every auth cookie shares; only the value and lifetime differ.
export const authCookie = (
  ctx: Context,
  value: string,
  expires: string,
): Cookie => ({
  value,
  path: "/",
  domain: ctx.app.settings.auth?.domain,
  expires,
  httpOnly: true,
  secure: ctx.platform.production,
  sameSite: "Lax",
});

export const bearer = (ctx: AuthContext): string | undefined => {
  const header = ctx.headers.authorization as string | undefined;
  if (!header) return;
  const [type, token] = header.trim().split(" ");
  // Another scheme (Basic, a proxy's) is not ours to police: no credential
  if (type?.toLowerCase() !== "bearer") return;
  // `Bearer` with nothing after it is a client that meant to send one
  if (!token) throw ServerError.AUTH_INVALID_HEADER({ type });
  return token;
};

// Read the strategy's carrier. A missing credential is anonymous. A broken
// one splits by carrier: cookies arrive ambiently (stale, another app on
// localhost, an expired login), so a bad cookie is just signed out; a bearer
// token was attached deliberately, so a bad one is a 401 the client must see.
export async function read(
  ctx: AuthContext,
  strategy: Strategy,
): Promise<Payload | undefined> {
  const token = inCookie(strategy) ? ctx.cookies[NAME] : bearer(ctx);
  if (!token) return;
  const payload = await verifyJwt(token, ctx.options.secrets);
  // One issued under another strategy holds the wrong thing: a copy of the user
  // that nothing can revoke, or an id with no user in it
  const holds = isSigned(strategy) ? payload?.user : payload?.sub;
  if (!payload || !holds) {
    if (!inCookie(strategy)) throw ServerError.AUTH_INVALID_TOKEN();
    // Nothing can ever make this cookie verify again (a rotated secret, an
    // upgrade, another app on the same host), so clear it instead of failing
    // the same way on every future request.
    clearOnSend(ctx, NAME);
    // One of these has a fix, and it is the one worth naming. Never log the
    // token or its claims: unverified, they are attacker-controlled.
    devLog(
      "auth",
      payload
        ? `discarded a session cookie that the \`${strategy}\` strategy did not issue`
        : looksLikeOurs(token)
          ? "discarded a session cookie signed with a key that is not in " +
            "SECRETS. If you rotated it, keep the previous value: " +
            "secrets: [current, previous]"
          : "discarded a session cookie that was not issued by this app",
    );
    return;
  }
  return payload as Payload;
}

// The credential's own claims, as `ctx.auth`
export const meta = (payload: Payload, strategy?: Strategy): AuthMeta => ({
  id: payload.sub,
  issuedAt: new Date(payload.iat * 1000),
  expiresAt: payload.exp ? new Date(payload.exp * 1000) : undefined,
  strategy,
  provider: payload.provider,
});

export const issue = (
  ctx: Context,
  payload: Omit<Payload, "iat" | "exp">,
  expires: string,
) => signJwt(payload, ctx.options.secrets[0], seconds(expires));

// Boot-time checks, so a bad combination fails at server() rather than at the
// first login. Callbacks are all or nothing: with none, there is no database,
// so the profile itself is signed and only the signed strategies can work.
export function validate(
  strategy: Strategy,
  expires: string,
  config: AuthConfig,
): void {
  if (!["session", "cookie", "token", "jwt"].includes(strategy)) {
    throw new Error(
      `Unknown strategy "${strategy}"; it takes 'session', 'cookie', 'token' or 'jwt'.`,
    );
  }
  seconds(expires); // a bad duration is a config error, so it fails at boot

  const { providers, onLogin, getUser, toPublicUser } = config;
  if (onLogin && !providers) {
    throw new Error(
      "`onLogin` only runs for `providers`, and there are none. With your own " +
        "login route, do it there before `login(user.id)`.",
    );
  }
  if (providers && getUser && !onLogin) {
    throw new Error(
      "`providers` with a `getUser` need an `onLogin`: something has to turn " +
        "the profile into the id that it receives.",
    );
  }
  if (onLogin && !getUser) {
    throw new Error(
      "`onLogin` needs a `getUser`: something has to resolve the id it returns.",
    );
  }
  if (isSigned(strategy)) {
    if (getUser && !toPublicUser) {
      throw new Error(
        `The \`${strategy}\` strategy signs the user into the credential, so it ` +
          "needs a `toPublicUser` to say what goes in. Signing the whole row " +
          "would publish whatever else is on it.",
      );
    }
  } else if (!getUser) {
    throw new Error(
      `The \`${strategy}\` strategy puts an id in the credential, so it needs a ` +
        "`getUser` to resolve it. With no database, use `cookie` or `jwt`.",
    );
  }
}

// The default toPublicUser: what gets signed is held and readable by the
// client, so the access token and the raw payload never leave the server.
// `provider` tells apart two providers' users that share an id.
const publicProfile = ({
  id,
  provider,
  email,
  emailVerified,
  name,
  username,
  avatar,
}: AuthProfile): AuthUser => ({
  id,
  provider,
  email,
  emailVerified,
  name,
  username,
  avatar,
});

// What the credential carries for an id of the app: the id itself or, for the
// signed strategies, the public user it resolves to
export async function idPayload(
  { getUser, toPublicUser }: AuthConfig,
  strategy: Strategy,
  ctx: Context,
  id: string,
) {
  if (!isSigned(strategy)) return { sub: id };
  const user = await getUser!(id, ctx);
  if (user === undefined || user === null) {
    // Signing an empty credential would look like a successful login
    // that leaves them anonymous everywhere
    throw new Error(`getUser returned nothing for the id "${id}" signing in`);
  }
  return { user: await toPublicUser!(user) };
}

// The same after a provider's login. With no callbacks there is no database,
// and the profile itself is what gets signed.
export async function credentialPayload(
  config: AuthConfig,
  strategy: Strategy,
  ctx: Context,
  profile: AuthProfile,
) {
  const { onLogin, getUser } = config;
  if (!getUser) return { user: publicProfile(profile) };
  const id: string | number | undefined = await onLogin!(profile, ctx);
  if (id === undefined || id === null) {
    throw new Error("`onLogin` must return the id the credential points at");
  }
  return idPayload(config, strategy, ctx, String(id));
}
