import type { ServerResponse } from "node:http";
import parseHeaders from "../http/parseHeaders";

// Until the client has read enough to send it more, or has left
const drained = (response: ServerResponse): Promise<void> =>
  new Promise((resolve) => {
    if (response.destroyed) return resolve();
    const done = () => {
      response.off("drain", done);
      response.off("close", done);
      resolve();
    };
    response.on("drain", done);
    response.on("close", done);
  });

// The mirror of toWeb: pump a fetch Response into Node's ServerResponse.
export default async function writeResponse(
  out: Response,
  response: ServerResponse,
): Promise<void> {
  // The client hung up while the handler was still working. There is nobody
  // to write to, and `writeHead` on a closed socket throws, so drop the body
  // instead of sending a response nobody receives.
  if (response.destroyed || response.writableEnded) {
    out.body?.cancel().catch(() => {});
    return;
  }
  response.writeHead(out.status || 200, parseHeaders(out.headers));
  try {
    if (out.body instanceof ReadableStream) {
      // Cancel the reader on disconnect so the source cleans up, instead
      // of looping forever writing to a dead socket.
      const reader = out.body.getReader();
      response.on("close", () => reader.cancel().catch(() => {}));
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        // Reading on would keep in memory what a slow client has not received
        if (!response.write(value)) await drained(response);
      }
    } else {
      response.write(out.body || "");
    }
    response.end();
  } catch {
    // The stream errored after the headers (and maybe some body) were sent,
    // so we can't change the status. Abort the connection so the client sees
    // a truncated/failed response rather than a clean end, and we don't leak
    // an unhandled rejection out of the request callback.
    if (!response.destroyed) response.destroy();
  }
}
