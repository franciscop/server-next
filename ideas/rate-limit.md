# A shared store for `rateLimit`

The count is in the memory of each server. A `store` option would share it between
several servers, and make it exact on Workers and Netlify.

It needs an atomic "add one", like `INCR` in Redis. With only `get()` and `set()`, two
servers overwrite each other's count, and in the worst case each one allows the full
limit, the same as with no store.

If the store fails, log the error and use the count in memory.

Also left out until someone needs them:

- A function, `(ctx) => '1000/minute'`, for paid plans.
- Counting by something else, like an email or a company.
