import { getFeed } from "./providers";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim();
  if (!q) return Response.json({ error: "Enter a topic to search." }, { status: 400 });

  const youtubePageToken = params.get("youtubePageToken") ?? undefined;
  const page = params.get("hnPage");
  if (
    youtubePageToken === "" ||
    (page !== null && (!/^\d+$/.test(page) || !Number.isSafeInteger(Number(page))))
  ) {
    return Response.json({ error: "Invalid page." }, { status: 400 });
  }
  const pages =
    youtubePageToken || page !== null
      ? { youtubePageToken, hnPage: page === null ? undefined : Number(page) }
      : undefined;
  const feed = await getFeed(q, pages);
  return Response.json(feed, {
    status: feed.sources.length ? 200 : 502,
    headers: { "Cache-Control": "no-store" },
  });
}
