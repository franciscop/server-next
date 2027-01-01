# Sign in with GitHub using OAuth

Add "Sign in with GitHub" to an app: log users in, protect a route, and let them log out. The same steps work for any OAuth provider.

## 1. Register a GitHub OAuth app

In GitHub, go to **Settings → Developer settings → OAuth Apps → New OAuth App**. Set the **Authorization callback URL** to `http://localhost:3000/auth/callback/github` (use your real host in production). GitHub gives you a **Client ID** and a **Client Secret**.

## 2. Configure the server

There is no database to set up, so the credentials are the only configuration. Put them in a `.env` file, which Bun loads on its own and Node with `node --env-file=.env index.js`:

```bash
GITHUB_CLIENT_ID=your-client-id
GITHUB_CLIENT_SECRET=your-client-secret
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
```

```js
import server, { type } from "server";

const link = '<a href="/auth/login/github">Sign in with GitHub</a>';

export default server({ auth: 'cookie:github' })
  .get('/', (ctx) => {
    if (!ctx.user) return type('html').send(link);
    return `Hi ${ctx.user.name}`;
  });
```

Open the page and click the link: you go to GitHub and come back signed in. The profile is inside the cookie, signed with your `SECRETS`, so there is nothing to store.

When you want your own user records, add two callbacks:

```js
import server from "server";
import db from "./db.js";

export default server({
  auth: {
    providers: 'github',
    // At login: find or create the user, and return the id for the cookie
    onLogin: (profile) => db.users.upsertByEmail(profile).id,
    // On every request: turn that id into `ctx.user`
    getUser: (id) => db.users.find(id),
  },
});
```

The `db` is yours, so this works the same with Postgres, Redis, SQLite or anything else. The cookie only has the id, and the user is read on every request:

- If you change the user, like its role, it applies right away.
- If `getUser` returns nothing, because you deleted the user, they are signed out.

## 3. Protect a route

The signed-in user is on [`ctx.user`](/documentation/context#ctxuser) on every request (`undefined` when logged out), so a one-line middleware guards a route:

```js
const requireUser = (ctx) => {
  if (!ctx.user) return 401;
};

export default server({ auth: 'cookie:github' })
  .get('/account', requireUser, (ctx) => `Your email: ${ctx.user.email}`);
```

## 4. Log out

`POST /auth/logout` clears the session:

```html
<form method="POST" action="/auth/logout">
  <button>Log out</button>
</form>
```

## Next steps

- Store the users in [SQLite](/tutorials/h-google-login-persisted-in-sqlite) or [Redis](/tutorials/i-github-login-persisted-in-redis).
- Add more providers with the object form: `auth: { providers: ['github', 'google'] }`. See [Authentication](/documentation/authentication).
