# Build a REST API with JavaScript

We'll build a small notes API from scratch: list, create, read, update and delete notes. Everything here runs the same on Node and Bun.

## 1. The server

```bash
npm install server
```

```js
// index.js
import server from "server";

export default server()
  .get('/', () => 'Notes API');
```

Run it and open [http://localhost:3000](http://localhost:3000):

```bash
NODE_ENV=development node index.js   # or: NODE_ENV=development bun index.js
```

`NODE_ENV=development` shows the details of any error, so use it only on your computer.

## 2. List and create

Keep the notes in a `Map` for now (swap it for a [polystore](https://polystore.dev/) store like Redis to persist them). Return a value from a handler and it is sent as JSON; return a number and it becomes the status code.

```js
import server, { status } from "server";

const notes = new Map();

export default server()
  // GET /notes → every note
  .get('/notes', () => [...notes.values()])

  // POST /notes → create one from the JSON body
  .post('/notes', (ctx) => {
    const id = crypto.randomUUID();
    const note = { id, text: ctx.body.text };
    notes.set(id, note);
    return status(201).json(note);
  });
```

Try it:

```bash
curl localhost:3000/notes
curl -X POST localhost:3000/notes -H content-type:application/json -d '{"text":"Buy milk"}'
```

## 3. Read, update and delete one

Add a route parameter and read it from `ctx.url.params`. A missing note just returns `404`.

```js
  // GET /notes/:id
  .get('/notes/:id', (ctx) => notes.get(ctx.url.params.id) || 404)

  // PUT /notes/:id
  .put('/notes/:id', (ctx) => {
    const note = notes.get(ctx.url.params.id);
    if (!note) return 404;
    note.text = ctx.body.text;
    return note;
  })

  // DELETE /notes/:id → 204 No Content
  .delete('/notes/:id', (ctx) => {
    notes.delete(ctx.url.params.id);
    return 204;
  });
```

## 4. Test it

No ports or running server needed. [`.test()`](/documentation/testing) drives requests through the full middleware stack:

```js
// index.test.js
import app from "./index.js";

it('creates and reads a note', async () => {
  const api = app.test();

  const created = await api.post('/notes', { text: 'Hello' });
  expect(created.status).toBe(201);
  const { id } = await created.json();

  const read = await api.get(`/notes/${id}`);
  expect(await read.json()).toMatchObject({ text: 'Hello' });
});
```

## Next steps

- Persist notes in a [polystore](https://polystore.dev/) store (Redis, the filesystem, and more) instead of a `Map`.
- Add [authentication](/documentation/authentication) so each user only sees their own notes.
- Accept file attachments with [uploads](/documentation/options#optionsuploads).
