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

## A provider for passwords

`login(user.id)` signs someone in from a normal route, where you check the password.

### Designs considered

- **`providers: { password: (ctx) => user.id }`**: fits next to the others, and Server
  has the route. But the URL, the answer and the errors are not in the code, and it
  only covers logging in: sign-ups, codes and resets would have to pose as providers.
- **A full one**, with sign-up, hashing, resets and emails: rebuilds Better Auth,
  which `auth` already takes.
- **`getToken(ctx, id)`**: full control of the answer with `token` and `jwt`, like in
  other frameworks, but with cookies it leaves the whole cookie to the app. It could
  still be added, to call the token something else.
- **`ctx.login(id)`**: a method on `ctx` only for this, don't want to polute the global ctx scope only for this.
- **`login(id).json(data)`**: it would add the `token` to an object of the app.

## Path prefixes for routers

`.use('/api/users', router)` would avoid repeating the start of each path, but then
the path in the code is not the real URL.

With full paths, one search for `/api/users` finds the route, and a file can be
understood without knowing where its router is added. That matters even more for
LLMs, which often read only a few files, and do not mind the repetition.

The cost is that a router cannot be added twice under different paths, like `/v1`
and `/v2`.

## Refusing routes that can never run

`/users/:id` above `/users/me` hides it, and Server could refuse to start. But it
means comparing every pair of routes, with their params, wildcards and optional
parts, and a mistake there would stop a valid app from starting. The docs explain
that the order matters.

## Several methods in `auth`

`auth: ['cookie:github', (ctx) => findByKey(...)]`, where the first that finds a user
wins, would let an app with a login accept API keys too. It makes `auth` a mess: an
app that needs both can write its own `auth` function.

## Checking what a route returns in TypeScript

`return new Map()` gives no error. A strict type also refuses normal returns, like a
row typed with an `interface` or one with a `Date`, and a type that allows those only
refuses a `Symbol` or a `BigInt`.

## Hiding the global `env`

It has the variables of every runtime, also of Workers and Netlify, where there may be
no `process.env`. That makes it useful for the apps, so it stays.
