# What `ctx.user` carries with no callbacks

With no `getUser`, the login flow signs the profile into the credential, but not all
of it. `publicProfile` in `src/auth/credential.ts` keeps a subset, so `accessToken`,
`refreshToken` and `raw` never reach `ctx.user`. The table row in
`docs/5. Authentication.md` (508) says the profile itself becomes `ctx.user`, which is
why this needs settling before the docs can be corrected: writing "it is these fields"
documents a limitation we may not want to keep.

## The tension

The credential is a signed cookie the client holds and can read. Anything put in it is
published to the browser, which is exactly why the access token is dropped: a leaked
cookie would become a live credential for somebody's GitHub account. So the subset is
deliberate for tokens, and arguably too aggressive for the rest.

## Options

- Document the fields. Cheapest, and admits the limitation.
- Let the app choose, e.g. `toPublicUser` working without `getUser`, so the no-database
  path can widen or narrow what gets signed. Fits the existing shape.

Related: `AuthProfile` also drops the granted `scopes` that antarctic returns, see the
note in `docs/tutorials/p. Github OAuth scopes and access tokens.md`.
