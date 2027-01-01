# Github and Google login in one app

Let people sign in with either button and land on the same account. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. Name them

```js
import server, { ServerError } from "server";
import db from "./db.js";

const auth = {
  providers: ['github', 'google'],
  onLogin: (profile) => {
    if (!profile.emailVerified) throw new ServerError('EMAIL_NOT_VERIFIED', 403);
    return db.users.upsertByEmail(profile).id;
  },
  getUser: (id) => db.users.find(id),
};

export default server({ auth });
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Each name has its own login route, so the buttons are links:

```html
<a href="/auth/login/github">Continue with GitHub</a>
<a href="/auth/login/google">Continue with Google</a>
```

Register the callback URL of each one with that provider: `https://your-host/auth/callback/github` and `https://your-host/auth/callback/google`. To add a third, pick another of [the 63 names](/documentation/authentication#the-providers) and set its two variables.

## 2. One account for both

The `profile` has the same fields for every provider. Since the user is found by email, signing in with GitHub today and with Google tomorrow gives the same account.

**Only do this with verified emails**, as above. Otherwise someone could sign up in a provider with your address and get into your account. The visitor is sent to [`redirect.error`](/documentation/authentication#redirect) with `?error=EMAIL_NOT_VERIFIED`, where you can suggest the other button.

## 3. Remember which ones are linked

To show the connected accounts, add a `github_id` and a `google_id` column and fill the one of this login:

```js
  onLogin: (profile) => {
    // ...check the email as before
    const user = db.users.upsertByEmail(profile);
    db.users.update(user.id, { [`${profile.provider}_id`]: profile.id });
    return user.id;
  },
```

The column name is safe here because `profile.provider` can only be one of the names in your `providers`.

## 4. Know which one was used

The provider of the current login is in [`ctx.auth`](/documentation/context#ctxauth):

```js
  .get('/me', (ctx) => {
    if (!ctx.user) return 401;
    return { ...ctx.user, signedInWith: ctx.auth.provider };
  })
```

## Next steps

- [Google login persisted in SQLite](/tutorials/h-google-login-persisted-in-sqlite): the table behind these callbacks.
- [Keycloak SSO with any OIDC issuer](/tutorials/o-keycloak-sso-with-any-oidc-issuer): add a provider that is not on the list.
