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
    // HTTP/2 and HTTP/3 can omit Content-Length. Enforce the limit on the stream too.
    const limit = 96;
    if (headers.has("Content-Length")) {
      const length = Number(headers.get("Content-Length"));
      if (!Number.isInteger(length) || length < 1 || length > limit) return reply(413);
    }
    let data;
    try {
      const bytes = new Uint8Array(limit);
      let size = 0;
      for await (const chunk of request.body) {
        if (size + chunk.byteLength > limit) return reply(413);
        bytes.set(chunk, size);
        size += chunk.byteLength;
      }
      data = JSON.parse(new TextDecoder().decode(bytes.subarray(0,size)));
    } catch { return reply(400); }
    if (!Array.isArray(data) || data.length !== 3 || !validEvent(...data)) return reply(400);
    const [event, detail, theme] = data;
    try {
      env.EVENTS.writeDataPoint({ indexes:[event], blobs:[event,detail,theme] });
      return reply(204);
    } catch { return reply(503); }
  }
};
