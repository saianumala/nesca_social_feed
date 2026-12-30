import { appendPage, pageParams } from "../app/pagination.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { getFeed } from "../app/api/feed/providers.ts";

// Two real story records from https://hn.algolia.com/api/v1/search?query=python
const older = {
  objectID: "20915746",
  title: "Sunsetting Python 2",
  author: "azizsaya",
  created_at: "2019-09-09T06:43:24Z",
};
const newer = {
  objectID: "45751400",
  title: "Uv is the best thing to happen to the Python ecosystem in a decade",
  author: "todsacerdoti",
  created_at: "2025-10-29T18:57:29Z",
};

function setKey(t, value) {
  const original = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = value;
  t.after(() => {
    if (original === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = original;
  });
}

test("starts both searches together and treats empty results as success", async (t) => {
  setKey(t, "test-only");
  const calls = [];
  const pending = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (url.hostname === "youtube.googleapis.com") return pending.promise;
    return Response.json({ hits: [], nbPages: 0 });
  });
  const feed = getFeed("C++ & Rust");
  assert.equal(calls.length, 2);
  const [youtube, hn] = calls;
  assert.equal(youtube.options.headers["X-Goog-Api-Key"], "test-only");
  assert.equal(hn.options.headers["X-Goog-Api-Key"], undefined);
  assert.equal(hn.url.hostname, "hn.algolia.com");
  assert.equal(youtube.url.searchParams.get("q"), "C++ & Rust");
  assert.equal(hn.url.searchParams.get("query"), "C++ & Rust");
  pending.resolve(Response.json({ items: [] }));
  const result = await feed;
  assert.equal(calls.length, 2);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.failures, []);
});

test("sorts unique stories without a YouTube key", async (t) => {
  setKey(t, "");
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.hostname, "hn.algolia.com");
    assert.equal(url.searchParams.get("query"), "python");
    return Response.json({ hits: [older, newer, older] });
  });
  const feed = await getFeed("python");
  assert.deepEqual(feed.sources, ["Hacker News"]);
  assert.deepEqual(feed.failures.map((f) => f.source).sort(), ["YouTube"]);
  assert.deepEqual(
    feed.items.map((item) => item.id),
    ["hn:45751400", "hn:20915746"],
  );
  assert.equal(feed.items[1].url, "https://news.ycombinator.com/item?id=20915746");
  assert.equal(feed.items[1].author, older.author);
});

test("YouTube errors preserve Hacker News and do not expose credentials", async (t) => {
  setKey(t, "private-test-value");
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.hostname === "youtube.googleapis.com") throw new Error(process.env.YOUTUBE_API_KEY);
    return Response.json({ hits: [], nbPages: 0 });
  });
  const feed = await getFeed("python");
  assert.deepEqual(feed.sources, ["Hacker News"]);
  assert.equal(feed.failures[0].source, "YouTube");
  assert(!JSON.stringify(feed).includes("private-test-value"));
});

test("reports every failed service when none are available", async (t) => {
  setKey(t, "test-only");
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const feed = await getFeed("react");
  assert.equal(feed.failures.length, 2);
  assert.deepEqual(feed.sources, []);
  assert.deepEqual(feed.items, []);
});

// Adapter tests deliberately include unrelated hits, even with strict search parameters.
function mockStories(t, stories) {
  setKey(t, "");
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url.searchParams);
    return Response.json({
      hits: stories.map((story, i) => ({
        ...older,
        objectID: String(i),
        ...story,
      })),
    });
  });
  return requests;
}

test("React matches whole words and dotted names, not prefixes or HTML link attributes", async (t) => {
  const requests = mockStories(t, [
    { title: "Build Your Own React" },
    { title: "Nuclear reactors" },
    { title: "Reactance" },
    { title: "React.js" },
    { title: "Preact" },
    { title: "Libraries", story_text: "<p>REACT components</p>" },
    { title: "Links", story_text: '<a href="https://react.dev/">Docs</a>' },
    { title: "éReact" },
  ]);
  const feed = await getFeed("react");
  assert.equal(requests[0].get("query"), "react");
  assert.equal(requests[0].get("typoTolerance"), "false");
  assert.equal(requests[0].get("queryType"), "prefixNone");
  assert.deepEqual(
    feed.items.map((i) => i.id),
    ["hn:0", "hn:3", "hn:5"],
  );
  assert(!("body" in feed.items[2]));
});

