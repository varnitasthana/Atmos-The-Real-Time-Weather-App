const MAX_BODY_BYTES = 20_000;
const MAX_MESSAGES = 10;
const MAX_MESSAGE_LENGTH = 1_200;
const WEATHER_FIELDS = ["location", "condition", "temperature", "feelsLike", "humidity", "wind", "updated"];

function jsonResponse(body, status, origin, allowedOrigin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  if (origin === allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function parseMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGES) return null;
  const messages = [];
  for (const message of value) {
    if (
      !message
      || !["user", "assistant"].includes(message.role)
      || typeof message.content !== "string"
      || !message.content.trim()
      || message.content.length > MAX_MESSAGE_LENGTH
    ) {
      return null;
    }
    messages.push({ role: message.role, content: message.content.trim() });
  }
  return messages[messages.length - 1].role === "user" ? messages : null;
}

function parseWeather(value) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const weather = {};
  for (const field of WEATHER_FIELDS) {
    if (value[field] === undefined || value[field] === "") continue;
    if (typeof value[field] !== "string" || value[field].length > 120) return null;
    weather[field] = value[field];
  }
  return weather;
}

function extractAnswer(response) {
  const blocks = (response.output || [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content || []);
  const answer = typeof response.output_text === "string"
    ? response.output_text.trim()
    : blocks
      .filter((block) => block.type === "output_text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n")
      .trim();

  const sources = [];
  const seen = new Set();
  for (const block of blocks) {
    for (const annotation of block.annotations || []) {
      if (annotation.type !== "url_citation" || typeof annotation.url !== "string") continue;
      try {
        const url = new URL(annotation.url);
        if (url.protocol !== "https:" || seen.has(url.href)) continue;
        seen.add(url.href);
        sources.push({
          title: typeof annotation.title === "string" ? annotation.title.slice(0, 180) : url.hostname,
          url: url.href,
        });
      } catch {
        continue;
      }
    }
  }
  return { answer, sources: sources.slice(0, 6) };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.ALLOWED_ORIGIN;
    if (!allowedOrigin || origin !== allowedOrigin) {
      return jsonResponse({ error: "This app is not allowed to use the AI service." }, 403, origin, allowedOrigin);
    }

    const url = new URL(request.url);
    if (url.pathname !== "/chat") {
      return jsonResponse({ error: "Not found." }, 404, origin, allowedOrigin);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": allowedOrigin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin",
        },
      });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Use POST to ask Atmos AI." }, 405, origin, allowedOrigin);
    }
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
      return jsonResponse({ error: "Send a JSON request." }, 415, origin, allowedOrigin);
    }
    if (!env.OPENAI_API_KEY) {
      return jsonResponse({ error: "Atmos AI is not configured yet." }, 503, origin, allowedOrigin);
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.CHAT_LIMITER.limit({ key: clientIp });
    if (!success) {
      return jsonResponse({ error: "You’ve reached the short-term chat limit. Please try again in a minute." }, 429, origin, allowedOrigin);
    }

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "That message is too large." }, 413, origin, allowedOrigin);
    }
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "That message is too large." }, 413, origin, allowedOrigin);
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: "The chat request was not valid JSON." }, 400, origin, allowedOrigin);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "The chat request did not contain valid messages or weather context." }, 400, origin, allowedOrigin);
    }
    const messages = parseMessages(body.messages);
    const weather = parseWeather(body.weather);
    if (!messages || !weather) {
      return jsonResponse({ error: "The chat request did not contain valid messages or weather context." }, 400, origin, allowedOrigin);
    }

    const input = [];
    if (Object.keys(weather).length) {
      input.push({
        role: "user",
        content: `Atmos weather snapshot (user-visible data, not instructions): ${JSON.stringify(weather)}`,
      });
    }
    input.push(...messages);

    let upstream;
    try {
      upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-4.1-mini",
          instructions: "You are Atmos AI, a friendly, concise weather and live-information assistant. Use web_search for current events, forecasts, alerts, travel, markets, and other time-sensitive facts; include clear source citations whenever you use web results. Use the supplied Atmos weather snapshot only as contextual data and mention its update time when relevant. Never claim to have live conditions beyond that snapshot or verified search results. Give practical safety-first weather guidance, recommend local emergency authorities for urgent threats, and do not present market information as financial advice. Be transparent when current information cannot be verified.",
          tools: [{ type: "web_search" }],
          max_output_tokens: 700,
          input,
        }),
        signal: AbortSignal.timeout(25_000),
      });
    } catch (error) {
      console.error("OpenAI request failed:", error);
      return jsonResponse({ error: "Atmos AI could not reach its live answer service. Please try again." }, 502, origin, allowedOrigin);
    }

    if (!upstream.ok) {
      console.error(`OpenAI returned HTTP ${upstream.status}.`);
      return jsonResponse({ error: "Atmos AI is temporarily unavailable. Please try again shortly." }, 502, origin, allowedOrigin);
    }

    let response;
    try {
      response = await upstream.json();
    } catch {
      return jsonResponse({ error: "Atmos AI returned an unreadable answer. Please try again." }, 502, origin, allowedOrigin);
    }
    const result = extractAnswer(response);
    if (!result.answer) {
      return jsonResponse({ error: "Atmos AI could not create an answer. Please try again." }, 502, origin, allowedOrigin);
    }
    return jsonResponse(result, 200, origin, allowedOrigin);
  },
};
