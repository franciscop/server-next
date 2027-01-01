# Protect an API with API keys

Protect a machine-to-machine API with a secret key that each caller sends in a header. We start with a single key, and then give each client their own.

## 1. The middleware

Compare the `Authorization` header against a key from the environment. Read it once at startup and throw if it's missing, so a misconfigured deploy fails at boot instead of running unprotected:

```js
import server from "@server/next";

// API_KEY=a-long-random-string in the environment
const API_KEY = process.env.API_KEY;
if (!API_KEY) throw new Error('Set the API_KEY environment variable');

const hasKey = (ctx) => ctx.headers.authorization === `Bearer ${API_KEY}`;

const requireKey = (ctx) => {
  if (!hasKey(ctx)) return 401;
};
```

Returning `401` stops the request right there; returning nothing lets it through, like any [middleware](/documentation/router#middleware).

## 2. Protect the routes

Chain it in front of the routes that need the key:

```js
export default server()
  .get('/status', () => 'ok')                       // public
  .get('/data', requireKey, () => db.data.list())   // needs the key
  .post('/data', requireKey, (ctx) => db.data.create(ctx.body));
```

Or `.use()` it once to guard every route registered after it:

```js
export default server()
  .get('/status', () => 'ok')            // public
  .use(requireKey)
  .get('/data', () => db.data.list())    // needs the key
  .post('/data', (ctx) => db.data.create(ctx.body));
```

Callers send the key as a bearer token:

```bash
curl -H "Authorization: Bearer a-long-random-string" localhost:3000/data
```

## 3. Files behind the key

Uploaded files are stored while the request is being read, before any middleware runs. To refuse them earlier, check the key in [`uploads.validate`](/documentation/options#optionsuploads) too:

```js
export default server({
  uploads: { bucket: './uploads', validate: hasKey },
})
  .post('/files', requireKey, (ctx) => ctx.body.file);
```

Without the key the answer is a `403`, and nothing is stored.

## 4. One key per client

To know who is calling, pass a function to [`auth`](/documentation/authentication#a-function) that finds the client of each key. What it returns is `ctx.user`:

```js
const clients = new Map([
  ['key-for-acme', { id: 'acme' }],
  ['key-for-globex', { id: 'globex' }],
]);

const auth = (ctx) => {
  const [type, key] = String(ctx.headers.authorization || '').split(' ');
  if (type === 'Bearer') return clients.get(key);
};

const requireClient = (ctx) => {
  if (!ctx.user) return 401;
};

export default server({ auth, rateLimit: '100/minute' })
  .use(requireClient)
  .get('/data', (ctx) => db.data.list(ctx.user.id));
```

`auth` runs before everything else, so [`rateLimit`](/documentation/options#optionsratelimit) counts each client apart by their `id`, and `uploads.validate` can check `ctx.user`.

## Next steps

- Keep the clients in your database, or in a [polystore](https://polystore.dev/) store, to add and remove keys without a deploy.
- To sign in people instead of programs, see [Authentication](/documentation/authentication).
