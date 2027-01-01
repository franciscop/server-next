# Clerk auth in a same-origin cookie

Clerk signs people in from your frontend and keeps a token in a cookie. Here your server checks that cookie, so it also works for pages and not only for an API.

## 1. Read the cookie

```js
import server from "server";

export default server({ auth: 'cookie:clerk' })
  .get('/', (ctx) => ctx.user ? `Hello ${ctx.user.sub}` : 'Signed out');
```

```sh
CLERK_ISSUER=https://touched-donkey-12.clerk.accounts.dev
CLERK_AUDIENCE=https://app.example.com
```

**The audience is the address of your frontend**, and not an API identifier like in other services. Clerk puts it in a claim called `azp`, and if it doesn't match every request is signed out.

The issuer is different in development and in production, so set each one in its own environment.

For a mobile app or a frontend in another domain, use `jwt:clerk` and send the token in the `Authorization` header.

## 2. Use your own table

`ctx.user` is what the token says: `sub` is their Clerk id, and `sid` the session. To have your own user instead, write the options out and add `getUser`:

```js
const auth = {
  issuer: process.env.CLERK_ISSUER,
  audience: 'https://app.example.com', // or an array of them
  audienceClaim: 'azp',
  cookie: '__session',
  getUser: (id) => db.users.byClerkId(id),
};

export default server({ auth })
  .get('/me', (ctx) => ctx.user ?? 401);
```

Store the Clerk id in your table instead of finding people by email, since they can change it. Create each row from Clerk's `user.created` [webhook](https://clerk.com/docs/integrations/webhooks).

## 3. Sign out

Use Clerk's own button or SDK in the frontend, since there is no `/auth/logout` here. A token that was already created works until it expires, and you can change how long that is in the Clerk dashboard.

## Next steps

- [Services by name](/documentation/authentication#by-name): the variables of each one.
- [Supabase auth with your own users](/tutorials/l-supabase-auth-with-your-own-users): the same with a header instead of a cookie.
