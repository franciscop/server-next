import type { BucketFile, Parser, Context } from "../types";
import { INF, resolveMax, tooLarge } from "./bodyLimit";
import bodyKind from "./bodyKind";
import { discard } from "./bodyParts";
import parseBody from "./parseBody";

// The request body as an unread web stream, attached by each runtime adapter
// and consumed once by resolveBody. Kept off the public Context type via a
// WeakMap so handlers only ever see ctx.body.
const bodies = new WeakMap<Context, ReadableStream>();

export function setBody(ctx: Context, body?: ReadableStream | null): void {
  if (body) bodies.set(ctx, body);
}

// The files each request has stored so far
const uploaded = new WeakMap<Context, BucketFile[]>();

// Only for a request refused before any of the app's code could see its files
export async function discardUploads(ctx: Context): Promise<void> {
  await Promise.all((uploaded.get(ctx) ?? []).map(discard));
}

// Read the body the way the resolved `parser` mode asks for it:
// - stream: hand over the unread web ReadableStream (nothing buffered, no limit)
// - raw:    the full bytes as a Buffer (buffered, so limited)
// - parse:  parsed into fields/files (the default)
//
// The size limit (`security.maxBodySize`, default 1mb) caps only the bytes that
// enter memory: full-body buffers and multipart *text* fields. File bytes
// stream through to `uploads` and are exempt, since they follow its own
// maxFileSize and maxTotalSize. The counter therefore lives at the choke points
// inside parseBody, not here.
//
// This runs at dispatch (after routing) so a per-route mode can take effect and
// a `stream` route never buffers. Both builders normalize getStream() to a web
// ReadableStream, so ctx.body is the same shape on Node and the web runtimes.
export async function resolveBody(
  ctx: Context,
  mode: Parser = "auto",
  max: number = resolveMax(undefined),
): Promise<any> {
  const stream = bodies.get(ctx);
  if (!stream) return undefined;

  // Fast-fail on a declared-too-large body before reading it, but only when
  // Content-Length reflects the bytes we'll actually buffer. Multipart bodies
  // and any upload-enabled request inflate Content-Length with file bytes that
  // stream straight to `uploads`, so we skip the pre-check there and let the
  // per-buffer counter enforce the limit on the buffered portion.
  const contentType = String(ctx.headers["content-type"] || "");
  const isMultipart = bodyKind(contentType) === "multipart";
  const declared = Number(ctx.headers["content-length"]);
  const trustDeclared = !isMultipart && !ctx.options.uploads;
  if (max !== INF && trustDeclared && declared > max) throw tooLarge(max);

  if (mode === "stream") return stream;

  if (mode === "raw") {
    const raw = Buffer.from(await new Response(stream).arrayBuffer());
    if (raw.length > max) throw tooLarge(max);
    if (!raw.length) return undefined;
    // Reflect the real received size when the client didn't send Content-Length
    // (e.g. chunked uploads), so ctx.headers is accurate.
    if (!ctx.headers["content-length"]) {
      ctx.headers["content-length"] = String(raw.length);
    }
    return raw;
  }

  // auto: hand parseBody the stream so multipart and raw-file uploads are
  // written to `uploads` as they arrive instead of being buffered whole.
  // Tally the bytes flowing past only to backfill Content-Length when the
  // client didn't send it. The size *limit* is
  // enforced inside parseBody, where it can tell buffered bytes from file bytes.
  let size = 0;
  const counted = stream.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        size += (chunk as Uint8Array).byteLength;
        controller.enqueue(chunk);
      },
    }),
  );
  const stored: BucketFile[] = [];
  uploaded.set(ctx, stored);
  const parsed = await parseBody(
    counted,
    ctx.headers["content-type"],
    ctx.options.uploads,
    max,
    Number.isFinite(declared) ? declared : undefined,
    ctx.signal,
    stored,
  );
  if (size && !ctx.headers["content-length"]) {
    ctx.headers["content-length"] = String(size);
  }
  return parsed;
}
