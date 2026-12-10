import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";

test("GET / serves the interactive API homepage", async () => {
  const response = await worker.fetch(new Request("https://example.test/"), {});
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(html, /Think of the ordinary differently/);
  assert.match(html, /Give me a thought/);
  assert.match(html, /fetch\("\/v1\/thought\?/);
});
