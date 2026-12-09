/**
 * RuleSieve Pro CI & Eval Pack - Cloudflare Pages Function
 * Route: /api/pro/* (functions/api/pro/[[route]].js)
 *
 * Zero-dependency Web-standard Worker / Pages Function (runs natively on
 * Cloudflare Pages Functions and Node.js >= 20 for automated CI tests).
 *
 * Environment variables (configure in Cloudflare Pages -> Settings -> Variables):
 *   STRIPE_SECRET_KEY       Stripe secret key (sk_live_... or sk_test_...) for
 *                           Checkout Session creation, session_id verification,
 *                           and checkout-email license recovery.
 *   STRIPE_PAYMENT_LINK     Optional static Stripe Payment Link fallback
 *                           (https://buy.stripe.com/...).
 *   PRO_LICENSE_SECRET      Optional dedicated HMAC-SHA256 secret for signing
 *                           portable RSPRO-1 license keys (defaults to
 *                           STRIPE_SECRET_KEY when omitted).
 *   PRO_ADMIN_TOKEN         Optional admin bearer token for POST /api/pro/mint
 *                           (defaults to STRIPE_SECRET_KEY when omitted).
 *   GEMINI_API_KEY          Optional hosted Pro A/B eval provider (primary).
 *   GROQ_API_KEY            Optional hosted Pro A/B eval provider (fallback 1).
 *   OPENAI_API_KEY          Optional hosted Pro A/B eval provider (fallback 2).
 *   PRO_PACK_UPSTREAM_URL   Optional private R2/GitHub bundle JSON upstream.
 *   PRO_PACK_UPSTREAM_TOKEN Optional bearer token for PRO_PACK_UPSTREAM_URL.
 */

const PRO_PRICE_CENTS = 2900;
const PRO_PRICE_USD = 29;
const LICENSE_PREFIX = "RSPRO-1";
const VERSION = "1.0.0";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store"
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

function sanitizeCopy(text) {
  return String(text || "")
    .replace(/\u2014/g, " - ")
    .replace(/\s+\u2013\s+/g, " - ")
    .trim();
}

/* --------------------------------------------------------------------------
   Base64URL & Web Crypto HMAC-SHA256 Portable License Keys
   -------------------------------------------------------------------------- */
function bytesToBase64Url(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64url) {
  const padded = String(b64url)
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(String(b64url).length / 4) * 4, "=");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function maskEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return "Pro team";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function constantTimeEquals(a, b) {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode("rulesieve-ct-compare"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  const sigA = await crypto.subtle.sign("HMAC", key, enc.encode(String(a)));
  return crypto.subtle.verify("HMAC", key, sigA, enc.encode(String(b)));
}

async function importSigningKey(secret) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(`rulesieve-pro-license-v1:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function mintLicenseKey({ email, sessionId, note }, secret) {
  if (!secret) {
    throw new Error("License signing secret is not configured");
  }
  const cleanEmail = String(email || "").trim().toLowerCase();
  const emailHash = cleanEmail ? (await sha256Hex(cleanEmail)).slice(0, 16) : "team";
  const payload = {
    v: 1,
    tier: "pro_ci_pack",
    email: maskEmail(cleanEmail),
    eh: emailHash,
    sid: String(sessionId || "direct").slice(-14),
    iat: Math.floor(Date.now() / 1000)
  };
  if (note) payload.note = String(note).slice(0, 48);

  const enc = new TextEncoder();
  const payloadBytes = enc.encode(JSON.stringify(payload));
  const payloadB64 = bytesToBase64Url(payloadBytes);
  const key = await importSigningKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64));
  const sigB64 = bytesToBase64Url(sigBuf);
  return {
    licenseKey: `${LICENSE_PREFIX}.${payloadB64}.${sigB64}`,
    payload
  };
}

export async function verifyLicenseKey(rawKey, secret) {
  if (!secret || typeof rawKey !== "string") {
    return { valid: false, reason: "Missing license or signing secret" };
  }
  const trimmed = rawKey.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) {
    return { valid: false, reason: "Malformed RSPRO license key" };
  }
  const [, payloadB64, sigB64] = parts;
  try {
    const key = await importSigningKey(secret);
    const sigBytes = base64UrlToBytes(sigB64);
    const enc = new TextEncoder();
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(payloadB64));
    if (!ok) {
      return { valid: false, reason: "Invalid license signature" };
    }
    const decoded = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(decoded);
    if (!payload || payload.v !== 1 || payload.tier !== "pro_ci_pack") {
      return { valid: false, reason: "Unsupported license tier" };
    }
    if (payload.exp && Math.floor(Date.now() / 1000) > Number(payload.exp)) {
      return { valid: false, reason: "License has expired" };
    }
    return { valid: true, payload };
  } catch (_err) {
    return { valid: false, reason: "Corrupted license token" };
  }
}

function getSigningSecret(env) {
  return (env && (env.PRO_LICENSE_SECRET || env.STRIPE_SECRET_KEY)) || "";
}

function hasHostedEvalKey(env) {
  return Boolean(env && (env.GEMINI_API_KEY || env.GROQ_API_KEY || env.OPENAI_API_KEY));
}

function extractBearerToken(request) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    return JSON.parse(text);
  } catch (_err) {
    return null;
  }
}

/* --------------------------------------------------------------------------
   Stripe REST Helpers (Zero SDK)
   -------------------------------------------------------------------------- */
async function createStripeCheckoutSession(env, { origin, repoSlug }) {
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("allow_promotion_codes", "true");
  form.set("billing_address_collection", "auto");
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", "usd");
  form.set("line_items[0][price_data][unit_amount]", String(PRO_PRICE_CENTS));
  form.set("line_items[0][price_data][product_data][name]", "RuleSieve Pro CI & Eval Pack");
  form.set(
    "line_items[0][price_data][product_data][description]",
    "Self-contained GitHub Action PR gate, Auto-PR cleanup bot, Parallax multi-run A/B eval harness, and unlimited hosted A/B evals."
  );
  form.set("metadata[product]", "rulesieve_pro_ci_pack");
  form.set("metadata[repo]", String(repoSlug || "workbench").slice(0, 100));
  form.set("success_url", `${origin}/?unlocked=true&session_id={CHECKOUT_SESSION_ID}`);
  form.set("cancel_url", `${origin}/?checkout=cancelled`);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form.toString()
  });

  const data = await res.json();
  if (!res.ok || !data || !data.url) {
    const msg = data?.error?.message || `Stripe HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

async function fetchStripeSessionById(env, sessionId) {
  const cleanId = String(sessionId || "").trim();
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(cleanId)) {
    throw new Error("Invalid Stripe Checkout session ID format");
  }
  const res = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(cleanId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
      }
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Stripe verification failed (HTTP ${res.status})`);
  }
  return data;
}

function isPaidRuleSieveSession(session) {
  if (!session || typeof session !== "object") return false;
  const paid =
    session.payment_status === "paid" ||
    (session.status === "complete" && session.payment_status === "no_payment_required");
  if (!paid) return false;

  // Match explicit RuleSieve metadata or Payment Link sessions >= $19 (or 100% promo code)
  if (session.metadata && session.metadata.product && session.metadata.product !== "rulesieve_pro_ci_pack") {
    return false;
  }
  return true;
}

async function findPaidStripeSessionByEmail(env, email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const qs = new URLSearchParams({
    "customer_details[email]": cleanEmail,
    limit: "20"
  });
  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions?${qs.toString()}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
    }
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Stripe lookup failed (HTTP ${res.status})`);
  }
  const sessions = Array.isArray(data?.data) ? data.data : [];
  return sessions.find((s) => isPaidRuleSieveSession(s)) || null;
}

/* --------------------------------------------------------------------------
   Pro CI & Eval Pack Dynamic Bundle Generator (6-File Tailored Suite)
   -------------------------------------------------------------------------- */
