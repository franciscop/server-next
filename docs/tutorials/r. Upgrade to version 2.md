# Upgrade to version 2

Move your app from `server` 1.x to 2.x. Version 2 is a rewrite on top of web standards instead of Express, and it runs on Bun, Node.js and [other platforms](/documentation#platforms). The ideas are the same, but the syntax is different.

## 1. Install it

It needs Node.js 24+ or Bun:

```bash
npm install server@2
```

It's an ES module, so use `import` instead of `require()`.

## 2. Check the defaults

These changes don't show any error, so check them first:

- **`public` is off**: 1.x served `./public` automatically. Set [`public`](/documentation/options#optionspublic) to serve a folder.
- **Uploads need a destination**: 1.x wrote them to a temporary folder. Now a request with a file is refused until you set [`uploads`](/documentation/options#optionsuploads).
- **No CSRF tokens**: requests from other sites are [refused by their origin](/documentation/options#securitycsrf) instead. Remove the token from your forms, and add any other site of yours to [`cors`](/documentation/options#optionscors).
- **Options win over the environment**: in 1.x a variable like `PORT` replaced the option in `server({...})`, and now it's the opposite. Remove the option if you set it from the environment.

## 3. Chain the routes

The routes are methods of the server instead of an array, and you export it:

```js
// 1.x
const server = require('server');
const { get, post } = server.router;
server({ port: 3000 }, [
  get('/', (ctx) => 'Hello world'),
  post('/', (ctx) => `Received ${ctx.data}`),
]);

// 2.x
import server from "server";
export default server({ port: 3000 })
  .get('/', (ctx) => 'Hello world')
  .post('/', (ctx) => `Received ${ctx.body}`);
```

| 1.x | 2.x |
|-----|-----|
| `get`, `post`, `put`, `head` | same, chained: `.get('/x', fn)` |
| `del(...)` | `.delete(...)` |
| `socket(...)` | `.socket(event, fn)`, see [WebSockets](#7-replace-socketio) |
| `error('name', fn)` | the [`onError`](/documentation/options#optionsonerror) option, with the name in `error.code` |
| `sub('/prefix', ...)` | [`router()`](/documentation/router#router) and [`.use()`](/documentation/router#use), with full paths |

Only the first route that matches runs. For a check that is shared by many routes use [`.use()`](/documentation/router#use), and not a `/prefix/*` route before them. Express middleware and `server.utils.modern()` don't work, since a [middleware](/documentation/router#middleware) is now a plain `(ctx) => ...` function.

## 4. Update the context

The [context](/documentation/context) has everything about the URL in `ctx.url`, and everything that was sent in `ctx.body`:

| 1.x | 2.x |
|-----|-----|
| `ctx.data` | `ctx.body` |
| `ctx.files` | `ctx.body`, next to the text fields |
| `ctx.params` | `ctx.url.params` |
| `ctx.query` | `ctx.url.query` |
| `ctx.path` | `ctx.url.pathname` |
| `ctx.url`, a string | `ctx.url`, a `URL`. For the old string, use `ctx.url.pathname + ctx.url.search` |
| `ctx.session` | *removed*, see [the options](#6-update-the-options) |
| `ctx.log` | *removed*, use `console` |
| `ctx.secure` | *removed*, use `ctx.url.protocol` |
| `ctx.xhr` | *removed*, use `ctx.headers` |
| `ctx.req`, `ctx.res` | *removed*, read from `ctx` and [return the response](/documentation/reply) |
| `ctx.method` | same, in lowercase |
| `ctx.headers`, `ctx.cookies`, `ctx.ip`, `ctx.options` | same |

## 5. Update the replies

Return a value, or import the [reply helpers](/documentation/reply) instead of using `server.reply`:

| 1.x | 2.x |
|-----|-----|
| `send`, `json`, `redirect`, `file`, `download`, `status`, `type` | same, imported from `server` |
| `header(...)` | `headers(...)` |
| `cookie(...)` | `cookies(...)` |
| `render(view, locals)` | *removed*, import a [template engine](/documentation#templates) |
| `end()` | return a status code, like `return 200` |
| `jsonp(...)` | *removed* |

## 6. Update the options

| 1.x | 2.x |
|-----|-----|
| `port` | same |
| `public` | same, but [off by default](/documentation/options#optionspublic) |
| `secret` | [`secrets`](/documentation/options#optionssecrets), a list |
| `security` | [different settings](/documentation/options#optionssecurity) |
| `parser` | [`parser`](/documentation/options#optionsparser), with different values |
| `compress` | *removed*, use your proxy or CDN |
| `favicon` | *removed*, put a `favicon.ico` in your `public` folder |
| `session` | *removed*, use [`auth`](/documentation/options#optionsauth) for the login, and a cookie or your database for the rest |
| `views`, `engine` | *removed*, import a [template engine](/documentation#templates) |
| `socket` | *removed*, use [`.socket()`](#7-replace-socketio) |
| `log` | *removed*: errors are logged for you, and [`onResponse`](/documentation/options#optionsonresponse) can log each request |
| `express` | *removed*, there is no Express |
| `env` | *removed*, use [`ctx.platform.production`](/documentation/context#ctxplatform) |

In the environment variables, rename `SECRET` to `SECRETS`. `PORT` and `PUBLIC` are the same, and `LOG`, `VIEWS`, `ENGINE` and `FAVICON` are gone.

## 7. Replace socket.io

WebSockets are the native ones, so in the browser use `WebSocket` instead of the socket.io client:

| 1.x | 2.x |
|-----|-----|
| `socket('chat', fn)`, any event | `.socket(event, fn)`, with `'open'`, `'message'` or `'close'` |
| `ctx.socket` | `ctx.socket` |
| `ctx.data` | `ctx.body` |
| `ctx.io.emit(...)` | loop through `ctx.sockets` and call `.send()` |

There are no rooms, named events or automatic reconnection, so build the ones that you need. See [WebSockets](/documentation#websockets) and the [chat tutorial](/tutorials/d-real-time-chat-with-websockets).

## Next steps

With the app working, these could replace some of your dependencies: [`auth`](/documentation/options#optionsauth), [`uploads`](/documentation/options#optionsuploads), [`cors`](/documentation/options#optionscors), [`rateLimit`](/documentation/options#optionsratelimit) and [schemas](/documentation/router#schema-validation).
