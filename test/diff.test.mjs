import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { diffOpenApiSpecs } from "../src/diff.mjs";
import { buildSite } from "../src/build-site.mjs";

describe("OpenAPI Diff & Static Site Generator", () => {
  it("detects breaking changes vs non-breaking additions accurately", () => {
    const prevSpec = {
      openapi: "3.0.3",
      info: { version: "1.0.0" },
      paths: {
        "/v1/users": {
          get: {
            parameters: [{ name: "limit", in: "query", required: false }],
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        legacy_flag: { type: "boolean" },
                        role: { type: "string", enum: ["admin", "member", "guest"] }
                      }
                    }
                  }
                }
              }
            }
          },
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["email"],
                    properties: {
                      email: { type: "string" },
                      nickname: { type: "string" }
                    }
                  }
                }
              }
            },
            responses: { "201": { description: "Created" } }
          }
        },
        "/v1/legacy": {
          delete: { responses: { "204": { description: "Deleted" } } }
        }
      }
    };

    const nextSpec = {
      openapi: "3.0.3",
      info: { version: "1.1.0" },
      paths: {
        "/v1/users": {
          get: {
            parameters: [{ name: "limit", in: "query", required: true }],
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "integer" },
                        role: { type: "string", enum: ["admin", "member"] },
                        display_name: { type: "string" }
                      }
                    }
                  }
                }
              }
            }
          },
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["email", "org_id"],
                    properties: {
                      email: { type: "string" },
                      nickname: { type: "string" },
                      org_id: { type: "string" }
                    }
                  }
                }
              }
            },
            responses: { "201": { description: "Created" } }
          }
        },
        "/v1/health": {
          get: { responses: { "200": { description: "OK" } } }
        }
      }
    };

    const diff = diffOpenApiSpecs(prevSpec, nextSpec);
    const kinds = new Set(diff.breaking.map((c) => c.kind));
    assert.ok(kinds.has("OPERATION_REMOVED"), "should flag removed endpoint");
    assert.ok(kinds.has("PARAMETER_MADE_REQUIRED"), "should flag parameter made required");
    assert.ok(kinds.has("SCHEMA_TYPE_CHANGED"), "should flag id type change");
    assert.ok(kinds.has("RESPONSE_PROPERTY_REMOVED"), "should flag removed response field");
    assert.ok(kinds.has("ENUM_NARROWED"), "should flag narrowed enum");
    assert.ok(kinds.has("NEW_REQUIRED_REQUEST_PROPERTY"), "should flag new required request property");

    const nonBreakingKinds = new Set(diff.nonBreaking.map((c) => c.kind));
    assert.ok(nonBreakingKinds.has("OPERATION_ADDED"), "should flag added endpoint as non-breaking");
    assert.ok(nonBreakingKinds.has("RESPONSE_PROPERTY_ADDED"), "should flag added response field as non-breaking");
  });

  it("builds static HTML, RSS, and JSON Feed from diffs", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-watch-test-"));
    try {
      fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "data", "diffs"), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, "config", "targets.json"),
        JSON.stringify({ targets: [{ id: "demo", name: "Demo API", category: "Test", docs_url: "https://example.com" }] }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmp, "data", "diffs", "2026-12-06_demo_abcd1234.json"),
        JSON.stringify({
          targetId: "demo",
          targetName: "Demo API",
          docsUrl: "https://example.com",
          detectedAt: "2026-12-06T12:00:00Z",
          breakingCount: 1,
          nonBreakingCount: 0,
          breaking: [{ severity: "BREAKING", kind: "OPERATION_REMOVED", location: "DELETE /v1/old", detail: "Removed" }],
          nonBreaking: []
        }),
        "utf8"
      );

      const out = buildSite({ rootDir: tmp });
      assert.equal(out.diffCount, 1);
      assert.ok(fs.existsSync(path.join(tmp, "site", "index.html")));
      assert.ok(fs.existsSync(path.join(tmp, "site", "rss.xml")));
      assert.ok(fs.existsSync(path.join(tmp, "site", "feed.json")));

      const html = fs.readFileSync(path.join(tmp, "site", "index.html"), "utf8");
      assert.match(html, /Demo API/);
      assert.match(html, /DELETE \/v1\/old/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