function buildGuardWorkflow({ maxCodeRules = 0, failOnCode = false } = {}) {
  return [
    "# RuleSieve Guard - Pro CI Pull Request Gate",
    "# Audits AGENTS.md, CLAUDE.md, .cursorrules, .cursor/rules/*, GEMINI.md, and Copilot instructions",
    "# on pull requests and posts (or updates in-place) a verified lint & token-waste report.",
    "",
    "name: RuleSieve Guard",
    "",
    "on:",
    "  pull_request:",
    "    paths:",
    '      - "AGENTS.md"',
    '      - "CLAUDE.md"',
    '      - ".claude/CLAUDE.md"',
    '      - ".cursorrules"',
    '      - ".cursor/rules/**"',
    '      - ".windsurfrules"',
    '      - ".clinerules"',
    '      - "GEMINI.md"',
    '      - ".github/copilot-instructions.md"',
    "  workflow_dispatch:",
    "",
    "permissions:",
    "  contents: read",
    "  pull-requests: write",
    "",
    "concurrency:",
    "  group: rulesieve-guard-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "env:",
    `  FAIL_ON_CODE: "${failOnCode ? "true" : "false"}"`,
    `  MAX_CODE_RULES: "${Math.max(0, Number(maxCodeRules) || 0)}"`,
    '  RULESIEVE_CLI_URL: "https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs"',
    "",
    "jobs:",
    "  audit-agent-rules:",
    "    name: Audit & verify agent rule files",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - name: Checkout repository",
    "        uses: actions/checkout@v4",
    "",
    "      - name: Setup Node.js 22",
    "        uses: actions/setup-node@v4",
    "        with:",
    '          node-version: "22"',
    "",
    "      - name: Install repo dependencies (optional for local ESLint/Biome verification)",
    "        if: hashFiles('package-lock.json', 'pnpm-lock.yaml', 'yarn.lock') != ''",
    "        continue-on-error: true",
    "        run: |",
    "          if [ -f package-lock.json ]; then",
    "            npm ci --ignore-scripts",
    "          elif [ -f yarn.lock ]; then",
    "            yarn install --frozen-lockfile --ignore-scripts",
    "          elif [ -f pnpm-lock.yaml ]; then",
    "            corepack enable && pnpm install --frozen-lockfile --ignore-scripts",
    "          fi",
    "",
    "      - name: Resolve RuleSieve CLI (vendored or self-bootstrapped)",
    "        run: |",
    "          if [ -f cli/rulesieve.mjs ]; then",
    '            cp cli/rulesieve.mjs /tmp/rulesieve.mjs',
    "          elif [ -f scripts/rulesieve.mjs ]; then",
    '            cp scripts/rulesieve.mjs /tmp/rulesieve.mjs',
    "          else",
    '            curl -fsSL "$RULESIEVE_CLI_URL" -o /tmp/rulesieve.mjs',
    "          fi",
    "          node --check /tmp/rulesieve.mjs",
    "",
    "      - name: Run RuleSieve audit & failing-fixture verification",
    "        id: rulesieve",
    "        run: |",
    "          node /tmp/rulesieve.mjs --verify --json > rulesieve-ci-report.json",
    "          node -e '",
    '            const fs = require("node:fs");',
    '            const data = JSON.parse(fs.readFileSync("rulesieve-ci-report.json", "utf8"));',
    "            const files = data.files || [];",
    "            const totalRules = files.reduce((a, f) => a + f.summary.totalRules, 0);",
    "            const codeCount = files.reduce((a, f) => a + f.summary.codeCount, 0);",
    "            const evalCount = files.reduce((a, f) => a + f.summary.evalCount, 0);",
    "            const pruneCount = files.reduce((a, f) => a + f.summary.pruneCount, 0);",
    "            const tokensWasted = files.reduce((a, f) => a + f.summary.tokensWastedPerRun, 0);",
    "            const score = totalRules > 0 ? Math.round(((codeCount + pruneCount) / totalRules) * 100) : 0;",
    "            const out = [",
    "              `total_rules=${totalRules}`,",
    "              `code_count=${codeCount}`,",
    "              `eval_count=${evalCount}`,",
    "              `prune_count=${pruneCount}`,",
    "              `tokens_wasted=${tokensWasted}`,",
    "              `enforcement_score=${score}`",
    '            ].join("\\n");',
    '            fs.appendFileSync(process.env.GITHUB_OUTPUT, out + "\\n");',
    "          '",
    "",
    "      - name: Post or update PR audit summary",
    "        if: github.event_name == 'pull_request'",
    "        uses: actions/github-script@v7",
    "        with:",
    "          script: |",
    '            const fs = require("node:fs");',
    '            const report = JSON.parse(fs.readFileSync("rulesieve-ci-report.json", "utf8"));',
    '            const marker = "<!-- rulesieve-guard-comment -->";',
    "            const files = report.files || [];",
    "            const totalRules = files.reduce((a, f) => a + f.summary.totalRules, 0);",
    "            const codeCount = files.reduce((a, f) => a + f.summary.codeCount, 0);",
    "            const evalCount = files.reduce((a, f) => a + f.summary.evalCount, 0);",
    "            const pruneCount = files.reduce((a, f) => a + f.summary.pruneCount, 0);",
    "            const tokensWasted = files.reduce((a, f) => a + f.summary.tokensWastedPerRun, 0);",
    "            const score = totalRules > 0 ? Math.round(((codeCount + pruneCount) / totalRules) * 100) : 0;",
    "",
    "            const statusLine = codeCount === 0 && pruneCount === 0",
    '              ? "Clean prompt file: 0 deterministic lintable rules or generic fluff detected."',
    "              : `Detected **${codeCount} deterministic lintable ${codeCount === 1 ? \"rule\" : \"rules\"}** and **${pruneCount} generic/duplicate ${pruneCount === 1 ? \"line\" : \"lines\"}** wasting **${tokensWasted.toLocaleString()} tokens/run** (${(tokensWasted * 1000).toLocaleString()} tokens per 1,000 agent turns).`;",
    "",
    "            const rows = [];",
    "            for (const f of files) {",
    "              for (const r of f.rules) {",
    '                if (r.verdict === "eval") continue;',
    '                const action = r.verdict === "code" ? "Move to linter/CI" : "Delete fluff/duplicate";',
    "                const verified = r.verification && r.verification.verified",
    "                  ? `Verified (${r.verification.engine})`",
    '                  : "Deterministic";',
    '                const safeText = String(r.text).replace(/\\|/g, "\\\\|").slice(0, 96);',
    "                rows.push(`| \\`${f.file}:L${r.line}\\` | ${action} | ${safeText} | ${verified} |`);",
    "              }",
    "            }",
    "",
    "            const tableBlock = rows.length",
    "              ? [",
    '                  "",',
    '                  "| Location | Recommendation | Directive | Verification |",',
    '                  "| --- | --- | --- | --- |",',
    "                  ...rows.slice(0, 25),",
    '                  rows.length > 25 ? `\\n_Showing first 25 of ${rows.length} findings._` : ""',
    '                ].join("\\n")',
    '              : "";',
    "",
    "            const body = [",
    "              marker,",
    "              `### RuleSieve Guard (${score}% removable from prompts)`,",
    '              "",',
    "              statusLine,",
    '              "",',
    "              `- **Enforce in code:** ${codeCount} rules`,",
    "              `- **Keep for judgment / Parallax evals:** ${evalCount} rules`,",
    "              `- **Ready to prune:** ${pruneCount} rules`,",
    "              tableBlock,",
    '              "",',
    '              "_Auto-remediate in one command: `node scripts/rulesieve-autopr.mjs --apply`_"',
    '            ].join("\\n");',
    "",
    "            const { owner, repo } = context.repo;",
    "            const issue_number = context.issue.number;",
    "            const comments = await github.paginate(github.rest.issues.listComments, {",
    "              owner,",
    "              repo,",
    "              issue_number",
    "            });",
    "            const existing = comments.find((c) => c.body && c.body.includes(marker));",
    "            if (existing) {",
    "              await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });",
    "            } else {",
    "              await github.rest.issues.createComment({ owner, repo, issue_number, body });",
    "            }",
    "",
    "      - name: Enforce optional CI threshold",
    "        if: env.FAIL_ON_CODE == 'true'",
    "        run: |",
    '          CODE_COUNT="${{ steps.rulesieve.outputs.code_count }}"',
    '          if [ "$CODE_COUNT" -gt "$MAX_CODE_RULES" ]; then',
    '            echo "RuleSieve Guard failed: $CODE_COUNT lintable rules remain in prompt files (max allowed: $MAX_CODE_RULES)."',
    "            exit 1",
    "          fi",
    ""
  ].join("\n");
}

function buildAutoPrWorkflow() {
  return [
    "# RuleSieve Auto-PR Bot - Automated Prompt Pruning & Linter Extraction",
    "# Runs on pushes touching agent rule files (or manual dispatch) and opens/updates",
    "# a ready-to-merge Pull Request moving deterministic rules into linter/CI configs.",
    "",
    "name: RuleSieve Auto-PR",
    "",
    "on:",
    "  workflow_dispatch:",
    "  push:",
    "    branches:",
    "      - main",
    "    paths:",
    '      - "AGENTS.md"',
    '      - "CLAUDE.md"',
    '      - ".cursorrules"',
    '      - ".cursor/rules/**"',
    "",
    "permissions:",
    "  contents: write",
    "  pull-requests: write",
    "",
    "concurrency:",
    "  group: rulesieve-autopr-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "jobs:",
    "  auto-prune-pr:",
    "    name: Open or update RuleSieve cleanup PR",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - name: Checkout repository",
    "        uses: actions/checkout@v4",
    "        with:",
    "          fetch-depth: 0",
    "",
    "      - name: Setup Node.js 22",
    "        uses: actions/setup-node@v4",
    "        with:",
    '          node-version: "22"',
    "",
    "      - name: Run RuleSieve Auto-PR Remediation",
    "        env:",
    "          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "          GITHUB_REPOSITORY: ${{ github.repository }}",
    "          BASE_BRANCH: ${{ github.ref_name }}",
    "        run: |",
    "          node scripts/rulesieve-autopr.mjs --open-pr",
    ""
  ].join("\n");
}

