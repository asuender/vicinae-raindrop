const API_URL = "https://api.raindrop.io/rest/v1";
const ITEMS_PER_PAGE = 50;

/** Stands for the bookmarks in all collections, except those in the trash. */
export const ALL_BOOKMARKS = 0;
/** Stands for the bookmarks that are not in any collection. */
export const UNSORTED = -1;

export type Bookmark = {
  _id: number;
  title: string;
  link: string;
  domain: string;
  /** Kind of content, such as "link", "article" or "video". */
  type: string;
  tags: string[];
};

export type BookmarksPage = {
  items: Bookmark[];
  /** Number of matching bookmarks across all pages. */
  count: number;
};

/** What the list shows: the bookmarks in a collection that match a search. */
export type BookmarkQuery = {
  search: string;
  collectionId: number;
};

export type Collection = {
  id: number;
  /** Titles of the collection and its parents, such as "Development / CSS". */
  path: string;
};

/**
 * Sends a request to Raindrop.
 *
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
async function request<Body extends { items: unknown[] }>(apiToken: string, path: string): Promise<Body> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${apiToken}` } });
  } catch {
    // The original message can contain the token, for example when it is not a valid header value.
    throw new Error("Could not reach Raindrop. Check your connection and API token.");
  }

  if (response.status === 401)
    throw new Error("Raindrop rejected the API token. Check it in the extension's settings.");
  if (response.status === 429) throw new Error("Too many requests to Raindrop. Wait a minute, then try again.");
  if (!response.ok) throw new Error(`Raindrop returned an error (HTTP ${response.status}).`);

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const body = (await response.json().catch(() => null)) as Body | null;
  if (!Array.isArray(body?.items)) throw new Error("Raindrop sent an unexpected response.");

  return body;
}

/**
 * Fetches one page of the bookmarks that match a query, best matches first.
 * Without a search, it returns the newest bookmarks first.
 *
 * Bookmarks in nested collections are included.
 *
 * @param page - Zero-based page number.
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function fetchBookmarks(
  apiToken: string,
  { search, collectionId }: BookmarkQuery,
  page: number,
): Promise<BookmarksPage> {
  const params = new URLSearchParams({
    search,
    page: String(page),
    perpage: String(ITEMS_PER_PAGE),
    // Raindrop can only sort by relevance when there is something to search for.
    sort: search.trim() ? "score" : "-created",
    nested: "true",
  });
  return request<BookmarksPage>(apiToken, `/raindrops/${collectionId}?${params}`);
}

/**
 * Fetches all collections, sorted by path so that nested collections follow their parent.
 *
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function fetchCollections(apiToken: string): Promise<Collection[]> {
  type Item = { _id: number; title: string; parent?: { $id: number } | null };

  const responses = await Promise.all([
    request<{ items: Item[] }>(apiToken, "/collections"),
    request<{ items: Item[] }>(apiToken, "/collections/childrens"),
  ]);
  const items = new Map(responses.flatMap((response) => response.items).map((item) => [item._id, item]));

  function pathOf({ title, parent }: Item): string {
    const parentItem = parent ? items.get(parent.$id) : undefined;
    return parentItem ? `${pathOf(parentItem)} / ${title}` : title;
  }

  return Array.from(items.values(), (item) => ({ id: item._id, path: pathOf(item) })).toSorted((a, b) =>
    a.path.localeCompare(b.path),
  );
}

/** Returns the address of a bookmark's edit page in the Raindrop web app. */
export function raindropUrl({ _id }: Bookmark): string {
  // Collection 0 stands for all bookmarks, so the link still works after a bookmark is moved.
  return `https://app.raindrop.io/my/0/item/${_id}/edit`;
}

/** Returns a bookmark as a Markdown link, escaping characters that would end the title or link early. */
export function markdownLink({ title, link }: Bookmark): string {
  const text = title.replaceAll(/[\\[\]]/g, String.raw`\$&`);
  const url = link.replaceAll("(", "%28").replaceAll(")", "%29");
  return `[${text}](${url})`;
}

export type BookmarkList = BookmarkQuery & {
  status: "loading" | "loaded" | "failed";
  items: Bookmark[];
  nextPage: number;
  hasMore: boolean;
  /** Why the last request failed. Only set while `status` is "failed". */
  error?: string;
};

export type BookmarkListEvent = { query: BookmarkQuery; page: number } & (
  | { type: "requested" }
  | { type: "received"; result: BookmarksPage }
  | { type: "failed"; error: string }
);

export const initialBookmarkList: BookmarkList = {
  search: "",
  collectionId: ALL_BOOKMARKS,
  status: "loading",
  items: [],
  nextPage: 0,
  hasMore: false,
};

/**
 * Returns the list after an event. Events for an earlier query, or for a page
 * other than the next one, leave the list unchanged.
 *
 * The previous results stay visible while the first page of a new query loads.
 */
export function updateBookmarkList(list: BookmarkList, event: BookmarkListEvent): BookmarkList {
  const { query, page } = event;

  if (event.type === "requested" && page === 0) {
    return { ...query, status: "loading", items: list.items, nextPage: 0, hasMore: false };
  }
  if (query.search !== list.search || query.collectionId !== list.collectionId || page !== list.nextPage) return list;

  switch (event.type) {
    case "requested":
      return { ...list, status: "loading", error: undefined };
    case "received": {
      const { items: received, count } = event.result;
      const items = page === 0 ? received : [...list.items, ...received];
      // An empty page ends the list even if `count` promises more, or it would be requested forever.
      const hasMore = received.length > 0 && items.length < count;
      return { ...query, status: "loaded", items, nextPage: page + 1, hasMore };
    }
    case "failed":
      return { ...list, status: "failed", items: page === 0 ? [] : list.items, error: event.error };
  }
}
