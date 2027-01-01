# Github login persisted in Redis

Keep your users in Redis, or any other key-value store. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. The store

[polystore](https://polystore.dev/) has the same API for Redis, a `Map`, DynamoDB and others:

```bash
npm install polystore redis
```

```js
// db.js
import kv from "polystore";
import { createClient } from "redis";

const redis = kv(createClient({ url: process.env.REDIS_URL }));

export const users = redis.prefix('user:');
export const byEmail = redis.prefix('email:');
```

For your tests, use `new Map()` instead of `createClient(...)`.

## 2. The two callbacks

Redis can only find things by their key, so the email needs a key of its own that points to the id:

```js
import server from "server";
import { users, byEmail } from "./db.js";

const auth = {
  providers: 'github',

  onLogin: async (profile) => {
    const id = (await byEmail.get(profile.email)) ?? crypto.randomUUID();
    await byEmail.set(profile.email, id);
    await users.set(id, {
      // First, so that your own fields like `role` are kept
      ...(await users.get(id)),
      id,
      email: profile.email,
      name: profile.name,
      avatar: profile.avatar,
    });
    return id;
  },

  getUser: (id) => users.get(id),
};

export default server({ auth })
  .get('/me', (ctx) => ctx.user ?? 401);
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
REDIS_URL=redis://localhost:6379
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

## 3. Roles

Add a role by writing it to the user:

```js
await users.set(id, { ...(await users.get(id)), role: 'admin' });
```

The user is read on every request, so it applies right away:

```js
  .get('/admin', (ctx) => {
    if (!ctx.user) return 401;
    if (ctx.user.role !== 'admin') return 403;
    return 'welcome';
  })
```

## 4. Remove inactive users

Add an expiration to both keys to delete whoever has not signed in for a while, since each login starts the time again:

```js
export const users = redis.prefix('user:').expires('90d');
export const byEmail = redis.prefix('email:').expires('90d');
```

This deletes **the account** and not only the login, so don't use it if you store something there that you cannot get back, like a plan they paid for.

## Next steps

- [Google login persisted in SQLite](/tutorials/h-google-login-persisted-in-sqlite): the same with a table.
- [Revocable sessions in Postgres](/tutorials/j-revocable-sessions-in-postgres): let people sign out of their other devices.