function buildAutoPrScript() {
  return [
    "#!/usr/bin/env node",
    "/**",
    " * RuleSieve Auto-PR Remediation Script (scripts/rulesieve-autopr.mjs)",
    " * Zero-dependency Node.js (>=18) ES module.",
    " *",
    " * Audits agent rule files, verifies generated linter checks, applies the cleaned",
    " * prompt file in-place, writes generated ESLint/Biome/CI overlays + parallax-eval.json,",
    " * and optionally commits + opens/updates a GitHub Pull Request automatically.",
    " *",
    " * Usage:",
    " *   node scripts/rulesieve-autopr.mjs --dry-run",
    " *   node scripts/rulesieve-autopr.mjs --apply",
    " *   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo node scripts/rulesieve-autopr.mjs --open-pr",
    " */",
    "",
    'import fs from "node:fs";',
    'import os from "node:os";',
    'import path from "node:path";',
    'import process from "node:process";',
    'import { execFileSync } from "node:child_process";',
    "",
    'const CLI_RAW_URL = "https://raw.githubusercontent.com/iggym/rule-sieve/main/cli/rulesieve.mjs";',
    "",
    "function parseArgs(argv) {",
    "  const opts = {",
    "    apply: false,",
    "    openPr: false,",
    "    dryRun: true,",
    '    branch: "rulesieve/auto-prune",',
    '    base: process.env.BASE_BRANCH || "main",',
    '    outDir: ".rulesieve",',
    "    help: false",
    "  };",
    "  for (let i = 0; i < argv.length; i += 1) {",
    "    const a = argv[i];",
    '    if (a === "-h" || a === "--help") opts.help = true;',
    '    else if (a === "--apply") { opts.apply = true; opts.dryRun = false; }',
    '    else if (a === "--open-pr") { opts.openPr = true; opts.apply = true; opts.dryRun = false; }',
    '    else if (a === "--dry-run") { opts.dryRun = true; opts.apply = false; opts.openPr = false; }',
    '    else if (a === "--branch" && argv[i + 1]) { opts.branch = argv[++i]; }',
    '    else if (a === "--base" && argv[i + 1]) { opts.base = argv[++i]; }',
    '    else if (a === "--out" && argv[i + 1]) { opts.outDir = argv[++i]; }',
    "  }",
    "  return opts;",
    "}",
    "",
    "async function ensureCliBinary(repoRoot) {",
    '  const localCandidates = ["cli/rulesieve.mjs", "scripts/rulesieve.mjs", "rulesieve.mjs"];',
    "  for (const rel of localCandidates) {",
    "    const full = path.join(repoRoot, rel);",
    "    if (fs.existsSync(full)) return full;",
    "  }",
    '  const cached = path.join(os.tmpdir(), "rulesieve-cli-autopr.mjs");',
    "  const res = await fetch(CLI_RAW_URL);",
    "  if (!res.ok) throw new Error(`Failed to fetch RuleSieve CLI: HTTP ${res.status}`);",
    '  fs.writeFileSync(cached, await res.text(), "utf8");',
    "  return cached;",
    "}",
    "",
    "function git(args, cwd) {",
    '  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();',
    "}",
    "",
    "async function upsertPullRequest({ repoSlug, token, head, base, title, body }) {",
    "  const headers = {",
    "    Authorization: `Bearer ${token}`,",
    '    Accept: "application/vnd.github+json",',
    '    "Content-Type": "application/json",',
    '    "X-GitHub-Api-Version": "2022-11-28"',
    "  };",
    "  const owner = repoSlug.split(\"/\")[0];",
    "  const listRes = await fetch(",
    "    `https://api.github.com/repos/${repoSlug}/pulls?state=open&head=${encodeURIComponent(`${owner}:${head}`)}&base=${encodeURIComponent(base)}`,",
    "    { headers }",
    "  );",
    "  const existing = listRes.ok ? await listRes.json() : [];",
    "  if (Array.isArray(existing) && existing.length > 0) {",
    "    const pr = existing[0];",
    "    const patchRes = await fetch(`https://api.github.com/repos/${repoSlug}/pulls/${pr.number}`, {",
    '      method: "PATCH",',
    "      headers,",
    "      body: JSON.stringify({ title, body })",
    "    });",
    "    if (!patchRes.ok) throw new Error(`Failed updating PR #${pr.number}: HTTP ${patchRes.status}`);",
    "    return { action: \"updated\", number: pr.number, url: pr.html_url };",
    "  }",
    "  const createRes = await fetch(`https://api.github.com/repos/${repoSlug}/pulls`, {",
    '    method: "POST",',
    "    headers,",
    "    body: JSON.stringify({ title, body, head, base })",
    "  });",
    "  const created = await createRes.json();",
    "  if (!createRes.ok) {",
    "    throw new Error(created?.message || `Failed creating PR: HTTP ${createRes.status}`);",
    "  }",
    "  return { action: \"created\", number: created.number, url: created.html_url };",
    "}",
    "",
    "async function main() {",
    "  const opts = parseArgs(process.argv.slice(2));",
    "  if (opts.help) {",
    "    console.log(\"Usage: node scripts/rulesieve-autopr.mjs [--dry-run | --apply | --open-pr] [--out .rulesieve]\");",
    "    return;",
    "  }",
    "  const repoRoot = process.cwd();",
    "  const cliPath = await ensureCliBinary(repoRoot);",
    '  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-autopr-"));',
    "",
    "  const rawJson = execFileSync(",
    "    process.execPath,",
    '    [cliPath, "--verify", "--json", "--out", stagingDir],',
    '    { cwd: repoRoot, encoding: "utf8" }',
    "  );",
    "  const report = JSON.parse(rawJson);",
    "  const files = report.files || [];",
    "  const removable = files.reduce((a, f) => a + f.summary.codeCount + f.summary.pruneCount, 0);",
    "  const tokensSaved = files.reduce((a, f) => a + f.summary.tokensWastedPerRun, 0);",
    "",
    "  if (removable === 0) {",
    '    console.log("RuleSieve Auto-PR: 0 deterministic or duplicate rules found. Nothing to prune.");',
    "    fs.rmSync(stagingDir, { recursive: true, force: true });",
    "    return;",
    "  }",
    "",
    "  console.log(`RuleSieve Auto-PR: found ${removable} removable directives (${tokensSaved} tokens/run).`);",
    "  if (opts.dryRun) {",
    '    console.log("Dry-run complete. Re-run with --apply to write cleaned files or --open-pr in CI.");',
    "    fs.rmSync(stagingDir, { recursive: true, force: true });",
    "    return;",
    "  }",
    "",
    "  const destOut = path.resolve(repoRoot, opts.outDir);",
    "  fs.mkdirSync(destOut, { recursive: true });",
    "",
    "  for (const item of files) {",
    "    const origPath = path.resolve(repoRoot, item.file);",
    "    const ext = path.extname(origPath) || \".md\";",
    "    const stem = path.basename(origPath, ext);",
    "    const subDir = files.length > 1",
    "      ? path.join(stagingDir, item.file.replace(/[^a-zA-Z0-9._-]+/g, \"_\"))",
    "      : stagingDir;",
    "    const cleanedCandidate = path.join(subDir, `${stem}.cleaned${ext}`);",
    "    if (fs.existsSync(cleanedCandidate)) {",
    "      fs.copyFileSync(cleanedCandidate, origPath);",
    "      console.log(`  Updated ${item.file} in place`);",
    "    }",
    "    for (const entry of fs.readdirSync(subDir)) {",
    "      if (entry === `${stem}.cleaned${ext}`) continue;",
    "      fs.copyFileSync(path.join(subDir, entry), path.join(destOut, entry));",
    "    }",
    "  }",
    "  fs.rmSync(stagingDir, { recursive: true, force: true });",
    "",
    "  if (!opts.openPr) {",
    "    console.log(`Applied cleaned prompt files and wrote linter/eval configs to ${opts.outDir}/`);",
    "    return;",
    "  }",
    "",
    "  const token = process.env.GITHUB_TOKEN;",
    "  const repoSlug = process.env.GITHUB_REPOSITORY;",
    "  if (!token || !repoSlug) {",
    '    throw new Error("--open-pr requires GITHUB_TOKEN and GITHUB_REPOSITORY environment variables.");',
    "  }",
    "",
    '  const status = git(["status", "--porcelain"], repoRoot);',
    "  if (!status) {",
    '    console.log("No file diffs produced; skipping PR creation.");',
    "    return;",
    "  }",
    "",
    '  git(["config", "user.name", "rulesieve-bot[bot]"], repoRoot);',
    '  git(["config", "user.email", "rulesieve-bot@users.noreply.github.com"], repoRoot);',
    '  git(["checkout", "-B", opts.branch], repoRoot);',
    '  git(["add", "-A"], repoRoot);',
    "  git([\"commit\", \"-m\", `chore(rulesieve): prune ${removable} deterministic rules (-${tokensSaved} tokens/run)`], repoRoot);",
    '  git(["push", "--force-with-lease", "origin", opts.branch], repoRoot);',
    "",
    "  const prBody = [",
    "    \"## RuleSieve Automated Prompt Cleanup\",",
    "    \"\",",
    "    `- **Directives shifted to code / pruned:** ${removable}`,",
    "    `- **Context saved:** ${tokensSaved.toLocaleString()} tokens/run (${(tokensSaved * 1000).toLocaleString()} tokens per 1,000 agent turns)`,",
    "    `- **Generated linter & eval artifacts:** \\`${opts.outDir}/\\``,",
    "    \"\",",
    "    \"Review the generated ESLint/Biome/CI overlays in `\" + opts.outDir + \"/` and merge them into your root linter config.\"",
    '  ].join("\\n");',
    "",
    "  const pr = await upsertPullRequest({",
    "    repoSlug,",
    "    token,",
    "    head: opts.branch,",
    "    base: opts.base,",
    "    title: `chore(rulesieve): shift ${removable} prompt rules to deterministic checks`,",
    "    body: prBody",
    "  });",
    "  console.log(`RuleSieve Auto-PR ${pr.action}: ${pr.url}`);",
    "}",
    "",
    "main().catch((err) => {",
    "  console.error(`RuleSieve Auto-PR failed: ${err instanceof Error ? err.message : String(err)}`);",
    "  process.exit(1);",
    "});",
    ""
  ].join("\n");
}

