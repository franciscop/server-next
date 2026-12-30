# Unplanned

Ideas that were explored and decided against, with the reason.

## Return to the page after login

Too complex for too little gain.

Someone logged out opens `/admin`, a guard sends them to `/auth/login/github`,
and they land on `redirect.login` instead of `/admin`. That setting is one
target for the whole app, and the callback request does not know the starting
page. An app that needs it can use its own cookie and an `onResponse` hook.

### Designs considered

- **`/auth/login/github?returnTo=/admin`**: explicit, and works from links,
  `fetch` and guards. The target is in the URL, so it has to be limited to the
  same origin, or `auth.domain` and its subdomains.
- **`return login('github')`** from the guard: nothing in the URL, but it does
  not cover the frontend and suggests a `register()` and others alongside it.
- **Automatic**, from the `Referer` and by spotting redirects to the login:
  nothing to write, but too much magic, and it does not work across subdomains.
- **A cookie set by every `redirect()`**: also covers a separate `/login` page,
  but sets cookies on redirects unrelated to login.

Any of them must skip `token` and `jwt`, which put the credential in the URL.

## `next()` in middleware

A middleware returns a reply or passes, and that is the whole model. With `next()`
each one is harder to read, and forgetting it or calling it twice are classic bugs.

What it allows elsewhere has its own place: `onResponse` runs after every reply, and
`onError` when something throws. Both are options since they cover the whole server,
while `.use()` depends on where it is written.

## Path prefixes for routers

`.use('/api/users', router)` would avoid repeating the start of each path, but then
the path in the code is not the real URL.

With full paths, one search for `/api/users` finds the route, and a file can be
understood without knowing where its router is added. That matters even more for
LLMs, which often read only a few files, and do not mind the repetition.

The cost is that a router cannot be added twice under different paths, like `/v1`
and `/v2`.
