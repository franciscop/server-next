// Compile-time only: a `.socket()` handler gets its own ctx, not a request's
import server, { router, ServerError, type SocketContext } from ".";

type User = { id: string; name: string };

server<{ user: User }>()
  .socket("open", (ctx) => {
    ctx.socket.send("hi");
    const name: string | undefined = ctx.user?.name;
    // @ts-expect-error there is no request behind it
    ctx.url;
    // @ts-expect-error there is no request behind it
    ctx.headers;
    // @ts-expect-error only `message` has a body
    ctx.body;
    return name;
  })
  .socket("message", async (ctx) => {
    const body: string | Buffer = ctx.body;
    for (const socket of ctx.sockets) socket.send(ctx.body);
    return body;
  });

// A detached handler, with and without the user it needs
const greet = (ctx: SocketContext) => ctx.socket.send("hi");
const named = (ctx: SocketContext<{ user: User }>) => ctx.user?.name;
server<{ user: User }>().socket("open", greet, named);

router().socket("close", (ctx) => console.log(ctx.sockets.length));

// @ts-expect-error not an event
server().socket("mesage", () => {});

// `ServerError` is a class, so it works as a type too
export const codeOf = (error: ServerError): string => error.code;
export const thrown: ServerError = ServerError.NOT_FOUND();

server().get("/", (ctx) => {
  ctx.time("db");
  // @ts-expect-error a route is not a socket
  ctx.socket;
  return 200;
});