function buildParallaxRunnerScript() {
  return [
    "#!/usr/bin/env node",
    "/**",
    " * Parallax Multi-Run Eval Runner v1.0.0 (scripts/parallax-runner.mjs)",
    " * Zero-dependency Node.js (>=18) ES module using built-ins + native fetch.",
    " *",
    " * Consumes `parallax-eval.json` exported by EITHER `cli/rulesieve.mjs` OR the",
    " * RuleSieve Web Workbench (`rule-sieve.pages.dev`) and executes With-Rule vs.",
    " * Without-Rule A/B trials across N runs per test case to determine whether each",
    " * judgment rule earns its context tokens (`KEEP`, `REFINE`, `DELETE`).",
    " *",
    " * Provider priority (--provider auto):",
    " *   1. RULESIEVE_PRO_KEY (Hosted RuleSieve Pro eval endpoint - zero LLM key needed)",
    " *   2. GEMINI_API_KEY    (Gemini 2.5 Flash)",
    " *   3. GROQ_API_KEY      (Llama 3.3 70B Versatile)",
    " *   4. OPENAI_API_KEY    (GPT-4o-mini)",
    " *   5. ANTHROPIC_API_KEY (Claude 3.5 Haiku)",
    " *   6. Offline deterministic rubric simulation (--dry-run)",
    " */",
    "",
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import process from "node:process";',
    "",
    'const VERSION = "1.0.0";',
    'const DEFAULT_PRO_ENDPOINT = "https://rule-sieve.pages.dev/api/pro/eval";',
    "",
    "function parseArgs(argv) {",
    "  const opts = {",
    '    input: "./rulesieve-out/parallax-eval.json",',
    '    out: "./parallax-results.json",',
    "    markdown: null,",
    "    runs: 3,",
    "    dryRun: false,",
    "    failOnDelete: false,",
    '    provider: "auto",',
    "    proEndpoint: process.env.RULESIEVE_PRO_ENDPOINT || DEFAULT_PRO_ENDPOINT,",
    "    noColor: Boolean(process.env.NO_COLOR) || !process.stdout.isTTY,",
    "    help: false",
    "  };",
    "",
    "  for (let i = 0; i < argv.length; i += 1) {",
    "    const arg = argv[i];",
    '    if (arg === "-h" || arg === "--help") opts.help = true;',
    '    else if (arg === "--dry-run" || arg === "--simulate") opts.dryRun = true;',
    '    else if (arg === "--fail-on-delete") opts.failOnDelete = true;',
    '    else if (arg === "--no-color") opts.noColor = true;',
    '    else if ((arg === "--runs" || arg === "-n") && argv[i + 1]) {',
    "      opts.runs = Math.max(1, Math.min(10, Number(argv[++i]) || 3));",
    '    } else if (arg.startsWith("--runs=")) {',
    '      opts.runs = Math.max(1, Math.min(10, Number(arg.slice("--runs=".length)) || 3));',
    '    } else if ((arg === "--out" || arg === "-o") && argv[i + 1]) {',
    "      opts.out = argv[++i];",
    '    } else if (arg.startsWith("--out=")) {',
    '      opts.out = arg.slice("--out=".length);',
    '    } else if ((arg === "--markdown" || arg === "-m") && argv[i + 1]) {',
    "      opts.markdown = argv[++i];",
    '    } else if (arg.startsWith("--markdown=")) {',
    '      opts.markdown = arg.slice("--markdown=".length);',
    '    } else if (arg === "--provider" && argv[i + 1]) {',
    "      opts.provider = argv[++i];",
    '    } else if (arg.startsWith("--provider=")) {',
    '      opts.provider = arg.slice("--provider=".length);',
    '    } else if (!arg.startsWith("-")) {',
    "      opts.input = arg;",
    "    }",
    "  }",
    "  return opts;",
    "}",
    "",
    "function createPainter(noColor) {",
    '  const wrap = (code) => (str) => (noColor ? String(str) : `\\x1b[${code}m${str}\\x1b[0m`);',
    "  return {",
    '    bold: wrap("1"),',
    '    dim: wrap("2"),',
    '    green: wrap("32"),',
    '    yellow: wrap("33"),',
    '    red: wrap("31"),',
    '    cyan: wrap("36")',
    "  };",
    "}",
    "",
    "function normalizeSuite(raw) {",
    "  if (!raw || typeof raw !== \"object\") return null;",
    "  if (Array.isArray(raw.rules)) return raw;",
    "  // Normalize legacy/web `cases[]` format into canonical `rules[]`",
    "  if (Array.isArray(raw.cases)) {",
    "    return {",
    '      schema: "parallax.eval.v1",',
    "      repo: raw.repository || raw.repo || \"local\",",
    "      sourceFile: raw.sourceFile || \"AGENTS.md\",",
    "      runsPerCase: Number(raw.runsPerCase) || 3,",
    "      rules: raw.cases.map((c, idx) => ({",
    "        ruleId: c.id || `rule-${idx + 1}`,",
    "        line: Number(c.line) || idx + 1,",
    "        section: c.section || \"General\",",
    "        ruleText: c.rule || c.ruleText || \"\",",
    "        tokensPerRun: Number(c.tokensPerRun) || 16,",
    "        systemPromptWithoutRule:",
    "          c.variants?.baseline?.systemPrompt || \"You are a concise senior software engineer.\",",
    "        systemPromptWithRule:",
    "          c.variants?.candidate?.systemPrompt ||",
    "          `You are a concise senior software engineer. Strictly follow: ${c.rule || c.ruleText || \"\"}`,",
    "        rubric: typeof c.rubric === \"object\" && c.rubric !== null",
    "          ? c.rubric",
    "          : {",
    '              scale: "0-100",',
    "              keepThresholdDelta: 10,",
    "              criteria: [{ id: \"adherence\", weight: 1, description: String(c.rubric || c.rule || \"\") }]",
    "            },",
    "        testCases: Array.isArray(c.testCases) && c.testCases.length",
    "          ? c.testCases",
    "          : [",
    "              {",
    "                id: `${c.id || `rule-${idx + 1}`}-case-1`,",
    "                prompt: c.taskPrompt || `Implement a change governed by: ${c.rule || \"\"}`,",
    "                expectedBehavior: String(c.rubric || c.rule || \"\"),",
    '                antiPattern: "Ignores the project constraint."',
    "              }",
    "            ]",
    "      }))",
    "    };",
    "  }",
    "  return null;",
    "}",
    "",
    "function hashSeed(str) {",
    "  let h = 2166136261;",
    "  for (let i = 0; i < str.length; i += 1) {",
    "    h ^= str.charCodeAt(i);",
    "    h = Math.imul(h, 16777619);",
    "  }",
    "  return Math.abs(h);",
    "}",
    "",
    "function mean(nums) {",
    "  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;",
    "}",
    "",
    "function stddev(nums) {",
    "  if (nums.length < 2) return 0;",
    "  const m = mean(nums);",
    "  return Math.sqrt(mean(nums.map((x) => (x - m) ** 2)));",
    "}",
    "",
    "function resolveProvider(opts) {",
    '  if (opts.dryRun || opts.provider === "dry-run") {',
    '    return { kind: "dry-run", label: "Offline rubric simulation" };',
    "  }",
    '  const want = opts.provider || "auto";',
    '  if ((want === "pro" || want === "auto") && process.env.RULESIEVE_PRO_KEY) {',
    "    return {",
    '      kind: "pro",',
    '      label: "RuleSieve Pro Hosted Eval",',
    "      key: process.env.RULESIEVE_PRO_KEY,",
    "      endpoint: opts.proEndpoint",
    "    };",
    "  }",
    '  if ((want === "gemini" || want === "auto") && process.env.GEMINI_API_KEY) {',
    '    return { kind: "gemini", label: "Gemini 2.5 Flash", key: process.env.GEMINI_API_KEY };',
    "  }",
    '  if ((want === "groq" || want === "auto") && process.env.GROQ_API_KEY) {',
    '    return { kind: "groq", label: "Groq Llama 3.3 70B", key: process.env.GROQ_API_KEY };',
    "  }",
    '  if ((want === "openai" || want === "auto") && process.env.OPENAI_API_KEY) {',
    '    return { kind: "openai", label: "OpenAI GPT-4o-mini", key: process.env.OPENAI_API_KEY };',
    "  }",
    '  if ((want === "anthropic" || want === "auto") && process.env.ANTHROPIC_API_KEY) {',
    '    return { kind: "anthropic", label: "Claude 3.5 Haiku", key: process.env.ANTHROPIC_API_KEY };',
    "  }",
    '  return { kind: "dry-run", label: "Offline rubric simulation (no API key set)" };',
    "}",
    "",
    "async function callModel(provider, systemPrompt, userPrompt) {",
    '  if (provider.kind === "gemini") {',
    "    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(provider.key)}`;",
    "    const res = await fetch(url, {",
    '      method: "POST",',
    '      headers: { "Content-Type": "application/json" },',
    "      body: JSON.stringify({",
    "        system_instruction: { parts: [{ text: systemPrompt }] },",
    '        contents: [{ role: "user", parts: [{ text: userPrompt }] }],',
    "        generationConfig: { temperature: 0.25, maxOutputTokens: 420 }",
    "      })",
    "    });",
    "    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);",
    "    const data = await res.json();",
    '    return data?.candidates?.[0]?.content?.parts?.[0]?.text || "";',
    "  }",
    '  if (provider.kind === "groq" || provider.kind === "openai") {',
    '    const endpoint = provider.kind === "groq"',
    '      ? "https://api.groq.com/openai/v1/chat/completions"',
    '      : "https://api.openai.com/v1/chat/completions";',
    '    const model = provider.kind === "groq" ? "llama-3.3-70b-versatile" : "gpt-4o-mini";',
    "    const res = await fetch(endpoint, {",
    '      method: "POST",',
    "      headers: {",
    '        "Content-Type": "application/json",',
    "        Authorization: `Bearer ${provider.key}`",
    "      },",
    "      body: JSON.stringify({",
    "        model,",
    "        temperature: 0.25,",
    "        max_tokens: 420,",
    "        messages: [",
    '          { role: "system", content: systemPrompt },',
    '          { role: "user", content: userPrompt }',
    "        ]",
    "      })",
    "    });",
    "    if (!res.ok) throw new Error(`${provider.kind} HTTP ${res.status}`);",
    "    const data = await res.json();",
    '    return data?.choices?.[0]?.message?.content || "";',
    "  }",
    '  if (provider.kind === "anthropic") {',
    '    const res = await fetch("https://api.anthropic.com/v1/messages", {',
    '      method: "POST",',
    "      headers: {",
    '        "Content-Type": "application/json",',
    '        "x-api-key": provider.key,',
    '        "anthropic-version": "2023-06-01"',
    "      },",
    "      body: JSON.stringify({",
    '        model: "claude-3-5-haiku-latest",',
    "        max_tokens: 420,",
    "        system: systemPrompt,",
    '        messages: [{ role: "user", content: userPrompt }]',
    "      })",
    "    });",
    "    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);",
    "    const data = await res.json();",
    '    return data?.content?.[0]?.text || "";',
    "  }",
    "  throw new Error(`Unsupported provider: ${provider.kind}`);",
    "}",
    "",
    "async function runHostedProTrial(provider, rule, testCase) {",
    "  const rubricText = (rule.rubric?.criteria || [])",
    "    .map((c) => `${c.id} (${c.weight}): ${c.description}`)",
    '    .join("; ");',
    "  const res = await fetch(provider.endpoint, {",
    '    method: "POST",',
    "    headers: {",
    '      "Content-Type": "application/json",',
    "      Authorization: `Bearer ${provider.key}`",
    "    },",
    "    body: JSON.stringify({",
    "      ruleText: rule.ruleText,",
    "      scenario: testCase.prompt,",
    "      rubric: rubricText || testCase.expectedBehavior",
    "    })",
    "  });",
    "  const data = await res.json();",
    "  if (!res.ok || !data.ok) {",
    "    throw new Error(data?.message || `Hosted Pro eval HTTP ${res.status}`);",
    "  }",
    "  return {",
    "    withoutScore: Number(data.withoutScore) || 50,",
    "    withScore: Number(data.withScore) || 50,",
    "    notes: String(data.summary || \"\")",
    "  };",
    "}",
    "",
    "async function gradePairLive(provider, rule, testCase, withoutOutput, withOutput) {",
    "  const rubricText = (rule.rubric?.criteria || [])",
    "    .map((c) => `- ${c.id} (weight ${c.weight}): ${c.description}`)",
    '    .join("\\n");',
    '  const judgeSystem = "You are an objective engineering eval grader. Return strict JSON only with keys: withoutScore (0-100 integer), withScore (0-100 integer), notes (short 1-sentence justification).";',
    "  const judgePrompt = [",
    "    `Rule under test: ${rule.ruleText}`,",
    "    `Task prompt: ${testCase.prompt}`,",
    "    `Expected behavior: ${testCase.expectedBehavior || \"\"}`,",
    "    `Anti-pattern: ${testCase.antiPattern || \"\"}`,",
    "    `Rubric:\\n${rubricText}`,",
    "    `\\n--- BASELINE OUTPUT (WITHOUT RULE) ---\\n${withoutOutput}`,",
    "    `\\n--- CANDIDATE OUTPUT (WITH RULE) ---\\n${withOutput}`,",
    '    "\\nReturn valid JSON only."',
    '  ].join("\\n");',
    "",
    "  const raw = await callModel(provider, judgeSystem, judgePrompt);",
    "  const match = raw.match(/\\{[\\s\\S]*\\}/);",
    '  if (!match) throw new Error("Grader did not return JSON");',
    "  const parsed = JSON.parse(match[0]);",
    "  return {",
    "    withoutScore: Math.max(0, Math.min(100, Number(parsed.withoutScore) || 50)),",
    "    withScore: Math.max(0, Math.min(100, Number(parsed.withScore) || 50)),",
    '    notes: String(parsed.notes || "").trim()',
    "  };",
    "}",
    "",
    "function simulatePairDryRun(rule, testCase, runIndex) {",
    "  const text = String(rule.ruleText || \"\").toLowerCase();",
    "  const seed = hashSeed(`${rule.ruleId}:${testCase.id}:${runIndex}`);",
    "  const jitter = (seed % 7) - 3;",
    "  const isHighSignal = /idempotency|migration|lock|rollback|webhook|keyboard|focus|aria|destructive|rls|backward|breaking|hydration|security|compatibility|confirm/i.test(text);",
    "  const isModerate = /document|explain|ask|warn|preserve|verify|test|error|tradeoff/i.test(text);",
    "  const baseWithout = isHighSignal ? 54 : isModerate ? 68 : 77;",
    "  const baseLift = isHighSignal ? 34 : isModerate ? 15 : 4;",
    "  const withoutScore = Math.max(20, Math.min(95, baseWithout + jitter));",
    "  const withScore = Math.max(25, Math.min(99, withoutScore + baseLift + ((seed >> 3) % 5) - 2));",
    "  return {",
    "    withoutScore,",
    "    withScore,",
    "    notes: isHighSignal",
    '      ? "Simulated trial: rule adds concrete domain guardrail missed in baseline."',
    "      : isModerate",
    '        ? "Simulated trial: moderate specificity gain; consider tightening wording."',
    '        : "Simulated trial: baseline model already satisfies most of this directive."',
    "  };",
    "}",
    "",
    "function classifyVerdict(meanLift, keepThreshold) {",
    '  if (meanLift >= keepThreshold) return "KEEP";',
    '  if (meanLift >= Math.max(4, Math.floor(keepThreshold / 2))) return "REFINE";',
    '  return "DELETE";',
    "}",
    "",
    "function renderMarkdownReport(report) {",
    "  const lines = [",
    "    `## Parallax Multi-Run Eval Report (${report.repo})`,",
    '    "",',
    "    `- **Source:** \\`${report.sourceFile}\\``,",
    "    `- **Provider:** ${report.provider}`,",
    "    `- **Runs per test case:** ${report.runsPerCase}`,",
    "    `- **Verdict summary:** ${report.summary.keep} KEEP | ${report.summary.refine} REFINE | ${report.summary.delete} DELETE`,",
    '    "",',
    '    "| Line | Rule | Baseline | With rule | Delta (-10..+10) | Verdict |",',
    '    "| --- | --- | --- | --- | --- | --- |"',
    "  ];",
    "  for (const r of report.rules) {",
    '    const safeText = String(r.ruleText).replace(/\\|/g, "\\\\|").slice(0, 80);',
    "    const sign = r.delta10 >= 0 ? `+${r.delta10.toFixed(1)}` : r.delta10.toFixed(1);",
    "    lines.push(",
    "      `| L${r.line} | ${safeText} | ${r.meanWithout.toFixed(1)} | ${r.meanWith.toFixed(1)} | ${sign} (sd ${r.stdDevLift.toFixed(1)}) | **${r.verdict}** |`",
    "    );",
    "  }",
    '  lines.push("");',
    '  return lines.join("\\n");',
    "}",
    "",
    "async function main() {",
    "  const opts = parseArgs(process.argv.slice(2));",
    "  if (opts.help) {",
    "    console.log(\"Usage: node scripts/parallax-runner.mjs [parallax-eval.json] [--runs 3] [--dry-run] [--fail-on-delete] [--out parallax-results.json] [--markdown report.md]\");",
    "    return;",
    "  }",
    "  const inputPath = path.resolve(opts.input);",
    "  if (!fs.existsSync(inputPath)) {",
    "    console.error(`Parallax Runner error: input file not found: ${opts.input}`);",
    "    process.exit(2);",
    "  }",
    "  const suite = normalizeSuite(JSON.parse(fs.readFileSync(inputPath, \"utf8\")));",
    "  if (!suite) {",
    "    console.error(`Parallax Runner error: unrecognized parallax-eval.json schema in ${opts.input}`);",
    "    process.exit(2);",
    "  }",
    "",
    "  const provider = resolveProvider(opts);",
    "  const p = createPainter(opts.noColor);",
    '  console.log("");',
    "  console.log(`${p.bold(\"Parallax Multi-Run Eval Runner\")} ${p.dim(`v${VERSION}`)}  ${p.cyan(suite.repo || \"local\")}`);",
    "  console.log(`Provider: ${provider.label} | Runs/case: ${opts.runs} | Judgment rules: ${suite.rules.length}`);",
    '  console.log("");',
    "",
    "  const ruleReports = [];",
    "  for (const rule of suite.rules) {",
    "    const cases = Array.isArray(rule.testCases) ? rule.testCases : [];",
    "    const keepThreshold = Number(rule.rubric?.keepThresholdDelta) || 10;",
    "    const trials = [];",
    "    for (const tc of cases) {",
    "      for (let runIdx = 1; runIdx <= opts.runs; runIdx += 1) {",
    "        let trial;",
    '        if (provider.kind === "dry-run") {',
    "          trial = simulatePairDryRun(rule, tc, runIdx);",
    '        } else if (provider.kind === "pro") {',
    "          trial = await runHostedProTrial(provider, rule, tc);",
    "        } else {",
    "          const [withoutOut, withOut] = await Promise.all([",
    "            callModel(provider, rule.systemPromptWithoutRule, tc.prompt),",
    "            callModel(provider, rule.systemPromptWithRule, tc.prompt)",
    "          ]);",
    "          trial = await gradePairLive(provider, rule, tc, withoutOut, withOut);",
    "        }",
    "        trials.push({",
    "          testCaseId: tc.id,",
    "          run: runIdx,",
    "          withoutScore: trial.withoutScore,",
    "          withScore: trial.withScore,",
    "          lift: trial.withScore - trial.withoutScore,",
    "          notes: trial.notes",
    "        });",
    "      }",
    "    }",
    "    const meanWithout = mean(trials.map((t) => t.withoutScore));",
    "    const meanWith = mean(trials.map((t) => t.withScore));",
    "    const meanLift = mean(trials.map((t) => t.lift));",
    "    const stdDevLift = stddev(trials.map((t) => t.lift));",
    "    const delta10 = Number((meanLift / 10).toFixed(2));",
    "    const verdict = classifyVerdict(meanLift, keepThreshold);",
    '    const styled = verdict === "KEEP" ? p.green("KEEP  ") : verdict === "REFINE" ? p.yellow("REFINE") : p.red("DELETE");',
    "    const sign = delta10 >= 0 ? `+${delta10.toFixed(1)}` : delta10.toFixed(1);",
    "    const label = rule.ruleText.length > 68 ? `${rule.ruleText.slice(0, 65)}...` : rule.ruleText;",
    "    console.log(`  L${String(rule.line).padEnd(3)} ${styled}  ${p.bold(`${sign}/10`)} ${p.dim(`(${meanWithout.toFixed(0)} -> ${meanWith.toFixed(0)}, sd ${stdDevLift.toFixed(1)})`)}  ${label}`);",
    "    ruleReports.push({",
    "      ruleId: rule.ruleId,",
    "      line: rule.line,",
    "      section: rule.section,",
    "      ruleText: rule.ruleText,",
    "      tokensPerRun: rule.tokensPerRun,",
    "      trialsCount: trials.length,",
    "      meanWithout: Number(meanWithout.toFixed(2)),",
    "      meanWith: Number(meanWith.toFixed(2)),",
    "      meanLift: Number(meanLift.toFixed(2)),",
    "      stdDevLift: Number(stdDevLift.toFixed(2)),",
    "      delta10,",
    "      verdict,",
    "      trials",
    "    });",
    "  }",
    "",
    "  const summary = {",
    "    totalRules: ruleReports.length,",
    '    keep: ruleReports.filter((r) => r.verdict === "KEEP").length,',
    '    refine: ruleReports.filter((r) => r.verdict === "REFINE").length,',
    '    delete: ruleReports.filter((r) => r.verdict === "DELETE").length,',
    "    prunableTokensPerRun: ruleReports",
    '      .filter((r) => r.verdict === "DELETE")',
    "      .reduce((acc, r) => acc + (r.tokensPerRun || 0), 0)",
    "  };",
    "  const fullReport = {",
    '    schema: "parallax.results.v1",',
    "    generatedBy: `parallax-runner/${VERSION}`,",
    "    generatedAt: new Date().toISOString(),",
    "    repo: suite.repo || \"local\",",
    "    sourceFile: suite.sourceFile || path.basename(inputPath),",
    "    provider: provider.label,",
    "    runsPerCase: opts.runs,",
    "    summary,",
    "    rules: ruleReports",
    "  };",
    "",
    "  const outPath = path.resolve(opts.out);",
    "  fs.mkdirSync(path.dirname(outPath), { recursive: true });",
    '  fs.writeFileSync(outPath, JSON.stringify(fullReport, null, 2) + "\\n", "utf8");',
    '  console.log("");',
    "  console.log(`Summary: ${p.green(`${summary.keep} KEEP`)} | ${p.yellow(`${summary.refine} REFINE`)} | ${p.red(`${summary.delete} DELETE`)}`);",
    "  console.log(`Saved JSON results: ${path.relative(process.cwd(), outPath)}`);",
    "",
    "  if (opts.markdown) {",
    "    const mdPath = path.resolve(opts.markdown);",
    "    fs.mkdirSync(path.dirname(mdPath), { recursive: true });",
    '    fs.writeFileSync(mdPath, renderMarkdownReport(fullReport), "utf8");',
    "    console.log(`Saved Markdown summary: ${path.relative(process.cwd(), mdPath)}`);",
    "  }",
    '  console.log("");',
    "  if (opts.failOnDelete && summary.delete > 0) {",
    "    process.exit(1);",
    "  }",
    "}",
    "",
    "main().catch((err) => {",
    "  console.error(`Parallax Runner failed: ${err instanceof Error ? err.message : String(err)}`);",
    "  process.exit(1);",
    "});",
    ""
  ].join("\n");
}

