# Rate limiting

The most used plugin that Server does not cover. It is built in, and not a middleware,
because it has to run before the body is read: `.use()` runs when the files of an upload
are already stored.

## API

```js
export default server({ auth, store: kv(redis), rateLimit: '100/minute' })
  .get('/posts', listPosts)
  .post('/contact', { rateLimit: '5/hour' }, sendEmail)
  .get('/health', { rateLimit: false }, () => 'ok');
```

- `'100/minute'` is how many requests each visitor can make, across all the routes.
- `rateLimit` is `'requests/time'` or `false`, which is the default. The time is
  `second`, `minute`, `hour`, `day` or a duration like `15m`. Anything else refuses to
  start.
- The time is always written. A plain `100` could be per second, minute or day, so it
  refuses to start too.
- A route's value replaces the global one. A route with its own has its own counter, and
  the rest share one.
- A visitor is `ctx.user.id`, or the IP without one, grouping IPv6 addresses. An office
  can share one IP, so the global limit has to be generous and the strict ones go on
  specific routes.
- It runs once `ctx.user` is known, before `uploads.validate`.
- Over the limit it throws `RATE_LIMITED`: a `429` with `Retry-After`.
- `public` files and CORS preflights do not count.

## The store

`store` is optional, and in memory by default. It takes anything with `get(key)` and
`set(key, value, { expires })`, the interface of polystore, without depending on it. It
is a root option so that routes do not repeat it.

Those two cannot add one safely when several servers do it at once, so each server also
keeps its own count and uses the higher of the two. One server is exact. With several, at
worst each one allows the full limit, the same as with no store.

If the store fails, the error is logged and the count in memory is used.

On Workers the memory is not shared between copies of the app, so it needs a store.

## Open questions

- A function, `(ctx) => '1000/minute'`, for paid plans and exceptions.
- Invalid credentials answer a `401` before the count, so guessing tokens is not limited.
  They could count by IP.
- Counting by something else, like an API key or a company. Not until someone needs it.
