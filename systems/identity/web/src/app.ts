import { hash } from "node:crypto";
import { createAssetServer } from "remix/assets";
import { createCookie } from "remix/cookie";
import { html } from "remix/html-template";
import { redirect } from "remix/response/redirect";
import { createRouter } from "remix/router";

import { page } from "./page.ts";

const { IDENTITY_API_ORIGIN, WEB_ORIGIN } = process.env;
if (!WEB_ORIGIN) throw new Error("WEB_ORIGIN is required");
if (!IDENTITY_API_ORIGIN) throw new Error("IDENTITY_API_ORIGIN is required");

const api = new URL("/identity/v1", IDENTITY_API_ORIGIN);
if (api.origin !== IDENTITY_API_ORIGIN)
  throw new Error("IDENTITY_API_ORIGIN must be an origin");
if (!["http:", "https:"].includes(api.protocol))
  throw new Error("IDENTITY_API_ORIGIN must use HTTP or HTTPS");

const web = new URL(WEB_ORIGIN);
if (web.origin !== WEB_ORIGIN) throw new Error("WEB_ORIGIN must be an origin");
const secure = web.protocol === "https:";
const localHttp =
  process.env.NODE_ENV === "development" &&
  web.protocol === "http:" &&
  (web.hostname === "localhost" || web.hostname.endsWith(".localhost"));
if (!secure && !localHttp) {
  throw new Error("WEB_ORIGIN must use HTTPS or local development HTTP");
}

const session = createCookie(secure ? "__Host-session" : "session", {
  // The cookie is already an opaque base64url token.
  decode: String,
  encode: String,
  httpOnly: true,
  secure,
});

const passkey = createCookie(secure ? "__Host-passkey" : "passkey", {
  httpOnly: true,
  sameSite: "Strict",
  secure,
});

export const assets = createAssetServer({
  allowFiles: ["public/styles.css", "public/passkeys.ts"],
  basePath: "/identity",
  mounts: { assets: "public" },
  rootDir: import.meta.dirname,
  watch: false,
});

export const app = createRouter({
  middleware: [
    async ({ headers, method }, next) => {
      if (method === "POST" && headers.get("Origin") !== WEB_ORIGIN)
        return new Response(null, { status: 403 });

      try {
        const response = await next();
        if (!response.headers.has("Cache-Control"))
          response.headers.set("Cache-Control", "no-store");
        return response;
      } catch (error) {
        if (
          error instanceof DOMException ||
          (error instanceof TypeError && error.cause)
        ) {
          return new Response(
            "Identity is temporarily unavailable. Check for changes before trying again.",
            {
              headers: { "Cache-Control": "no-store" },
              status: 503,
            },
          );
        }
        throw error;
      }
    },
  ],
});

app.get("/livez", () => new Response("ok"));
app.get("/readyz", () => new Response("ok"));

app.get("/identity/assets/*path", async ({ request }) => {
  const asset = await assets.fetch(request);
  return asset ?? new Response("Not Found", { status: 404 });
});

app.get("/identity/signup", async ({ headers }) => {
  if (await session.parse(headers.get("Cookie")))
    return redirect("/identity/accounts");

  return page(
    "Sign up",
    html`
      <form id="passkey" action="/identity/signup" method="post">
        <button disabled>Sign up with passkey</button>
      </form>
      <a href="/identity/login">Log in</a>
      <div role="alert"></div>
      <noscript>Enable JavaScript to use passkeys.</noscript>
      <script type="module" src="/identity/assets/passkeys.ts"></script>
    `,
  );
});

