import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import {
  type Bookmark,
  type BookmarkListEvent,
  fetchBookmarks,
  initialBookmarkList,
  markdownLink,
  raindropUrl,
  updateBookmarkList,
} from "./raindrop.ts";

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

const sortOrders: [name: string, search: string, sort: string][] = [
  ["best matches first when searching", "react", "score"],
  ["newest first without a search", "", "-created"],
  ["newest first when the search is only spaces", "  ", "-created"],
];

for (const [name, search, sort] of sortOrders) {
  void test(`requests the ${name}`, async () => {
    const request = mockFetch(() => Response.json({ items: [], count: 0 }));
    await fetchBookmarks(TOKEN, search, 0);
    const [input, init] = request.mock.calls[0]!.arguments;
    assert.equal(new URL(new Request(input!, init).url).searchParams.get("sort"), sort);
  });
}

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

function bookmarks(...ids: number[]): Bookmark[] {
  return ids.map((_id) => ({
    _id,
    title: `Bookmark ${_id}`,
    link: `https://example.com/${_id}`,
    domain: "example.com",
    type: "link",
    tags: [],
  }));
}

function requested(search: string, page: number): BookmarkListEvent {
  return { type: "requested", search, page };
}

function received(search: string, page: number, items: Bookmark[], count: number): BookmarkListEvent {
  return { type: "received", search, page, result: { items, count } };
}

function failed(search: string, page: number): BookmarkListEvent {
  return { type: "failed", search, page, error: "Something went wrong" };
}

function listAfter(...events: BookmarkListEvent[]) {
  return events.reduce(updateBookmarkList, initialBookmarkList);
}

void test("starts out loading, not empty", () => {
  assert.equal(initialBookmarkList.status, "loading");
});

void test("keeps the previous results while a new search loads", () => {
  const list = listAfter(requested("rea", 0), received("rea", 0, bookmarks(1), 9), requested("react", 0));
  assert.equal(list.status, "loading");
  assert.deepEqual(list.items, bookmarks(1));
  assert.equal(list.hasMore, false);
});

void test("ignores responses to an earlier search", () => {
  const current = [requested("rea", 0), requested("react", 0), received("react", 0, bookmarks(2), 9)];
  const list = listAfter(...current);
  assert.deepEqual(listAfter(...current, received("rea", 0, bookmarks(1), 1)), list);
  assert.deepEqual(listAfter(...current, received("rea", 1, bookmarks(1), 1)), list);
  assert.deepEqual(listAfter(...current, failed("rea", 0)), list);
});

void test("adds each page once and in order", () => {
  const second = received("", 1, bookmarks(3), 3);
  const list = listAfter(received("", 0, bookmarks(1, 2), 3), second, second, received("", 5, bookmarks(9), 3));
  assert.deepEqual(list.items, bookmarks(1, 2, 3));
  assert.equal(list.hasMore, false);
});

void test("stops at an empty page even if the count promises more", () => {
  const first = received("", 0, bookmarks(1), 3);
  assert.equal(listAfter(first).hasMore, true);
  assert.equal(listAfter(first, received("", 1, [], 3)).hasMore, false);
});

void test("replaces old results with the error when a search fails", () => {
  const list = listAfter(received("", 0, bookmarks(1), 1), requested("react", 0), failed("react", 0));
  assert.equal(list.status, "failed");
  assert.deepEqual(list.items, []);
  assert.equal(list.error, "Something went wrong");
});

void test("keeps loaded bookmarks when the next page fails, then retries that page", () => {
  const events = [received("", 0, bookmarks(1), 2), requested("", 1), failed("", 1)];
  const list = listAfter(...events);
  assert.equal(list.status, "failed");
  assert.deepEqual(list.items, bookmarks(1));
  assert.equal(list.nextPage, 1);

  assert.equal(listAfter(...events, requested("", 1)).error, undefined);
  const retried = listAfter(...events, requested("", 1), received("", 1, bookmarks(2), 2));
  assert.equal(retried.status, "loaded");
  assert.deepEqual(retried.items, bookmarks(1, 2));
});

void test("links to a bookmark in the Raindrop web app", () => {
  assert.equal(raindropUrl(bookmarks(42)[0]!), "https://app.raindrop.io/my/0/item/42/edit");
});

const markdownLinks: [title: string, link: string, markdown: string][] = [
  ["CSS Grid", "https://example.com/grid", "[CSS Grid](https://example.com/grid)"],
  [String.raw`[RFC] a\b`, "https://example.com", String.raw`[\[RFC\] a\\b](https://example.com)`],
  ["Go", "https://en.wikipedia.org/wiki/Go_(game)", "[Go](https://en.wikipedia.org/wiki/Go_%28game%29)"],
];

for (const [title, link, markdown] of markdownLinks) {
  void test(`turns "${title}" into a Markdown link`, () => {
    assert.equal(markdownLink({ ...bookmarks(1)[0]!, title, link }), markdown);
  });
}
