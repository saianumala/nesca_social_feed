# NESCA Topic Feed

A standalone Next.js App Router prototype with TypeScript, Tailwind CSS and one server route. Search for a topic, filter by source and open the original video or post from a card.

## Run locally

Use Node.js 22.18+ and npm. From this directory, run

```sh
npm ci
cp -n .env.example .env.local
```

Enable [YouTube Data API v3](https://developers.google.com/youtube/v3/getting-started) in your Google Cloud project and put a server API key in `.env.local`.

```dotenv
YOUTUBE_API_KEY=your_server_key
```

Keep the key out of Git and browser code. Restrict it to YouTube Data API v3. Restart the server after changing it. Without a key, the feed still searches Hacker News and reports YouTube as unavailable.

Run `npm run dev` and open [localhost:3000](http://localhost:3000). If another project uses that port, run `npm run dev -- --port 3001`. The server needs outbound HTTPS access to the providers.

## Search and pagination

- Submit with **Search** or Enter. Each submission starts fresh on **All**. Typing and switching tabs do not make requests.
- [YouTube Data API](https://developers.google.com/youtube/v3/docs/search/list) and [Hacker News Algolia](https://hn.algolia.com/api) run concurrently. Bluesky is disabled because its public search endpoint could not be verified. The app makes no Bluesky requests.
- YouTube gets the submitted query with outer whitespace trimmed and `order=relevance`. The feed preserves YouTube’s order without keyword checks or date limits.
- Hacker News searches story titles and text. It keeps whole-word matches for all terms, treats React.js, ReactJS and React JS as equivalent, and prioritizes title and phrase matches within each page. Story cards link to the discussion and, when available, the external article.
- **Load more** requests only the selected source. **All** advances each source with another page available. The feed alternates videos and stories within each combined page, appends new items and skips duplicate IDs and URLs. A failed page keeps its position for retry. The button disappears when the selected sources run out of pages.

## API

Start with [GET /api/feed?q=python](http://localhost:3000/api/feed?q=python). The response contains `items`, successful `sources`, provider-specific `failures` and `next`.

For subsequent requests, keep the same topic and pass one or both values from `next` as query parameters.

- `youtubePageToken` holds YouTube’s opaque `nextPageToken`. URL-encode it with `URLSearchParams`.
- `hnPage` is the next zero-based Hacker News page index. For example, `/api/feed?q=python&hnPage=1` requests only the second Hacker News page.

Omit exhausted sources. A request without either parameter starts both sources again. Invalid inputs return HTTP 400. Partial success returns HTTP 200. If all requested providers fail, the route returns HTTP 502.

## Checks and limitations

Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`. For Webpack use `npm run build -- --webpack`. Tests use controlled responses without API credentials.

Each source requests up to 12 candidates per page. A Hacker News page may have no matching stories after filtering even when more pages exist. Provider rankings can change between requests. YouTube requests consume quota, and each provider has a 6.5-second timeout. Search state is held in memory until a new submission or page refresh.