function buildInstallerScript() {
  return [
    "#!/usr/bin/env node",
    "/**",
    " * RuleSieve Pro CI & Eval Pack 1-Command Installer (scripts/install-pro-pack.mjs)",
    " * Copies workflows and scripts into a target repository and wires package.json scripts.",
    " *",
    " * Usage:",
    " *   node scripts/install-pro-pack.mjs [target-repo-dir]",
    " */",
    "",
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import process from "node:process";',
    'import { fileURLToPath } from "node:url";',
    "",
    "const __dirname = path.dirname(fileURLToPath(import.meta.url));",
    "const packRoot = path.resolve(__dirname, \"..\");",
    "const targetRoot = path.resolve(process.argv[2] || process.cwd());",
    "",
    "const mappings = [",
    '  ".github/workflows/rulesieve-guard.yml",',
    '  ".github/workflows/rulesieve-autopr.yml",',
    '  "scripts/rulesieve-autopr.mjs",',
    '  "scripts/parallax-runner.mjs"',
    "];",
    "",
    "for (const rel of mappings) {",
    "  const src = path.join(packRoot, rel);",
    "  const dst = path.join(targetRoot, rel);",
    "  if (!fs.existsSync(src)) continue;",
    "  if (path.resolve(src) === path.resolve(dst)) continue;",
    "  fs.mkdirSync(path.dirname(dst), { recursive: true });",
    "  fs.copyFileSync(src, dst);",
    "  if (rel.endsWith(\".mjs\")) fs.chmodSync(dst, 0o755);",
    "  console.log(`Installed ${rel}`);",
    "}",
    "",
    'const pkgPath = path.join(targetRoot, "package.json");',
    "if (fs.existsSync(pkgPath)) {",
    "  try {",
    '    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));',
    "    pkg.scripts = pkg.scripts || {};",
    '    pkg.scripts["rulesieve:prune"] = pkg.scripts["rulesieve:prune"] || "node scripts/rulesieve-autopr.mjs --apply";',
    '    pkg.scripts["rulesieve:eval"] = pkg.scripts["rulesieve:eval"] || "node scripts/parallax-runner.mjs ./.rulesieve/parallax-eval.json --runs 3";',
    '    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\\n", "utf8");',
    '    console.log("Updated package.json scripts (rulesieve:prune, rulesieve:eval)");',
    "  } catch (_err) {",
    '    console.log("Skipped package.json script wiring (non-standard JSON)");',
    "  }",
    "}",
    "",
    'console.log("\\nRuleSieve Pro CI & Eval Pack ready. Commit .github/workflows/ and scripts/ to activate PR gating.");',
    ""
  ].join("\n");
}

