# OpenAPI Watch (`openapi-watch`)

**Live Digest**: https://marketbrief247-pixel.github.io/openapi-watch/  
**RSS Feed**: https://marketbrief247-pixel.github.io/openapi-watch/rss.xml  
**JSON Feed**: https://marketbrief247-pixel.github.io/openapi-watch/feed.json

Automated daily OpenAPI / Swagger structural diff monitor tracking **22 major public APIs (11,300+ endpoints)** — Stripe, GitHub REST, Cloudflare, Vercel, Slack, Discord, Jira, Confluence, Twilio, Supabase, Sentry, Grafana, PagerDuty, Kubernetes, Square, CircleCI, Mailchimp, Box, and OpenAI — catching silent breaking changes before production breaks.

## Real Example Caught Automatically
On its initial automated run (`2026-12-07`), OpenAPI Watch caught a silent breaking change in Cloudflare's spec (`v4.0.0 -> v4.0.0`, no version bump):
- `PARAMETER_REMOVED` (`query:devices`) on `POST /accounts/{account_id}/access/organizations/revoke_user`

## Features
- Deterministic OpenAPI 3.x / Swagger 2.0 diffing (`src/diff.mjs`) classifying breaking vs non-breaking changes
- Polite daily ETag / `If-Modified-Since` caching (`src/poll.mjs`)
- Zero-dependency static site + RSS 2.0 + JSON Feed 1.1 + `sitemap.xml` generator (`src/build-site.mjs`)
- Need private OpenAPI monitoring or Slack/Discord breaking-change alerts? [Open a request](https://github.com/marketbrief247-pixel/openapi-watch/issues/new?title=Custom+API+Alert+Request)

## Commands

```powershell
# Run unit tests (zero network, zero dependencies)
node --test test/diff.test.mjs

# Poll public OpenAPI specs politely (ETag / If-Modified-Since)
node src/poll.mjs

# Rebuild static site, RSS, JSON feed, robots.txt, and sitemap.xml
node src/build-site.mjs
```

## License
MIT — see [LICENSE](./LICENSE).
