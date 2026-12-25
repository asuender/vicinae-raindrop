// `/0` means searching through all collections.
const RAINDROP_URL = "https://api.raindrop.io/rest/v1/raindrops/0";
const ITEMS_PER_PAGE = 50;

export type Bookmark = {
  _id: number;
  title: string;
  link: string;
  domain: string;
};

export type BookmarksPage = {
  items: Bookmark[];
  /** Number of matching bookmarks across all pages. */
  count: number;
};

/**
 * Fetches one page of the bookmarks that match a search.
 *
 * @param page - Zero-based page number.
 * @throws An error whose message can be shown to the user. It never contains the token.
 */
export async function fetchBookmarks(apiToken: string, search: string, page: number): Promise<BookmarksPage> {
  const params = new URLSearchParams({
    search,
    page: String(page),
    perpage: String(ITEMS_PER_PAGE),
  });

  let response: Response;
  try {
    response = await fetch(`${RAINDROP_URL}?${params}`, { headers: { Authorization: `Bearer ${apiToken}` } });
  } catch {
    // The original message can contain the token, for example when it is not a valid header value.
    throw new Error("Could not reach Raindrop. Check your connection and API token.");
  }

  if (response.status === 401)
    throw new Error("Raindrop rejected the API token. Check it in the extension's settings.");
  if (response.status === 429) throw new Error("Too many requests to Raindrop. Wait a minute, then try again.");
  if (!response.ok) throw new Error(`Raindrop returned an error (HTTP ${response.status}).`);

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const body = (await response.json().catch(() => null)) as BookmarksPage | null;
  if (!Array.isArray(body?.items)) throw new Error("Raindrop sent an unexpected response.");

  return body;
}
