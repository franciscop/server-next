import server from "server-1";
import books from "./books.js";

const { get, post } = server.router;
const { file, json } = server.reply;

// Without CSRF, since it needs a token for the POST
server({ public: false, security: { csrf: false }, log: "error" }, [
  get("/text", () => "Hello world"),
  get("/json", () => json(books)),
  get("/users/:id", (ctx) => `User ${ctx.params.id}`),
  get("/style.css", () => file("./style.css")),
  post("/echo", (ctx) => json(ctx.data)),
]);
