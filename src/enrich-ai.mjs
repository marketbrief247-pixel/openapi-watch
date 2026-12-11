import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_USAGE_PATH = path.resolve(PROJECT_ROOT, "..", "..", "logs", "openai-usage.json");

export function getMonthKey(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

export function loadUsageLedger(usagePath = DEFAULT_USAGE_PATH) {
  if (!fs.existsSync(usagePath)) {
    return { months: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(usagePath, "utf8"));
    return parsed && typeof parsed === "object" && parsed.months ? parsed : { months: {} };
  } catch {
    return { months: {} };
  }
}

const DEFAULT_MODEL = "gpt-6.2-sol";

const MODEL_PRICING_PER_1M = {
  "gpt-6.2-sol": { input: 2.0, output: 10.0 },
  "gpt-6.1-terra": { input: 0.5, output: 2.0 },
  "gpt-6-luna": { input: 0.2, output: 0.8 },
  "gpt-6.2-astra": { input: 10.0, output: 40.0 }
};

export function estimateCostUsd(promptTokens = 0, completionTokens = 0, model = DEFAULT_MODEL) {
  const rates = MODEL_PRICING_PER_1M[model] || MODEL_PRICING_PER_1M[DEFAULT_MODEL];
  const cost = (Number(promptTokens) * rates.input + Number(completionTokens) * rates.output) / 1_000_000;
  return Number(cost.toFixed(6));
}

export function recordUsage(usagePath, usage, model = DEFAULT_MODEL, date = new Date()) {
  const ledger = loadUsageLedger(usagePath);
  const key = getMonthKey(date);
  const prev = ledger.months[key] || {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedUsd: 0,
    updatedAt: null
  };

  const promptTokens = Number(usage?.prompt_tokens || 0);
  const completionTokens = Number(usage?.completion_tokens || 0);
  const next = {
    requests: prev.requests + 1,
    promptTokens: prev.promptTokens + promptTokens,
    completionTokens: prev.completionTokens + completionTokens,
    estimatedUsd: Number((prev.estimatedUsd + estimateCostUsd(promptTokens, completionTokens, model)).toFixed(6)),
    updatedAt: date.toISOString()
  };

  ledger.months[key] = next;
  fs.mkdirSync(path.dirname(usagePath), { recursive: true });
  fs.writeFileSync(usagePath, JSON.stringify(ledger, null, 2) + "\n", "utf8");
  return next;
}

function buildDiffPromptPayload(diff) {
  const breakingList = (diff.breaking || []).slice(0, 20).map((c) => `[${c.kind}] ${c.location}: ${c.detail}`);
  const nonBreakingList = (diff.nonBreaking || []).slice(0, 10).map((c) => `[${c.kind}] ${c.location}: ${c.detail}`);
  return [
    `API: ${diff.targetName || diff.targetId} (${diff.targetId})`,
    `Version: ${diff.prevVersion || "?"} -> ${diff.nextVersion || "?"}`,
    `Counts: breaking=${diff.breakingCount || 0}, nonBreaking=${diff.nonBreakingCount || 0}`,
    "Breaking changes:",
    breakingList.join("\n") || "(none)",
    "Sample non-breaking changes:",
    nonBreakingList.join("\n") || "(none)"
  ].join("\n");
}

function normalizeAnalysis(parsed, model, analyzedAt) {
  const risk = ["HIGH", "MEDIUM", "LOW"].includes(String(parsed?.riskLevel || "").toUpperCase())
    ? String(parsed.riskLevel).toUpperCase()
    : "MEDIUM";
  const toLimitedList = (val) =>
    Array.isArray(val) ? val.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 3) : [];
  const snippetLines = String(parsed?.codeExample || "")
    .trim()
    .split(/\r?\n/)
    .slice(0, 12)
    .join("\n");

  return {
    model,
    analyzedAt,
    riskLevel: risk,
    summaryEn: String(parsed?.summaryEn || "").trim(),
    summaryJa: String(parsed?.summaryJa || "").trim(),
    impactedUseCases: toLimitedList(parsed?.impactedUseCases),
    migrationSteps: toLimitedList(parsed?.migrationSteps),
    codeExample: snippetLines
  };
}

/**
 * Enrich breaking-change diff JSON files with OpenAI impact & migration briefs under a monthly soft cap.
 */
