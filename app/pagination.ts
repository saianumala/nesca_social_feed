import type { Feed, Pages, Source } from "./api/feed/providers";

export function pageParams(next: Pages, filter: Source | "All") {
  const params = new URLSearchParams();
  if (filter !== "Hacker News" && next.youtubePageToken) {
    params.set("youtubePageToken", next.youtubePageToken);
  }
  if (filter !== "YouTube" && next.hnPage !== undefined) {
    params.set("hnPage", String(next.hnPage));
  }
  return params;
}

export function appendPage(previous: Feed, page: Feed): Feed {
  const ids = new Set(previous.items.map((item) => item.id));
  const urls = new Set(previous.items.map((item) => item.url));
  const items = [...previous.items];
  for (const item of page.items) {
    if (ids.has(item.id) || urls.has(item.url)) continue;
    ids.add(item.id);
    urls.add(item.url);
    items.push(item);
  }

  // Successful sources consume their cursor. Failed or unrequested sources keep theirs.
  const next = { ...previous.next };
  if (page.sources.includes("YouTube")) delete next.youtubePageToken;
  if (page.sources.includes("Hacker News")) delete next.hnPage;
  const updated = new Set([...page.sources, ...page.failures.map((f) => f.source)]);
  return {
    items,
    next: { ...next, ...page.next },
    sources: [...new Set([...previous.sources, ...page.sources])],
    failures: [...previous.failures.filter((f) => !updated.has(f.source)), ...page.failures],
  };
}
