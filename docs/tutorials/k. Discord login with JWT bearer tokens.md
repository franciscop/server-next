# Discord login with JWT bearer tokens

Use a token instead of a cookie, for a mobile app or a frontend in another domain. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. Switch the strategy

```js
import server from "server";
import db from "./db.js";

export default server({
  auth: {
    providers: 'discord',
    strategy: 'jwt',
    onLogin: (profile) => db.users.upsertByEmail(profile).id,
    getUser: (id) => db.users.find(id),
    // What the token will carry
    toPublicUser: (user) => ({ id: user.id, name: user.name, role: user.role }),
    redirect: '/',
  },
})
  .get('/api/me', (ctx) => ctx.user ?? 401);
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
```

The user is signed inside of the token, so `getUser` only runs at login and the other requests don't need the database. **Anyone with the token can read it**, so return only what your frontend needs from `toPublicUser`.

## 2. Start the login

Ask for JSON to get the address instead of a redirect:

```js
const res = await fetch('/auth/login/discord', {
  headers: { accept: 'application/json' },
});
const { url } = await res.json();
location.href = url;
```

In a mobile app, open `/auth/login/discord` in the **system browser** instead (`ASWebAuthenticationSession` on iOS, Custom Tabs on Android). The login starts and ends with a cookie, so a `fetch()` from the app fails with a `403`.

## 3. Collect the token

After the login, the browser is sent to your `redirect` with the token after the `#`, which is never sent to a server:

```
https://example.com/#token=eyJhbGciOi...
```

Read it, and remove it from the address bar:

```js
const params = new URLSearchParams(location.hash.slice(1));
if (params.get('token')) {
  localStorage.token = params.get('token');
  history.replaceState(null, '', location.pathname);
}
```

Then send it with each request:

```js
fetch('/api/me', { headers: { authorization: `Bearer ${localStorage.token}` } });
```

Any script in your page can read `localStorage`. Keep the token in a variable instead if you prefer that people sign in again after a refresh.

## 4. Make it expire

A token cannot be revoked, and a changed role doesn't apply until the next login. Make it shorter than the default 30 days if that matters:

```js
export default server({
  auth: {
    providers: 'discord',
    strategy: 'jwt',
    expires: '1h',
    // ...the callbacks above
  },
});
```

To end a login at any time, use the `token` strategy, which sends an id instead of the user. Then follow [Revocable sessions](/tutorials/j-revocable-sessions-in-postgres).

## Next steps

- [Strategies](/documentation/authentication#strategy): what each of the four carries, and how to log out.
- [Supabase auth with your own users](/tutorials/l-supabase-auth-with-your-own-users): when another service creates the token.
