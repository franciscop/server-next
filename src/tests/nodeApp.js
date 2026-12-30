// Runs on real Node, started by node.test.ts with the path of a fresh bundle.
// It prints what each request got back, as JSON.
import http from "node:http";
import zlib from "node:zlib";

const { default: server } = await import(process.argv[2]);
const TEXT = "hello ".repeat(2000);
const ENCODE = {
  br: zlib.brotliCompressSync,
  deflate: zlib.deflateSync,
  gzip: zlib.gzipSync,
};

const upstream = http.createServer((req, res) => {
  const encoding = req.url.slice(1);
  const body = ENCODE[encoding](TEXT);
  res.writeHead(200, {
    "content-encoding": encoding,
    "content-length": body.length,
  });
  res.end(body);
});
const free = (app) =>
  new Promise((done) => app.listen(0, () => done(app.address().port)));
const upstreamPort = await free(upstream);

// The library has no way to ask for any free port, so one is found first
const probe = http.createServer();
const port = await free(probe);
await new Promise((done) => probe.close(done));

const echo = async (request) =>
  Response.json({ method: request.method, body: await request.text() });

server({
  port,
  auth: { handler: echo, api: { getSession: async () => null } },
})
  .get("/redirect", () => Response.redirect("https://example.com/"))
  .get("/proxy/:type", (ctx) =>
    fetch(`http://localhost:${upstreamPort}/${ctx.url.params.type}`),
  )
  .socket("message", (ctx) => JSON.parse(ctx.body));

const url = `http://localhost:${port}`;
while (!(await fetch(url).catch(() => null))) {
  await new Promise((done) => setTimeout(done, 10));
}

const out = {};
const redirect = await fetch(`${url}/redirect`, { redirect: "manual" });
out.redirect = {
  status: redirect.status,
  location: redirect.headers.get("location"),
  nosniff: redirect.headers.get("x-content-type-options"),
};
for (const type in ENCODE) {
  const res = await fetch(`${url}/proxy/${type}`);
  out[type] = (await res.text()) === TEXT;
}
const auth = async (method, body) =>
  (await fetch(`${url}/api/auth/x`, { method, body })).json();
out.get = await auth("GET");
out.post = await auth("POST", "data");
out.patch = await auth("PATCH", "data");

const socket = new WebSocket(url.replace("http", "ws"));
await new Promise((done) => (socket.onopen = done));
socket.send("not json");
await new Promise((done) => setTimeout(done, 100));
out.afterBadMessage = (
  await fetch(`${url}/redirect`, { redirect: "manual" })
).status;

console.log(JSON.stringify(out));
process.exit();
