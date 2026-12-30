"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Feed, FeedItem, Source } from "./api/feed/providers";

import { appendPage, pageParams } from "./pagination";

const suggestions = ["AI & Technology", "Web Development", "Cricket", "Travel", "Fitness", "Startups"];

const badges = {
  YouTube: "bg-red-50 text-red-800",
  "Hacker News": "bg-orange-50 text-orange-900",
};

function Card({ item }: { item: FeedItem }) {
  const style =
    "group flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 hover:border-emerald-600 sm:flex-row sm:items-start";
  const content = (
    <>
      {item.thumbnail && (
        // Provider CDN thumbnails are loaded directly without a Next.js image proxy.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.thumbnail}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="aspect-video w-full rounded-lg bg-slate-100 object-cover sm:w-40"
        />
      )}
      <div className="min-w-0 flex-1 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className={`rounded-md px-2 py-1 font-bold ${badges[item.source]}`}>
            {item.source}
          </span>
          <time dateTime={item.publishedAt}>
            {new Date(item.publishedAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
          {!item.discussionUrl && (
            <span aria-hidden="true" className="ml-auto text-lg text-emerald-800">
              ↗
            </span>
          )}
        </div>
        <p className="my-2 whitespace-pre-line font-semibold leading-6 group-hover:text-emerald-800">
          {item.text}
        </p>
        {item.excerpt && <p className="mb-2 text-sm leading-6 text-slate-700">{item.excerpt}</p>}
        <p className="text-sm text-slate-600">{item.author}</p>
        {item.discussionUrl && (
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-emerald-800">
            {item.articleUrl && (
              <a
                href={item.articleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                Read article
              </a>
            )}
            <a
              href={item.discussionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              View discussion
            </a>
          </div>
        )}
      </div>
    </>
  );

  return (
    <li>
      {item.discussionUrl ? (
        <article className={style}>{content}</article>
      ) : (
        <a href={item.url} target="_blank" rel="noopener noreferrer" className={style}>
          {content}
        </a>
      )}
    </li>
  );
}

export default function Home() {
  const topicInput = useRef<HTMLInputElement>(null);
  const [topic, setTopic] = useState("");
  const [feed, setFeed] = useState<Feed>();
  const [filter, setFilter] = useState<Source | "All">("All");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const active = useRef<AbortController | null>(null);
  const more = pageParams(feed?.next ?? {}, filter);

  async function load(query: string, previous?: Feed) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ q: query });
    if (previous) more.forEach((value, key) => params.set(key, value));
    try {
      const response = await fetch("/api/feed?" + params, { signal: controller.signal });
      const data: Feed = await response.json();
      if (!response.ok && !data.failures) throw new Error();
      if (controller.signal.aborted) return;
      setFeed(previous ? appendPage(previous, data) : data);
      if (previous && data.failures.length) {
        const failed = data.failures.map((failure) => failure.source).join(" and ");
        setError(`Couldn’t load more from ${failed}. Press Load more to retry.`);
      }
    } catch {
      if (!controller.signal.aborted)
        setError(
          previous
            ? "Couldn’t load more. Please try again."
            : "Couldn’t load your feed. Check your connection and search again.",
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("topic") ?? "").trim();
    setFeed(undefined);
    setFilter("All");
    if (!query) {
      active.current?.abort();
      setLoading(false);
      setError("Enter a topic to search.");
      return;
    }
    setTopic(query);
    void load(query);
  }

  function explore(suggestion: string) {
    const input = topicInput.current;
    if (!input) return;
    input.value = suggestion;
    input.form?.requestSubmit();
  }

  const items = feed?.items.filter((item) => filter === "All" || item.source === filter);
  const tabs = (["All", "YouTube", "Hacker News"] as const).filter(
    (source) => source === "All" || feed?.sources.includes(source),
  );

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-8 sm:py-14">
      <header className="flex items-center gap-3">
        <svg width="42" height="42" viewBox="0 0 40 40" aria-hidden="true">
          <rect width="40" height="40" rx="13" fill="#10644e" />
          <path
            d="M11 13h18M11 20h18M11 27h11"
            stroke="white"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
        <h1 className="text-3xl font-bold tracking-tight">Topic feed</h1>
        <span className="ml-auto text-xs font-bold tracking-[.2em] text-emerald-800">NESCA</span>
      </header>
      <p className="mt-6 text-slate-600">Search for videos and posts on any topic.</p>
      <form onSubmit={search} role="search" className="mt-4 flex gap-2">
        <input
          ref={topicInput}
          name="topic"
          type="search"
          aria-label="Topic"
          placeholder="Enter a topic"
          required
          className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4"
        />
        <button className="rounded-xl bg-emerald-800 px-5 font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">
          Search
        </button>
      </form>
      {!topic && (
        <section aria-labelledby="explore-topics" className="mt-6">
          <h2 id="explore-topics" className="text-sm font-semibold text-slate-600">
            Explore topics
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => explore(suggestion)}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:border-emerald-600 hover:bg-emerald-50"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </section>
      )}
      {!topic && !error && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Discover something new</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Search for a topic or choose one above to explore videos and discussions from YouTube
            and Hacker News.
          </p>
        </section>
      )}
      <div role="status" className="mt-6 text-sm text-slate-600">
        {loading && !feed && (
          <p className="animate-pulse wrap-anywhere">Searching for “{topic}”…</p>
        )}
        {feed && feed.sources.length > 0 && (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="wrap-anywhere text-lg font-bold text-slate-900">
              Results for “{topic}”
            </h2>
            <span>{items?.length} results</span>
          </div>
        )}
      </div>
      {error && !feed && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {feed && feed.failures.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
          {!feed.sources.length && (
            <p className="mb-1 font-bold">No sources available. Try again later.</p>
          )}
          {feed.failures.map((f) => (
            <p key={f.source}>
              <strong>{f.source}</strong> — {f.message}
            </p>
          ))}
        </div>
      )}
      {feed && feed.sources.length > 0 && (
        <>
          <div className="my-4 flex flex-wrap gap-2" role="group" aria-label="Filter by source">
            {tabs.map((tab) => (
              <button
                key={tab}
                onClick={() => {
                  setFilter(tab);
                  setError("");
                }}
                aria-pressed={filter === tab}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold aria-pressed:border-emerald-800 aria-pressed:bg-emerald-800 aria-pressed:text-white"
              >
                {tab}
              </button>
            ))}
          </div>
          {items?.length ? (
            <ul className="space-y-3">
              {items.map((item) => (
                <Card item={item} key={item.id} />
              ))}
            </ul>
          ) : (
            <p
              role="status"
              className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600"
            >
              {more.size
                ? "No matches on this page."
                : "No matches here. Try another topic or source."}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 text-center text-sm text-red-800">
              {error}
            </p>
          )}
          {more.size > 0 && (
            <button
              type="button"
              disabled={loading}
              onClick={() => load(topic, feed)}
              className="mx-auto mt-5 block rounded-xl border border-emerald-800 bg-white px-5 py-3 font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
            >
              {loading ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
