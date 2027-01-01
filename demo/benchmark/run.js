import { spawn } from "node:child_process";
import { cpus } from "node:os";
import autocannon from "autocannon";

const ROUNDS = 3;

const SERVERS = [
  { name: "node:http", run: ["node", "plain.js"], port: 4100, only: "text" },
  { name: "server@1", run: ["node", "old.js"], port: 4101 },
  { name: "server@2", run: ["node", "index.js"], port: 4102 },
  { name: "server@2 (Bun)", run: ["bun", "index.js"], port: 4103 },
];

const REQUESTS = {
  text: { path: "/text" },
  json: { path: "/json" },
  param: { path: "/users/42" },
  post: {
    path: "/echo",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Dune", year: 1965, tags: ["a", "b"] }),
  },
  file: { path: "/style.css" },
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (list) =>
  list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
const load = ({ port }, { path, ...options }) =>
  fetch(`http://localhost:${port}${path}`, options).then((res) => res.text());

function start({ run: [command, file], port }) {
  const env = { ...process.env, NODE_ENV: "production", PORT: String(port) };
  const child = spawn(command, [file], { env, stdio: "ignore" });
  child.on("error", () => {});
  return child;
}

async function isReady(server) {
  for (let i = 0; i < 100; i++) {
    const ready = await load(server, REQUESTS.text).catch(() => null);
    if (ready) return true;
    await sleep(50);
  }
  return false;
}

async function measure({ port }, { path, ...options }) {
  const url = `http://localhost:${port}${path}`;
  const result = await autocannon({
    url,
    ...options,
    connections: 64,
    workers: 3,
    duration: 1,
  });
  if (result.errors || result.non2xx) throw new Error(`${url} had errors`);
  return result.requests.average;
}

const children = SERVERS.map(start);
process.on("exit", () => children.forEach((child) => child.kill()));
process.on("SIGINT", () => process.exit(1));

const servers = [];
for (const server of SERVERS) {
  if (await isReady(server)) servers.push(server);
  else console.warn(`Skipped ${server.name}, it did not start`);
}

const jobs = servers.flatMap((server) =>
  Object.keys(REQUESTS)
    .filter((name) => !server.only || server.only === name)
    .map((name) => ({ server, name, results: [] })),
);

// They must answer the same, and be warm before measuring
const answers = {};
for (const { server, name } of jobs) {
  const answer = await load(server, REQUESTS[name]);
  answers[name] ??= answer;
  if (answer !== answers[name]) {
    throw new Error(`${server.name} answers something else in "${name}"`);
  }
  for (let i = 0; i < 1000; i += 50) {
    const batch = Array.from({ length: 50 }, () =>
      load(server, REQUESTS[name]),
    );
    await Promise.all(batch);
  }
}

// Back and forth, so that a busy moment does not fall on only one of them
for (let round = 0; round < ROUNDS; round++) {
  console.warn(`Round ${round + 1} of ${ROUNDS}`);
  for (const job of round % 2 ? [...jobs].reverse() : jobs) {
    job.results.push(await measure(job.server, REQUESTS[job.name]));
  }
}

const table = {};
for (const { server, name, results } of jobs) {
  table[server.name] ??= {};
  table[server.name][name] = Math.round(median(results));
}
console.log(
  `Requests per second, Node.js ${process.version}, ${cpus()[0].model}`,
);
console.table(table);
process.exit();
