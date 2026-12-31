# Roadmap to 1.0

Steps 1 to 4 are needed for 1.0, in order. Sizes: S, M, L.

## 1. Safe to put on the internet

Each of these lets a visitor get in, read, or break something they should not.

- [ ] **Guards can be skipped (S).** `/%61dmin` matches the `/admin` route, but a guard that checks `ctx.url.pathname` sees `/%61dmin`. Decode it once, for both.
- [ ] **Accounts can be merged (S).** Providers that give no email return `""`, so `upsert({ email })` puts all their users in one account. Return `undefined`, and use the provider and its id in the docs.
- [ ] **Unverified emails (S).** Entra uses `preferred_username` as the email. Fix in antarctic, and check `emailVerified` in the docs. See [emailVerified](./email-verified.md).
- [ ] **Node crash (S).** A WebSocket client that disconnects abruptly during the handshake stops the process.
- [ ] **Node WebSocket leaks (S).** Clients that disconnect cleanly stay in `ctx.sockets`, and empty fragments use unlimited memory.
- [ ] **Uploads skip the body limit (S).** The headers and field names of a multipart body are not counted.
- [ ] **Uploads to unknown URLs (S).** The files are stored, and then the answer is a `404`. Remove them, or do not read the body.
- [ ] **Logins sent from other sites (S).** With cookies, another page can submit a form to a route with `login()` and leave a visitor in the attacker's account. Refuse it by the `Sec-Fetch-Site` header, except for a `GET`, since a link in an email comes from another site.
- [ ] **Slow clients on Node (M).** Streams and WebSocket messages pile up in memory instead of waiting.
- [ ] **Hidden files (S).** `public` serves `.git/config` and `.env`. Refuse names starting with a dot, except `.well-known`.

## 2. Options that do what they say

- [ ] **`false` loses to the environment (S).** `CORS=*` enables `cors: false`; the same happens with `public` and `auth`.
- [ ] **Personal responses cached as public (S).** `cache: '1h'` sends `public` with a cookie or a signed-in user. Send `private`.
- [ ] **`parser: 'stream'` refuses bodies over 1mb (S)** when they declare their length.
- [ ] **CORS headers (S).** Browsers do not accept `*` for the headers with credentials, and it does not include `Authorization`, which a JWT needs. Send back the requested ones.
- [ ] **Provider options (M).** `prompt`, `allow_signup` and others are documented but never sent.
- [ ] **Options that do nothing (S).** `cache` on a socket, and a `body` schema on a `.get()`. Refuse them at startup, and warn when the `public` folder does not exist.
- [ ] **`fileType: '.png'` (S).** Accept a single one, not only a list.
- [ ] **`public: true` (S).** The error speaks of an invalid bucket. Name the option.
- [ ] **Logout from `fetch()` (S).** With cookies it always redirects, so it downloads the home page. Answer a `204` unless it comes from a form.
- [ ] **Unknown param types (S).** `/:id(foo)` is ignored. Refuse it at startup.
- [ ] **Routes that can never run (M).** `/users/:id` above `/users/me` hides it silently. The first match still wins, but refuse to start and say which route to move up, also across routers.
- [ ] **Unknown socket events (S).** `.socket('connected')` starts and never runs. Refuse to start, and list `open`, `message` and `close`.
- [ ] **Failed key downloads sign users out (S).** Answer an error and keep the cookie.
- [ ] **`.env` on Node (S).** The docs say it is loaded, and it is not.

## 3. The API to keep

- [ ] **Bun limits (M).** Bun cuts quiet handlers and streams after about 12s, and bodies over 128mb whatever `maxBodySize` says.
- [ ] **`onError` and `onResponse` (S).** Accept everything a route can return.
- [ ] **Rename the route option `schema` to `openapi` (S).** It sits next to four real schemas.
- [ ] **`security` names (S).** Rename `frameguard` to `frameGuard`, like `noSniff`, and remove `xssProtection`, for a filter that browsers no longer have.
- [ ] **End an event stream (S).** `sse((send, close) => {})`. It has to tell the browser first, or `EventSource` connects again.
- [ ] **API keys next to logins (M).** `auth` takes one method, so an app with a login cannot also accept keys.
- [ ] **`index.html` in `public` (S).** It is not served at `/`. Serve it, or say so in the docs.
- [ ] **`ctx.user` types (M).** Wrong for `jwt:clerk`, for `toPublicUser`, and for the fields that are not kept. See [user metadata](./user-metadata.md).
- [ ] **Socket types (M).** `ctx.url` and `ctx.headers` have types but do not exist, and any event name is accepted.
- [ ] **Other types (M).** Handlers can return anything, the published types need a global `JSX`, `ServerError` is not usable as a type, and `ctx.time` is optional.
- [ ] **Rate limiting (M).** Add `rateLimit: '100/minute'`, for the server and per route, and an optional `store`. See [rate limiting](./rate-limit.md). First in this step: nothing limits the attempts of a password login.
- [ ] **Smaller public surface (M).** Hide internal types and `Server` fields, and `globalThis.env`.

## 4. Release

- [ ] **License.** It is `UNLICENSED`, without a `LICENSE` file.
- [ ] **CI on Node and Workers (M).** The demos also test the committed `index.js`, which can be older than `src`.
- [ ] **Demos (M).** `react`, `errors` and `inference` are broken, and the plain JS ones do not start on Node.
- [ ] **Docs (M).** Deployment, coming from Express, and a changelog. The first example of the second tutorial shows its link as text, and `llms.txt` is missing options. The migration guide calls this version 2.x, and `uploads.validate` cannot see a CAPTCHA sent in the form.
- [ ] **`package.json` (S).** Add `engines`, and `zod` and `@valibot/to-json-schema` as optional peers.
- [ ] **Release candidate.** Run it in real sites on Bun and Node, with a real storage provider, before 1.0.

## After 1.0

These add to the API or fix details, so they can wait.

- [Hook arrays and plugins](./plugins.md), and [route guards](./route-guards.md).
- [Paths for WebSockets](./socket-paths.md), to have rooms.
- An option to check the `Origin` of WebSockets.
- Invalid OpenAPI output for sockets, dates and optional params.
- Bodies in `raw` mode and uploads to slow storage use more memory than needed.
- A wrong `Host` header is a 500 instead of a 400.
- Form fields named like `constructor` arrive as arrays.
- On Node, WebSockets close with code 1006, and other upgrades get no answer.

## Known limitations

Node cannot start a [Fetchable](https://fetchable.org/) default export like the other
runtimes, so `server()` listens as soon as it is called. That is why on Node there is
no `close()`, `host`, port `0` or HTTPS, stopping the process cuts the requests in
progress, and tests open a port.

This waits for a standard way to do it in Node: [the issue](https://github.com/nodejs/node/issues/63096)
and [a first prototype](https://github.com/nodejs/node/pull/67447), which has its own API
instead of `Request` and `Response`.
