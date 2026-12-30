import type { Context } from "../types";

const DOCS = "https://server-js.com/documentation/errors";

// A browser asks for HTML; anything else (fetch, curl, an SDK) gets the plain
// body it can parse, even in development
const wantsHtml = (ctx: Context): boolean =>
  String(ctx?.headers?.accept || "").includes("text/html");

const escapeHtml = (str: string) =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Codes are ours and look like UPLOAD_TOO_LARGE, but an app can register its
// own, so anything that is not one is neither linked nor put in an attribute.
const safeCode = (code: unknown): string | null =>
  typeof code === "string" && /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : null;

// `code` in a hint is written as `like this`, which reads better rendered
const inline = (str: string) =>
  escapeHtml(str).replace(/`([^`]+)`/g, "<code>$1</code>");

// What the operator needs, whatever the audience: the error itself, the request
// that hit it, the hint that says how to fix it and where it was thrown. The
// query is left out, since it can carry tokens.
function logLines(error: any, ctx: Context): string {
  const code = error?.code ? `${error.code}: ` : "";
  const hint = error?.hint ? `\n  ${error.hint}` : "";
  const valid = safeCode(error?.code);
  const docs = valid ? `\n  ${DOCS}#${valid.toLowerCase()}` : "";
  const at = ctx ? ` (${ctx.method.toUpperCase()} ${ctx.url.pathname})` : "";
  // Only the frames, since the stack opens by repeating the message
  const frames = String(error?.stack ?? "").match(/^\s+at .+$/gm) ?? [];
  const stack = frames.map((frame) => `\n${frame}`).join("");
  return `${code}${error?.message ?? error}${at}${hint}${docs}${stack}`;
}

// The development error page. Production never sees this: it exists so the
// message, the hint and the docs are in front of whoever is building the app,
// instead of in a log they have to go and find.
function devPage(error: any, ctx: Context, status: number): string {
  const code = safeCode(error?.code);
  const link = code ? `${DOCS}#${code.toLowerCase()}` : null;
  const title = code ?? error?.name ?? "Error";
  const stack = error?.stack ? escapeHtml(String(error.stack)) : "";

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>${status} ${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 3rem 1.5rem; font: 15px/1.6 ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 46rem; margin: 0 auto; }
  .status { font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; opacity: .6; }
  h1 { font-size: 1.5rem; }
  code { font-family: ui-monospace, monospace; font-size: .9em; background: color-mix(in srgb, currentColor 10%, transparent); padding: .1em .3em; border-radius: .2em; }
  pre { overflow-x: auto; font-size: .8rem; opacity: .7; background: light-dark(#eee, #1a1a1a); padding: 1rem; border-radius: .3rem; }
  footer { font-size: .8rem; opacity: .6; margin-top: 2rem; }
</style></head>
<body><main>
  <p class="status">${status}${code ? ` &middot; ${escapeHtml(code)}` : ""} &middot; ${escapeHtml(ctx.method.toUpperCase())} ${escapeHtml(ctx.url.pathname)}</p>
  <h1>${escapeHtml(String(error?.message ?? error))}</h1>
  ${error?.hint ? `<p>${inline(error.hint)}</p>` : ""}
  ${link ? `<p><a href="${link}">${link}</a></p>` : ""}
  ${stack ? `<pre>${stack}</pre>` : ""}
  <footer>You are seeing this because the app is in development. In production this is a plain ${status}.</footer>
</main></body></html>`;
}

// The default onError. A 4xx describes what the client got wrong, so its
// message is theirs to read. A 5xx describes what went wrong here, so it stays
// generic: the real one, its hint and its stack go to the log. In development
// the whole thing is rendered instead, since the only reader is the person
// building the app.
export function defaultOnError(thrown: any, ctx: Context): Response {
  // A Response is something to return, not to throw: taking its status here
  // would answer with its code and none of its body, so it is a plain bug.
  const error =
    thrown instanceof Response
      ? new Error("A Response was thrown; return it instead of throwing it")
      : thrown;

  // A thrown value can carry any status: one `new Response` would refuse
  // (99, 999, 200.5) or one that would answer a failure with a success. Only
  // a real error status is honoured, and anything else is ours to own.
  // A bucket's status is what the storage answered us, not our visitor. By name,
  // since the app can have its own copy of `bucket`.
  const stored = error?.name === "BucketError";
  // No file can have this name, so there is nothing to find
  const missing = stored && error.code === "INVALID_PATH";
  const claimed = missing ? 404 : stored ? 500 : Number(error?.status);
  const status =
    Number.isInteger(claimed) && claimed >= 400 && claimed <= 599
      ? claimed
      : 500;
  // A wrong name can also be a mistake in the app, so it is logged too
  if (status >= 500 || missing)
    console.error(`[server:error] ${logLines(error, ctx)}`);

  if (ctx?.platform?.production === false && wantsHtml(ctx)) {
    return new Response(devPage(error, ctx, status), {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        // The page renders a message, a stack and a path, none of which
        // it controls. Nothing may execute or be fetched, so an escaping
        // miss is inert rather than exploitable.
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      },
    });
  }
  if (missing) return new Response("Not Found", { status });
  const body = status < 500 ? error?.message : "Server Error";
  return new Response(body || "Server Error", { status });
}
