# Email and password login

Let people sign up and log in with an email and a password. You check the password in a route of your own, and [`login()`](/documentation/reply#login) does the rest: the session cookie, `ctx.user` on every request, and logging out.

If you also want password resets, email verification and two-factor ready to use, pass a [Better Auth](/documentation/authentication#better-auth) instance to `auth` instead.

## 1. Hash the passwords

Never store the password, only a slow hash of it. Create `password.js`:

```js
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);

export async function hash(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}

export async function verify(password, stored) {
  const [salt, key] = stored.split(":");
  const attempt = await derive(password, salt, 64);
  return timingSafeEqual(Buffer.from(key, "hex"), attempt);
}
```

This works in Node.js and Bun with nothing to install. In Bun you can use `Bun.password.hash()` and `Bun.password.verify()` instead.

## 2. Tell auth who is who

`login()` puts the id of the user in a signed cookie, and `getUser` turns that id back into your user on every request:

```js
import server, { login, status } from "server";
import { z } from "zod";
import { hash, verify } from "./password.js";

export default server({
  auth: {
    getUser: (id) => db.users.find(id),
  },
})
```

Set the `SECRETS` environment variable to a long random value: it signs the cookie, and the server does not start in production without it. On your computer, set `NODE_ENV=development` as well, so the cookie works without HTTPS.

## 3. Sign up

The `body` schema refuses a bad email or a short password before your code runs. Store the email in lowercase, so `Ana@example.com` and `ana@example.com` are the same person:

```js
  .post("/signup", { body: Signup }, async (ctx) => {
    const { name, email, password } = ctx.body;
    if (await db.users.findByEmail(email)) return status(409).send("Email taken");
    const user = await db.users.create({
      name,
      email,
      password: await hash(password),
    });
    return login(user.id, { name: user.name });
  })
```

with this schema above the server:

```js
const Signup = z.object({
  name: z.string().min(1),
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(200),
});
```

Keep the email column unique in the database too, since two requests can arrive at the same time.

## 4. Log in

```js
const Login = z.object({
  email: z.string().toLowerCase(),
  password: z.string().max(200),
});

// Compared when there is no such user, so both cases take as long
const nobody = await hash("nobody");
```

```js
  .post("/login", { body: Login, rateLimit: "5/minute" }, async (ctx) => {
    const { email, password } = ctx.body;
    const user = await db.users.findByEmail(email);
    const valid = await verify(password, user?.password ?? nobody);
    if (!user || !valid) return status(401).send("Wrong email or password");
    return login(user.id, { name: user.name });
  })
```

A wrong email and a wrong password get the same answer after the same time, so nobody can use it to find out who has an account.

[`rateLimit`](/documentation/options#optionsratelimit) lets each IP try 5 times a minute, so nobody can go through a long list of passwords.

The second argument of `login()` is what the browser receives, so pick the fields one by one and never pass the whole `user`: it has the password hash.

## 5. Use it

Every route now knows who is asking:

```js
  .get("/me", (ctx) => {
    if (!ctx.user) return 401;
    return { name: ctx.user.name, email: ctx.user.email };
  });
```

From the frontend, there is nothing to store or send. The browser keeps the cookie:

```js
const res = await fetch("/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, password }),
});
if (!res.ok) showError(await res.text());
```

`POST /auth/logout` is already there, and signs them out.

With a plain HTML form instead of `fetch()`, end the route with `login(user.id).redirect("/")`.

## With a token instead

For a mobile app, or a frontend on another site, add a [strategy](/documentation/authentication#strategy). With `jwt`, choose what goes in the token:

```js
  auth: {
    strategy: "jwt",
    getUser: (id) => db.users.find(id),
    toPublicUser: (user) => ({ id: user.id, name: user.name }),
  },
```

The routes stay as they are, and the answer now includes the token:

```js
const { token, name } = await res.json();
localStorage.setItem("token", token);

// On every request after that
fetch("/me", { headers: { authorization: `Bearer ${token}` } });
```

With `jwt`, `ctx.user` is what `toPublicUser` returned, so `/me` above only has the `name`. Use the `token` strategy, without `toPublicUser`, to get the whole user from the database every time.

## Before going live

- **Limit the attempts per account.** `rateLimit` counts by IP, so it does not stop someone with many IPs from attacking one account. Count the failed attempts per email in your database or Redis too.
- **Verify the emails.** Until someone clicks a link you sent, the address may not be theirs. Do not join an account with a Google or GitHub login by email before that.
- **Changing a password** does not end the sessions that are already open. Point the credential at a row per login to be able to end them, as in [Revocable sessions in Postgres](/tutorials/j-revocable-sessions-in-postgres): create the row in these routes, and call `login(session.id)`.
