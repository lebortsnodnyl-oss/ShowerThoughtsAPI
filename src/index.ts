interface Env {
  AI: Ai;
  DB: D1Database;
  RATE_LIMIT_SALT?: string;
  ENVIRONMENT?: string;
  RATE_LIMIT_REQUESTS?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  SIMILARITY_THRESHOLD?: string;
  SIMILARITY_HISTORY_WINDOW?: string;
  GENERATION_RETRIES?: string;
  RETENTION_DAYS?: string;
}

type Category = "everyday" | "technology" | "science" | "language" | "society" | "nature" | "time" | "existential" | "philosophy" | "absurd";
type Style = "mixed" | "witty" | "thoughtful" | "strange" | "philosophical";
type Thought = { id: string; text: string; category: Category; style: Style; created_at: string };
type ThoughtRow = { id: string; text: string; category: Category; style: Style; created_at: string; text_hash: string; embedding: string };

const GENERATION_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";
const CATEGORIES: Category[] = ["everyday", "technology", "science", "language", "society", "nature", "time", "existential", "philosophy", "absurd"];
const STYLES: Style[] = ["mixed", "witty", "thoughtful", "strange", "philosophical"];
const DIRECTIONS = [
  "Notice a hidden dependency people overlook in an ordinary routine.",
  "Find an unexpected consequence of a familiar design choice.",
  "Compare two everyday things that quietly do the same job.",
  "Reveal a small social rule that would seem strange if explained literally.",
  "Explore how a tool changes what people remember or pay attention to.",
  "Find a subtle mismatch between how something feels and how it works.",
  "Trace an ordinary object back to a surprising assumption about time or space.",
  "Notice a boundary humans invented that nature does not recognize.",
  "Find a gentle paradox in a common word, habit, or technology.",
  "Describe an ordinary experience from the perspective of something that cannot experience it.",
  "Connect a small inconvenience to a larger system people rarely notice.",
  "Look for an interesting thing that becomes invisible because it works reliably."
];

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const allowedTones: Record<Style, string> = {
  mixed: "Use a fresh blend of wit and insight.",
  witty: "Use dry, light wit without turning the observation into a joke setup.",
  thoughtful: "Make the reader pause and notice an overlooked implication.",
  strange: "Take an unexpected but coherent angle on something familiar.",
  philosophical: "Explore a compact question about perception, identity, time, or meaning."
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });

    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === "GET" && path === "/health") {
        const check = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
        return json({ success: true, status: "ok", database: check?.ok === 1 ? "ok" : "unavailable", ai: "configured" }, check?.ok === 1 ? 200 : 503, origin);
      }
      if (request.method === "GET" && path === "/v1/categories") return json({ success: true, categories: CATEGORIES, styles: STYLES }, 200, origin);

      if ((request.method === "GET" || request.method === "POST") && path === "/v1/thought") {
        const options = request.method === "GET" ? readQueryOptions(url) : await readPostOptions(request);
        if (options instanceof Response) return addCors(options, origin);
        const limited = await checkRateLimit(request, env);
        if (limited) return addCors(limited, origin);
        const thought = await generateThought(env, options.category, options.style);
        return json({ success: true, thought, generation: { cached: false } }, 200, origin);
      }

      if (request.method === "GET" && path === "/v1/thoughts") {
        const countParam = url.searchParams.get("count") ?? "1";
        if (!/^[1-3]$/.test(countParam)) return json({ success: false, error: { code: "invalid_count", message: "count must be an integer from 1 to 3." } }, 400, origin);
        const options = readQueryOptions(url);
        if (options instanceof Response) return addCors(options, origin);
        const count = Number(countParam);
        for (let i = 0; i < count; i++) {
          const limited = await checkRateLimit(request, env);
          if (limited) return addCors(limited, origin);
        }
        const thoughts: Thought[] = [];
        for (let i = 0; i < count; i++) thoughts.push(await generateThought(env, options.category, options.style));
        return json({ success: true, thoughts, generation: { cached: false } }, 200, origin);
      }

      if (request.method === "GET" && path === "/v1/recent") {
        const limit = url.searchParams.get("limit") ?? "10";
        if (!/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) return json({ success: false, error: { code: "invalid_limit", message: "limit must be an integer from 1 to 50." } }, 400, origin);
        const result = await env.DB.prepare("SELECT id, text, category, style, created_at FROM thoughts ORDER BY created_at DESC LIMIT ?").bind(Number(limit)).all<Thought>();
        return json({ success: true, thoughts: result.results }, 200, origin);
      }

      if (request.method === "GET" && path === "/v1/stats") {
        const [total, categories] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS total FROM thoughts").first<{ total: number }>(),
          env.DB.prepare("SELECT category, COUNT(*) AS count FROM thoughts GROUP BY category ORDER BY category").all<{ category: Category; count: number }>()
        ]);
        return json({ success: true, stats: { total_thoughts: total?.total ?? 0, by_category: categories.results } }, 200, origin);
      }

      return json({ success: false, error: { code: "not_found", message: "Endpoint not found." } }, 404, origin);
    } catch (error) {
      console.error("request_failed", safeErrorDetail(error));
      return json({ success: false, error: { code: "service_unavailable", message: "The request could not be completed. Please try again shortly." } }, 503, origin);
    }
  }
} satisfies ExportedHandler<Env>;

