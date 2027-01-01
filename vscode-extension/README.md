# OpenAPI Watch — Breaking-Change Diff & SaaS API Monitor

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/marketbrief247-pixel.openapi-watch?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=marketbrief247-pixel.openapi-watch)
[![Open VSX Version](https://img.shields.io/open-vsx/v/marketbrief247-pixel/openapi-watch?label=Open%20VSX)](https://open-vsx.org/extension/marketbrief247-pixel/openapi-watch)
[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-Action%20v1.0.0-blue)](https://github.com/marketplace/actions/openapi-watch-breaking-change-diff-guard)

Compare OpenAPI 3.x / Swagger 2.0 JSON specs against **Git HEAD** or another spec file right inside VS Code & Cursor to catch silent breaking changes, plus monitor daily breaking changes across **22 major public SaaS APIs** (Cloudflare, Stripe, GitHub, Vercel, Jira, Slack, OpenAI, and more).

## Features
- **Diff Active Spec vs Git HEAD**: Catch removed operations, removed query/path parameters, narrowed enums, type changes, and removed request/response properties locally before committing.
- **Compare Any Two OpenAPI JSON Specs**: Pick Base and Head JSON specs and inspect categorized breaking vs non-breaking changes in a structured dashboard.
- **Live 22-API SaaS Breaking-Change Feed**: Filter daily real-world OpenAPI diffs and AI risk briefs directly inside your editor.
- **100% Local Diffing**: Your OpenAPI spec files never leave your machine.
- **GitHub Action CI Companion**: Fail Pull Requests on silent breaking changes with [`marketbrief247-pixel/openapi-watch@v1`](https://github.com/marketplace/actions/openapi-watch-breaking-change-diff-guard).
- **Live Web & RSS Digest**: Browse daily AI-enriched diffs at [marketbrief247-pixel.github.io/openapi-watch](https://marketbrief247-pixel.github.io/openapi-watch/).

## Commands
- `OpenAPI Watch: Open Breaking-Change Dashboard` (`openapiWatch.openDashboard`)
- `OpenAPI Watch: Diff Active Spec vs Git HEAD` (`openapiWatch.diffCurrentVsGitHead`)
- `OpenAPI Watch: Compare Two OpenAPI JSON Specs` (`openapiWatch.diffTwoSpecs`)
- `OpenAPI Watch: Refresh Live 22-API Breaking Feed` (`openapiWatch.refreshFeed`)

## OpenAPI Watch Pro ($19/mo or $99/yr — Save 56% Annually)
Monitor your custom private or vendor OpenAPI URLs automatically with instant Slack/Discord alerts and 90-day audit history:
- **[Upgrade to OpenAPI Watch Pro ($19/mo or $99/yr)](https://buy.polar.sh/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8?utm_source=ide-ext&utm_medium=store-readme&utm_campaign=openapi-watch)** (cancel anytime)
- **2-min private setup after checkout**: pay on Polar.sh, then send your OpenAPI URL + Slack/Discord webhook via [Private Email Setup](mailto:marketbrief247@gmail.com?subject=OpenAPI%20Watch%20Pro%20Onboarding&body=Order%20ID%20or%20Email%3A%0AOpenAPI%20Spec%20URL(s)%3A%0ASlack%2FDiscord%20Webhook%20URL%3A) (recommended — never post private URLs or webhooks in public issues) or the optional [GitHub Onboarding Form](https://github.com/marketbrief247-pixel/openapi-watch/issues/new?title=Custom+API+Alert+Request), and automated alerts go live within 24h.

## License
MIT — see [LICENSE](./LICENSE).
