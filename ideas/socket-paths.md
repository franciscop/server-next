# Paths for WebSockets

Today `.socket()` takes an event, any path can connect, and `ctx.sockets` has every
client. That is enough to send to everyone, but not to one room.

## The idea

A path instead of an event, which runs for the messages sent there:

```js
server()
  .socket('/rooms/:id', (ctx) => {
    for (const socket of ctx.sockets) socket.send(ctx.body);
  });
```

```js
// In the browser
const room = new WebSocket('/rooms/42');
room.onmessage = (event) => addMessage(event.data);
room.send('Hello');
```

- With a path, `ctx.sockets` has only the clients connected to the same URL. Joining
  a room is connecting to it, and leaving it is closing the connection.
- Without a path, it still has everyone, so nothing breaks.
- `ctx.url` works in every event, with its `params` when there is a path.
- `open`, `message` and `close` stay as they are, for the whole server.
- When every socket has a path, connecting to any other is refused.

It needs the error for unknown events in the [roadmap](./roadmap.md), so that no app
has a path there that silently never runs.

## Where to stop

No named groups, `publish()`, reconnecting or sharing between several servers. One
connection is one room, so a client in three rooms opens three.

## Open questions

- Whether the "same URL" includes the query.
- Refusing a client before it connects, with a check like `uploads.validate`.
