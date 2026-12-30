export type Source = "YouTube" | "Hacker News";
export type FeedItem = {
  id: string;
  source: Source;
  text: string;
  author: string;
  publishedAt: string;
  url: string;
  thumbnail?: string;
  articleUrl?: string;
  discussionUrl?: string;
  excerpt?: string;
};

export type Pages = { youtubePageToken?: string; hnPage?: number };

export type Feed = {
  next: Pages;
  items: FeedItem[];
  sources: Source[];
  failures: { source: Source; message: string }[];
};

async function request<T>(
  endpoint: string,
  params: Record<string, string>,
  key?: string,
): Promise<T> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, {
    headers: key ? { "X-Goog-Api-Key": key } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error("Provider request failed");
  return response.json();
}

// Keep full descriptions and story bodies out of the client payload.
type Candidate = FeedItem & { body?: string };
type Match = { item: FeedItem; priority: number };

type Video = {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    publishedAt: string;
    thumbnails?: { medium?: { url: string }; default?: { url: string } };
  };
};

function decodeEntities(text: string) {
  const entities: Record<string, string> = {
    "&amp;": "&",
    "&apos;": "'",
    "&nbsp;": " ",
    "&quot;": '"',
    "&lt;": "<",
    "&gt;": ">",
  };
  return text.replace(/&(?:amp|apos|nbsp|quot|lt|gt|#(?:x[0-9a-f]+|[0-9]+));/gi, (entity) => {
    if (entity[1] !== "#") return entities[entity.toLowerCase()];
    const hex = entity[2].toLowerCase() === "x";
    const code = parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

async function youtube(q: string, pageToken?: string) {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (!key) throw new Error("Missing key");
  const { items, nextPageToken } = await request<{ items: Video[]; nextPageToken?: string }>(
    "https://youtube.googleapis.com/youtube/v3/search",
    {
      q,
      part: "snippet",
      type: "video",
      order: "relevance",
      maxResults: "12",
      ...(pageToken ? { pageToken } : {}),
    },
    key,
  );
  const videos: FeedItem[] = items
    .filter((v) => v.id?.videoId && v.snippet?.title)
    .map(({ id, snippet }) => ({
      id: "yt:" + id.videoId,
      source: "YouTube",
      text: decodeEntities(snippet.title),
      author: snippet.channelTitle,
      publishedAt: snippet.publishedAt,
      url: "https://www.youtube.com/watch?v=" + encodeURIComponent(id.videoId),
      thumbnail: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url,
    }));
  return {
    items: videos,
    token: nextPageToken && nextPageToken !== pageToken ? nextPageToken : undefined,
  };
}

type Story = {
  objectID: string;
  title: string;
  story_text?: string | null;
  url?: string | null;
  author: string;
  created_at: string;
};

function externalArticle(value: Story["url"]) {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
  if (url.hostname === "news.ycombinator.com") return;
  return url.href;
}

async function hackerNews(query: string, page = 0) {
  const { hits, nbPages } = await request<{ hits: Story[]; nbPages: number }>(
    "https://hn.algolia.com/api/v1/search_by_date",
    {
      query,
      tags: "story",
      page: String(page),
      hitsPerPage: "12",
      typoTolerance: "false",
      queryType: "prefixNone",
      restrictSearchableAttributes: "title,story_text",
    },
  );
  const stories: Candidate[] = hits
    .filter((hit) => hit.objectID && hit.title)
    .map((hit) => {
      const discussionUrl =
        "https://news.ycombinator.com/item?id=" + encodeURIComponent(hit.objectID);
      const body = decodeEntities((hit.story_text ?? "").replace(/<[^>]*>/g, " "))
        .replace(/\s+/gu, " ")
        .trim();
      return {
        id: "hn:" + hit.objectID,
        source: "Hacker News",
        text: hit.title,
        body,
        excerpt: body.length > 180 ? body.slice(0, 179).trimEnd() + "…" : body || undefined,
        author: hit.author,
        publishedAt: hit.created_at,
        url: discussionUrl,
        discussionUrl,
        articleUrl: externalArticle(hit.url),
      };
    });
  return {
    items: rankStories(query, stories),
    page: page + 1 < nbPages ? page + 1 : undefined,
  };
}

// Only fold explicit JS suffixes. A bare "react" remains a general search.
function normalizeTopic(text: string) {
  return text
    .normalize()
    .replace(/\s+/gu, " ")
    .replace(
      /(?<![\p{L}\p{M}\p{N}_])(react|node)[. ]?js(?![\p{L}\p{M}\p{N}_])/giu,
      (_, name: string) => (name.toLowerCase() === "react" ? "React.js" : "Node.js"),
    );
}

function rankStories(query: string, candidates: Candidate[]) {
  const words = query.split(" ");
  // Literal punctuation (React.js, C++) and Unicode word boundaries.
  function whole(value: string) {
    const literal = value.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
    return new RegExp("(?<![\\p{L}\\p{M}\\p{N}_])" + literal + "(?![\\p{L}\\p{M}\\p{N}_])", "iu");
  }
  const phrase = whole(words.join(" "));
  const terms = words.map(whole);

  const matches: Match[] = [];
  for (const { body, ...item } of candidates) {
    const title = normalizeTopic(item.text);
    const description = normalizeTopic(body ?? "");
    const titleMatch = terms.every((term) => term.test(title));
    if (!titleMatch && !terms.every((term) => term.test(title) || term.test(description))) continue;

    let priority = 0;
    if (!titleMatch) {
      priority = phrase.test(description) ? 2 : 3;
    } else if (!phrase.test(title)) {
      priority = 1;
    }
    matches.push({ item, priority });
  }
  return matches
    .sort(
      (a, b) =>
        a.priority - b.priority || Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt),
    )
    .map(({ item }) => item);
}

export async function getFeed(q: string, pages?: Pages): Promise<Feed> {
  const next: Pages = {};
  const failures: Feed["failures"] = [];
  const sources: Source[] = [];

  async function attempt(source: Source, load: () => Promise<FeedItem[]>) {
    try {
      const items = await load();
      sources.push(source);
      return items;
    } catch {
      const missingKey = source === "YouTube" && !process.env.YOUTUBE_API_KEY?.trim();
      failures.push({
        source,
        message: missingKey ? "Server API key missing." : "Search unavailable.",
      });
      return [];
    }
  }

  // No cursors means a new search. Later requests include only the sources to advance.
  const [videos, stories] = await Promise.all([
    !pages || pages.youtubePageToken
      ? attempt("YouTube", async () => {
          const result = await youtube(q, pages?.youtubePageToken);
          if (result.token) next.youtubePageToken = result.token;
          return result.items;
        })
      : [],
    !pages || pages.hnPage !== undefined
      ? attempt("Hacker News", async () => {
          const result = await hackerNews(normalizeTopic(q.trim()), pages?.hnPage);
          if (result.page !== undefined) next.hnPage = result.page;
          return result.items;
        })
      : [],
  ]);

  // Alternate sources without changing their respective rankings.
  const items: FeedItem[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < Math.max(videos.length, stories.length); i++) {
    for (const item of [videos[i], stories[i]]) {
      if (!item || ids.has(item.id)) continue;
      ids.add(item.id);
      items.push(item);
    }
  }
  return { items, next, sources, failures };
}
