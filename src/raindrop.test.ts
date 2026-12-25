import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import {
  type Bookmark,
  type BookmarkList,
  type BookmarkListEvent,
  type BookmarkQuery,
  UncertainDeletionError,
  fetchBookmarks,
  fetchCollections,
  initialBookmarkList,
  markdownLink,
  moveToTrash,
  raindropUrl,
  updateBookmarkList,
} from "./raindrop.ts";

const TOKEN = "secret-token";

function query(search: string, collectionId = 0): BookmarkQuery {
  return { search, collectionId };
}

function mockFetch(respond: () => Response) {
  return mock.method(globalThis, "fetch", async () => respond());
}

function timeLimitReached(): DOMException {
  return new DOMException("The operation was aborted due to timeout", "TimeoutError");
}

function interruptedResponse(error: Error): Response {
  return new Response(new ReadableStream({ start: (controller) => controller.error(error) }));
}

async function fetchError(token = TOKEN): Promise<string> {
  try {
    await fetchBookmarks(token, query(""), 0);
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

  assert.deepEqual(await fetchBookmarks(TOKEN, query("c++ & rust", 42), 2), page);

  const [input, init] = request.mock.calls[0]!.arguments;
  const sent = new Request(input!, init);
  const url = new URL(sent.url);
  assert.equal(url.origin, "https://api.raindrop.io");
  assert.equal(url.pathname, "/rest/v1/raindrops/42");
  assert.equal(url.searchParams.get("nested"), "true");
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
    await fetchBookmarks(TOKEN, query(search), 0);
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

void test("stops waiting for a response after 15 seconds", async () => {
  // The real `fetch` rejects an expired signal before it sends anything.
  const timeout = mock.method(AbortSignal, "timeout", () => AbortSignal.abort(timeLimitReached()));
  assert.match(await fetchError(), /took too long/);
  assert.deepEqual(
    timeout.mock.calls.map((call) => call.arguments),
    [[15_000]],
  );
});

void test("explains a response that stops halfway", async () => {
  mockFetch(() => interruptedResponse(timeLimitReached()));
  assert.match(await fetchError(), /took too long/);

  mock.restoreAll();
  mockFetch(() => interruptedResponse(new TypeError("terminated")));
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

function requested(search: string, page: number, collectionId = 0): BookmarkListEvent {
  return { type: "requested", query: query(search, collectionId), page };
}

function received(search: string, page: number, items: Bookmark[], count: number, collectionId = 0): BookmarkListEvent {
  return { type: "received", query: query(search, collectionId), page, result: { items, count } };
}

function failed(search: string, page: number, collectionId = 0): BookmarkListEvent {
  return { type: "failed", query: query(search, collectionId), page, error: "Something went wrong" };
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

void test("switches to a collection and keeps the search", () => {
  const events = [requested("css", 0), received("css", 0, bookmarks(1), 1), requested("css", 0, 42)];
  assert.deepEqual(listAfter(...events).items, bookmarks(1));

  const list = listAfter(...events, received("css", 0, bookmarks(2), 1, 42));
  assert.equal(list.search, "css");
  assert.equal(list.collectionId, 42);
  assert.deepEqual(list.items, bookmarks(2));
});

void test("ignores responses for an earlier collection", () => {
  const current = [requested("", 0), requested("", 0, 42), received("", 0, bookmarks(2), 9, 42)];
  const list = listAfter(...current);
  assert.deepEqual(listAfter(...current, received("", 0, bookmarks(1), 1)), list);
  assert.deepEqual(listAfter(...current, received("", 1, bookmarks(1), 1)), list);
  assert.deepEqual(listAfter(...current, failed("", 1)), list);
});

function mockCollections(respondToNested: () => Response) {
  return mock.method(globalThis, "fetch", async (address: string) => {
    if (address === "https://api.raindrop.io/rest/v1/collections/childrens") return respondToNested();
    assert.equal(address, "https://api.raindrop.io/rest/v1/collections");
    return Response.json({
      items: [
        { _id: 1, title: "Web" },
        { _id: 2, title: "Dev Tools" },
        { _id: 3, title: "Dev" },
      ],
    });
  });
}

void test("lists every collection once, with nested ones after their parent", async () => {
  const request = mockCollections(() =>
    Response.json({
      items: [
        { _id: 6, title: "Shared", parent: { $id: 999 } },
        { _id: 5, title: "Grid", parent: { $id: 4 } },
        { _id: 4, title: "CSS", parent: { $id: 3 } },
      ],
    }),
  );

  assert.deepEqual(await fetchCollections(TOKEN), [
    { id: 3, path: "Dev" },
    { id: 4, path: "Dev / CSS" },
    { id: 5, path: "Dev / CSS / Grid" },
    { id: 2, path: "Dev Tools" },
    { id: 6, path: "Shared" },
    { id: 1, path: "Web" },
  ]);
  assert.equal(request.mock.callCount(), 2);
});

void test("explains why collections could not be loaded, without retrying", async () => {
  const request = mockCollections(() => new Response("slow down", { status: 429 }));
  await assert.rejects(fetchCollections(TOKEN), /Too many requests/);
  assert.equal(request.mock.callCount(), 2);
});

function mockBookmark(collectionId: number | undefined, respondToDelete = () => Response.json({ result: true })) {
  const methods: string[] = [];
  mock.method(globalThis, "fetch", async (address: string, { method = "GET" }: RequestInit) => {
    assert.equal(address, "https://api.raindrop.io/rest/v1/raindrop/42");
    methods.push(method);
    if (method === "DELETE") return respondToDelete();
    return Response.json({ result: true, item: { _id: 42, collection: { $id: collectionId } } });
  });
  return methods;
}

void test("moves a bookmark to the trash", async () => {
  const methods = mockBookmark(7);
  await moveToTrash(TOKEN, 42);
  assert.deepEqual(methods, ["GET", "DELETE"]);
});

void test("never deletes a bookmark that is already in the trash", async () => {
  const methods = mockBookmark(-99);
  await moveToTrash(TOKEN, 42);
  assert.deepEqual(methods, ["GET"]);
});

void test("does not delete a bookmark if it is unclear where it is", async () => {
  const methods = mockBookmark(undefined);
  await assert.rejects(moveToTrash(TOKEN, 42), /unexpected response/);
  assert.deepEqual(methods, ["GET"]);
});

void test("explains a failed deletion without retrying", async () => {
  const methods = mockBookmark(7, () => new Response("", { status: 502 }));
  await assert.rejects(moveToTrash(TOKEN, 42), (error) => {
    assert.ok(!(error instanceof UncertainDeletionError));
    assert.match(String(error), /HTTP 502/);
    return true;
  });
  assert.deepEqual(methods, ["GET", "DELETE"]);
});

void test("does not report success if Raindrop refuses to delete", async () => {
  const methods = mockBookmark(7, () => Response.json({ result: false }));
  await assert.rejects(moveToTrash(TOKEN, 42), /unexpected response/);
  assert.deepEqual(methods, ["GET", "DELETE"]);
});

const lostResponses: [name: string, respond: () => Response][] = [
  [
    "takes too long",
    () => {
      throw timeLimitReached();
    },
  ],
  ["stops halfway", () => interruptedResponse(new TypeError("terminated"))],
];

for (const [name, respond] of lostResponses) {
  void test(`says that a deletion is uncertain if the response ${name}`, async () => {
    const methods = mockBookmark(7, respond);
    await assert.rejects(moveToTrash(TOKEN, 42), (error) => {
      assert.ok(error instanceof UncertainDeletionError);
      assert.match(error.message, /safely try again/);
      return true;
    });
    assert.deepEqual(methods, ["GET", "DELETE"]);
  });
}

void test("is certain that nothing was deleted if the check takes too long", async () => {
  const request = mockFetch(() => {
    throw timeLimitReached();
  });
  await assert.rejects(moveToTrash(TOKEN, 42), (error) => !(error instanceof UncertainDeletionError));
  assert.equal(request.mock.callCount(), 1);
});

/** Behaves like Raindrop: returns one page of the bookmarks that exist at that moment. */
function serve(library: Bookmark[], page: number): BookmarkListEvent {
  return received("", page, library.slice(page * 50, (page + 1) * 50), library.length);
}

function deleted(id: number): BookmarkListEvent {
  return { type: "deleted", id };
}

function loadRest(start: BookmarkList, library: Bookmark[]): BookmarkList {
  let list = start;
  for (let requests = 0; list.hasMore; requests++) {
    assert.ok(requests < 10, "keeps loading forever");
    const page = list.nextPage;
    list = [requested("", page), serve(library, page)].reduce(updateBookmarkList, list);
  }
  return list;
}

function sortedIds(items: Bookmark[]): number[] {
  return items.map((item) => item._id).toSorted((a, b) => a - b);
}

const library = bookmarks(...Array.from({ length: 170 }, (_, index) => index));

function without(...ids: number[]): Bookmark[] {
  return library.filter((item) => !ids.includes(item._id));
}

void test("removes a deleted bookmark and nothing else", () => {
  const list = listAfter(serve(library, 0), deleted(10));
  assert.deepEqual(list.items, without(10).slice(0, 49));
});

void test("loads every other bookmark once after deletions", () => {
  const ids = [3, 10, 49, 60, 99];
  const list = listAfter(serve(library, 0), serve(library, 1), ...ids.map(deleted));
  assert.equal(list.nextPage, 1);
  assert.deepEqual(loadRest(list, without(...ids)).items, without(...ids));
});

void test("continues correctly after deleting more than a page", () => {
  const ids = Array.from({ length: 60 }, (_, index) => index);
  const list = listAfter(serve(library, 0), serve(library, 1), ...ids.map(deleted));
  assert.deepEqual(loadRest(list, without(...ids)).items, without(...ids));
});

for (const [name, answered] of [
  ["before", library],
  ["after", without(10)],
] as const) {
  void test(`skips nothing if a page was answered just ${name} a deletion`, () => {
    const nextPage = listAfter(serve(library, 0), requested("", 1), deleted(10), serve(answered, 1));
    assert.deepEqual(sortedIds(loadRest(nextPage, without(10)).items), sortedIds(without(10)));

    const firstPage = listAfter(deleted(10), serve(answered, 0));
    assert.deepEqual(sortedIds(loadRest(firstPage, without(10)).items), sortedIds(without(10)));
  });
}

void test("does not bring a deleted bookmark back in a later search", () => {
  const list = listAfter(serve(library, 0), deleted(10), requested("css", 0), received("css", 0, bookmarks(10, 11), 2));
  assert.deepEqual(list.items, bookmarks(11));
});

void test("keeps the list if loading more fails after a deletion", () => {
  const list = listAfter(serve(library, 0), deleted(10), requested("", 0), failed("", 0));
  assert.equal(list.status, "failed");
  assert.deepEqual(list.items, without(10).slice(0, 49));
  assert.equal(list.nextPage, 0);
});