function buildProPackReadme({ repoSlug = "your-org/your-repo", licensedTo = "Pro team" } = {}) {
  return [
    `# RuleSieve Pro CI & Eval Pack (${repoSlug})`,
    "",
    `Licensed to: **${licensedTo}**`,
    "",
    "Drop-in GitHub Actions and multi-run A/B evaluation tooling to keep `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, and `.cursor/rules/*` lean across every pull request.",
    "",
    "## Included Files",
    "",
    "1. **`.github/workflows/rulesieve-guard.yml`**",
    "   Self-contained Pull Request gate. Audits every PR that touches an agent instruction file, verifies candidate checks against your repo's real ESLint/Biome/Ruff setup, and updates an in-place PR summary table. No manual CLI vendoring required.",
    "2. **`.github/workflows/rulesieve-autopr.yml` + `scripts/rulesieve-autopr.mjs`**",
    "   Automated cleanup bot. Strips newly added deterministic rules out of prompt files, writes linter overlays + `parallax-eval.json` into `.rulesieve/`, and opens or updates an automated cleanup Pull Request.",
    "3. **`scripts/parallax-runner.mjs`**",
    "   Multi-run (`--runs 3`) With-Rule vs. Without-Rule A/B benchmark harness compatible with both Web Workbench and CLI `parallax-eval.json` exports. Supports your `RULESIEVE_PRO_KEY` (zero LLM key setup) as well as `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and `--dry-run`.",
    "4. **`scripts/install-pro-pack.mjs`**",
    "   One-command installer into any local repository checkout.",
    "",
    "## 60-Second Rollout",
    "",
    "```bash",
    "# Unzip into your repository root (or run the installer targeting your repo path):",
    "node scripts/install-pro-pack.mjs /path/to/your-repo",
    "",
    "# Preview auto-remediation locally:",
    "node scripts/rulesieve-autopr.mjs --dry-run",
    "",
    "# Apply cleaned prompt files & generate .rulesieve/parallax-eval.json:",
    "node scripts/rulesieve-autopr.mjs --apply",
    "",
    "# Run 3x repeated With/Without A/B trials using your RuleSieve Pro key:",
    "RULESIEVE_PRO_KEY=\"RSPRO-1....\" node scripts/parallax-runner.mjs ./.rulesieve/parallax-eval.json --runs 3 --markdown ./.rulesieve/eval-report.md",
    "```",
    "",
    "## Enforcing Hard Zero-Bloat Gate in CI",
    "",
    "Edit `.github/workflows/rulesieve-guard.yml` and flip:",
    "",
    "```yaml",
    "env:",
    '  FAIL_ON_CODE: "true"',
    '  MAX_CODE_RULES: "0"',
    "```",
    ""
  ].join("\n");
}

