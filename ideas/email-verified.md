# `emailVerified` on the profile

Account linking by email is the pattern the docs teach (`db.users.upsert({
email: profile.email })` appears across Authentication and the tutorials). It
is only safe when the provider has proven the person owns that address. If any
enabled provider hands back an unverified email, someone can register
`victim@example.com` there, sign in, and land on the victim's row.

## Open questions

- Whether per-provider trust belongs in config (for example "trust this
  in-house OIDC issuer's emails") or stays with antarctic's per-provider
  mapping.
