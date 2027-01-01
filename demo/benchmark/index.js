import server, { file } from "../../index.js";
import books from "./books.js";

// The server of this version. Run the comparison with `npm start`.

export default server()
  .get("/text", () => "Hello world")
  .get("/json", () => books)
  .get("/users/:id", (ctx) => `User ${ctx.url.params.id}`)
  .get("/style.css", () => file("./style.css"))
  .post("/echo", (ctx) => ctx.body);
