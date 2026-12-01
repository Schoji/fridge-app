// Talking to Hermes (OpenAI-compatible /v1 API on the `hermes` VM). Runs on
// Piotr's subscription, so there is no paid model API key in this app.
//
// Hermes is a full agent with tools and there is no per-request way to turn
// them off, so callers ask only for a JSON answer and act on it themselves —
// Hermes never touches the fridge data directly.

const HERMES_URL = (
  process.env.HERMES_V1_URL ?? "http://192.168.122.10:8642"
).replace(/\/+$/, "");
const TIMEOUT_MS = 90_000;

// Which model Hermes runs these calls on. Without an explicit model Hermes uses
// its own default (Opus), which is overkill for reading a label or editing a
// list, so the app asks for Sonnet through the Claude-subscription plugin.
// HERMES_MODEL="" falls back to Hermes' default model.
const MODEL = process.env.HERMES_MODEL ?? "claude-sonnet-5-5";
const PROVIDER =
  process.env.HERMES_PROVIDER ?? "claude-subscription-directsdk-experimental";

export class HermesError extends Error {
  constructor(
    message: string, // Polish, shown to the user
    public status: number
  ) {
    super(message);
  }
}

type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export function todayInWarsaw(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Sends one system + user message and returns the assistant's text. */
export async function askHermes(
  system: string,
  user: string | ContentPart[],
  tag: string
): Promise<string> {
  const key = process.env.HERMES_V1_KEY;
  if (!key) {
    throw new HermesError("HERMES_V1_KEY is not configured on the server", 500);
  }

  let sessionId: string | null = null;
  try {
    let res: Response;
    try {
      res = await fetch(`${HERMES_URL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: MODEL || "hermes-agent",
          ...(MODEL && PROVIDER ? { provider: PROVIDER } : {}),
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      console.error(`${tag}: request failed`, err);
      throw new HermesError("Hermes jest niedostępny", 504);
    }
    sessionId = res.headers.get("X-Hermes-Session-Id");

    if (!res.ok) {
      console.error(`${tag}: Hermes returned`, res.status, await res.text());
      throw new HermesError("Hermes nie odpowiedział poprawnie", 502);
    }
    const body = await res.json();
    return body?.choices?.[0]?.message?.content ?? "";
  } finally {
    // Every /v1 call leaves a session in Hermes; drop it so these calls don't
    // pile up next to real conversations.
    if (sessionId) {
      fetch(`${HERMES_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }
  }
}

/** First {...} object in a model answer, or null. */
export function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}
