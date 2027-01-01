// Runs on real Node, started by node.test.ts with the path of a fresh bundle.
// It prints what each request got back, as JSON.
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import zlib from "node:zlib";

const { default: server, cookies, sse } = await import(process.argv[2]);

const dir = path.dirname(process.argv[2]);
await fs.mkdir(`${dir}/public`);
await fs.writeFile(`${dir}/public/hello.txt`, "hello world");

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

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Slow for some, to disconnect while it is still working
const getSession = async ({ headers }) => {
  if (headers.get("cookie") === "slow=1") await wait(100);
  return null;
};

const MB = 1024 ** 2;
let pulled = 0;

const app = server({
  port,
  auth: { handler: echo, api: { getSession } },
  public: `${dir}/public`,
  uploads: `${dir}/uploads`,
})
  .post("/echo/:id(number)", (ctx) => ({
    id: ctx.url.params.id,
    query: ctx.url.query,
    body: ctx.body,
  }))
  .get("/cookies", (ctx) => cookies("b", "2").json(ctx.cookies))
  .get("/boom", () => {
    throw new Error("secret details");
  })
  .get("/events", () =>
    sse((send, close) => {
      send("one");
      send("named", { two: 2 });
      close();
    }),
  )
  .get("/redirect", () => Response.redirect("https://example.com/"))
  .get("/proxy/:type", (ctx) =>
    fetch(`http://localhost:${upstreamPort}/${ctx.url.params.type}`),
  )
  .get("/big", () => {
    const pull = (controller) => {
      if (pulled === 64) return controller.close();
      pulled++;
      controller.enqueue(Buffer.alloc(MB));
    };
    return new Response(new ReadableStream({ pull }));
  })
  .socket("message", (ctx) => ctx.socket.send(JSON.parse(ctx.body).text));

const url = `http://localhost:${port}`;
while (!(await fetch(url).catch(() => null))) {
  await wait(10);
}

const out = {};
const post = async (body, headers) => {
  const res = await fetch(`${url}/echo/5?a=b`, {
    method: "POST",
    body,
    headers,
  });
  return res.ok ? res.json() : res.status;
};
const json = { "content-type": "application/json" };
out.json = await post('{"name":"Ana"}', json);
out.badJson = await post("{", json);
// Several, since what is left of each could block the connection for the next
out.tooLarge = [];
for (let i = 0; i < 10; i++) out.tooLarge.push(await post("x".repeat(2 * MB)));
const form = new FormData();
form.append("title", "Hi");
form.append(
  "file",
  new File(["file content"], "a.txt", { type: "text/plain" }),
);
const { body } = await post(form);
out.upload = {
  title: body.title,
  name: body.file.name,
  stored: await fs.readFile(`${dir}/uploads/${body.file.path}`, "utf8"),
};

const get = async (pathname, headers) => {
  const res = await fetch(url + pathname, { headers });
  return { status: res.status, text: await res.text(), headers: res.headers };
};
const pick = ({ status, text }) => ({ status, text });
out.file = pick(await get("/hello.txt"));
const sized = await fetch(`http://localhost:${port}/hello.txt`);
out.length = sized.headers.get("content-length");
await sized.text();
out.range = pick(await get("/hello.txt", { range: "bytes=6-" }));
out.missing = (await get("/nope")).status;
out.boom = pick(await get("/boom"));
out.events = (await get("/events")).text;
const withCookies = await get("/cookies", { cookie: "a=1" });
out.cookies = {
  received: JSON.parse(withCookies.text),
  sent: withCookies.headers.getSetCookie().length,
};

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
const reply = new Promise((done) => (socket.onmessage = done));
socket.send('{"text":"hi back"}');
out.message = (await reply).data;
socket.send("not json");
await wait(100);
out.afterBadMessage = (
  await fetch(`${url}/redirect`, { redirect: "manual" })
).status;

socket.close();
await wait(50);

// Connects by hand, to leave in ways that a WebSocket client does not
const leave = async (how, after) => {
  const client = net.connect(port, "localhost").on("error", () => {});
  client.write(
    "GET / HTTP/1.1\r\nHost: localhost\r\nCookie: slow=1\r\n" +
      "Connection: Upgrade\r\nUpgrade: websocket\r\n" +
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
  );
  client.resume();
  await wait(after);
  const during = app.sockets.length;
  client[how]();
  await wait(200);
  const { status } = await fetch(`${url}/redirect`, { redirect: "manual" });
  return { during, after: app.sockets.length, status };
};
out.resetEarly = await leave("resetAndDestroy", 40);
out.endEarly = await leave("end", 40);
out.resetLate = await leave("resetAndDestroy", 200);
out.endLate = await leave("end", 200);

// Reads nothing for a while, and then everything
const slow = net.connect(port, "localhost").on("error", () => {});
slow.write("GET /big HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
await wait(300);
out.pulledEarly = pulled;
let received = 0;
slow.on("data", (data) => (received += data.length));
await new Promise((done) => slow.on("end", done));
out.receivedAll = pulled === 64 && received > 64 * MB;

// Leaves without reading
pulled = 0;
const gone = net.connect(port, "localhost").on("error", () => {});
gone.write("GET /big HTTP/1.1\r\nHost: x\r\n\r\n");
await wait(200);
gone.destroy();
await wait(200);
out.pulledGone = pulled;

const stuck = net.connect(port, "localhost").on("error", () => {});
stuck.write(
  "GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
);
await wait(100);
const [ws] = app.sockets;
for (let i = 0; i < 64; i++) ws.send(Buffer.alloc(MB));
await wait(100);
out.stuck = { state: ws.readyState, sockets: app.sockets.length };

console.log(JSON.stringify(out));
process.exit();
