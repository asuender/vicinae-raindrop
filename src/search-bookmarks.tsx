import { Action, ActionPanel, List, Icon, getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { useState, useEffect } from "react";

import { type Bookmark, fetchBookmarks } from "./raindrop.ts";

interface Preferences {
  apiToken: string;
}

export default function BookmarksList() {
  const { apiToken } = getPreferenceValues<Preferences>();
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
        const data = await fetchBookmarks(apiToken, query, 0);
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
  }, [apiToken, query]);

  const loadMore = async () => {
    const next = page + 1;
    const r = await fetchBookmarks(apiToken, query, next);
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
