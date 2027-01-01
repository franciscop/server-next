// Compile-time checks for uploads in ctx.body. Checked by `tsc`, not run.
import { z } from "zod";
import server, { type Context, UploadedFile } from ".";

const Profile = z.object({
  name: z.string(),
  avatar: z.instanceof(UploadedFile),
});

server()
  // With no schema the body is open
  .post("/open", (ctx) => ctx.body.avatar.path)
  .post("/typed", { body: Profile }, (ctx) => {
    const path: string = ctx.body.avatar.path;
    // @ts-expect-error `nope` is not in a file
    ctx.body.avatar.nope;
    // @ts-expect-error `photo` is not part of the schema
    ctx.body.photo;
    return { path };
  })
  // Returned as they are, or inside of an object
  .post("/file", { body: Profile }, (ctx) => ctx.body.avatar)
  .post("/nested", { body: Profile }, (ctx) => ({ file: ctx.body.avatar }));

export const detached = (ctx: Context<{ body: typeof Profile }>) =>
  ctx.body.avatar.size;
