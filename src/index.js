
const FALLBACK_ORIGIN =
  "https://portofolio-workernpages.snaufalm.workers.dev/";

function isOriginFailure(response) {
  return response.status >= 502 &&
         response.status <= 599;
}

async function serveFallback(request) {
  const fallbackUrl = new URL("/", FALLBACK_ORIGIN);

  // Static fallback hanya melayani GET dan HEAD.
  const fallbackRequest = new Request(fallbackUrl, {
    method: request.method,
    headers: {
      "Accept": request.headers.get("Accept") || "text/html"
    }
  });

  const response = await fetch(fallbackRequest);

  const headers = new Headers(response.headers);
  headers.set("X-Failover", "cloudflare-pages");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Jangan mengubah WebSocket menjadi halaman HTML.
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return new Response("Primary origin unavailable", {
        status: 503
      });
    }

    try {
      // Forward request ke origin yang dikonfigurasi
      // pada DNS Cloudflare (Cloudflare Tunnel).
      const response = await fetch(request);

      if (!isOriginFailure(response)) {
        return response;
      }

      console.log(
        `Origin failure: ${response.status} ${url.pathname}`
      );

    } catch (error) {
      console.error("Origin unreachable:", error);
    }

    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(
        "Primary origin unavailable. Please retry later.",
        {
          status: 503,
          headers: {
            "Content-Type": "text/plain",
            "Retry-After": "60"
          }
        }
      );
    }

    try {
      return await serveFallback(request);
    } catch (error) {
      console.error("Fallback failure:", error);

      return new Response(
        "Portfolio temporarily unavailable.",
        { status: 503 }
      );
    }
  }
};
