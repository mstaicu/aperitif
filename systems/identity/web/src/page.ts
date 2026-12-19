import { html, type SafeHtml } from "remix/html-template";
import { createHtmlResponse } from "remix/response/html";

export function page(title: string, content: SafeHtml) {
  return createHtmlResponse(
    html`
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>${title} · Identity</title>
          <link rel="stylesheet" href="/identity/assets/styles.css" />
        </head>
        <body>
          <main>
            <h1>${title}</h1>
            ${content}
          </main>
        </body>
      </html>
    `,
    {
      headers: {
        "Content-Security-Policy":
          "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        "Referrer-Policy": "same-origin",
      },
    },
  );
}
