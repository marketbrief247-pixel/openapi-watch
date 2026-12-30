import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { diffOpenApiSpecs } from "../src/diff.mjs";
import { buildSite } from "../src/build-site.mjs";
import { enrichDiffsWithAi, loadUsageLedger } from "../src/enrich-ai.mjs";
import { pollTargets } from "../src/poll.mjs";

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

  it("compares OpenAPI 3.1 type arrays by value and order-insensitively", () => {
    const makeSpec = (avatarType, flagsType) => ({
      openapi: "3.1.0",
      info: { version: "10" },
      paths: {
        "/applications/@me": {
          get: {
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        avatar: { type: avatarType },
                        flags: { type: flagsType }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    });

    const unchanged = diffOpenApiSpecs(
      makeSpec(["string", "null"], ["integer", "null"]),
      makeSpec(["null", "string"], ["integer", "null"])
    );
    assert.equal(unchanged.breakingCount, 0);
    assert.equal(unchanged.nonBreakingCount, 0);

    const changed = diffOpenApiSpecs(
      makeSpec(["string", "null"], "integer"),
      makeSpec("string", "integer")
    );
    assert.equal(changed.breakingCount, 1);
    assert.equal(changed.breaking[0].kind, "SCHEMA_TYPE_CHANGED");
    assert.equal(changed.breaking[0].detail, "Type changed from 'null,string' to 'string'.");
  });

  it("flattens allOf compositions without false-positive property removals and still detects real nested changes", () => {
    const flatSpec = {
      openapi: "3.0.3",
      info: { version: "4.0.0" },
      paths: {
        "/accounts/{id}/profile": {
          get: {
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      required: ["success", "errors", "messages", "result"],
                      properties: {
                        success: { type: "boolean" },
                        errors: { type: "array" },
                        messages: { type: "array" },
                        result: {
                          type: "object",
                          properties: {
                            name: { type: "string" }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    };

    const allOfSameSpec = {
      openapi: "3.0.3",
      info: { version: "4.0.0" },
      components: {
        schemas: {
          SuccessEnvelope: {
            type: "object",
            required: ["success", "errors", "messages"],
            properties: {
              success: { type: "boolean" },
              errors: { type: "array" },
              messages: { type: "array" }
            }
          },
          Profile: {
            type: "object",
            properties: {
              name: { type: "string" }
            }
          }
        }
      },
      paths: {
        "/accounts/{id}/profile": {
          get: {
            responses: {
              "200": {
                content: {
                  "application/json": {
                    schema: {
                      allOf: [
                        { $ref: "#/components/schemas/SuccessEnvelope" },
                        {
                          type: "object",
                          required: ["result"],
                          properties: {
                            result: {
                              allOf: [{ $ref: "#/components/schemas/Profile" }]
                            }
                          }
                        }
                      ]
                    }
                  }
                }
              }
            }
          }
        }
      }
    };

    const noFalsePositives = diffOpenApiSpecs(flatSpec, allOfSameSpec);
    assert.equal(noFalsePositives.breakingCount, 0);
    assert.equal(noFalsePositives.nonBreakingCount, 0);

    const allOfBrokenSpec = structuredClone(allOfSameSpec);
    delete allOfBrokenSpec.components.schemas.Profile.properties.name;
    const realBreak = diffOpenApiSpecs(flatSpec, allOfBrokenSpec);
    assert.equal(realBreak.breakingCount, 1);
    assert.equal(realBreak.breaking[0].kind, "RESPONSE_PROPERTY_REMOVED");
    assert.match(realBreak.breaking[0].location, /\.result\.name$/);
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
      fs.writeFileSync(
        path.join(tmp, "data", "diffs", "2026-12-05_rawdemo_efgh5678.json"),
        JSON.stringify({
          targetId: "rawdemo",
          targetName: "Raw Hash API",
          docsUrl: "https://example.com/raw",
          detectedAt: "2026-12-05T12:00:00Z",
          prevVersion: "raw",
          nextVersion: "raw",
          breakingCount: 0,
          nonBreakingCount: 0,
          breaking: [],
          nonBreaking: [],
          changes: [{ severity: "INFO", kind: "RAW_CONTENT_CHANGED", location: "https://example.com/openapi.yml", detail: "Non-JSON spec content hash changed." }]
        }),
        "utf8"
      );

      const out = buildSite({ rootDir: tmp });
      assert.equal(out.diffCount, 2);
      assert.ok(fs.existsSync(path.join(tmp, "site", "index.html")));
      assert.ok(fs.existsSync(path.join(tmp, "site", "rss.xml")));
      assert.ok(fs.existsSync(path.join(tmp, "site", "feed.json")));

      const html = fs.readFileSync(path.join(tmp, "site", "index.html"), "utf8");
      const rss = fs.readFileSync(path.join(tmp, "site", "rss.xml"), "utf8");
      const feed = JSON.parse(fs.readFileSync(path.join(tmp, "site", "feed.json"), "utf8"));
      assert.match(html, /Demo API/);
      assert.match(html, /DELETE \/v1\/old/);
      assert.match(html, /Non-JSON spec content hash changed\./);
      assert.match(html, /https:\/\/buy\.polar\.sh\/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8/);
      assert.match(rss, /<link>https:\/\/marketbrief247-pixel\.github\.io\/openapi-watch\/#diff-demo-0<\/link>/);
      assert.match(rss, /Non-JSON spec content hash changed\./);
      assert.equal(feed.items[0].url, "https://marketbrief247-pixel.github.io/openapi-watch/#diff-demo-0");
      assert.equal(feed.items[0].external_url, "https://example.com");
      assert.equal(feed.items[1].summary, "1 spec update(s): Non-JSON spec content hash changed.");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("skips AI enrichment cleanly when OPENAI_API_KEY is unset", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-watch-ai-skip-"));
    try {
      const out = await enrichDiffsWithAi({ rootDir: tmp, apiKey: "" });
      assert.equal(out.ok, true);
      assert.equal(out.skipped, "OPENAI_API_KEY_NOT_SET");
      assert.equal(out.enrichedCount, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enriches breaking diffs with OpenAI, enforces monthly cap, and renders AI briefs into HTML/RSS/JSON", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-watch-ai-"));
    try {
      fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "data", "diffs"), { recursive: true });
      const usagePath = path.join(tmp, "openai-usage.json");

      fs.writeFileSync(
        path.join(tmp, "config", "targets.json"),
        JSON.stringify({ targets: [{ id: "demo", name: "Demo API", category: "Test", docs_url: "https://example.com" }] }),
        "utf8"
      );
      const diffPath = path.join(tmp, "data", "diffs", "2026-12-11_demo_11223344.json");
      fs.writeFileSync(
        diffPath,
        JSON.stringify({
          targetId: "demo",
          targetName: "Demo API",
          docsUrl: "https://example.com",
          detectedAt: "2026-12-11T00:00:00Z",
          prevVersion: "1.0.0",
          nextVersion: "1.0.0",
          breakingCount: 1,
          nonBreakingCount: 0,
          breaking: [{ severity: "BREAKING", kind: "PARAMETER_REMOVED", location: "GET /v1/items query.legacy", detail: "Removed" }],
          nonBreaking: []
        }),
        "utf8"
      );

      let callCount = 0;
      let capturedRequestBody = null;
      const mockFetch = async (_url, init) => {
        callCount += 1;
        capturedRequestBody = JSON.parse(init.body);
        return {
          ok: true,
          async json() {
            return {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      riskLevel: "HIGH",
                      summaryEn: "The legacy query parameter was dropped without a version bump.",
                      summaryJa: "バージョン変更なしで legacy クエリパラメータが削除されました。",
                      impactedUseCases: ["Item search clients"],
                      migrationSteps: ["Remove legacy query param", "Use filter instead"],
                      codeExample: "fetch('/v1/items?filter=active')"
                    })
                  }
                }
              ],
              usage: { prompt_tokens: 500, completion_tokens: 200 }
            };
          }
        };
      };

      const res1 = await enrichDiffsWithAi({
        rootDir: tmp,
        usagePath,
        apiKey: "test-key",
        monthlyBudgetUsd: 50,
        fetchImpl: mockFetch
      });
      assert.equal(res1.enrichedCount, 1);
      assert.equal(callCount, 1);
      assert.equal(capturedRequestBody.model, "gpt-6.2-sol");
      assert.equal(capturedRequestBody.max_completion_tokens, 1500);
      assert.equal(capturedRequestBody.temperature, undefined);

      const savedDiff = JSON.parse(fs.readFileSync(diffPath, "utf8"));
      assert.equal(savedDiff.aiAnalysis.riskLevel, "HIGH");
      assert.equal(savedDiff.aiAnalysis.model, "gpt-6.2-sol");
      assert.match(savedDiff.aiAnalysis.summaryEn, /legacy query parameter/);

      const ledger = loadUsageLedger(usagePath);
      const monthKey = new Date().toISOString().slice(0, 7);
      assert.equal(ledger.months[monthKey].requests, 1);
      assert.equal(ledger.months[monthKey].estimatedUsd, 0.003);

      // Verify monthly budget cap blocks further calls once reached
      const secondDiffPath = path.join(tmp, "data", "diffs", "2026-12-11_demo_55667788.json");
      fs.writeFileSync(
        secondDiffPath,
        JSON.stringify({
          targetId: "demo",
          targetName: "Demo API",
          detectedAt: "2026-12-11T01:00:00Z",
          breakingCount: 1,
          nonBreakingCount: 0,
          breaking: [{ severity: "BREAKING", kind: "OPERATION_REMOVED", location: "DELETE /v1/old", detail: "Removed" }],
          nonBreaking: []
        }),
        "utf8"
      );
      const res2 = await enrichDiffsWithAi({
        rootDir: tmp,
        usagePath,
        apiKey: "test-key",
        monthlyBudgetUsd: 0.0001,
        fetchImpl: mockFetch
      });
      assert.equal(res2.budgetReached, true);
      assert.equal(callCount, 1);

      buildSite({ rootDir: tmp });
      const html = fs.readFileSync(path.join(tmp, "site", "index.html"), "utf8");
      const rss = fs.readFileSync(path.join(tmp, "site", "rss.xml"), "utf8");
      const feed = JSON.parse(fs.readFileSync(path.join(tmp, "site", "feed.json"), "utf8"));
      assert.match(html, /AI RISK: HIGH/);
      assert.match(html, /legacy query parameter/);
      assert.match(html, /バージョン変更なしで/);
      assert.match(html, /fetch\(&#39;\/v1\/items\?filter=active&#39;\)/);
      assert.match(rss, /AI Brief \(HIGH\):/);
      assert.equal(feed.items.length, 2);
      assert.equal(feed.items[0].summary, "1 breaking change(s) detected.");
      assert.match(feed.items[1].summary, /AI Brief \(HIGH\):/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("retries transient network errors and 5xx responses during polling without retrying 404", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "openapi-watch-poll-retry-"));
    try {
      fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, "config", "targets.json"),
        JSON.stringify({
          poll_policy: { timeout_ms: 5000 },
          targets: [
            { id: "flaky-net", name: "Flaky Net API", spec_url: "https://example.com/net.json", docs_url: "https://example.com" },
            { id: "flaky-body", name: "Flaky Body API", spec_url: "https://example.com/body.json", docs_url: "https://example.com" },
            { id: "flaky-503", name: "Flaky 503 API", spec_url: "https://example.com/503.json", docs_url: "https://example.com" },
            { id: "missing-404", name: "Missing 404 API", spec_url: "https://example.com/404.json", docs_url: "https://example.com" }
          ]
        }),
        "utf8"
      );

      const counts = { "flaky-net": 0, "flaky-body": 0, "flaky-503": 0, "missing-404": 0 };
      const specBody = JSON.stringify({ openapi: "3.0.3", info: { version: "1.0.0" }, paths: {} });
      const mockFetch = async (url) => {
        if (url.endsWith("net.json")) {
          counts["flaky-net"] += 1;
          if (counts["flaky-net"] < 3) {
            throw new Error("fetch failed");
          }
          return new Response(specBody, { status: 200, headers: { etag: "\"v1\"" } });
        }
        if (url.endsWith("body.json")) {
          counts["flaky-body"] += 1;
          if (counts["flaky-body"] === 1) {
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () => {
                throw new Error("fetch failed");
              }
            };
          }
          return new Response(specBody, { status: 200 });
        }
        if (url.endsWith("503.json")) {
          counts["flaky-503"] += 1;
          if (counts["flaky-503"] === 1) {
            return new Response("Service Unavailable", { status: 503 });
          }
          return new Response(specBody, { status: 200 });
        }
        counts["missing-404"] += 1;
        return new Response("Not Found", { status: 404 });
      };

      const out = await pollTargets({ rootDir: tmp, fetchFn: mockFetch, maxAttempts: 3, retryDelayMs: 0 });
      assert.equal(counts["flaky-net"], 3);
      assert.equal(counts["flaky-body"], 2);
      assert.equal(counts["flaky-503"], 2);
      assert.equal(counts["missing-404"], 1);
      assert.deepEqual(
        out.results.map((r) => ({ id: r.id, status: r.status })),
        [
          { id: "flaky-net", status: "baseline_saved" },
          { id: "flaky-body", status: "baseline_saved" },
          { id: "flaky-503", status: "baseline_saved" },
          { id: "missing-404", status: "http_error" }
        ]
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