app.post("/identity/signup/options", async ({ headers, request }) => {
  if (await session.parse(headers.get("Cookie")))
    return new Response(null, { status: 409 });

  const response = await fetch(`${api}/passkeys/registration/options`, {
    method: "POST",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return new Response(null, { status: response.status });
  }
  const options = await response.json();
  return Response.json(options, {
    headers: { "Set-Cookie": await passkey.serialize(options.challenge) },
  });
});

app.post("/identity/signup", async ({ headers, request }) => {
  if (await session.parse(headers.get("Cookie")))
    return new Response(null, { status: 409 });
  const challenge = await passkey.parse(headers.get("Cookie"));
  if (!challenge) return new Response(null, { status: 422 });

  const credential = await request.json().catch(() => null);
  if (!credential) return new Response(null, { status: 400 });

  const response = await fetch(`${api}/passkeys/registration`, {
    body: JSON.stringify({ challenge, credential }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return new Response(null, { status: response.status });
  }

  const { expires_in: maxAge, session_token } = await response.json();
  return new Response(null, {
    headers: [
      ["Set-Cookie", await session.serialize(session_token, { maxAge })],
      ["Set-Cookie", await passkey.serialize("", { maxAge: 0 })],
    ],
    status: 204,
  });
});

app.get("/identity/login", async ({ headers }) => {
  if (await session.parse(headers.get("Cookie")))
    return redirect("/identity/accounts");

  return page(
    "Log in",
    html`
      <form id="passkey" action="/identity/login" method="post">
        <button disabled>Log in with passkey</button>
      </form>
      <a href="/identity/signup">Sign up</a>
      <div role="alert"></div>
      <noscript>Enable JavaScript to use passkeys.</noscript>
      <script type="module" src="/identity/assets/passkeys.ts"></script>
    `,
  );
});

app.post("/identity/login/options", async ({ headers, request }) => {
  if (await session.parse(headers.get("Cookie")))
    return new Response(null, { status: 409 });

  const response = await fetch(`${api}/passkeys/authentication/options`, {
    method: "POST",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return new Response(null, { status: response.status });
  }
  const options = await response.json();
  return Response.json(options, {
    headers: { "Set-Cookie": await passkey.serialize(options.challenge) },
  });
});

app.post("/identity/login", async ({ headers, request }) => {
  if (await session.parse(headers.get("Cookie")))
    return new Response(null, { status: 409 });
  const challenge = await passkey.parse(headers.get("Cookie"));
  if (!challenge) return new Response(null, { status: 422 });

  const credential = await request.json().catch(() => null);
  if (!credential) return new Response(null, { status: 400 });

  const response = await fetch(`${api}/passkeys/authentication`, {
    body: JSON.stringify({ challenge, credential }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return new Response(null, { status: response.status });
  }

  const { expires_in: maxAge, session_token } = await response.json();
  return new Response(null, {
    headers: [
      ["Set-Cookie", await session.serialize(session_token, { maxAge })],
      ["Set-Cookie", await passkey.serialize("", { maxAge: 0 })],
    ],
    status: 204,
  });
});

app.post("/identity/logout", async ({ headers, request }) => {
  const token = await session.parse(headers.get("Cookie"));
  if (!token) return redirect("/identity/login", 303);

  const form = await request.formData().catch(() => null);
  if (!form) return new Response("Invalid logout form.", { status: 400 });
  if (form.get("session") !== hash("sha256", token)) {
    return new Response("Your session changed. Reopen Accounts.", {
      status: 409,
    });
  }

  const response = await fetch(`${api}/session`, {
    headers: { Authorization: `Bearer ${token}` },
    method: "DELETE",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  await response.body?.cancel();
  if (!response.ok && response.status !== 401)
    return new Response("Could not log out. Please try again.", {
      status: response.status,
    });

  return redirect("/identity/login", {
    headers: [
      ["Set-Cookie", await session.serialize("", { maxAge: 0 })],
      ["Set-Cookie", await passkey.serialize("", { maxAge: 0 })],
    ],
    status: 303,
  });
});

app.get("/identity/accounts", async ({ headers, request }) => {
  const token = await session.parse(headers.get("Cookie"));
  if (!token) return redirect("/identity/login");

  const response = await fetch(`${api}/accounts`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401)
      return redirect("/identity/login", {
        headers: { "Set-Cookie": await session.serialize("", { maxAge: 0 }) },
      });
    return new Response("Accounts unavailable.", { status: response.status });
  }

  const { accounts }: { accounts: { name: string }[] } = await response.json();
  const sessionHash = hash("sha256", token);
  return page(
    "Accounts",
    html`
      <ul>
        ${accounts.map(({ name }) => html`<li>${name}</li>`)}
      </ul>
      <form action="/identity/accounts" method="post">
        <input type="hidden" name="session" value="${sessionHash}" />
        <label for="name">Account name</label>
        <input id="name" name="name" required />
        <button>Create account</button>
      </form>
      <form action="/identity/logout" method="post">
        <input type="hidden" name="session" value="${sessionHash}" />
        <button id="logout">Log out</button>
      </form>
    `,
  );
});

app.post("/identity/accounts", async ({ headers, request }) => {
  const token = await session.parse(headers.get("Cookie"));
  if (!token) return redirect("/identity/login", 303);

  const form = await request.formData().catch(() => null);
  if (!form) return new Response("Invalid account form.", { status: 400 });
  // A different person may have signed in since this form was opened.
  if (form.get("session") !== hash("sha256", token)) {
    return new Response("Your session changed. Reopen Accounts.", {
      status: 409,
    });
  }

  const response = await fetch(`${api}/accounts`, {
    body: JSON.stringify({ name: form.get("name") }),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    method: "POST",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
  });
  await response.body?.cancel();
  if (response.status === 401)
    return redirect("/identity/login", {
      headers: { "Set-Cookie": await session.serialize("", { maxAge: 0 }) },
      status: 303,
    });
  if (response.status === 400)
    return new Response("Invalid account name.", { status: 400 });
  if (!response.ok)
    return new Response("Check your accounts before trying again.", {
      status: response.status,
    });
  return redirect("/identity/accounts", 303);
});
