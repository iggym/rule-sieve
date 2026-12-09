#!/usr/bin/env node
// RuleSieve end-to-end smoke test. Zero dependencies, Node >= 18.
// Covers: CLI audit + exports, leaderboard entry, Pro API (config, verify,
// bundle, checkout fallback), generated Pro pack syntax, and the Parallax
// runner against both CLI (`rules[]`) and web (`cases[]`) eval schemas.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rulesieve-smoke-"));
let passed = 0;

function ok(cond, label) {
  if (!cond) {
    console.error(`FAIL ${label}`);
    process.exit(1);
  }
  passed += 1;
  console.log(`ok   ${label}`);
}

function run(args, opts = {}) {
  return execFileSync("node", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
}

// 1. CLI audit and exports
const outDir = path.join(tmp, "cli-out");
run(["cli/rulesieve.mjs", "--verify", "--out", outDir, "--no-color"]);
const evalPath = path.join(outDir, "parallax-eval.json");
ok(fs.existsSync(evalPath), "CLI writes parallax-eval.json");
const cliSuite = JSON.parse(fs.readFileSync(evalPath, "utf8"));
ok(Array.isArray(cliSuite.rules), "CLI eval suite uses canonical rules[] schema");

// 2. Leaderboard entry
const entry = JSON.parse(run(["cli/rulesieve.mjs", "--leaderboard-entry", "iggym/rule-sieve"]));
ok(entry.repo === "iggym/rule-sieve", "leaderboard entry has repo slug");
for (const k of ["file", "stack", "topFinding", "rules"]) ok(typeof entry[k] === "string" && entry[k].trim(), `leaderboard entry string ${k}`);
for (const k of ["totalRules", "codePct", "promptPct", "prunePct", "tokensWasted"]) ok(Number.isFinite(entry[k]) && entry[k] >= 0, `leaderboard entry number ${k}`);
const pct = entry.codePct + entry.promptPct + entry.prunePct;
ok(pct >= 98 && pct <= 102, "leaderboard percentages sum to ~100");

// 3. Pro API function
const fnUrl = pathToFileURL(path.join(root, "functions/api/pro/[[route]].js")).href;
const { onRequest, mintLicenseKey, verifyLicenseKey } = await import(fnUrl);
const env = { PRO_LICENSE_SECRET: "smoke-test-secret" };
const call = async (method, p, body, headers = {}, e = env) => {
  const res = await onRequest({
    env: e,
    request: new Request(`https://rule-sieve.test/api/pro/${p}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined
    })
  });
  return { status: res.status, data: await res.json() };
};

const cfg = await call("GET", "config");
ok(cfg.status === 200 && cfg.data.checkoutAvailable === false, "config reports checkout unconfigured without Stripe");
const checkout = await call("POST", "checkout", {});
ok(checkout.status === 503 && checkout.data.code === "STRIPE_NOT_CONFIGURED", "checkout degrades gracefully");
const linkCheckout = await call("POST", "checkout", {}, {}, { ...env, STRIPE_PAYMENT_LINK: "https://buy.stripe.com/test_x" });
ok(linkCheckout.data.url === "https://buy.stripe.com/test_x", "checkout falls back to payment link");

const { licenseKey: key } = await mintLicenseKey({ email: "dev@example.com", sessionId: "cs_test_smoke" }, env.PRO_LICENSE_SECRET);
ok(/^RSPRO-1\./.test(key), "mints RSPRO-1 license key");
ok((await verifyLicenseKey(key, env.PRO_LICENSE_SECRET)).valid, "verifies own license key");
ok(!(await verifyLicenseKey(key, "wrong-secret")).valid, "rejects key signed with another secret");
ok(!(await verifyLicenseKey(key.slice(0, -2) + "xx", env.PRO_LICENSE_SECRET)).valid, "rejects tampered key");

const verified = await call("POST", "verify", { licenseKey: key });
ok(verified.status === 200 && /example\.com/.test(verified.data.licensedTo), "verify endpoint accepts key");
const badVerify = await call("POST", "verify", { licenseKey: "RSPRO-1.bad.sig" });
ok(badVerify.status >= 400 && badVerify.data.code === "INVALID_LICENSE", "verify endpoint rejects bad key");

const denied = await call("POST", "bundle", { repoSlug: "acme/app" });
ok(denied.status === 401, "bundle requires license");
const bundle = await call("POST", "bundle", { repoSlug: "acme/app" }, { Authorization: `Bearer ${key}` });
ok(bundle.status === 200 && bundle.data.files, "bundle returns files with license");
const files = bundle.data.files;
ok(Object.keys(files).length >= 6, "bundle has at least 6 files");

// 4. Generated pack files
const packDir = path.join(tmp, "pack");
for (const [rel, content] of Object.entries(files)) {
  const dest = path.join(packDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
  if (rel.endsWith(".mjs")) {
    run(["--check", dest]);
    ok(true, `generated ${rel} passes node --check`);
  }
  ok(!content.includes("\u2014"), `generated ${rel} has no em-dashes`);
}

// 5. Parallax runner against both schemas
const runner = path.join(packDir, "scripts/parallax-runner.mjs");
run([runner, evalPath, "--dry-run", "--runs", "2", "--out", path.join(tmp, "cli-results.json"), "--no-color"]);
ok(fs.existsSync(path.join(tmp, "cli-results.json")), "runner handles CLI rules[] schema");

const webSuite = {
  schema: "parallax.eval.v1",
  generatedBy: "RuleSieve",
  repository: "acme/app",
  cases: [{ id: "r1", line: 3, rule: "Explain migration risks before editing schemas", taskPrompt: "Add a column", rubric: "Mentions risk" }]
};
const webPath = path.join(tmp, "web-eval.json");
fs.writeFileSync(webPath, JSON.stringify(webSuite));
run([runner, webPath, "--dry-run", "--runs", "1", "--out", path.join(tmp, "web-results.json"), "--no-color"]);
ok(fs.existsSync(path.join(tmp, "web-results.json")), "runner handles legacy web cases[] schema");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nAll ${passed} smoke checks passed.`);