function corsHeaders(origin: string | null): HeadersInit {
  return {
    "access-control-allow-origin": origin ?? "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "Origin"
  };
}
function addCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(origin))) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...corsHeaders(origin) } });
}
function errorResponse(code: string, message: string, status: number): Response {
  return json({ success: false, error: { code, message } }, status, null);
}

function readQueryOptions(url: URL): { category?: Category; style: Style } | Response {
  const category = url.searchParams.get("category");
  const style = url.searchParams.get("style") ?? "mixed";
  if (category && !CATEGORIES.includes(category as Category)) return errorResponse("invalid_category", `category must be one of: ${CATEGORIES.join(", ")}.`, 400);
  if (!STYLES.includes(style as Style)) return errorResponse("invalid_style", `style must be one of: ${STYLES.join(", ")}.`, 400);
  return { category: category as Category | undefined, style: style as Style };
}
async function readPostOptions(request: Request): Promise<{ category?: Category; style: Style } | Response> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return errorResponse("unsupported_media_type", "Send a JSON request body.", 415);
  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("invalid_json", "Request body must be valid JSON.", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse("invalid_body", "Request body must be a JSON object.", 400);
  const obj = body as Record<string, unknown>;
  if (Object.keys(obj).some((key) => !["category", "style"].includes(key))) return errorResponse("invalid_body", "Only category and style are accepted.", 400);
  if (obj.category !== undefined && (typeof obj.category !== "string" || !CATEGORIES.includes(obj.category as Category))) return errorResponse("invalid_category", `category must be one of: ${CATEGORIES.join(", ")}.`, 400);
  if (obj.style !== undefined && (typeof obj.style !== "string" || !STYLES.includes(obj.style as Style))) return errorResponse("invalid_style", `style must be one of: ${STYLES.join(", ")}.`, 400);
  return { category: obj.category as Category | undefined, style: (obj.style as Style | undefined) ?? "mixed" };
}

async function checkRateLimit(request: Request, env: Env): Promise<Response | null> {
  const salt = env.RATE_LIMIT_SALT;
  const address = request.headers.get("cf-connecting-ip");
  if (!salt || !address) return errorResponse("rate_limit_unavailable", "Rate limiting is not configured for this deployment.", 503);
  const key = await sha256(`${salt}:${address}`);
  const now = Math.floor(Date.now() / 1000);
  const windowSeconds = boundedInt(env.RATE_LIMIT_WINDOW_SECONDS, 60, 10, 3600);
  const maxRequests = boundedInt(env.RATE_LIMIT_REQUESTS, 20, 1, 100);
  const bucket = Math.floor(now / windowSeconds) * windowSeconds;
  const result = await env.DB.prepare(`
    INSERT INTO rate_limits (client_hash, window_start, request_count)
    VALUES (?, ?, 1)
    ON CONFLICT(client_hash) DO UPDATE SET
      window_start = excluded.window_start,
      request_count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.request_count + 1 ELSE 1 END
    RETURNING request_count
  `).bind(key, bucket).first<{ request_count: number }>();
  if ((result?.request_count ?? maxRequests + 1) > maxRequests) {
    const response = errorResponse("rate_limited", "Request limit reached. Please wait before generating more thoughts.", 429);
    const headers = new Headers(response.headers);
    headers.set("retry-after", String(bucket + windowSeconds - now));
    return new Response(response.body, { status: 429, headers });
  }
  return null;
}

