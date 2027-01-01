import server from "../..";

// Hover `id` and `date` in your editor: their types come from the path
export default server()
  .get("/pages/:id", (ctx) => {
    const id = ctx.url.params.id; // string
    return `Page ${id.toUpperCase()}`;
  })
  .get("/users/:id(number)", (ctx) => {
    const id = ctx.url.params.id; // number
    return `User ${id.toFixed(0)}`;
  })
  .get("/reports/:date(date)", (ctx) => {
    const date = ctx.url.params.date; // Date
    return `Report of ${date.toDateString()}`;
  });
