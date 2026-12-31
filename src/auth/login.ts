import createCookies from "../http/createCookies";
import setIfAbsent from "../http/setIfAbsent";
import type { Context } from "../types";
import { NAME } from "./credential";

// What `login()` was called with, waiting for the request it answers
export type Login = { id: string; data?: object; redirect?: boolean };

// A reply is made without the context, and signing a credential needs it, so
// parseResponse() finishes the job (same pattern as the event streams)
export const logins = new WeakMap<Response, Login>();

export async function applyLogin(
  res: Response,
  ctx: Context,
): Promise<Response> {
  const login = logins.get(res);
  if (!login) return res;

  const issue = ctx.app.settings.auth?.login;
  if (!issue) {
    throw new Error(
      "`login()` needs `auth: { getUser }`, to turn the id back into your " +
        "user on the next requests.",
    );
  }
  const { id, data, redirect } = login;
  const { token, cookie } = await issue(ctx, id);
  if (!cookie && data && "token" in data) {
    throw new Error("`token` in the data of `login()` is reserved, rename it.");
  }
  const { status, headers } = res;
  // A link in an email logs in with a GET, which `cache` could make public
  setIfAbsent(headers, "cache-control", "no-store");
  if (cookie) headers.append("set-cookie", createCookies(NAME, cookie));

  if (redirect) {
    // The fragment never reaches a server, so the token is not logged
    if (!cookie) {
      headers.set("location", `${headers.get("location")}#token=${token}`);
    }
    return new Response(null, { status, headers });
  }

  const body = cookie ? data : { token, ...data };
  if (!body) return new Response(null, { status, headers });
  if ([204, 205, 304].includes(status)) {
    throw new Error(
      `A ${status} has no body, and \`login()\` has to send one here.`,
    );
  }
  setIfAbsent(headers, "content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}