async function generateThought(env: Env, category: Category | undefined, style: Style): Promise<Thought> {
  const historyLimit = boundedInt(env.SIMILARITY_HISTORY_WINDOW, 250, 25, 1000);
  const threshold = boundedFloat(env.SIMILARITY_THRESHOLD, 0.88, 0.7, 0.99);
  const retries = boundedInt(env.GENERATION_RETRIES, 3, 1, 5);
  const recent = await env.DB.prepare("SELECT text, text_hash, embedding FROM thoughts ORDER BY created_at DESC LIMIT ?").bind(historyLimit).all<Pick<ThoughtRow, "text" | "text_hash" | "embedding">>();
  const seen = recent.results;
  for (let attempt = 0; attempt < retries; attempt++) {
    const targetCategory = category ?? choose(CATEGORIES);
    const candidate = await askModel(env, targetCategory, style, seen.map((row) => row.text).slice(0, 12), attempt);
    if (!isQualityThought(candidate)) continue;
    const textHash = await sha256(normalizeText(candidate));
    if (seen.some((row) => row.text_hash === textHash || lexicalSimilarity(candidate, row.text) >= 0.78)) continue;
    const vector = await embed(env, candidate);
    if (seen.some((row) => cosineSimilarity(vector, JSON.parse(row.embedding) as number[]) >= threshold)) continue;
    const thought: Thought = { id: `st_${crypto.randomUUID().replaceAll("-", "")}`, text: candidate, category: targetCategory, style, created_at: new Date().toISOString() };
    const inserted = await env.DB.prepare("INSERT OR IGNORE INTO thoughts (id, text, category, style, created_at, text_hash, embedding) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(thought.id, thought.text, thought.category, thought.style, thought.created_at, textHash, JSON.stringify(vector)).run();
    if (inserted.meta.changes === 1) {
      const retention = boundedInt(env.RETENTION_DAYS, 180, 30, 3650);
      if (Math.random() < 0.02) await env.DB.prepare("DELETE FROM thoughts WHERE created_at < ?").bind(new Date(Date.now() - retention * 86_400_000).toISOString()).run();
      return thought;
    }
    // A concurrent exact duplicate won the unique hash; retry with a different direction.
    seen.push({ text: candidate, text_hash: textHash, embedding: JSON.stringify(vector) });
  }
  throw new Error("generation_exhausted");
}

async function askModel(env: Env, category: Category, style: Style, previous: string[], attempt: number): Promise<string> {
  const direction = choose(DIRECTIONS);
  const targetCategory = category ?? choose(CATEGORIES);
  const avoid = previous.length ? `\nDo not reuse or paraphrase these recent ideas: ${previous.map((s) => JSON.stringify(s)).join(" | ")}` : "";
  const retry = attempt ? " Make this attempt conceptually different from the previous attempt." : "";
  const result = await env.AI.run(GENERATION_MODEL, {
    messages: [
      { role: "system", content: "Write one original shower thought in natural, grammatically correct English. It should make an ordinary concept feel unexpectedly interesting through a coherent observation, not random wordplay. Keep it to one concise sentence of 8 to 30 words. Be novel and concrete. Do not imitate a known quote, give advice, make unsupported scientific claims, use offensive or explicit content, explain your reasoning, include a heading, or mention that you are an AI. Return only the thought sentence." },
      { role: "user", content: `Category: ${targetCategory}. Style: ${style}. ${allowedTones[style]} Conceptual direction: ${direction}${avoid}${retry}` }
    ],
    chat_template_kwargs: { enable_thinking: false },
    max_tokens: 72,
    temperature: 0.92,
    top_p: 0.92
  }) as { response?: string; choices?: Array<{ message?: { content?: string } }> };
  return String(result?.response ?? result?.choices?.[0]?.message?.content ?? "").trim().replace(/^['"“”]+|['"“”]+$/g, "");
}

async function embed(env: Env, text: string): Promise<number[]> {
  const result = await env.AI.run(EMBEDDING_MODEL, { text: [text], pooling: "cls" }) as { data?: number[][]; shape?: number[] };
  const vector = result.data?.[0];
  if (!vector || vector.length !== 768 || vector.some((n) => !Number.isFinite(n))) throw new Error("embedding_unavailable");
  return vector;
}

export function isQualityThought(text: string): boolean {
  const words = text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
  if (words.length < 7 || words.length > 34 || text.length > 240) return false;
  if (!/[.!?]$/.test(text) || /[.!?].*[.!?]/.test(text.slice(0, -1))) return false;
  if (/\b([a-z]+)\s+and\s+(?:a|an|the)\s+\1\b/i.test(text)) return false;
  if (/^(?:here(?:'s| is)|thought:|as an ai|i think|imagine that|in conclusion|did you know)\b/i.test(text)) return false;
  if (/\b(?:believe in yourself|never give up|follow your dreams|everything happens for a reason|you can do anything)\b/i.test(text)) return false;
  if (/\b(?:fuck(?:ing)?|shit|bitch|cunt|nigger|faggot|retard(?:ed)?|rape|kill yourself)\b/i.test(text)) return false;
  if (/\b(?:proves?|scientists? have proven|quantum physics says|studies prove)\b/i.test(text)) return false;
  return /^[A-Z“"(]/.test(text);
}

export function normalizeText(text: string): string { return text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
export function lexicalSimilarity(a: string, b: string): number {
  const aa = new Set(normalizeText(a).split(/\s+/).filter((w) => w.length > 2));
  const bb = new Set(normalizeText(b).split(/\s+/).filter((w) => w.length > 2));
  if (!aa.size || !bb.size) return 0;
  let common = 0;
  for (const word of aa) if (bb.has(word)) common++;
  return common / (aa.size + bb.size - common);
}
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function choose<T>(items: T[]): T { return items[Math.floor(Math.random() * items.length)]; }
function boundedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
function boundedFloat(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}
function safeErrorDetail(error: unknown): string {
  const value = error && typeof error === "object" ? error as { name?: unknown; message?: unknown; code?: unknown; status?: unknown } : {};
  const message = String(value.message ?? "unknown").replace(/Bearer\s+\S+/gi, "Bearer [redacted]").replace(/[0-9a-f]{32,}/gi, "[redacted]").slice(0, 180);
  return `${String(value.name ?? "Error").slice(0, 30)} code=${String(value.code ?? "-").slice(0, 24)} status=${String(value.status ?? "-").slice(0, 8)} message=${message}`;
}
