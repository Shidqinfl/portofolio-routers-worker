
const FAILURE_STATUSES = new Set([
  500, 502, 503, 504, 520, 521, 522,
  523, 524, 525, 526, 527, 530
]);

function isOriginFailure(response) {
  return FAILURE_STATUSES.has(response.status);
}

function isHtmlRequest(request) {
  const accept = request.headers.get("Accept") || "";
  return accept.includes("text/html");
}

function unavailable(message, status = 503) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "60"
    }
  });
}

async function serveFallback(request, env) {
  if (!env.FALLBACK) {
    throw new Error("FALLBACK service binding is missing");
  }

  // Backup Worker menyediakan halaman statis di root.
  const fallbackRequest = new Request(
    "https://fallback.internal/",
    {
      method: request.method,
      headers: {
        "Accept": "text/html"
      }
    }
  );

  const response = await env.FALLBACK.fetch(fallbackRequest);

  const headers = new Headers(response.headers);

  headers.set("X-Failover", "backup-worker");
  headers.set("X-Origin-Mode", "fallback");
  headers.set("Cache-Control", "no-store");

  return new Response(response.body, {
    status: response.status,
    headers
  });
}

export default {
  async fetch(request, env) {
    const method = request.method;

    // WebSocket tidak dialihkan ke halaman statis.
    if (
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      return unavailable("Primary origin unavailable");
    }

    // Jangan mengirim request non-GET/HEAD ke halaman backup.
    const canFallback = ["GET", "HEAD"].includes(method);

    let originFailed = false;

    try {
      // Worker Route meneruskan request ke origin hostname asli.
      const response = await fetch(request);

      if (!isOriginFailure(response)) {
        const headers = new Headers(response.headers);

        headers.set("X-Origin-Mode", "homelab");

        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      }

      originFailed = true;

      console.error(
        `Origin failure: HTTP ${response.status}`
      );

    } catch (error) {
      originFailed = true;

      console.error("Origin fetch failed:", error);
    }

    if (!originFailed) {
      return unavailable("Unknown origin failure");
    }

    if (!canFallback) {
      return unavailable(
        "Primary origin unavailable. Please retry later."
      );
    }

    // Fallback hanya untuk navigasi halaman HTML.
    if (!isHtmlRequest(request)) {
      return unavailable("Primary origin unavailable");
    }

    try {
      return await serveFallback(request, env);

    } catch (error) {
      console.error("Backup Worker failure:", error);

      return unavailable(
        "Portfolio and backup service are temporarily unavailable."
      );
    }
  }
};
