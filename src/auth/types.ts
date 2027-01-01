import type { Context, Cookie } from "../types";
import type { Router } from "../router";

type Awaitable<T> = T | Promise<T>;

export type Strategy = "session" | "cookie" | "token" | "jwt";

// What every provider produces, normalised, so adding one is not a code change.
// `raw` keeps the untouched response for provider-specific fields.
export type AuthProfile = {
  provider: string;
  id: string;
  // Some providers never give one
  email?: string;
  // Only true when the provider vouches for the address; unknown is false
  emailVerified: boolean;
  name?: string;
  // The provider's handle, like GitHub's `login`, where it has one
  username?: string;
  avatar?: string;
  accessToken?: string;
  refreshToken?: string;
  raw: Record<string, any>;
};

// The profile as `ctx.user`, without a database. It is signed into a credential
// that the browser can read, so the tokens and the raw response stay out.
export type AuthUser = Omit<
  AuthProfile,
  "accessToken" | "refreshToken" | "raw"
>;

// What the credential itself asserts, with no lookup behind it. Present
// whenever a credential we can read authenticated the request, so absent for
// the function and library shapes, where there is nothing of ours to parse.
export type AuthMeta = {
  // The id given to `login()` or returned by `onLogin`, for the strategies
  // that carry it: `session` and `token`
  id?: string;
  issuedAt: Date;
  expiresAt?: Date;
  // How this particular request authenticated, when several are accepted
  strategy?: Strategy;
  // Who vouched for them: the provider they logged in with, or the issuer
  provider?: string;
};

// A verified token's payload; `sub` is the person's id at that issuer
export type AuthClaims = { sub: string } & Record<string, any>;

// Only the handshake is configured per provider; everything else is app-wide.
// Other keys are the provider's own, like the `domain` of Auth0.
export type ProviderOptions = {
  // Explicit credentials; otherwise <PROVIDER>_CLIENT_ID / _CLIENT_SECRET
  clientId?: string;
  clientSecret?: string;
  scopes?: string | string[];
  // An OIDC issuer, which makes this a generic provider: discovery finds its
  // endpoints and the id_token claims become the profile
  issuer?: string;
} & Record<string, any>;

// The object form of `redirect`; a bare target is shorthand for `login`
export type RedirectTargets = {
  login?: string | ((user: any, ctx: Context) => Awaitable<string>);
  logout?: string;
  error?: string;
};

export type RedirectOption =
  string | ((user: any, ctx: Context) => Awaitable<string>) | RedirectTargets;

// A login flow we run: the routes are mounted here, the credential is ours
export type AuthConfig<U = AuthUser> = {
  // Optional: without any, your own routes sign people in with `login()`
  providers?:
    string | readonly string[] | Record<string, string | ProviderOptions>;
  strategy?: Strategy;
  expires?: string;
  // Share the auth cookies across subdomains, like "example.com"
  domain?: string;
  redirect?: RedirectOption;
  // Once, after a handshake: store whoever this is and return the id the
  // credential points at. Refuse a login by throwing
  onLogin?: (
    profile: AuthProfile,
    ctx: Context,
  ) => Awaitable<string | number | undefined>;
  // That id back into the user. Per request for `session` and `token`, once at
  // login for `cookie` and `jwt`
  getUser?: (id: string, ctx: Context) => Awaitable<U>;
  // What gets signed into the credential, for `cookie` and `jwt`
  toPublicUser?: (user: any) => Awaitable<any>;
  // Anything of yours that should go when the credential is cleared
  onLogout?: (id: string, ctx: Context) => Awaitable<void>;
};

// A credential minted elsewhere: no routes, no client secret, no flow.
// `audience` is required, since one issuer serves many applications
export type AuthVerify<U = AuthClaims> = {
  // The OIDC issuer whose tokens this accepts, the same URL a provider would
  // take. Its keys are discovered from it and cached.
  issuer: string;
  audience: string | readonly string[];
  // Where the token rides. Defaults to `Authorization: Bearer`; name a cookie
  // when their SDK stores it there for a same-origin app
  cookie?: string;
  // Which claim carries the audience. Standard is `aud`, but Clerk uses
  // `azp` and Cognito access tokens use `client_id`. The first one present
  // is the one checked.
  audienceClaim?: string | readonly string[];
  getUser?: (id: string, ctx: Context) => Awaitable<U>;
};

// A Better Auth instance, which runs its own handshake and serves its own routes
export type AuthInstance = {
  handler: (request: Request) => Awaitable<Response>;
  api: {
    getSession: (context: { headers: Headers }) => Promise<any>;
  };
  options?: { basePath?: string } & Record<string, any>;
};

// The user on a Better Auth session, typed from the instance itself
export type InstanceUser<I> = I extends {
  api: { getSession: (...args: any[]) => infer R };
}
  ? NonNullable<Awaited<R>> extends { user: infer U }
    ? U
    : Record<string, any>
  : Record<string, any>;

// Request in, user out, for a credential we did not mint
export type AuthFunction<U = any> = (ctx: Context<any>) => Awaitable<U>;

// The names of `VENDORS`, whose users are the claims of their token
type VendorName = "clerk" | "firebase" | "gcip" | "supabase";

// The user of the string form. A plain `string`, like one from the environment,
// could be any of them, so its fields are left open
export type StringUser<T extends string> = string extends T
  ? Record<string, any>
  : T extends `${string}:${VendorName}`
    ? AuthClaims
    : AuthUser;

// The string form is `<strategy>:<provider>` and takes no callbacks, so there
// is no database: the profile itself is signed into the credential.
export type AuthOption =
  string | AuthFunction | AuthConfig<any> | AuthVerify<any> | AuthInstance;

// What an entry's `user()` may rely on. An HTTP request passes the full
// Context; a WebSocket upgrade has no request/response cycle, so it builds
// exactly this subset (see auth/socketUser.ts). An entry needing more than
// this cannot resolve socket users.
export type AuthContext = Pick<
  Context,
  "options" | "headers" | "cookies" | "platform" | "app"
> &
  Partial<Pick<Context, "auth">>;

// Every shape normalises to this: resolve a user, and optionally own routes
export type AuthEntry = {
  name: string;
  user: (ctx: AuthContext) => Promise<any>;
  domain?: string;
  // The path of the routes that other sites can post to, which protect
  // themselves in another way
  openPath?: string;
  routes?: () => Router;
  // The credential for an id of the app, for `login()`. Without a cookie, it
  // is up to the response to carry the token
  login?: (
    ctx: Context,
    id: string,
  ) => Promise<{ token: string; cookie?: Cookie }>;
};

export type AuthSettings = AuthEntry;
