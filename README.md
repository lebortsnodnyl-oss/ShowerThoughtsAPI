# ShowerThoughtsAPI

A public, keyless JSON API that generates concise shower thoughts with open weight models through Cloudflare Workers AI. Generated thoughts are stored in D1, checked against recent history for semantic similarity, and protected by per-client rate limits. This repository starts as a deployment-ready project; its production URL is not configured until you deploy it to your Cloudflare account.

## How it works

Each generation asks **Google Gemma 4 26B IT** for one short observation using a selected category, style, and randomized conceptual direction. A quality filter rejects incomplete or overly long responses, common motivational advice, unsupported science claims, and a few unsafe patterns. The **BAAI BGE Base English v1.5** embedding model creates a 768-dimensional vector. The service compares it with stored recent vectors using cosine similarity (default threshold `0.88`), with lexical overlap as a secondary check. Rejected outputs are retried up to three times; exhaustion returns an error rather than a low-quality thought.

Exact normalized text hashes are unique across all retained rows. Semantic comparisons read the most recent 250 rows by default (configurable to 1,000), so semantic originality is deliberately a recent-history guarantee, not a global guarantee. The indexed, bounded query avoids scanning an ever-growing database on every request. Concurrent identical inserts are stopped by the unique hash constraint. Concurrent semantic near-duplicates can still race because D1 does not provide a vector similarity uniqueness constraint.

## API

All endpoints return JSON. No API key is required. CORS is enabled for browser clients.

| Method and path | Description |
| --- | --- |
| `GET /` | Interactive homepage and API quick start |
| `GET /health` | Worker and D1 health check |
| `GET /v1/thought` | Generate one thought |
| `GET /v1/thought?category=technology` | Condition by category |
| `GET /v1/thought?style=witty` | Condition by style |
| `POST /v1/thought` | Generate using JSON `{ "category": "science", "style": "thoughtful" }` |
| `GET /v1/thoughts?count=3` | Generate 1–3 thoughts (batch limit) |
| `GET /v1/recent?limit=10` | Return 1–50 recent thoughts |
| `GET /v1/stats` | Total count and category counts |
| `GET /v1/categories` | Enumerate supported categories and styles |

Categories: `everyday`, `technology`, `science`, `language`, `society`, `nature`, `time`, `existential`, `philosophy`, `absurd`.

Styles: `mixed`, `witty`, `thoughtful`, `strange`, `philosophical`.

Successful generation response:

```json
{
  "success": true,
  "thought": {
    "id": "st_example",
    "text": "A newly generated thought.",
    "category": "everyday",
    "style": "mixed",
    "created_at": "2026-12-09T18:00:00.000Z"
  },
  "generation": { "cached": false }
}
```

For an invalid category, the API responds with HTTP `400` and an error object. Throttling returns `429` and a `Retry-After` header. AI/D1 errors and exhausted retries return a generic `503` message without leaking provider details.

## Use it

```sh
curl https://YOUR-WORKER.workers.dev/v1/thought
curl 'https://YOUR-WORKER.workers.dev/v1/thought?category=technology&style=witty'
curl 'https://YOUR-WORKER.workers.dev/v1/thoughts?count=3'
curl -X POST https://YOUR-WORKER.workers.dev/v1/thought \
  -H 'content-type: application/json' \
  -d '{"category":"science","style":"thoughtful"}'
```

```js
const response = await fetch("https://YOUR-WORKER.workers.dev/v1/thought?style=philosophical");
if (!response.ok) throw new Error(`API returned ${response.status}`);
const { thought } = await response.json();
console.log(thought.text);
```

## Local development

Requirements: Node.js 20.19+ (or 22.12+), npm, and a Cloudflare account for remote Workers AI calls. The project uses Wrangler 4.

1. Install dependencies: `npm install`.
2. Authenticate Wrangler: `npx wrangler login`.
3. Create a D1 database: `npm run db:create`. Copy the returned database ID into `database_id` in `wrangler.toml`.
4. Create `.dev.vars` from `.dev.vars.example`, replacing `RATE_LIMIT_SALT` with a long random secret.
5. Apply local schema: `npm run db:local`.
6. Run the worker: `npm run dev`.

Wrangler runs the Worker and local D1 data on your device. Workers AI requires an authenticated Cloudflare account and its configured AI binding. Run `npm test` and `npm run typecheck` for the offline checks.

## Deploy

1. Confirm `npx wrangler whoami` shows the intended Cloudflare account.
2. Create the D1 database if needed and set its ID in `wrangler.toml`.
3. Set a private production rate-limit salt: `npx wrangler secret put RATE_LIMIT_SALT`. Use a random value distinct from local development.
4. Apply the migration: `npm run db:remote`.
5. Deploy: `npm run deploy`.
6. Use the `workers.dev` URL printed by Wrangler and run the curl examples above.

Do not commit `.dev.vars`, secrets, credentials, or D1 exports. `wrangler.toml` intentionally contains a database ID placeholder until you create or select a database in your account.

## Configuration and resource limits

The default per-hashed-client limit is 20 generation attempts per 60 seconds. It uses Cloudflare's client IP header only transiently to compute a salted SHA-256 hash; raw IPs are not written to D1. Requests are limited to three generations per batch. The semantic history window defaults to 250 entries, threshold `0.88`, and at most three model attempts. Old thoughts are opportunistically deleted after 180 days. These values are adjustable in `[vars]` in `wrangler.toml`.

Cloudflare's free Workers plan currently includes 100,000 Worker requests/day; Workers AI includes 10,000 Neurons/day; D1 includes 5 million rows read/day, 100,000 rows written/day, and 500 MB per database. Limits are account-wide and excess usage is rejected on the Free plan; do not enable a paid plan if you require a strict no-spend deployment. A generation makes one text inference, one embedding inference, and a bounded D1 history read/write, with additional attempts only when quality checks reject a candidate. Monitor AI and D1 usage in the Cloudflare dashboard. A popular public endpoint can exhaust the free allocations and become temporarily unavailable until reset.

Current model identifiers:

- Text generation: `@cf/google/gemma-4-26b-a4b-it`
- Embeddings: `@cf/baai/bge-base-en-v1.5`

Confirm model availability and pricing before changing models. The Workers AI model catalog changes over time.

## Tests

`npm test` checks normalization, lexical and cosine similarity, and basic quality rejection behavior. `npm run typecheck` checks Worker types. A live deployment should additionally be tested for actual model inference, D1 persistence, semantic rejection, rate limiting, and CORS; offline checks cannot establish production behavior.

## License

MIT. See [LICENSE](LICENSE).

## References

- [Cloudflare Workers AI model catalog](https://developers.cloudflare.com/workers-ai/models/)
- [Gemma 4 model page](https://developers.cloudflare.com/ai/models/%40cf/google/gemma-4-26b-a4b-it/)
- [BGE Base model page](https://developers.cloudflare.com/workers-ai/models/bge-base-en-v1.5/)
- [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