test("punctuation is literal and an unrelated result set stays empty", async (t) => {
  const requests = mockStories(t, [
    { title: "ReactXjs" },
    { title: "React.js" },
    { title: "NODE.JS" },
    { title: "Node js" },
    { title: "Reactors and reactance" },
    { title: "Travelogue" },
    { title: "Cricketers" },
  ]);
  assert.deepEqual(
    (await getFeed("React.js")).items.map((i) => i.id),
    ["hn:1"],
  );
  assert.equal(requests[0].get("query"), "React.js");
  assert.deepEqual(
    (await getFeed("Node.js")).items.map((i) => i.id),
    ["hn:2", "hn:3"],
  );
  for (const topic of ["cricket", "travel"]) {
    const feed = await getFeed(topic);
    assert.deepEqual(feed.items, []);
    assert.deepEqual(feed.sources, ["Hacker News"]);
  }
});

test("exact phrases precede all-word matches, newest first within each group", async (t) => {
  mockStories(t, [
    { title: "Native apps built with React", created_at: newer.created_at },
    { title: "React Native is now open source" },
    { title: "React libraries" },
    { title: "React", story_text: "A native app" },
    { title: "REACT  Native", created_at: newer.created_at },
    { title: "Natively using React" },
  ]);
  const { items } = await getFeed("react native");
  assert.deepEqual(
    items.map((i) => i.id),
    ["hn:4", "hn:1", "hn:0", "hn:3"],
  );
});

test("explicit JS spellings are equivalent while bare react stays general", async (t) => {
  const requests = mockStories(t, [
    { title: "React.js guide" },
    { title: "ReactJS guide" },
    { title: "React JS guide" },
    { title: "How people react to change" },
    { title: "Reactance" },
    { title: "PreactJS" },
    { title: "React and JS are separate terms" },
  ]);
  for (const query of ["React.js", "ReactJS", "react   JS"]) {
    const feed = await getFeed(query);
    assert.deepEqual(
      feed.items.map((i) => i.id),
      ["hn:0", "hn:1", "hn:2"],
    );
    assert.equal(requests.at(-1).get("query"), "React.js");
  }
  const generic = await getFeed("react");
  assert.equal(requests.at(-1).get("query"), "react");
  assert(generic.items.some((item) => item.id === "hn:3"));
});

test("Hacker News prioritizes titles and separates safe article links from discussions", async (t) => {
  mockStories(t, [
    {
      title: "Ask HN: Frontend resources",
      story_text: "<p>React&nbsp;tutorial &amp; Q&#x2F;A</p>",
      created_at: newer.created_at,
      url: null,
    },
    { title: "React tutorial", url: "https://example.com/guide?a=1&b=2" },
    {
      title: "Tutorial for React",
      story_text: "<p>" + "Long text ".repeat(60) + "</p>",
      url: "javascript:alert(1)",
    },
    { title: "React tutorial", url: "https://news.ycombinator.com/item?id=3" },
    { title: "React", story_text: "<a href='https://example.com/tutorial'>more</a>" },
  ]);
  const { items } = await getFeed("React tutorial");
  assert.deepEqual(
    items.map((i) => i.id),
    ["hn:1", "hn:3", "hn:2", "hn:0"],
  );
  assert.equal(items[0].articleUrl, "https://example.com/guide?a=1&b=2");
  assert.equal(items[0].discussionUrl, "https://news.ycombinator.com/item?id=1");
  assert.equal(items[0].url, items[0].discussionUrl);
  assert(items.slice(1).every((i) => !i.articleUrl));
  assert(items[2].excerpt.length <= 180 && items[2].excerpt.endsWith("…"));
  assert.equal(items[3].excerpt, "React tutorial & Q/A");
  assert(!("body" in items[3]));
});

