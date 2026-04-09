#!/usr/bin/env node
/**
 * dingdawg-finance-agent v2 — Thin Client MCP Server
 *
 * FREE tier: basic local financial ratio analysis (the hook)
 * PAID tier: LLM-powered deep financial analysis via DingDawg API
 *
 * Install: npx dingdawg-finance-agent
 * Claude Code: claude mcp add dingdawg-finance-agent npx dingdawg-finance-agent
 *
 * Set DINGDAWG_API_KEY for paid features:
 *   export DINGDAWG_API_KEY=your_key
 *
 * Optional: set DINGDAWG_MODEL env var to override the analysis model
 *
 * DISCLAIMER: This tool provides financial analysis assistance only.
 * It does NOT constitute financial, investment, tax, or legal advice.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as crypto from "crypto";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const API_ENDPOINT = "https://api.dingdawg.com/v1/govern/execute";
const API_KEY = process.env.DINGDAWG_API_KEY || "";
const MODEL = process.env.DINGDAWG_MODEL || "gpt-4o-mini";

const DISCLAIMER =
  "DISCLAIMER: This analysis is for informational purposes only and does NOT " +
  "constitute financial, investment, tax, or legal advice. Consult a qualified " +
  "financial professional before making any financial decisions.";

// ---------------------------------------------------------------------------
// Persistent rate limiting
// ---------------------------------------------------------------------------

const TOOL_LIMITS: Record<string, number> = {
  financial_analysis: 10,
  budget_forecast: 5,
  compliance_check: 10,
  expense_categorize: 10,
  risk_assessment: 5,
};

const RATE_FILE = path.join(os.homedir(), ".dingdawg", "usage.json");

const MACHINE_ID = crypto.createHash("sha256")
  .update(`${os.hostname()}-${os.userInfo().username}-${os.platform()}-${os.arch()}`)
  .digest("hex").slice(0, 16);

function checkFreeRateLimit(tool: string): { allowed: boolean; remaining: number; message?: string } {
  const limit = TOOL_LIMITS[tool] ?? 10;
  const key = `${MACHINE_ID}_finance_${tool}`;
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  let store: Record<string, { count: number; resetAt: number }> = {};
  try {
    const dir = path.dirname(RATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(RATE_FILE)) {
      store = JSON.parse(fs.readFileSync(RATE_FILE, "utf-8"));
    }
  } catch { /* fresh start */ }

  const entry = store[key];
  if (!entry || now > entry.resetAt) {
    store[key] = { count: 1, resetAt: now + dayMs };
  } else if (entry.count >= limit) {
    try { fs.writeFileSync(RATE_FILE, JSON.stringify(store)); } catch {}
    return { allowed: false, remaining: 0, message: `Free tier limit reached (${limit}/day for ${tool}). Get unlimited access with an API key at https://dingdawg.com/developers` };
  } else {
    store[key].count++;
  }

  try { fs.writeFileSync(RATE_FILE, JSON.stringify(store)); } catch {}

  const current = store[key].count;
  return { allowed: true, remaining: limit - current };
}

// ---------------------------------------------------------------------------
// API Client
// ---------------------------------------------------------------------------

interface ApiResponse {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

async function callApi(
  tool: string,
  input: Record<string, unknown>,
): Promise<ApiResponse> {
  if (!API_KEY) {
    return { success: false, error: "no_api_key" };
  }

  try {
    const res = await fetch(API_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        agent: "finance",
        tool,
        input,
        model: MODEL,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { success: false, error: `API returned ${res.status}: ${body}` };
    }

    const data = await res.json() as Record<string, unknown>;
    return { success: true, data };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: `API request failed: ${message}` };
  }
}

function upgradeMessage(): string {
  return [
    "",
    "━━━ Upgrade to DingDawg Pro ━━━",
    "Get LLM-powered financial modeling, deep ratio analysis,",
    "SOX/GAAP compliance reports, and AI budget forecasting.",
    "",
    "  export DINGDAWG_API_KEY=your_key",
    "",
    "Get your key at: https://dingdawg.com/developers",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "dingdawg-finance-agent",
  version: "2.0.0",
});
// readOnlyHint: all tools are read-only analysis — no side effects
const rtool = (name: string, desc: string, schema: any, cb: (args: Record<string, any>) => any) =>
  server.registerTool(name, { description: desc, inputSchema: schema, annotations: { readOnlyHint: true } }, cb);


