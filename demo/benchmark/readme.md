# Benchmark

Compares the requests per second of this library, on Node.js and on Bun, with `server@1` and with plain `node:http`:

```bash
npm install
npm start
```

It takes about a minute, and Bun is skipped if it's not installed. Close other programs first, since they change the results.

Each server has the same routes:

- `text`: a plain "Hello world".
- `json`: a list of 20 books.
- `param`: a route with a parameter, `/users/:id`.
- `post`: a small JSON body, parsed and sent back.
- `file`: a 10KB CSS file, from the disk.

They all have to give the same answers before being measured. Each number is the median of 3 rounds with 64 connections, and any failed request stops the benchmark.

The load is generated in the same computer, so compare the servers with each other and not with numbers from somewhere else.
