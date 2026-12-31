import server, { redirect } from "../..";

// Logging demo. Run this file, make some requests and watch your console:
//
//   curl localhost:3000/                            get / 200 1ms
//   curl -X POST -d 'hi there' localhost:3000/echo  post /echo 200 1ms
//   curl -i localhost:3000/old                      get /old 302 1ms
//   curl localhost:3000/missing                     get /missing 404 1ms

export default server({
  onResponse: (res, ctx) => {
    const time = Math.round(performance.now() - ctx.init);
    console.log(ctx.method, ctx.url.pathname, res.status, `${time}ms`);
  },
})
  .get("/", () => "Hello! Watch the requests in your console.\n")
  .post("/echo", (ctx) => ctx.body)
  .get("/old", () => redirect("/"))
  .get("/slow", async () => {
    await new Promise((done) => setTimeout(done, 250));
    return "...done\n";
  });
