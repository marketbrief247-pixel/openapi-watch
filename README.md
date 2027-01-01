# OpenAPI Watch (`openapi-watch`)

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/marketbrief247-pixel.openapi-watch?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=marketbrief247-pixel.openapi-watch)
[![Open VSX Version](https://img.shields.io/open-vsx/v/marketbrief247-pixel/openapi-watch?label=Open%20VSX)](https://open-vsx.org/extension/marketbrief247-pixel/openapi-watch)
[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-Action%20v1.0.0-blue)](https://github.com/marketplace/actions/openapi-watch-breaking-change-diff-guard)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Live Digest**: https://marketbrief247-pixel.github.io/openapi-watch/  
**RSS Feed**: https://marketbrief247-pixel.github.io/openapi-watch/rss.xml  
**JSON Feed**: https://marketbrief247-pixel.github.io/openapi-watch/feed.json  
**IDE Extension**: [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=marketbrief247-pixel.openapi-watch) · [Open VSX (Cursor / Windsurf)](https://open-vsx.org/extension/marketbrief247-pixel/openapi-watch)

Automated daily OpenAPI / Swagger structural diff monitor tracking **22 major public APIs (11,500+ endpoints)** — Stripe, GitHub REST, Cloudflare, Vercel, Slack, Discord, Jira, Confluence, Twilio, Supabase, Sentry, Grafana, PagerDuty, Kubernetes, Square, CircleCI, Mailchimp, Box, and OpenAI — catching silent breaking changes before production breaks.

## Real Example Caught Automatically
On its initial automated run (`2026-12-07`), OpenAPI Watch caught a silent breaking change in Cloudflare's spec (`v4.0.0 -> v4.0.0`, no version bump):
- `PARAMETER_REMOVED` (`query:devices`) on `POST /accounts/{account_id}/access/organizations/revoke_user`

## Features
- Deterministic OpenAPI 3.x / Swagger 2.0 diffing (`src/diff.mjs`, including order-insensitive OpenAPI 3.1 type arrays) classifying breaking vs non-breaking changes
- AI-enriched breaking-change briefs (`src/enrich-ai.mjs`) with risk levels (`HIGH`/`MEDIUM`/`LOW`), migration steps, Japanese summaries, and code snippets
- Polite daily ETag / `If-Modified-Since` caching (`src/poll.mjs`)
- Zero-dependency static site + RSS 2.0 + JSON Feed 1.1 + `sitemap.xml` generator (`src/build-site.mjs`)
- Need private OpenAPI monitoring or Slack/Discord breaking-change webhooks (Pro $19/mo or $99/yr)? **[Subscribe to OpenAPI Watch Pro](https://buy.polar.sh/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8?utm_source=github-readme&utm_medium=docs&utm_campaign=openapi-watch)** (2-min private setup after checkout: send your OpenAPI URL + webhook privately via [email (`marketbrief247@gmail.com`)](mailto:marketbrief247@gmail.com?subject=OpenAPI%20Watch%20Pro%20Onboarding), or use the [public GitHub request form](https://github.com/marketbrief247-pixel/openapi-watch/issues/new?title=Custom+API+Alert+Request) for public specs -> alerts live within 24h, cancel anytime).

## GitHub Action (CI)
Catch silent breaking changes in Pull Requests before merging:

```yaml
- uses: marketbrief247-pixel/openapi-watch@v1
  with:
    base-spec: git:origin/main:openapi.json
    head-spec: openapi.json
    fail-on-breaking: 'true'
```

## VS Code / Cursor Extension
Compare active OpenAPI JSON specs against Git HEAD or inspect daily 22-API breaking changes inside your editor ([`vscode-extension/`](./vscode-extension/)).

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
