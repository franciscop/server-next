# Github OAuth scopes and access tokens

Use GitHub's API on behalf of the people who sign in, for example to list their private repositories. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. Ask for the scope

```js
import server from "server";
import db from "./db.js";

const auth = {
  providers: { github: { scopes: ['repo', 'read:user'] } },
  onLogin: (profile) => {
    const user = db.users.upsertByEmail(profile);
    db.tokens.save(user.id, encrypt(profile.accessToken));
    return user.id;
  },
  getUser: (id) => db.users.find(id),
};
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

Ask only for the scopes that you need, since people see them before accepting. Each provider has its own.

## 2. Keep the token safe

The access token only arrives at login, so store it there, and replace it each time. It gives access to someone else's account:

- **Encrypt it.** `encrypt()` and `decrypt()` are yours, for example with AES-256-GCM and a key that is not in the database.
- **Keep it out of `ctx.user`**, in a table of its own. With the `cookie` and `jwt` strategies `ctx.user` is sent to the browser.

Some providers also give a `profile.refreshToken`, to get a new access token when it expires. Store it in the same way.

## 3. Call the API

```js
export default server({ auth })
  .get('/repos', (ctx) => {
    if (!ctx.user) return 401;

    const token = db.tokens.find(ctx.user.id);
    if (!token) return 403;

    return fetch('https://api.github.com/user/repos', {
      headers: { authorization: `Bearer ${decrypt(token)}` },
    });
  });
```

Returning the `fetch()` sends GitHub's response to your client.

The `403` is for people who signed in before you added the scope. People can also accept fewer scopes than you asked for, and then GitHub refuses the request. In both cases, send them to the login again.

## 4. Other data from GitHub

`profile.raw` has everything that GitHub returned, like `profile.raw.company`. Read it in `onLogin` as well, and store what you need.

## Next steps

- [The profile](/documentation/authentication#the-profile): every field that `onLogin` receives.
- [Revocable sessions in Postgres](/tutorials/j-revocable-sessions-in-postgres): let people sign out of their other devices.