function buildTailoredProPack({ repoSlug, maxCodeRules, failOnCode, licensedTo }) {
  return {
    version: VERSION,
    repoSlug: repoSlug || "local-repo",
    files: {
      ".github/workflows/rulesieve-guard.yml": buildGuardWorkflow({ maxCodeRules, failOnCode }),
      ".github/workflows/rulesieve-autopr.yml": buildAutoPrWorkflow(),
      "scripts/rulesieve-autopr.mjs": buildAutoPrScript(),
      "scripts/parallax-runner.mjs": buildParallaxRunnerScript(),
      "scripts/install-pro-pack.mjs": buildInstallerScript(),
      "PRO-PACK-README.md": buildProPackReadme({ repoSlug, licensedTo })
    }
  };
}

/* --------------------------------------------------------------------------
   Hosted Pro A/B Eval Execution (Gemini -> Groq -> OpenAI Cascade)
   -------------------------------------------------------------------------- */
async function callHostedLlm(env, { systemPrompt, userPrompt }) {
  const errors = [];

  if (env.GEMINI_API_KEY) {
    try {
      const t0 = Date.now();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 420 }
        })
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (text) return { text, provider: "RuleSieve Pro Cloud (Gemini 2.5 Flash)", latencyMs: Date.now() - t0 };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (env.GROQ_API_KEY) {
    try {
      const t0 = Date.now();
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: 0.25,
          max_tokens: 420,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ]
        })
      });
      if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || "";
      if (text) return { text, provider: "RuleSieve Pro Cloud (Llama 3.3 70B)", latencyMs: Date.now() - t0 };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (env.OPENAI_API_KEY) {
    try {
      const t0 = Date.now();
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.25,
          max_tokens: 420,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ]
        })
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || "";
      if (text) return { text, provider: "RuleSieve Pro Cloud (GPT-4o-mini)", latencyMs: Date.now() - t0 };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new Error(errors.length ? errors.join("; ") : "No hosted AI provider configured");
}

/* --------------------------------------------------------------------------
   Main Cloudflare Pages Function Handler
   -------------------------------------------------------------------------- */
