# Keycloak SSO with any OIDC issuer

Sign people in with your company's own identity server. This uses Keycloak, and it's the same for Okta, Zitadel, Authentik, FusionAuth, Ory, Entra or any other with OpenID Connect. It builds on [Sign in with GitHub](/tutorials/b-sign-in-with-github-using-oauth), which explains the `onLogin` and `getUser` callbacks.

## 1. Add its URL

```js
import server from "server";
import db from "./db.js";

const auth = {
  providers: {
    work: 'https://sso.company.com/realms/employees',
  },
  onLogin: (profile) => db.users.upsertByEmail(profile).id,
  getUser: (id) => db.users.find(id),
};

export default server({ auth });
```

```sh
NODE_ENV=development  # only on your computer
SECRETS=a-long-random-string
WORK_CLIENT_ID=my-client-id
WORK_CLIENT_SECRET=...
```

**The name is yours.** Here `work` gives the login route, `/auth/login/work`, and the name of the variables.

## 2. Register the redirect URI

In the Keycloak client, add `https://your-host/auth/callback/work` as a valid redirect URI, with the name from above. If people see an error in Keycloak and never come back to your app, check this first.

## 3. Use the groups

Everything else that the server knows about a person is in `profile.raw`:

```js
  onLogin: (profile) => {
    const groups = profile.raw.groups ?? [];
    const role = groups.includes('admins') ? 'admin' : 'member';
    return db.users.upsertByEmail({ ...profile, role }).id;
  },
```

In Keycloak, add a group mapper to the client, or `groups` will be missing.

They are only read at login, so someone removed from a group keeps their role until they sign in again. Use a shorter [`expires`](/documentation/authentication#expires) if that matters.

## 4. Separate staff from customers

With a realm for each, add two names:

```js
providers: {
  staff: 'https://sso.company.com/realms/employees',      // STAFF_CLIENT_ID, ...
  customers: 'https://sso.company.com/realms/customers',  // CUSTOMERS_CLIENT_ID, ...
},
```

Then [`ctx.auth.provider`](/documentation/context#ctxauth) says where each person signed in.

## 5. If your frontend signs people in

When the frontend already has a token from Keycloak, you only need to check it:

```js
const auth = { issuer: 'https://sso.company.com/realms/employees', audience: 'my-client-id' };
```

There are no login routes and no secret, and `ctx.user` is what the token says. [Supabase auth with your own users](/tutorials/l-supabase-auth-with-your-own-users) follows this setup.

## Next steps

- [The providers](/documentation/authentication#the-providers): the 63 that only need a name.
