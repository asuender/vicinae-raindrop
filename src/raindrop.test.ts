import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { fetchBookmarks } from "./raindrop.ts";

const TOKEN = "secret-token";

function mockFetch(respond: () => Response) {
  return mock.method(globalThis, "fetch", async () => respond());
}

async function fetchError(token = TOKEN): Promise<string> {
  try {
    await fetchBookmarks(token, "", 0);
  } catch (error) {
    assert.ok(error instanceof Error);
    return error.message;
  }
  return assert.fail("expected the request to fail");
}

afterEach(() => mock.restoreAll());

void test("requests one page of at most 50 bookmarks from Raindrop", async () => {
  const page = { result: true, items: [], count: 0 };
  const request = mockFetch(() => Response.json(page));

  assert.deepEqual(await fetchBookmarks(TOKEN, "c++ & rust", 2), page);

  const [input, init] = request.mock.calls[0]!.arguments;
  const sent = new Request(input!, init);
  const url = new URL(sent.url);
  assert.equal(url.origin, "https://api.raindrop.io");
  assert.equal(url.searchParams.get("search"), "c++ & rust");
  assert.equal(url.searchParams.get("page"), "2");
  assert.ok(Number(url.searchParams.get("perpage")) <= 50);
  assert.ok(!sent.url.includes(TOKEN));
  assert.equal(sent.headers.get("Authorization"), `Bearer ${TOKEN}`);
});

const failures: [name: string, respond: () => Response, message: RegExp][] = [
  ["a wrong token", () => Response.json({ result: false }, { status: 401 }), /API token/],
  ["the rate limit", () => new Response("slow down", { status: 429 }), /Too many requests/],
  ["a server error", () => new Response("<html>", { status: 502 }), /HTTP 502/],
  ["a reply that is not JSON", () => new Response("<html>"), /unexpected response/],
  ["a reply without bookmarks", () => Response.json({ result: false }), /unexpected response/],
];

for (const [name, respond, message] of failures) {
  void test(`explains ${name} without retrying`, async () => {
    const request = mockFetch(respond);
    assert.match(await fetchError(), message);
    assert.equal(request.mock.callCount(), 1);
  });
}

void test("explains a failed connection", async () => {
  mockFetch(() => {
    throw new TypeError("fetch failed");
  });
  assert.match(await fetchError(), /Could not reach Raindrop/);
});

void test("never shows the token in an error", async () => {
  // Uses the real `fetch`, which rejects this header value before it sends anything.
  assert.ok(!(await fetchError(`${TOKEN}\n${TOKEN}`)).includes(TOKEN));
});
