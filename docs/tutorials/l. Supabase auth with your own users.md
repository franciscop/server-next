# Supabase auth with your own users

Supabase signs people in from your frontend and gives them a token. Here your server checks that token, and finds the matching user in your own table.

## 1. Verify the token

```js
import server from "server";

export default server({ auth: 'jwt:supabase' })
  .get('/api/me', (ctx) => ctx.user ?? 401);
```

```sh
SUPABASE_ISSUER=https://xyzcompany.supabase.co/auth/v1
SUPABASE_AUDIENCE=authenticated
```

The audience is the word `authenticated` for every project. There is no secret to set, since the token is checked with Supabase's public keys.

## 2. Send it from the browser

```js
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function api(path) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null; // nobody is signed in

  return fetch(path, {
    headers: { authorization: `Bearer ${data.session.access_token}` },
  });
}
```

Call `getSession()` before each request and don't keep the token yourself. It's usually a local read, and it renews the token when it expires, after one hour by default.

## 3. Use the claims

`ctx.user` is what the token says:

```js
{
  sub: '9f2b...',          // their Supabase id
  email: 'ada@x.com',
  role: 'authenticated',
  app_metadata: { provider: 'github' },
  user_metadata: { full_name: 'Ada' },
}
```

It can be enough for a simple check:

```js
  .get('/admin', (ctx) => {
    if (!ctx.user) return 401;
    if (ctx.user.app_metadata?.role !== 'admin') return 403;
    return db.reports.all();
  })
```

**Never use `user_metadata` for permissions**, since people can edit their own. Only your backend can write to `app_metadata`.

## 4. Use your own table

Add `getUser` to turn their Supabase id into your user. It has no place in the short `'jwt:supabase'`, so write the options out:

```js
const auth = {
  issuer: process.env.SUPABASE_ISSUER,
  audience: 'authenticated',
  getUser: (id) => db.users.bySupabaseId(id),
};

export default server({ auth })
  .get('/files/:id', async (ctx) => {
    if (!ctx.user) return 401;
    const file = await db.files.find(ctx.url.params.id);
    if (!file) return 404;
    if (file.userId !== ctx.user.id) return 403;
    return file;
  });
```

Create the row the first time that you see an id, or with a [database webhook](https://supabase.com/docs/guides/database/webhooks) on `auth.users`. This is a query for each request with a token.

## Next steps

- [Firebase auth from a mobile app](/tutorials/n-firebase-auth-from-a-mobile-app): the same with another service.
- [`issuer`](/documentation/authentication#issuer): all the options to check a token from somewhere else.
