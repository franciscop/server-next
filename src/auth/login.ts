import createCookies from "../http/createCookies";
import setIfAbsent from "../http/setIfAbsent";
import ServerError from "../errors";
import type { Context } from "../types";
import { NAME } from "./credential";

// What `login()` was called with, waiting for the request it answers
export type Login = { id: string; data?: object; redirect?: boolean };

// A reply is made without the context, and signing a credential needs it, so
// parseResponse() finishes the job (same pattern as the event streams)
export const logins = new WeakMap<Response, Login>();

// Another site can submit a form here with the attacker's account, leaving the
// visitor in it. A link in an email also comes from another site, but as a GET.
const fromOtherSite = ({ method, headers }: Context): boolean =>
  method !== "get" && headers["sec-fetch-site"] === "cross-site";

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
  if (cookie && fromOtherSite(ctx)) {
    const error = ServerError.AUTH_CROSS_SITE();
    const from = ctx.headers.origin ?? "another site";
    console.warn(
      `[server:auth] Refused the login at ${ctx.url.pathname} from ${from}.\n  ${error.hint}`,
    );
    throw error;
  }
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
