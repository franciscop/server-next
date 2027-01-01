import { createServer } from "node:http";

// The most that Node.js can do, with no framework
createServer((req, res) => {
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.end("Hello world");
}).listen(process.env.PORT);
