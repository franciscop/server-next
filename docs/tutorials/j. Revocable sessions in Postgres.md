# Revocable sessions in Postgres

Show people the devices where they are signed in, and let them sign out of any of them. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

When the cookie has the id of the user, logging out only clears it in that browser, and a copy of it still works. Here it has the id of **a login** instead, which you can delete.

## 1. A row per login

Add a table next to your users:

```sql
CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent TEXT,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

The `user_agent` and the `ip` are there to help people recognize each device.

## 2. Return the session

```js
import server from "server";
import db from "./db.js";

const auth = {
  providers: 'github',

  onLogin: async (profile, ctx) => {
    const user = await db.users.upsertByEmail(profile);
    const session = await db.sessions.create({
      userId: user.id,
      userAgent: ctx.headers['user-agent'],
      ip: ctx.ip,
    });
    return session.id;
  },

  // A single query: the session joined to its user
  getUser: (id) => db.sessions.findUser(id),

  onLogout: (id) => db.sessions.delete(id),
};
```

`POST /auth/logout` calls `onLogout`, and with the row deleted that login stops working everywhere.

## 3. List the devices

```js
export default server({ auth })
  .get('/account/sessions', (ctx) => {
    if (!ctx.user) return 401;
    return db.sessions.forUser(ctx.user.id);
  })
  .delete('/account/sessions/:id', async (ctx) => {
    if (!ctx.user) return 401;
    // With the user as well, so nobody can sign out someone else
    await db.sessions.deleteOwned(ctx.url.params.id, ctx.user.id);
    return 204;
  })
```

The current device is the one whose id is [`ctx.auth.id`](/documentation/context#ctxauth).

## 4. Sign out everywhere

```js
  .post('/account/sign-out-everywhere', async (ctx) => {
    if (!ctx.user) return 401;
    await db.sessions.deleteForUser(ctx.user.id);
    return 204;
  })
```

Do the same when someone changes their password or their email.

## 5. Clean up

Delete the old rows every now and then, since a login stops working after [`expires`](/documentation/authentication#expires). If you change that option, change this as well:

```sql
DELETE FROM sessions WHERE created_at < now() - interval '30 days';
```

## Next steps

- [Discord login with JWT bearer tokens](/tutorials/k-discord-login-with-jwt-bearer-tokens): the opposite, with nothing stored and nothing to revoke.
