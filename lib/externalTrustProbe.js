// Server-only Merveil integration. Never import this module into the browser.
const ENDPOINT = "https://developers.cyclothone.com/api/cyclothone/api/v1/developer/questions";
const QUESTION = "Assess the public-facing security and trust posture of www.junction.technology using passive public evidence only.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function trustedOperatorOrigin(origin, env = process.env) {
  const allowed = new Set(["https://admin.junction.technology", "https://www.junction.technology"]);
  for (const host of [env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (typeof host === "string" && /^[a-z0-9.-]+\.vercel\.app$/i.test(host)) allowed.add("https://" + host);
  }
  return typeof origin === "string" && allowed.has(origin);
}

export function trustProbeConfigured(env = process.env) {
  return Boolean(typeof env.CYCLOTHONE_API_KEY === "string" && env.CYCLOTHONE_API_KEY.trim());
}

export async function runTrustProbe({ idempotencyKey, env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  if (!UUID.test(String(idempotencyKey || ""))) return { status: 400, body: { ok: false, code: "INVALID_REQUEST_ID" } };
  if (!trustProbeConfigured(env)) return { status: 503, body: { ok: false, code: "KEY_NOT_CONFIGURED" } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: { "X-API-Key": env.CYCLOTHONE_API_KEY.trim(), "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ question: QUESTION, idempotency_key: idempotencyKey }),
    });
    // Do not forward raw upstream bodies, credentials or arbitrary URLs.
    try { await response.body?.cancel(); } catch {}
    const upstreamStatus = response.status;
    if (!response.ok) return { status: 502, body: { ok: false, code: "UPSTREAM_REJECTED", upstreamStatus, idempotencyKey } };
    // A 2xx response establishes HTTP acceptance only, not evidence validity.
    return { status: 200, body: { ok: true, code: "HTTP_ACCEPTED", upstreamStatus, idempotencyKey, evidenceVerified: false } };
  } catch {
    return { status: controller.signal.aborted ? 504 : 502, body: { ok: false, code: controller.signal.aborted ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNREACHABLE", idempotencyKey } };
  } finally { clearTimeout(timer); }
}