function video(videoId, publishedAt) {
  return {
    id: { videoId },
    snippet: { title: "A different title", publishedAt, channelTitle: "test" },
  };
}

test("YouTube keeps raw query, relevance order and older results without lexical filters", async (t) => {
  setKey(t, "test-only");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    if (url.hostname === "hn.algolia.com") return Response.json({ hits: [], nbPages: 0 });
    return Response.json({
      items: [video("a", older.created_at), video("b", newer.created_at)],
      nextPageToken: "A+B/=",
    });
  });
  const result = await getFeed("ReactJS   & C++");
  const params = calls[0].searchParams;
  assert.equal(params.get("q"), "ReactJS   & C++");
  assert.equal(params.get("order"), "relevance");
  for (const key of ["publishedAfter", "publishedBefore", "pageToken"]) assert(!params.has(key));
  assert.deepEqual(
    result.items.map((i) => i.id),
    ["yt:a", "yt:b"],
  );
  assert.deepEqual(result.next, { youtubePageToken: "A+B/=" });
  assert.equal(pageParams(result.next, "YouTube").toString(), "youtubePageToken=A%2BB%2F%3D");
  assert.equal(pageParams(result.next, "Hacker News").size, 0);
});

test("source tabs advance independently, append once and stop at the last page", async (t) => {
  setKey(t, "test-only");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    const p = url.searchParams;
    if (url.hostname === "hn.algolia.com") {
      return Response.json({ hits: p.get("page") === "0" ? [older] : [older, newer], nbPages: 2 });
    }
    if (p.has("pageToken"))
      return Response.json({ items: [video("a", older.created_at), video("b", newer.created_at)] });
    return Response.json({ items: [video("a", older.created_at)], nextPageToken: "next" });
  });
  const first = await getFeed("python");
  assert.equal(calls[1].searchParams.get("page"), "0");
  assert.deepEqual(first.next, { youtubePageToken: "next", hnPage: 1 });
  assert.equal(pageParams(first.next, "All").size, 2);
  assert.equal(pageParams(first.next, "YouTube").toString(), "youtubePageToken=next");
  const second = appendPage(first, await getFeed("python", { youtubePageToken: "next" }));
  assert.equal(calls.length, 3);
  assert.equal(calls[2].searchParams.get("pageToken"), "next");
  assert.deepEqual(second.next, { hnPage: 1 });
  assert.equal(pageParams(second.next, "YouTube").size, 0);
  assert.equal(pageParams(second.next, "All").toString(), "hnPage=1");
  const third = appendPage(second, await getFeed("python", second.next));
  assert.equal(calls.length, 4);
  assert.equal(calls[3].searchParams.get("page"), "1");
  assert.deepEqual(
    third.items.map((i) => i.id),
    ["yt:a", "hn:20915746", "yt:b", "hn:45751400"],
  );
  assert.equal(pageParams(third.next, "All").size, 0);
});

test("a failed page stays retryable while the other source advances", async (t) => {
  setKey(t, "test-only");
  let fail = true;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.hostname === "hn.algolia.com") return Response.json({ hits: [newer], nbPages: 3 });
    if (fail) throw new Error("offline");
    return Response.json({ items: [], nextPageToken: "retry" });
  });
  const previous = {
    items: [],
    sources: ["Hacker News", "YouTube"],
    failures: [],
    next: { hnPage: 1, youtubePageToken: "retry" },
  };
  const result = appendPage(previous, await getFeed("python", previous.next));
  assert.deepEqual(result.next, { hnPage: 2, youtubePageToken: "retry" });
  assert.equal(result.failures[0].source, "YouTube");
  assert.equal(result.items.length, 1);
  fail = false;
  const retry = appendPage(result, await getFeed("python", { youtubePageToken: "retry" }));
  assert.deepEqual(retry.next, { hnPage: 2 });
  assert.deepEqual(retry.failures, []);
  assert.deepEqual(retry.items, result.items);
});
