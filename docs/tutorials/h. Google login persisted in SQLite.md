# Google login persisted in SQLite

Keep your own users table, so that you can store a role, a plan or anything else that Google doesn't know. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. The table

This uses the SQLite included in Bun, and it's the same idea for Postgres or MySQL:

```js
// db.js
import { Database } from "bun:sqlite";

const sql = new Database('app.db');
sql.run(`CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'member'
)`);

const upsert = sql.query(`
  INSERT INTO users (id, email, name, avatar) VALUES (?, ?, ?, ?)
  ON CONFLICT (email) DO UPDATE SET name = excluded.name, avatar = excluded.avatar
  RETURNING *
`);
const find = sql.query('SELECT * FROM users WHERE id = ?');
const all = sql.query('SELECT * FROM users');

const users = {
  upsertByEmail: ({ email, name, avatar }) =>
    upsert.get(crypto.randomUUID(), email, name ?? null, avatar ?? null),
  find: (id) => find.get(id),
  all: () => all.all(),
};

export default { users };
```

The update leaves the `role` out on purpose. With it there, an admin would lose the role the next time they sign in.

## 2. The two callbacks

```js
// index.js
import server from "server";
import db from "./db.js";

const auth = {
  providers: 'google',
  onLogin: (profile) => db.users.upsertByEmail(profile).id,
  getUser: (id) => db.users.find(id),
};

export default server({ auth })
  .get('/me', (ctx) => ctx.user ?? 401);
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Open `/auth/login/google` to sign in, and `/me` shows your row of the table.

## 3. Use the role

```js
  .get('/admin', (ctx) => {
    if (!ctx.user) return 401;
    if (ctx.user.role !== 'admin') return 403;
    return db.users.all();
  })
```

The row is read on every request, so changing someone's role applies right away, and deleting the row signs them out everywhere. See [Authorization](/documentation/concepts#authorization) for permissions and more.

## 4. Refuse a login

Throw a `ServerError` from `onLogin` to keep someone out, for example to only allow your company:

```js
  onLogin: (profile) => {
    if (!profile.email.endsWith('@company.com')) {
      throw new ServerError('NOT_WORK_ACCOUNT', 403);
    }
    return db.users.upsertByEmail(profile).id;
  },
```

Import `ServerError` from `server`. The visitor is sent to [`redirect.error`](/documentation/authentication#redirect) with `?error=NOT_WORK_ACCOUNT`, and that page can explain what happened.

## Next steps

- [Github login persisted in Redis](/tutorials/i-github-login-persisted-in-redis): the same with a key-value store.
- [Revocable sessions in Postgres](/tutorials/j-revocable-sessions-in-postgres): let people sign out of their other devices.