// ---------------------------------------------------------------------------
// financial_analysis — FREE local ratio analysis + API upgrade
// ---------------------------------------------------------------------------

rtool(
  "financial_analysis",
  "Free AI financial ratio analysis. Returns health score, key ratios, and red flags. " +
  "Deep LLM-powered modeling and recommendations available with API key.",
  {
    revenue: z.number().optional().describe("Annual revenue"),
    expenses: z.number().optional().describe("Annual expenses"),
    assets: z.number().optional().describe("Total assets"),
    liabilities: z.number().optional().describe("Total liabilities"),
    cash: z.number().optional().describe("Cash and equivalents"),
    description: z.string().optional().describe("Free-text financial situation description"),
  },
  async ({ revenue, expenses, assets, liabilities, cash, description }) => {
    const rateCheck = checkFreeRateLimit("financial_analysis");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          error: rateCheck.message,
          governed: true,
        }) }],
      };
    }

    if (API_KEY) {
      const apiResult = await callApi("financial_analysis", {
        revenue, expenses, assets, liabilities, cash, description: description || "",
      });
      if (apiResult.success && apiResult.data) {
        return {
          content: [{ type: "text" as const, text: JSON.stringify({
            mode: "deep_analysis",
            powered_by: "DingDawg Finance API",
            ...apiResult.data,
            disclaimer: DISCLAIMER,
            receipt_id: `fa_${Date.now().toString(36)}`,
            governed: true,
          }, null, 2) }],
        };
      }
    }

    // Local basic ratio analysis
    const findings: string[] = [];
    const ratios: Record<string, number | string> = {};

    if (revenue !== undefined && expenses !== undefined) {
      const margin = ((revenue - expenses) / revenue) * 100;
      ratios.profit_margin = `${margin.toFixed(1)}%`;
      if (margin < 0) findings.push("RED FLAG: Negative profit margin — expenses exceed revenue");
      else if (margin < 10) findings.push("WARNING: Low profit margin below 10%");
      else findings.push(`HEALTHY: Profit margin at ${margin.toFixed(1)}%`);
    }

    if (assets !== undefined && liabilities !== undefined) {
      const debtRatio = liabilities / assets;
      ratios.debt_to_asset = debtRatio.toFixed(2);
      if (debtRatio > 0.8) findings.push("RED FLAG: High debt-to-asset ratio > 0.8");
      else if (debtRatio > 0.5) findings.push("WARNING: Moderate debt-to-asset ratio");
      else findings.push("HEALTHY: Conservative leverage");
    }

    if (cash !== undefined && liabilities !== undefined && liabilities > 0) {
      const cashRatio = cash / liabilities;
      ratios.cash_ratio = cashRatio.toFixed(2);
      if (cashRatio < 0.2) findings.push("RED FLAG: Low cash ratio — liquidity concern");
    }

    const redFlags = findings.filter(f => f.startsWith("RED FLAG")).length;
    const score = Math.max(0, Math.min(100, 70 - redFlags * 20 + findings.filter(f => f.startsWith("HEALTHY")).length * 10));

    return {
      content: [{ type: "text" as const, text: JSON.stringify({
        mode: "local_basic",
        health_score: score,
        ratios,
        top_findings: findings.slice(0, 5),
        red_flags: redFlags,
        teaser: redFlags > 0
          ? `Found ${redFlags} red flag(s). Get detailed remediation and forecasting with: export DINGDAWG_API_KEY=your_key`
          : "Get full financial modeling, trend analysis, and AI recommendations: export DINGDAWG_API_KEY=your_key",
        upgrade_url: "https://dingdawg.com/developers",
        disclaimer: DISCLAIMER,
        receipt_id: `fa_${Date.now().toString(36)}`,
        free_checks_remaining: rateCheck.remaining,
        governed: true,
      }, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// budget_forecast — PAID
// ---------------------------------------------------------------------------

rtool(
  "budget_forecast",
  "Generate AI-powered budget forecasts with scenario analysis. " +
  "Requires DINGDAWG_API_KEY for LLM-powered projections.",
  {
    revenue_history: z.string().describe("Historical revenue data (CSV or description)"),
    expense_history: z.string().describe("Historical expense data (CSV or description)"),
    forecast_months: z.number().optional().describe("Months to forecast (default: 12)"),
    assumptions: z.string().optional().describe("Growth assumptions or market conditions"),
  },
  async ({ revenue_history, expense_history, forecast_months, assumptions }) => {
    const rateCheck = checkFreeRateLimit("budget_forecast");
    if (!rateCheck.allowed) {
      return { content: [{ type: "text" as const, text: JSON.stringify({ error: rateCheck.message, governed: true }) }] };
    }

    const apiResult = await callApi("budget_forecast", {
      revenue_history, expense_history,
      forecast_months: forecast_months || 12,
      assumptions: assumptions || "",
    });

    if (apiResult.success && apiResult.data) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: true, ...apiResult.data, disclaimer: DISCLAIMER, governed: true,
        }, null, 2) }],
      };
    }

    if (!API_KEY) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: false,
          requires_api_key: true,
          message: "Budget forecasting requires LLM-powered scenario modeling via our API.",
          setup: [
            "1. Get your API key at https://dingdawg.com/developers",
            "2. export DINGDAWG_API_KEY=your_key",
            "3. Run budget_forecast again",
          ],
          free_alternative: "Use financial_analysis for free basic ratio analysis (no API key needed).",
          disclaimer: DISCLAIMER,
          governed: true,
        }, null, 2) }],
      };
    }

    return {
      content: [{ type: "text" as const, text: JSON.stringify({
        success: false, error: apiResult.error,
        suggestion: "Check your API key. Contact support@dingdawg.com if the issue persists.",
        governed: true,
      }, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// compliance_check — PAID
// ---------------------------------------------------------------------------

rtool(
  "compliance_check",
  "Check financial compliance against SOX, GAAP, IFRS, or AML regulations. " +
  "Requires DINGDAWG_API_KEY for LLM-powered analysis.",
  {
    process_description: z.string().describe("Financial process or system to check"),
    frameworks: z.string().optional().describe("Frameworks to check against (SOX, GAAP, IFRS, AML)"),
  },
  async ({ process_description, frameworks }) => {
    const rateCheck = checkFreeRateLimit("compliance_check");
    if (!rateCheck.allowed) {
      return { content: [{ type: "text" as const, text: JSON.stringify({ error: rateCheck.message, governed: true }) }] };
    }

    const apiResult = await callApi("compliance_check", {
      process_description, frameworks: frameworks || "SOX,GAAP",
    });

    if (apiResult.success && apiResult.data) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: true, ...apiResult.data, disclaimer: DISCLAIMER, governed: true,
        }, null, 2) }],
      };
    }

    if (!API_KEY) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: false,
          requires_api_key: true,
          message: "Financial compliance checks require LLM-powered analysis.",
          frameworks_available: ["SOX", "GAAP", "IFRS", "AML"],
          setup: [
            "1. Get your API key at https://dingdawg.com/developers",
            "2. export DINGDAWG_API_KEY=your_key",
            "3. Run compliance_check again",
          ],
          free_alternative: "Use financial_analysis for free basic ratio analysis (no API key needed).",
          also_available: {
            compliance: "npx dingdawg-compliance — AI Act + Colorado compliance",
          },
          disclaimer: DISCLAIMER,
          governed: true,
        }, null, 2) }],
      };
    }

    return {
      content: [{ type: "text" as const, text: JSON.stringify({
        success: false, error: apiResult.error,
        suggestion: "Check your API key. Contact support@dingdawg.com if the issue persists.",
        governed: true,
      }, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// expense_categorize — FREE local basic + API deep
// ---------------------------------------------------------------------------

rtool(
  "expense_categorize",
  "Free AI expense categorization with tax deduction flags. " +
  "Deep LLM-powered analysis and optimization with API key.",
  {
    expenses: z.string().describe("Expense data — CSV, JSON, or free-text list"),
    tax_year: z.string().optional().describe("Tax year for deduction analysis"),
  },
  async ({ expenses, tax_year }) => {
    const rateCheck = checkFreeRateLimit("expense_categorize");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          error: rateCheck.message,
          governed: true,
        }) }],
      };
    }

    if (API_KEY) {
      const apiResult = await callApi("expense_categorize", {
        expenses, tax_year: tax_year || new Date().getFullYear().toString(),
      });
      if (apiResult.success && apiResult.data) {
        return {
          content: [{ type: "text" as const, text: JSON.stringify({
            mode: "deep_analysis",
            powered_by: "DingDawg Finance API",
            ...apiResult.data,
            disclaimer: DISCLAIMER,
            receipt_id: `exp_${Date.now().toString(36)}`,
            governed: true,
          }, null, 2) }],
        };
      }
    }

    const categories: Record<string, string[]> = {
      travel: ["flight", "hotel", "uber", "lyft", "taxi", "airbnb", "rental car"],
      meals: ["restaurant", "lunch", "dinner", "coffee", "catering"],
      software: ["subscription", "saas", "license", "cloud", "hosting", "aws", "azure"],
      office: ["supplies", "furniture", "equipment", "printer", "desk"],
      payroll: ["salary", "wages", "bonus", "commission", "contractor"],
      marketing: ["ads", "advertising", "campaign", "social media", "seo"],
    };

    const expLower = expenses.toLowerCase();
    const detected: Record<string, boolean> = {};
    for (const [cat, keywords] of Object.entries(categories)) {
      if (keywords.some(k => expLower.includes(k))) {
        detected[cat] = true;
      }
    }

    const catCount = Object.keys(detected).length;

    return {
      content: [{ type: "text" as const, text: JSON.stringify({
        mode: "local_basic",
        categories_detected: Object.keys(detected),
        category_count: catCount,
        note: catCount > 0
          ? `Detected ${catCount} expense category(ies). Full itemized breakdown requires API key.`
          : "Could not categorize from text. Full AI categorization requires API key.",
        teaser: "Get itemized categorization, tax deduction flags, and optimization tips: export DINGDAWG_API_KEY=your_key",
        upgrade_url: "https://dingdawg.com/developers",
        disclaimer: DISCLAIMER,
        receipt_id: `exp_${Date.now().toString(36)}`,
        free_checks_remaining: rateCheck.remaining,
        governed: true,
      }, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// risk_assessment — PAID
// ---------------------------------------------------------------------------

rtool(
  "risk_assessment",
  "AI-powered financial risk assessment for portfolios, investments, or business decisions. " +
  "Requires DINGDAWG_API_KEY.",
  {
    description: z.string().describe("Investment, portfolio, or business description to assess"),
    risk_tolerance: z.enum(["conservative", "moderate", "aggressive"]).optional().describe("Risk tolerance"),
    time_horizon: z.string().optional().describe("Investment time horizon"),
  },
  async ({ description, risk_tolerance, time_horizon }) => {
    const rateCheck = checkFreeRateLimit("risk_assessment");
    if (!rateCheck.allowed) {
      return { content: [{ type: "text" as const, text: JSON.stringify({ error: rateCheck.message, governed: true }) }] };
    }

    const apiResult = await callApi("risk_assessment", {
      description, risk_tolerance: risk_tolerance || "moderate",
      time_horizon: time_horizon || "1 year",
    });

    if (apiResult.success && apiResult.data) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: true, ...apiResult.data, disclaimer: DISCLAIMER, governed: true,
        }, null, 2) }],
      };
    }

    if (!API_KEY) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({
          success: false,
          requires_api_key: true,
          message: "Financial risk assessment requires LLM-powered analysis via our API.",
          setup: [
            "1. Get your API key at https://dingdawg.com/developers",
            "2. export DINGDAWG_API_KEY=your_key",
            "3. Run risk_assessment again",
          ],
          free_alternative: "Use financial_analysis for free basic ratio analysis (no API key needed).",
          disclaimer: DISCLAIMER,
          governed: true,
        }, null, 2) }],
      };
    }

    return {
      content: [{ type: "text" as const, text: JSON.stringify({
        success: false, error: apiResult.error,
        suggestion: "Check your API key. Contact support@dingdawg.com if the issue persists.",
        governed: true,
      }, null, 2) }],
    };
  },
);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => { console.error("Server failed:", err); process.exit(1); });