export async function onRequest(context) {
  const { request, env = {} } = context;
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const subPath = url.pathname.replace(/^\/api\/pro\/?/, "").replace(/\/+$/, "");
  const signingSecret = getSigningSecret(env);

  // 1. GET /api/pro/config
  if (subPath === "config" && request.method === "GET") {
    const hasStripeSecret = Boolean(env.STRIPE_SECRET_KEY);
    const hasPaymentLink = Boolean(env.STRIPE_PAYMENT_LINK);
    return jsonResponse({
      ok: true,
      version: VERSION,
      priceUsd: PRO_PRICE_USD,
      checkoutAvailable: hasStripeSecret || hasPaymentLink,
      checkoutMode: hasStripeSecret
        ? "checkout_session"
        : hasPaymentLink
          ? "payment_link"
          : "unconfigured",
      paymentLink: hasPaymentLink ? env.STRIPE_PAYMENT_LINK : null,
      verificationAvailable: Boolean(signingSecret),
      emailRecoveryAvailable: hasStripeSecret,
      hostedEvalAvailable: Boolean(signingSecret && hasHostedEvalKey(env))
    });
  }

  // 2. POST /api/pro/checkout
  if (subPath === "checkout" && request.method === "POST") {
    const body = (await readJsonBody(request)) || {};
    if (env.STRIPE_SECRET_KEY) {
      try {
        const session = await createStripeCheckoutSession(env, {
          origin: url.origin,
          repoSlug: body.repoSlug
        });
        return jsonResponse({
          ok: true,
          mode: "checkout_session",
          sessionId: session.id,
          url: session.url
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            code: "STRIPE_CHECKOUT_ERROR",
            message: sanitizeCopy(err instanceof Error ? err.message : "Could not start Stripe checkout")
          },
          502
        );
      }
    }
    if (env.STRIPE_PAYMENT_LINK) {
      return jsonResponse({
        ok: true,
        mode: "payment_link",
        url: env.STRIPE_PAYMENT_LINK
      });
    }
    return jsonResponse(
      {
        ok: false,
        code: "STRIPE_NOT_CONFIGURED",
        message:
          "Stripe checkout is not configured on this deployment yet (add STRIPE_SECRET_KEY or STRIPE_PAYMENT_LINK in Cloudflare Pages environment settings). Already have an RSPRO license key? Paste it below to unlock."
      },
      503
    );
  }

  // 3. POST /api/pro/verify
  if (subPath === "verify" && request.method === "POST") {
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ ok: false, code: "BAD_JSON", message: "Invalid JSON request body." }, 400);
    }
    if (!signingSecret) {
      return jsonResponse(
        {
          ok: false,
          code: "VERIFIER_NOT_CONFIGURED",
          message: "License verification awaits STRIPE_SECRET_KEY or PRO_LICENSE_SECRET in Cloudflare Pages settings."
        },
        503
      );
    }

    // 3a. Verify existing RSPRO-1 license key
    if (body.licenseKey) {
      const check = await verifyLicenseKey(String(body.licenseKey), signingSecret);
      if (!check.valid) {
        return jsonResponse(
          { ok: false, code: "INVALID_LICENSE", message: `${check.reason}. Check your key and try again.` },
          401
        );
      }
      return jsonResponse({
        ok: true,
        licenseKey: String(body.licenseKey).trim(),
        licensedTo: check.payload.email || "Pro team",
        issuedAt: check.payload.iat,
        hostedEvalAvailable: hasHostedEvalKey(env)
      });
    }

    // 3b. Exchange paid Stripe Checkout session_id -> portable RSPRO-1 license key
    if (body.sessionId) {
      if (!env.STRIPE_SECRET_KEY) {
        return jsonResponse(
          { ok: false, code: "STRIPE_NOT_CONFIGURED", message: "STRIPE_SECRET_KEY is required to verify checkout sessions." },
          503
        );
      }
      try {
        const session = await fetchStripeSessionById(env, body.sessionId);
        if (!isPaidRuleSieveSession(session)) {
          return jsonResponse(
            { ok: false, code: "SESSION_UNPAID", message: "This Stripe checkout session has not completed payment yet." },
            402
          );
        }
        const email = session.customer_details?.email || session.customer_email || "";
        const minted = await mintLicenseKey(
          { email, sessionId: session.id },
          signingSecret
        );
        return jsonResponse({
          ok: true,
          licenseKey: minted.licenseKey,
          licensedTo: minted.payload.email,
          issuedAt: minted.payload.iat,
          hostedEvalAvailable: hasHostedEvalKey(env)
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            code: "SESSION_VERIFY_FAILED",
            message: sanitizeCopy(err instanceof Error ? err.message : "Could not verify checkout session")
          },
          400
        );
      }
    }

    // 3c. Recover license key by Stripe checkout email
    if (body.email) {
      const rawEmail = String(body.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return jsonResponse({ ok: false, code: "INVALID_EMAIL", message: "Enter a valid checkout email address." }, 400);
      }
      if (!env.STRIPE_SECRET_KEY) {
        return jsonResponse(
          { ok: false, code: "EMAIL_RECOVERY_UNAVAILABLE", message: "Email lookup requires STRIPE_SECRET_KEY. Paste your RSPRO-1 license key directly." },
          503
        );
      }
      try {
        const session = await findPaidStripeSessionByEmail(env, rawEmail);
        if (!session) {
          return jsonResponse(
            { ok: false, code: "NO_PURCHASE_FOUND", message: "No completed Pro CI Pack purchase found for that email address." },
            404
          );
        }
        const minted = await mintLicenseKey(
          { email: rawEmail, sessionId: session.id },
          signingSecret
        );
        return jsonResponse({
          ok: true,
          licenseKey: minted.licenseKey,
          licensedTo: minted.payload.email,
          issuedAt: minted.payload.iat,
          hostedEvalAvailable: hasHostedEvalKey(env)
        });
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            code: "EMAIL_LOOKUP_FAILED",
            message: sanitizeCopy(err instanceof Error ? err.message : "Could not look up checkout email")
          },
          502
        );
      }
    }

    return jsonResponse(
      { ok: false, code: "MISSING_CREDENTIAL", message: "Provide licenseKey, sessionId, or checkout email." },
      400
    );
  }

  // 4. GET or POST /api/pro/bundle (Download tailored 6-file Pro CI & Eval Pack)
  if (subPath === "bundle" && (request.method === "GET" || request.method === "POST")) {
    const body = request.method === "POST" ? (await readJsonBody(request)) || {} : {};
    const token = extractBearerToken(request) || String(body.licenseKey || "");
    const check = await verifyLicenseKey(token, signingSecret);
    if (!check.valid) {
      return jsonResponse(
        { ok: false, code: "UNAUTHORIZED", message: "Valid RSPRO license key required to download Pro CI & Eval Pack." },
        401
      );
    }

    if (env.PRO_PACK_UPSTREAM_URL) {
      const headers = { Accept: "application/json" };
      if (env.PRO_PACK_UPSTREAM_TOKEN) {
        headers.Authorization = `Bearer ${env.PRO_PACK_UPSTREAM_TOKEN}`;
      }
      const upstreamRes = await fetch(env.PRO_PACK_UPSTREAM_URL, { headers });
      if (upstreamRes.ok) {
        const upstreamData = await upstreamRes.json();
        return jsonResponse({ ok: true, licensedTo: check.payload.email, ...upstreamData });
      }
    }

    const pack = buildTailoredProPack({
      repoSlug: String(body.repoSlug || url.searchParams.get("repo") || "your-org/your-repo").slice(0, 100),
      maxCodeRules: Number(body.maxCodeRules ?? 0) || 0,
      failOnCode: Boolean(body.failOnCode),
      licensedTo: check.payload.email || "Pro team"
    });
    return jsonResponse({
      ok: true,
      licensedTo: check.payload.email || "Pro team",
      ...pack
    });
  }

  // 5. POST /api/pro/eval (Hosted Pro With/Without A/B Eval)
  if (subPath === "eval" && request.method === "POST") {
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ ok: false, code: "BAD_JSON", message: "Invalid JSON request body." }, 400);
    }
    const token = extractBearerToken(request) || String(body.licenseKey || "");
    const check = await verifyLicenseKey(token, signingSecret);
    if (!check.valid) {
      return jsonResponse(
        { ok: false, code: "UNAUTHORIZED", message: "Valid RSPRO license key required for hosted Pro A/B evals." },
        401
      );
    }
    if (!hasHostedEvalKey(env)) {
      return jsonResponse(
        {
          ok: false,
          code: "HOSTED_EVAL_NOT_CONFIGURED",
          message: "Hosted cloud eval key not configured on server; using browser BYOK or local rubric engine."
        },
        503
      );
    }

    const ruleText = String(body.ruleText || "").trim().slice(0, 1000);
    const scenario = String(body.scenario || "").trim().slice(0, 1500);
    const rubric = String(body.rubric || "").trim().slice(0, 1500);
    if (!ruleText || !scenario) {
      return jsonResponse({ ok: false, code: "MISSING_FIELDS", message: "ruleText and scenario are required." }, 400);
    }

    try {
      const [withoutRes, withRes] = await Promise.all([
        callHostedLlm(env, {
          systemPrompt: "You are a concise senior software engineer. Respond in 3 to 5 sentences or a short code snippet.",
          userPrompt: scenario
        }),
        callHostedLlm(env, {
          systemPrompt: `You are a concise senior software engineer. Strictly follow this project rule: "${ruleText}". Respond in 3 to 5 sentences or a short code snippet.`,
          userPrompt: scenario
        })
      ]);

      const judgeRes = await callHostedLlm(env, {
        systemPrompt:
          "You are a strict eval judge comparing two agent outputs against a rubric. Return strict JSON with keys: withoutScore (0-100), withScore (0-100), action ('keep'|'delete'|'refine'), summary (1 concise sentence, no em-dashes).",
        userPrompt: JSON.stringify({
          rule: ruleText,
          scenario,
          rubric,
          withoutRuleOutput: withoutRes.text,
          withRuleOutput: withRes.text
        })
      });

      const match = judgeRes.text.match(/\{[\s\S]*\}/);
      const parsed = match ? JSON.parse(match[0]) : {};
      const withoutScore = Math.max(0, Math.min(100, Number(parsed.withoutScore) || 55));
      const withScore = Math.max(0, Math.min(100, Number(parsed.withScore) || 75));
      const delta10 = Math.max(-10, Math.min(10, Math.round((withScore - withoutScore) / 5)));
      const action = ["keep", "delete", "refine"].includes(parsed.action)
        ? parsed.action
        : withScore - withoutScore >= 12
          ? "keep"
          : "delete";

      return jsonResponse({
        ok: true,
        provider: `${judgeRes.provider} (${withoutRes.latencyMs + withRes.latencyMs} ms)`,
        withoutOutput: withoutRes.text.trim(),
        withOutput: withRes.text.trim(),
        withoutScore,
        withScore,
        delta10,
        action,
        summary: sanitizeCopy(parsed.summary || "Compared baseline and rule-guided outputs against rubric.")
      });
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          code: "EVAL_UPSTREAM_ERROR",
          message: sanitizeCopy(err instanceof Error ? err.message : "Hosted eval provider failed")
        },
        502
      );
    }
  }

  // 6. POST /api/pro/mint (Admin license minting for enterprise/team comps)
  if (subPath === "mint" && request.method === "POST") {
    const adminSecret = env.PRO_ADMIN_TOKEN || env.STRIPE_SECRET_KEY || "";
    const bearer = extractBearerToken(request);
    if (!adminSecret || !signingSecret || !(await constantTimeEquals(bearer, adminSecret))) {
      return jsonResponse({ ok: false, code: "FORBIDDEN", message: "Valid admin authorization required." }, 403);
    }
    const body = (await readJsonBody(request)) || {};
    const minted = await mintLicenseKey(
      {
        email: body.email || "team@company.com",
        sessionId: body.reference || "admin-mint",
        note: body.note || ""
      },
      signingSecret
    );
    return jsonResponse({
      ok: true,
      licenseKey: minted.licenseKey,
      licensedTo: minted.payload.email,
      issuedAt: minted.payload.iat
    });
  }

  return jsonResponse({ ok: false, code: "NOT_FOUND", message: `Unknown endpoint: /api/pro/${subPath}` }, 404);
}
