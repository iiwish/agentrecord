import { validEvent } from "./analytics.mjs";

const origin = "https://recap.ouvo.ai";
const reply = status => new Response(null, {status, headers:{"Cache-Control":"no-store"}});

export default {
  async fetch(request, env) {
    const headers = request.headers;
    if (request.url !== origin + "/_events") return reply(404);
    if (request.method !== "POST") return reply(405);
    if (headers.get("Origin") !== origin || (headers.get("Sec-Fetch-Site") ?? "same-origin") !== "same-origin") return reply(403);
    if (headers.get("DNT") === "1" || headers.get("Sec-GPC") === "1") return reply(204);
    if (headers.get("Content-Type") !== "application/json" || headers.has("Content-Encoding")) return reply(415);
    // Reject chunked/oversized input before touching the body. The site posts a string of known length.
    const length = Number(headers.get("Content-Length"));
    if (!Number.isInteger(length) || length < 1 || length > 96) return reply(413);
    let data;
    try { data = await request.json(); } catch { return reply(400); }
    if (!Array.isArray(data) || data.length !== 3 || !validEvent(...data)) return reply(400);
    const [event, detail, theme] = data;
    try {
      env.EVENTS.writeDataPoint({ indexes:[event], blobs:[event,detail,theme] });
      return reply(204);
    } catch { return reply(503); }
  }
};
