# Firebase auth from a mobile app

Firebase signs people in from your app and gives them a token. Here your server checks that token, and finds the matching user in your own table.

## 1. Verify the token

```js
import server from "server";

export default server({ auth: 'jwt:firebase' })
  .get('/api/me', (ctx) => ctx.user ?? 401);
```

```sh
FIREBASE_ISSUER=https://securetoken.google.com/my-project-id
FIREBASE_AUDIENCE=my-project-id
```

Your project id goes in both. There is no secret to set, since the token is checked with Google's public keys. For Google Cloud Identity Platform it's the same, with `jwt:gcip`, `GCIP_ISSUER` and `GCIP_AUDIENCE`.

## 2. Send it from the app

```swift
// iOS, with FirebaseAuth
guard let token = try await Auth.auth().currentUser?.getIDToken() else {
  return   // nobody is signed in
}
request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
```

```js
// Web or React Native
const user = auth.currentUser;
if (!user) return; // nobody is signed in

const token = await user.getIdToken();
await fetch('/api/me', {
  headers: { authorization: `Bearer ${token}` },
});
```

Ask for the token before each request and don't keep it yourself, since it lasts one hour and the SDK renews it for you.

`currentUser` is also empty for a moment when the app starts. Wait for the auth state listener before the first request.

## 3. Use the claims

`ctx.user` is what the token says:

```js
{
  sub: 'kV9xQ2...',           // their Firebase id
  email: 'ada@x.com',
  email_verified: true,
  name: 'Ada',
  picture: 'https://...',
  firebase: { sign_in_provider: 'google.com' },
}
```

**Anonymous accounts are also signed in.** If your app creates them, refuse them where you need a real one:

```js
  .post('/orders', (ctx) => {
    if (!ctx.user) return 401;
    if (ctx.user.firebase?.sign_in_provider === 'anonymous') return 403;
    return db.orders.create(ctx.body);
  })
```

## 4. Use your own table

Add `getUser` to turn their Firebase id into your user. It has no place in the short `'jwt:firebase'`, so write the options out:

```js
const auth = {
  issuer: process.env.FIREBASE_ISSUER,
  audience: process.env.FIREBASE_AUDIENCE,
  getUser: (id) => db.users.byFirebaseUid(id),
};
```

Find people by this id and not by their email, which can change or be missing when they sign in with a phone. Create the row the first time that you see an id.

`ctx.user` is then your own user, without the `firebase` field above.

## Next steps

- [Clerk auth in a same-origin cookie](/tutorials/m-clerk-auth-in-a-same-origin-cookie): another service, with a cookie.
- [Discord login with JWT bearer tokens](/tutorials/k-discord-login-with-jwt-bearer-tokens): create your own tokens instead.
