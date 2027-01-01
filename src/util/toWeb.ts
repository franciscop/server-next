import type { Readable } from "node:stream";

export default function toWeb(nodeStream: Readable): ReadableStream {
  if (typeof ReadableStream === "undefined") {
    throw new Error("Environment not supported, please report this as a bug");
  }
  return new ReadableStream({
    start(controller) {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        if (error) controller.error(error);
        else controller.close();
      };
      // Destroyed without an error, it only says "close"
      const closed = () => {
        if (nodeStream.destroyed) {
          finish(new Error("The stream was destroyed before it ended"));
        }
      };
      nodeStream.on("data", (chunk) => {
        if (done) return;
        controller.enqueue(chunk);
        // Until pull(), so a slow client does not fill the memory
        if ((controller.desiredSize ?? 0) <= 0) nodeStream.pause();
      });
      nodeStream.on("end", () => finish());
      nodeStream.on("error", finish);
      nodeStream.on("close", closed);
      closed();
    },
    pull() {
      nodeStream.resume();
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}
