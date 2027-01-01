# Roadmap to 1.0

Steps 3 and 4 are needed for 1.0, in order. Sizes: S, M, L.

## 3. The API to keep

- [ ] **`ctx.user` types (M).** Wrong for `jwt:clerk`, for `toPublicUser`, and for the fields that are not kept. See [user metadata](./user-metadata.md).
- [ ] **Socket types (M).** `ctx.url` and `ctx.headers` have types but do not exist, and any event name is accepted.
- [ ] **Other types (M).** Handlers can return anything, the published types need a global `JSX`, `ServerError` is not usable as a type, and `ctx.time` is optional.
- [ ] **Smaller public surface (M).** Hide internal types and `Server` fields, and `globalThis.env`.

## 4. Release

- [ ] **CI on Node and Workers (M).** The demos also test the committed `index.js`, which can be older than `src`.
- [ ] **Demos (M).** `react`, `errors` and `inference` are broken, and the plain JS ones do not start on Node.
- [ ] **Docs (M).** Deployment, coming from Express, and a changelog. The first example of the second tutorial shows its link as text, and `llms.txt` is missing options. The migration guide calls this version 2.x, and `uploads.validate` cannot see a CAPTCHA sent in the form.
- [ ] **`package.json` (S).** Add `engines`, and `zod` and `@valibot/to-json-schema` as optional peers.
- [ ] **Release candidate.** Run it in real sites on Bun and Node, with a real storage provider, before 1.0.

## After 1.0

These add to the API or fix details, so they can wait.

- [Hook arrays and plugins](./plugins.md), and [route guards](./route-guards.md).
- [A shared store for `rateLimit`](./rate-limit.md), for several servers.
- [Paths for WebSockets](./socket-paths.md), to have rooms.
- Login options for the page of the provider, like `prompt` or `allow_signup`.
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
