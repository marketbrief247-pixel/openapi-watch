# OpenAPI Watch (`openapi-watch`)

Automated daily OpenAPI / Swagger diff monitor that detects silent breaking changes across major developer & SaaS APIs and builds a static HTML + RSS + JSON Feed digest.

## Commands

```powershell
# Run unit tests (zero network, zero dependencies)
node --test test/diff.test.mjs

# Poll public OpenAPI specs politely (ETag / If-Modified-Since)
node src/poll.mjs

# Rebuild static site, RSS, and JSON feed in ./site
node src/build-site.mjs
```