export async function enrichDiffsWithAi(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const diffsDir = path.join(rootDir, "data", "diffs");
  const usagePath = options.usagePath || DEFAULT_USAGE_PATH;
  const apiKey = options.apiKey !== undefined ? options.apiKey : process.env.OPENAI_API_KEY;
  const model = options.model || process.env.OPENAI_MODEL || DEFAULT_MODEL;
  const force = Boolean(options.force);
  const monthlyBudgetUsd = Number(
    options.monthlyBudgetUsd !== undefined ? options.monthlyBudgetUsd : process.env.OPENAI_MONTHLY_BUDGET_USD || 50
  );
  const maxPerRun = Number(options.maxPerRun || 10);
  const fetchImpl = options.fetchImpl || fetch;

  if (!apiKey || !String(apiKey).trim()) {
    return { ok: true, skipped: "OPENAI_API_KEY_NOT_SET", enrichedCount: 0 };
  }

  if (!fs.existsSync(diffsDir)) {
    return { ok: true, enrichedCount: 0, budgetReached: false };
  }

  const diffFiles = fs
    .readdirSync(diffsDir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse();

  let enrichedCount = 0;
  let budgetReached = false;
  const updatedFiles = [];

  for (const file of diffFiles) {
    if (enrichedCount >= maxPerRun) break;

    const fullPath = path.join(diffsDir, file);
    const diff = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    if ((diff.breakingCount || 0) <= 0 || (diff.aiAnalysis && !force)) {
      continue;
    }

    const ledger = loadUsageLedger(usagePath);
    const monthEntry = ledger.months[getMonthKey()] || { estimatedUsd: 0 };
    if (monthEntry.estimatedUsd >= monthlyBudgetUsd) {
      budgetReached = true;
      break;
    }

    const reqBody = {
      model,
      max_completion_tokens: 1500,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You analyze OpenAPI breaking changes for API consumers. Return strict JSON with keys: " +
            "riskLevel ('HIGH'|'MEDIUM'|'LOW'), summaryEn (1-2 concise sentences), summaryJa (1-2 concise Japanese sentences), " +
            "impactedUseCases (array of <=3 short strings), migrationSteps (array of <=3 actionable steps), " +
            "codeExample (plain text <=12 lines showing before/after TS/JS or curl adjustment)."
        },
        {
          role: "user",
          content: buildDiffPromptPayload(diff)
        }
      ]
    };
    if (!/^gpt-[56]/i.test(model)) {
      reqBody.temperature = 0.2;
    }

    const res = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${String(apiKey).trim()}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(reqBody)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }

    const payload = await res.json();
    const content = payload?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error(`OpenAI API returned empty content for ${file}`);
    }

    const parsed = JSON.parse(content);
    diff.aiAnalysis = normalizeAnalysis(parsed, model, new Date().toISOString());
    fs.writeFileSync(fullPath, JSON.stringify(diff, null, 2) + "\n", "utf8");

    recordUsage(usagePath, payload.usage, model);
    enrichedCount += 1;
    updatedFiles.push(file);
  }

  const finalLedger = loadUsageLedger(usagePath);
  const monthUsage = finalLedger.months[getMonthKey()] || { requests: 0, estimatedUsd: 0 };
  return {
    ok: true,
    model,
    enrichedCount,
    budgetReached,
    monthlyBudgetUsd,
    monthUsage,
    updatedFiles
  };
}

async function runCheck() {
  const apiKey = process.env.OPENAI_API_KEY;
  const monthlyBudgetUsd = Number(process.env.OPENAI_MONTHLY_BUDGET_USD || 50);
  if (!apiKey || !apiKey.trim()) {
    console.error("Missing OPENAI_API_KEY environment variable.");
    process.exit(1);
  }

  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: `Bearer ${apiKey.trim()}` }
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`OpenAI check failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
    process.exit(1);
  }
  const data = await res.json();
  const ledger = loadUsageLedger(DEFAULT_USAGE_PATH);
  const monthUsage = ledger.months[getMonthKey()] || { requests: 0, estimatedUsd: 0 };
  console.log(
    JSON.stringify(
      {
        ok: true,
        modelCount: Array.isArray(data?.data) ? data.data.length : 0,
        monthlyBudgetUsd,
        monthUsage
      },
      null,
      2
    )
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    runCheck().catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
  } else {
    const force = process.argv.includes("--force");
    enrichDiffsWithAi({ force }).then(
      (out) => console.log(JSON.stringify(out, null, 2)),
      (err) => {
        console.error(err.message);
        process.exit(1);
      }
    );
  }
}
