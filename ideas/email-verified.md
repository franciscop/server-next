# `emailVerified` on the profile

Account linking by email is the pattern the docs teach (`db.users.upsert({
email: profile.email })` appears across Authentication and the tutorials). It
is only safe when the provider has proven the person owns that address. If any
enabled provider hands back an unverified email, someone can register
`victim@example.com` there, sign in, and land on the victim's row.

- **Entra** falls back to `preferred_username` when `email` is missing
  (antarctic `microsoft-entra-id.js`). That is a free-text field any tenant
  admin can set: the "nOAuth" takeover. Entra should stop falling back to
  `preferred_username` for `email`.

## Open questions

- `email` is typed `string` but is already missing for some providers; this is
  a natural moment to make it `string | undefined`.
- Whether per-provider trust belongs in config (for example "trust this
  in-house OIDC issuer's emails") or stays with antarctic's per-provider
  mapping.
- It is a breaking change for anyone relying on the Entra fallback, which would
  start returning no address.
