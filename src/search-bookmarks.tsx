import { Action, ActionPanel, List, Icon, getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { useCallback, useEffect, useReducer } from "react";

import { fetchBookmarks, initialBookmarkList, markdownLink, raindropUrl, updateBookmarkList } from "./raindrop.ts";

// Links and articles have no icon: they are so common that it would not tell rows apart.
const TYPE_ICONS: Record<string, Icon> = {
  audio: Icon.Music,
  book: Icon.Book,
  document: Icon.BlankDocument,
  image: Icon.Image,
  video: Icon.Video,
};

interface Preferences {
  apiToken: string;
}

// Every tag narrows the space for the title, so a row only shows the first one.
function tagAccessories(tags: string[]): List.Item.Accessory[] {
  const [first, ...others] = tags.map((tag) => `#${tag}`);
  if (!first) return [];
  if (others.length === 0) return [{ tag: first }];
  return [{ tag: first }, { text: `+${others.length}`, tooltip: others.join(" ") }];
}

export default function BookmarksList() {
  const { apiToken } = getPreferenceValues<Preferences>();
  const [{ search, status, items, nextPage, hasMore, error }, dispatch] = useReducer(
    updateBookmarkList,
    initialBookmarkList,
  );

  const loadPage = useCallback(
    async (search: string, page: number) => {
      dispatch({ type: "requested", search, page });
      try {
        const result = await fetchBookmarks(apiToken, search, page);
        dispatch({ type: "received", search, page, result });
      } catch (error) {
        dispatch({ type: "failed", search, page, error: error instanceof Error ? error.message : String(error) });
      }
    },
    [apiToken],
  );

  useEffect(() => void loadPage("", 0), [loadPage]);

  // Without any items, the empty view shows the error instead.
  const loadMoreError = items.length > 0 ? error : undefined;
  useEffect(() => {
    if (loadMoreError) {
      void showToast({ title: "Could not load more bookmarks", message: loadMoreError, style: Toast.Style.Failure });
    }
  }, [loadMoreError]);

  const retry = status === "failed" && (
    <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={() => void loadPage(search, nextPage)} />
  );

  return (
    <List
      throttle
      searchBarPlaceholder="Search Bookmarks..."
      onSearchTextChange={(text) => void loadPage(text, 0)}
      // Returns nothing on purpose: Vicinae blocks further calls while a returned promise is pending,
      // which would stop a new search from loading more.
      pagination={{ onLoadMore: () => void loadPage(search, nextPage), hasMore: status === "loaded" && hasMore }}
      isLoading={status === "loading"}
    >
      {error ? (
        <List.EmptyView
          title="Could not load bookmarks"
          description={error}
          icon={Icon.Warning}
          actions={<ActionPanel>{retry}</ActionPanel>}
        />
      ) : (
        <List.EmptyView
          title="No Bookmarks found."
          description="Try a different search."
          icon={{ source: "extension_icon.png", fallback: Icon.MagnifyingGlass }}
        />
      )}
      <List.Section title={"Bookmarks"}>
        {items.map((item) => (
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
                <Action.CopyToClipboard title="Copy as Markdown link" content={markdownLink(item)} />
                <Action.OpenInBrowser title="Open in Raindrop" icon={Icon.Raindrop} url={raindropUrl(item)} />
                {retry}
              </ActionPanel>
            }
            accessories={[...tagAccessories(item.tags), { text: item.domain, icon: TYPE_ICONS[item.type] }]}
          />
        ))}
      </List.Section>
    </List>
  );
}
