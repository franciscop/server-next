# Real-time chat with WebSockets

Build a tiny chat: every message a client sends is broadcast to everyone connected. It uses native WebSockets, with no library on either end, and works the same on Node and Bun.

## 1. The socket handlers

Handle the three socket events with `.socket(event, fn)`. `ctx.socket` is the current connection, `ctx.sockets` is every open one, and on a message `ctx.body` is what the client sent:

```js
import server, { file } from "@server/next";

export default server()
  .get('/', () => file('./index.html'))
  .socket('open', (ctx) => {
    ctx.socket.send('Welcome!');
  })
  .socket('message', (ctx) => {
    // broadcast to everyone, including the sender
    for (const socket of ctx.sockets) {
      socket.send(ctx.body);
    }
  });
```

## 2. The client

Connect with the browser's standard `WebSocket`, no client library needed:

```html
<!-- index.html -->
<input id="msg" autofocus />
<ul id="log"></ul>
<script>
  // ws://, or wss:// when the page is on https://
  const ws = new WebSocket(location.origin.replace('http', 'ws'));
  ws.onmessage = (e) => {
    const item = document.createElement('li');
    item.textContent = e.data;
    log.append(item);
  };
  msg.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      ws.send(msg.value);
      msg.value = '';
    }
  });
</script>
```

Open two tabs and type: each message shows up in both. `textContent` shows each message as plain text, so nobody can send HTML or a script to the others.

## 3. Only signed-in users (optional)

With [`auth`](/documentation/authentication) configured, the connecting user is on `ctx.user` in socket handlers too. Close unauthenticated connections yourself:

```js
  .socket('open', (ctx) => {
    if (!ctx.user) return ctx.socket.close();
    ctx.socket.send(`Welcome ${ctx.user.name}`);
  });
```

## Next steps

- Track rooms yourself (a `Map` of room → sockets) to scope broadcasts.
- Long-lived sockets run on Node and Bun, not on the edge (Cloudflare, Netlify).
