import "./errors/index";
import "./boot/polyfill";

import config from "./boot/config";
import createWebsocket from "./ws/createWebsocket";
import getMachine from "./boot/getMachine";
import { markServed, warnIfUnserved } from "./boot/unserved";
import { assets, auth, openapi, preflight } from "./middle";

import { Fetchable, Node } from "./context/handlers";
import { Router } from "./router";
import ServerTest from "./ServerTest";
import type { StringUser } from "./auth/types";
import type {
  AuthConfig,
  AuthFunction,
  AuthUser,
  AuthInstance,
  InstanceUser,
  AuthClaims,
  AuthVerify,
  BunEnv,
  ContextTypes,
  Options,
  Platform,
  Settings,
} from "./types";

export class Server<C extends ContextTypes = {}> extends Router<C> {
  /** @internal */
  declare settings: Settings;
  /** @internal */
  platform: Platform;

  /** @internal */
  sockets: WebSocket[];
  /** @internal */
  websocket: any;

  port?: number;

  /** @internal Read by Bun, which refuses bodies over 128mb before our own limits run */
  maxRequestBodySize = Number.MAX_SAFE_INTEGER;

  constructor(options: Options = {}) {
    super();

    this.platform = getMachine();
    this.settings = config(options, this.platform);

    if (this.settings.port) {
      this.port = this.settings.port;
    }

    this.sockets = [];
    this.websocket = createWebsocket(this.sockets, this.handlers);

    if (this.platform.runtime === "node") {
      // A failed boot (port in use, bad listen) must surface; unawaited it
      // would vanish as an unhandled rejection out of the constructor
      Node(this).catch((error) => console.error("[server:start]", error));
    } else if (this.platform.runtime === "bun") {
      warnIfUnserved();
    }

    // Framework middleware is written against the untyped `Server`; `C` is
    // only known at the app's call site, so the wiring goes through this view.
    const app = this as unknown as Server;
    if (this.settings.cors) app.use(preflight);
    app.use(assets);

    if (this.settings.auth) {
      auth(app);
    }

    if (this.settings.openapi) {
      app.get(this.settings.openapi.path, openapi as any);
    }
  }

  // Bound fields, not methods: a runtime that plucks the handler off the app
  // (`const { fetch } = app`) still gets one that knows its server.
  fetch = (req: Request, env?: BunEnv) => {
    markServed();
    return Fetchable(this, req, env);
  };
  test = () => ServerTest(this);
}

// `ctx.user` is whatever the configured `auth` produces, so an app never
// declares a User type. Each shape has its own rule, hence the overloads: the
// user comes from `getUser` when there is one, and otherwise from what the
// credential carries (a profile for a login flow, the claims for `verify`).
// Declaring the generic explicitly still wins, for router-per-file apps.
export default function server<P>(
  options: Omit<Options, "auth"> & {
    auth: AuthConfig<any> & { toPublicUser: (user: any) => P };
  },
): Server<{ user: NonNullable<Awaited<P>> }>;
export default function server<U = AuthUser>(
  options: Omit<Options, "auth"> & { auth: AuthConfig<U> },
): Server<{ user: NonNullable<U> }>;
export default function server<T extends string>(
  options: Omit<Options, "auth"> & { auth: T },
): Server<{ user: StringUser<T> }>;
export default function server<U = AuthClaims>(
  options: Omit<Options, "auth"> & { auth: AuthVerify<U> },
): Server<{ user: NonNullable<U> }>;
export default function server<U>(
  options: Omit<Options, "auth"> & { auth: AuthFunction<U> },
): Server<{ user: NonNullable<Awaited<U>> }>;
export default function server<I extends AuthInstance>(
  options: Omit<Options, "auth"> & { auth: I },
): Server<{ user: InstanceUser<I> }>;
export default function server<C extends ContextTypes = {}>(
  options?: Options,
): Server<C>;
export default function server(options?: Options): Server<any> {
  return new Server(options);
}

export * from "./reply";
export { default as router } from "./router";
export { default as ServerError } from "./errors";
export { default as ValidationError } from "./errors/ValidationError";
export { UploadedFile } from "./body/upload";
// Only what an app writes in its own code: removing one later is a breaking change
export type {
  AuthClaims,
  AuthConfig,
  AuthMeta,
  AuthProfile,
  AuthUser,
  AuthVerify,
  Bucket,
  BucketFile,
  Context,
  ContextExtension,
  ContextTypes,
  Cookie,
  Method,
  Middleware,
  Options,
  RequestError,
  RouteOptions,
  SecurityOptions,
  SocketContext,
  UploadOptions,
} from "./types";

// The file-storage library, re-exported so there's nothing extra to install:
// `bucket` holds the storage providers (`bucket.FS`, `bucket.S3`, ...).
export { default as bucket } from "bucket";
