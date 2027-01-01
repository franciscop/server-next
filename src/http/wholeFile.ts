import { bunStream } from "../body/bucket";
import type { BucketFile } from "../types";
import { hasTag } from "./etag";
import type { HeaderMap } from "./parseHeaders";

// A file from its first byte to its last, and its length when it is certain. A
// slice is exact even if the file grows meanwhile, and a bucket refuses it for a
// file stored compressed, whose size is not the one of its content.
export default async function wholeFile(
  file: BucketFile,
  size: number,
  tag: string,
  request: HeaderMap = {},
): Promise<{ body: ReadableStream; length?: number }> {
  // Most likely a 304, so it is not worth waiting for the first bytes
  const known = hasTag(request["if-none-match"], tag);
  if (!file.slice || known) return { body: file.stream() };

  const native = bunStream(file, 0, size);
  if (native) return { body: native, length: size };

  const reader = file.slice(0, size).stream().getReader();
  let first: { done: boolean; value?: any } | undefined;
  try {
    first = await reader.read();
  } catch (error) {
    if ((error as { code?: string }).code !== "INVALID_CONTENT") throw error;
    return { body: file.stream() };
  }
  const body = new ReadableStream({
    async pull(controller) {
      const { done, value } = first ?? (await reader.read());
      first = undefined;
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { body, length: size };
}
