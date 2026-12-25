import { Action, ActionPanel, List, Icon, getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { useState, useEffect } from "react";

// `/0` means searching through all collections.
const RAINDROP_URL = "https://api.raindrop.io/rest/v1/raindrops/0";
const ITEMS_PAGE_PAGE = 50;

type MultipleBookmarksResponse = {
  result: true;
  items: Bookmark[];
  count: number;
  collectionId: number;
};

type FailedMultipleBookmarksResponse = {
  result: false;
  status: number;
  errorMessage: string;
  auth: boolean;
};

type BookmarksResponse = MultipleBookmarksResponse | FailedMultipleBookmarksResponse;

type Bookmark = {
  _id: string;
  title: string;
  link: string;
  domain: string;
};

interface Preferences {
  apiToken: string;
}

async function fetchBookmarks(
  search: string,
  page: number = 0,
  perpage: number = ITEMS_PAGE_PAGE,
): Promise<MultipleBookmarksResponse> {
  const { apiToken } = getPreferenceValues<Preferences>();
  const params = new URLSearchParams({
    search,
    page: String(page),
    perpage: String(perpage),
  });

  const response = await fetch(`${RAINDROP_URL}?${params}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
  });
  // TODO: consider using runtime validation like `zod` (or similar) to avoid blindly
  // trusting the response from the API servers.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const body = (await response.json()) as BookmarksResponse;

  if (!body.result) {
    // TODO: consider a custom AppError such that outer catch
    // blocks can distinguish the types better.
    throw new Error(`${body.status}: ${body.errorMessage}`);
  }

  return body;
}

export default function BookmarksList() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Bookmark[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    async function fetchData() {
      const toast = await showToast({
        title: "Fetching Bookmarks...",
        style: Toast.Style.Animated,
      });

      setLoading(true);
      try {
        const data = await fetchBookmarks(query);
        setItems(data.items);
        setTotal(data.count);
        setPage(0);

        toast.title = "Bookmarks fetch succesfully.";
        toast.style = Toast.Style.Success;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        toast.title = "Fetch failed";
        toast.message = message;
        toast.style = Toast.Style.Failure;
      } finally {
        setLoading(false);
      }
    }

    void fetchData();
  }, [query]);

  const loadMore = async () => {
    const next = page + 1;
    const r = await fetchBookmarks(query, next);
    setItems((prev) => [...prev, ...r.items]);
    setPage(next);
  };

  return (
    <List
      throttle
      searchBarPlaceholder="Search Bookmarks..."
      onSearchTextChange={setQuery}
      pagination={{ onLoadMore: loadMore, hasMore: items.length < total }}
      isLoading={loading}
    >
      <List.EmptyView
        title="No Bookmarks found."
        description="Try a different search."
        icon={{ source: "extension_icon.png", fallback: Icon.MagnifyingGlass }}
      />
      <List.Section title={"Bookmarks"}>
        {items?.map((item) => (
          <List.Item
            key={item._id}
            title={item.title}
            actions={
              <ActionPanel>
                <Action.OpenInBrowser title="Open in web browser" url={item.link} />
                <Action.CopyToClipboard
                  title="Copy link to clipboard"
                  content={item.link}
                  shortcut={{ key: "return", modifiers: ["shift"] }}
                />
              </ActionPanel>
            }
            accessories={[{ text: item.domain }]}
          />
        ))}
      </List.Section>
    </List>
  );
}
