import { mock, spyOn } from "bun:test";
import createWebsocket from "./createWebsocket";

describe("a socket handler that fails", () => {
  for (const [name, fail] of Object.entries({
    throws: () => JSON.parse("not json"),
    rejects: async () => JSON.parse("not json"),
  })) {
    it(`is logged when it ${name}, and the next one still runs`, async () => {
      const error = spyOn(console, "error").mockImplementation(() => {});
      const next = mock();
      const route = { path: "message", options: {}, fns: [fail, next] };
      const ws = createWebsocket([], { socket: [route] });
      try {
        expect(() => ws.message({} as WebSocket, "not json")).not.toThrow();
        await Bun.sleep(1);
        expect(error.mock.calls[0][0]).toContain("message handler failed");
        expect(next).toHaveBeenCalledTimes(1);
      } finally {
        error.mockRestore();
      }
    });
  }
});
