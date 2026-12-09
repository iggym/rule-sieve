#!/usr/bin/env node
/**
 * RuleSieve Local CLI (cli/rulesieve.mjs)
 * Zero-dependency Node.js (>=18) ES module using Node built-ins only.
 *
 * Audits AGENTS.md, CLAUDE.md, .cursorrules, and .cursor/rules/* files against
 * real local repository configs (package.json, ESLint, Biome, tsconfig.json),
 * verifies generated checks against temporary failing fixtures, and outputs:
 *   - Terminal Enforcement Score & token waste breakdown
 *   - AGENTS.cleaned.md (or <name>.cleaned.<ext>)
 *   - Repo-accurate lint/check configs (ESLint flat/.eslintrc, Biome, Ruff, shell)
 *   - Runnable parallax-eval.json (3-5 test cases + grading rubric per judgment rule)
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import process from "node:process";
import { spawnSync } from "node:child_process";

const VERSION = "1.0.0";

/* --------------------------------------------------------------------------
   CLI Argument Parsing & Terminal Colors
   -------------------------------------------------------------------------- */
function parseArgs(argv) {
  const opts = {
    targets: [],
    repoDir: process.cwd(),
    verify: false,
    outDir: null,
    json: false,
    leaderboardEntry: null,
    failOnCode: false,
    maxCode: null,
    noColor: Boolean(process.env.NO_COLOR) || !process.stdout.isTTY,
    help: false,
    version: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "-v" || arg === "--version") {
      opts.version = true;
    } else if (arg === "--verify") {
      opts.verify = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--leaderboard-entry") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        opts.leaderboardEntry = next;
        i += 1;
      } else {
        opts.leaderboardEntry = "owner/repo";
      }
    } else if (arg.startsWith("--leaderboard-entry=")) {
      opts.leaderboardEntry = arg.slice("--leaderboard-entry=".length) || "owner/repo";
    } else if (arg === "--no-color") {
      opts.noColor = true;
    } else if (arg === "--fail-on-code") {
      opts.failOnCode = true;
    } else if (arg === "--max-code") {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        opts.maxCode = Number(next);
        i += 1;
      }
    } else if (arg.startsWith("--max-code=")) {
      opts.maxCode = Number(arg.slice("--max-code=".length));
    } else if (arg === "--out" || arg === "-o") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        opts.outDir = next;
        i += 1;
      } else {
        opts.outDir = "./rulesieve-out";
      }
    } else if (arg.startsWith("--out=")) {
      opts.outDir = arg.slice("--out=".length) || "./rulesieve-out";
    } else if (arg === "--repo" || arg === "-r") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        opts.repoDir = path.resolve(next);
        i += 1;
      }
    } else if (arg.startsWith("--repo=")) {
      opts.repoDir = path.resolve(arg.slice("--repo=".length));
    } else if (!arg.startsWith("-")) {
      opts.targets.push(arg);
    }
  }

  // If a single positional directory was passed, treat it as repoDir
  if (opts.targets.length === 1) {
    const resolved = path.resolve(opts.targets[0]);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      opts.repoDir = resolved;
      opts.targets = [];
    } else if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      // If --repo wasn't explicitly set, infer repoDir from nearest package.json/.git or file dir
      const inferred = findNearestRepoRoot(path.dirname(resolved));
      if (inferred) opts.repoDir = inferred;
    }
  }

  return opts;
}

function findNearestRepoRoot(startDir) {
  let dir = path.resolve(startDir);
  for (let depth = 0; depth < 8; depth += 1) {
    if (
      fs.existsSync(path.join(dir, "package.json")) ||
      fs.existsSync(path.join(dir, ".git")) ||
      fs.existsSync(path.join(dir, "biome.json")) ||
      fs.existsSync(path.join(dir, "tsconfig.json"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return startDir;
}

function createPainter(noColor) {
  const wrap = (code) => (str) => (noColor ? String(str) : `\x1b[${code}m${str}\x1b[0m`);
  return {
    bold: wrap("1"),
    dim: wrap("2"),
    green: wrap("32"),
    yellow: wrap("33"),
    red: wrap("31"),
    cyan: wrap("36"),
    magenta: wrap("35")
  };
}

function printHelp() {
  console.log(`RuleSieve CLI v${VERSION} - Turn agent prompt rules into verified code checks

Usage:
  node cli/rulesieve.mjs [file-or-dir] [options]

Options:
  --verify                       Generate temporary failing fixtures and execute local linters
                                 (ESLint, Biome, Ruff, ripgrep, or Node matcher) to verify checks
  --out, -o <dir>                Write cleaned rule file, check configs, parallax-eval.json,
                                 and rulesieve-report.json (default when flag omitted: ./rulesieve-out)
  --repo, -r <dir>               Target repository root to inspect for package.json / linter configs
  --json                         Output machine-readable JSON audit & verification report to stdout
  --leaderboard-entry <slug>     Emit a ready-to-paste leaderboard.json entry for owner/repo
  --fail-on-code                 Exit with code 1 if any deterministic lintable rules remain in prompts
  --max-code <N>                 Exit with code 1 if deterministic lintable rule count exceeds N
  --no-color                     Disable ANSI colors in terminal output
  -v, --version                  Show CLI version
  -h, --help                     Show this help message

Examples:
  node cli/rulesieve.mjs --verify
  node cli/rulesieve.mjs ./AGENTS.md
  node cli/rulesieve.mjs ./my-app --verify --out ./rulesieve-out
  node cli/rulesieve.mjs --leaderboard-entry owner/repo
  node cli/rulesieve.mjs --json --max-code 0`);
}

/* --------------------------------------------------------------------------
   Repository Environment Auto-Detection
   -------------------------------------------------------------------------- */
function readJsonSafe(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    // Strip simple // and /* */ comments for tsconfig.json / biome.jsonc
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(stripped);
  } catch (_err) {
    return null;
  }
}

function commandExists(cmd, cwd) {
  const res = spawnSync(cmd, ["--version"], {
    cwd,
    encoding: "utf8",
    timeout: 4000,
    stdio: ["ignore", "pipe", "pipe"]
  });
  if (res.error || res.status !== 0) return null;
  const firstLine = `${res.stdout || ""}${res.stderr || ""}`.trim().split(/\r?\n/)[0] || "";
  return firstLine.trim();
}

function resolveLocalBin(repoDir, binName) {
  const ext = process.platform === "win32" ? ".cmd" : "";
  const localPath = path.join(repoDir, "node_modules", ".bin", `${binName}${ext}`);
  if (fs.existsSync(localPath)) {
    const ver = commandExists(localPath, repoDir);
    if (ver !== null) return { cmd: localPath, source: "local", version: ver };
  }
  const globalVer = commandExists(binName, repoDir);
  if (globalVer !== null) {
    return { cmd: binName, source: "path", version: globalVer };
  }
  return null;
}

function detectRepoEnvironment(repoDir) {
  const env = {
    repoDir,
    repoName: path.basename(repoDir),
    packageJson: null,
    moduleType: "commonjs",
    dependencies: {},
    scripts: {},
    eslint: {
      detected: false,
      mode: "flat", // "flat" | "legacy"
      configFile: null,
      versionSpec: null,
      hasTsPlugin: false,
      bin: null
    },
    biome: {
      detected: false,
      configFile: null,
      versionSpec: null,
      bin: null
    },
    typescript: {
      detected: false,
      configFile: null,
      strict: false,
      noImplicitAny: false,
      hasPaths: false
    },
    python: {
      detected: false,
      configFile: null,
      ruffBin: null
    },
    ripgrep: {
      bin: null
    },
    ruleFiles: []
  };

  // 1. package.json
  const pkgPath = path.join(repoDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    const pkg = readJsonSafe(pkgPath);
    if (pkg) {
      env.packageJson = "package.json";
      if (pkg.name) env.repoName = pkg.name;
      if (pkg.type === "module") env.moduleType = "module";
      env.dependencies = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {})
      };
      env.scripts = pkg.scripts || {};
      if (env.dependencies.eslint) {
        env.eslint.detected = true;
        env.eslint.versionSpec = env.dependencies.eslint;
      }
      if (
        env.dependencies["@typescript-eslint/eslint-plugin"] ||
        env.dependencies["typescript-eslint"]
      ) {
        env.eslint.hasTsPlugin = true;
      }
      if (env.dependencies["@biomejs/biome"]) {
        env.biome.detected = true;
        env.biome.versionSpec = env.dependencies["@biomejs/biome"];
      }
      if (env.dependencies.typescript) {
        env.typescript.detected = true;
      }
      if (pkg.eslintConfig) {
        env.eslint.detected = true;
        env.eslint.mode = "legacy";
        env.eslint.configFile = "package.json#eslintConfig";
      }
    }
  }

  // 2. ESLint config files (flat vs legacy)
  const flatConfigs = [
    "eslint.config.mjs",
    "eslint.config.js",
    "eslint.config.cjs",
    "eslint.config.ts"
  ];
  const legacyConfigs = [
    ".eslintrc.json",
    ".eslintrc.js",
    ".eslintrc.cjs",
    ".eslintrc.yml",
    ".eslintrc.yaml",
    ".eslintrc"
  ];

  for (const file of flatConfigs) {
    if (fs.existsSync(path.join(repoDir, file))) {
      env.eslint.detected = true;
      env.eslint.mode = "flat";
      env.eslint.configFile = file;
      break;
    }
  }
  if (!env.eslint.configFile) {
    for (const file of legacyConfigs) {
      if (fs.existsSync(path.join(repoDir, file))) {
        env.eslint.detected = true;
        env.eslint.mode = "legacy";
        env.eslint.configFile = file;
        break;
      }
    }
  }

  // Infer ESLint major version mode if eslint is installed without a config yet
  if (env.eslint.versionSpec && !env.eslint.configFile) {
    const majorMatch = String(env.eslint.versionSpec).match(/(\d+)/);
    if (majorMatch && Number(majorMatch[1]) < 9) {
      env.eslint.mode = "legacy";
    }
  }

  // 3. Biome config
  for (const file of ["biome.json", "biome.jsonc"]) {
    if (fs.existsSync(path.join(repoDir, file))) {
      env.biome.detected = true;
      env.biome.configFile = file;
      break;
    }
  }

  // 4. TypeScript config
  const tsconfigPath = path.join(repoDir, "tsconfig.json");
  if (fs.existsSync(tsconfigPath)) {
    env.typescript.detected = true;
    env.typescript.configFile = "tsconfig.json";
    const tsCfg = readJsonSafe(tsconfigPath);
    if (tsCfg && tsCfg.compilerOptions) {
      env.typescript.strict = Boolean(tsCfg.compilerOptions.strict);
      env.typescript.noImplicitAny =
        Boolean(tsCfg.compilerOptions.noImplicitAny) || Boolean(tsCfg.compilerOptions.strict);
      env.typescript.hasPaths = Boolean(
        tsCfg.compilerOptions.paths && Object.keys(tsCfg.compilerOptions.paths).length > 0
      );
    }
  }

  // 5. Python / Ruff config
  for (const file of ["pyproject.toml", "ruff.toml", ".ruff.toml", "requirements.txt"]) {
    if (fs.existsSync(path.join(repoDir, file))) {
      env.python.detected = true;
      env.python.configFile = file;
      break;
    }
  }

  // 6. Local/PATH verifier binaries
  env.eslint.bin = resolveLocalBin(repoDir, "eslint");
  env.biome.bin = resolveLocalBin(repoDir, "biome");
  env.python.ruffBin = resolveLocalBin(repoDir, "ruff");
  env.ripgrep.bin = resolveLocalBin(repoDir, "rg");

  if (env.eslint.bin) {
    const majorMatch = env.eslint.bin.version.match(/v?(\d+)\./);
    if (majorMatch && Number(majorMatch[1]) < 9 && !env.eslint.configFile) {
      env.eslint.mode = "legacy";
    }
  }

  // 7. Discover agent rule files
  const rootRuleCandidates = [
    "AGENTS.md",
    "CLAUDE.md",
    ".claude/CLAUDE.md",
    ".cursorrules",
    ".windsurfrules",
    ".clinerules",
    "GEMINI.md",
    ".github/copilot-instructions.md"
  ];
  for (const rel of rootRuleCandidates) {
    const full = path.join(repoDir, rel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      env.ruleFiles.push(rel);
    }
  }

  for (const ruleDirRel of [path.join(".cursor", "rules"), ".clinerules"]) {
    const dirFull = path.join(repoDir, ruleDirRel);
    if (fs.existsSync(dirFull) && fs.statSync(dirFull).isDirectory()) {
      const entries = fs.readdirSync(dirFull).sort();
      for (const entry of entries) {
        if (/\.(mdc|md|txt)$/i.test(entry)) {
          env.ruleFiles.push(path.join(ruleDirRel, entry));
        }
      }
    }
  }

  return env;
}

/* --------------------------------------------------------------------------
   Rule Parser & Deterministic Classifier
   -------------------------------------------------------------------------- */
function estimateTokens(text) {
  return Math.max(4, Math.ceil(String(text || "").trim().length / 4));
}

function extractBackticked(text) {
  const matches = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    matches.push(m[1].trim());
  }
  return matches;
}

function parseRuleFile(content) {
  const lines = content.split(/\r?\n/);
  const rules = [];
  let inCodeBlock = false;
  let inFrontmatter = false;
  let currentHeading = "General";

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (i === 0 && trimmed === "---") {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === "---") inFrontmatter = false;
      continue;
    }
    if (trimmed.startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock || !trimmed) continue;

    if (/^#{1,6}\s+/.test(trimmed)) {
      currentHeading = trimmed.replace(/^#{1,6}\s+/, "").trim();
      continue;
    }

    // Bullet item, numbered item, or explicit imperative sentence
    const bulletMatch = trimmed.match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
    const isImperative =
      !bulletMatch &&
      trimmed.length >= 18 &&
      /^(?:Never|Always|Do not|Don't|Avoid|Use|Keep|Remove|Require|Prefer|Ensure|Forbid|Disallow|Enforce|Zero|No)\b/i.test(
        trimmed
      );

    if (!bulletMatch && !isImperative) continue;

    const text = (bulletMatch ? bulletMatch[1] : trimmed).trim();
    if (text.length < 10) continue;

    // Strip bold prefix labels like "**Frontend:** ..." cleanly while keeping meaning
    const cleanText = text.replace(/\*\*/g, "").trim();

    rules.push({
      id: `r-${i + 1}`,
      line: i + 1,
      heading: currentHeading,
      raw,
      text,
      cleanText,
      tokens: estimateTokens(cleanText)
    });
  }

  return rules;
}

const PRUNE_PATTERNS = [
  /write clean,?\s*(readable|maintainable|bug-free|accessible|idiomatic)?/i,
  /follow\s+(modern\s+)?best practices/i,
  /make sure there are no bugs/i,
  /think step by step/i,
  /keep code\s+dry\b/i,
  /be helpful\b/i,
  /do not introduce bugs/i,
  /write production[- ]ready code/i
];

function classifyRule(rule, env, seenNormalized) {
  const t = rule.cleanText;
  const backticks = extractBackticked(rule.text);
  const normKey = t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  // 1. Exact duplicate rule -> prune
  if (seenNormalized.has(normKey)) {
    return {
      ...rule,
      verdict: "prune",
      category: "DUPLICATE",
      categoryLabel: "Duplicate directive",
      rationale: "Exact duplicate of an earlier instruction in this file; remove to save prompt tokens.",
      check: null
    };
  }
  seenNormalized.add(normKey);

  // 2. Generic platitude / fluff -> prune
  if (PRUNE_PATTERNS.some((re) => re.test(t)) && t.length < 120 && !/`[^`]+`/.test(rule.text)) {
    return {
      ...rule,
      verdict: "prune",
      category: "FLUFF",
      categoryLabel: "Generic platitude",
      rationale: "Generic reminder models already follow by default; wastes tokens on every agent run.",
      check: null
    };
  }

  // 3. Deterministic CODE checks

  // 3a. Banned module / package import
  if (/(?:never|do not|don't|avoid|forbid|disallow)\s+import(?:ing)?\b/i.test(t)) {
    const bannedPath =
      backticks.find((b) => /[/@a-z0-9._-]+/i.test(b) && b !== "../../../") ||
      (t.match(/from\s+["']?([@a-z0-9._/-]+)["']?/i) || [])[1] ||
      (t.match(/import\s+["']?([@a-z0-9._/-]+)["']?/i) || [])[1];

    const isRelativeParent = /\.\.\/\.\.\//.test(t) || /relative parent imports?/i.test(t);
    if (isRelativeParent) {
      return {
        ...rule,
        verdict: "code",
        category: "IMPORT",
        categoryLabel: "Import boundary",
        rationale: "Deep relative parent imports can be blocked deterministically by ESLint no-restricted-imports.",
        check: {
          kind: "eslint",
          eslintRuleId: "no-restricted-imports",
          eslintRuleValue: ["error", { patterns: ["../../*", "../../../*"] }],
          biomeRule: null,
          rgPattern: "from\\s+[\"']\\.\\.\\/\\.\\.\\/",
          fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
          fixtureExt: ".js",
          fixtureContent: 'import { secret } from "../../../lib/secret";\nexport const x = secret;\n',
          description: "Disallow deep relative parent imports (../../ or ../../../)"
        }
      };
    }

    if (bannedPath) {
      const isPythonImport = env.python.detected && !env.packageJson && !bannedPath.startsWith("@");
      const safePat = bannedPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return {
        ...rule,
        verdict: "code",
        category: "IMPORT",
        categoryLabel: "Import boundary",
        rationale: `Import ban on "${bannedPath}" is deterministic and should fail lint/CI rather than live in prompts.`,
        check: isPythonImport
          ? {
              kind: "pattern",
              eslintRuleId: null,
              biomeRule: null,
              ruffCode: "TID251",
              rgPattern: `(?:from|import)\\s+${safePat.replace(/\//g, "[./]")}`,
              fileGlobs: ["*.py"],
              fixtureExt: ".py",
              fixtureContent: `from ${bannedPath.replace(/\//g, ".")} import client\n`,
              description: `Ban imports from ${bannedPath}`
            }
          : {
              kind: "eslint",
              eslintRuleId: "no-restricted-imports",
              eslintRuleValue: ["error", { paths: [{ name: bannedPath, message: rule.cleanText }] }],
              biomeRule: null,
              rgPattern: `from\\s+["']${safePat}`,
              fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
              fixtureExt: ".js",
              fixtureContent: `import { forbidden } from "${bannedPath}";\nexport const value = forbidden;\n`,
              description: `Ban imports from ${bannedPath}`
            }
      };
    }
  }

  // 3b. Relative parent imports phrased without "import" verb first
  if (/\.\.\/\.\.\//.test(t) && /relative|import|alias/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "IMPORT",
      categoryLabel: "Import boundary",
      rationale: "Relative parent traversal imports are caught cleanly by ESLint no-restricted-imports.",
      check: {
        kind: "eslint",
        eslintRuleId: "no-restricted-imports",
        eslintRuleValue: ["error", { patterns: ["../../*", "../../../*"] }],
        biomeRule: null,
        rgPattern: "from\\s+[\"']\\.\\.\\/\\.\\.\\/",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: 'import { util } from "../../../utils/helper";\nexport const out = util;\n',
        description: "Disallow deep relative parent imports"
      }
    };
  }

  // 3c. console.log ban
  if (/console\.log/i.test(t) && /(?:never|no|remove|avoid|do not|don't|disallow)/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Runtime hygiene",
      rationale: "console.log statements are enforced with zero ambiguity by ESLint no-console or Biome noConsole.",
      check: {
        kind: "eslint",
        eslintRuleId: "no-console",
        eslintRuleValue: ["error", { allow: ["warn", "error"] }],
        biomeRule: { group: "suspicious", name: "noConsole", value: "error" },
        rgPattern: "console\\.log\\(",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: 'export function run(x) {\n  console.log("debug", x);\n  return x;\n}\n',
        description: "Disallow console.log calls"
      }
    };
  }

  // 3d. var ban
  if (/(?:never|no|avoid|do not|don't)\s+use\s+`?var\b/i.test(t) || /`var`\s+instead/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Variable declaration",
      rationale: "Banning var is a built-in ESLint (no-var) and Biome (style/noVar) rule.",
      check: {
        kind: "eslint",
        eslintRuleId: "no-var",
        eslintRuleValue: "error",
        biomeRule: { group: "style", name: "noVar", value: "error" },
        rgPattern: "\\bvar\\s+[a-zA-Z_$]",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: "var count = 1;\nexport default count;\n",
        description: "Disallow var declarations"
      }
    };
  }

  // 3e. prefer-const
  if (/(?:always\s+use|prefer)\s+`?const`?\s+(?:instead\s+of|over)\s+`?let/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "FORMAT",
      categoryLabel: "Variable immutability",
      rationale: "Enforcing const for non-reassigned bindings is handled automatically by prefer-const / useConst.",
      check: {
        kind: "eslint",
        eslintRuleId: "prefer-const",
        eslintRuleValue: "error",
        biomeRule: { group: "style", name: "useConst", value: "error" },
        rgPattern: "\\blet\\s+[a-zA-Z_$][\\w$]*\\s*=",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: "export function greet() {\n  let name = 'RuleSieve';\n  return name;\n}\n",
        description: "Require const for variables that are never reassigned"
      }
    };
  }

  // 3f. Strict equality === vs ==
  if (/(?:strict\s+equality|===.*==|disallow\s+`?==)/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Equality safety",
      rationale: "Strict equality is a core ESLint (eqeqeq) and Biome (noDoubleEquals) rule.",
      check: {
        kind: "eslint",
        eslintRuleId: "eqeqeq",
        eslintRuleValue: ["error", "always"],
        biomeRule: { group: "suspicious", name: "noDoubleEquals", value: "error" },
        rgPattern: "[^=!]==[^=]",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: "export function isZero(n) {\n  return n == 0;\n}\n",
        description: "Require strict equality (=== / !==)"
      }
    };
  }

  // 3g. eval() ban (avoid false positives on "eval suite" / "eval harness" / "node:fs")
  if (
    (/(?:`eval(?:\(\))?`|\beval\s*\(\s*\))/i.test(rule.text) &&
      /\b(?:never|no|do not|don't|avoid|forbid|disallow)\b/i.test(t)) ||
    /\b(?:never|do not|don't|avoid|forbid|disallow)\s+(?:use|call)\s+`?eval\b/i.test(t)
  ) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Security check",
      rationale: "eval() usage is caught deterministically by ESLint no-eval and Biome noGlobalEval.",
      check: {
        kind: "eslint",
        eslintRuleId: "no-eval",
        eslintRuleValue: "error",
        biomeRule: { group: "security", name: "noGlobalEval", value: "error" },
        rgPattern: "\\beval\\s*\\(",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: 'export function calc(expr) {\n  return eval(expr);\n}\n',
        description: "Disallow eval()"
      }
    };
  }

  // 3h. TypeScript `any` ban
  if (
    (/(?:never|no|avoid|do not|don't|disallow)\s+(?:use\s+)?`?any`?\b/i.test(t) ||
      /disallow\s+`?Any`?/i.test(t)) &&
    !/any\s+(?:other|file|change|destructive|public)/i.test(t)
  ) {
    const isPythonAny = /\bpython|ruff|mypy|type annotations\b/i.test(t) || (env.python.detected && !env.typescript.detected);
    return {
      ...rule,
      verdict: "code",
      category: "TS",
      categoryLabel: isPythonAny ? "Python typing" : "TypeScript safety",
      rationale: isPythonAny
        ? "Disallowing typing.Any is enforced deterministically by Ruff ANN401 / mypy."
        : "Banning explicit any is enforced by @typescript-eslint/no-explicit-any or Biome noExplicitAny.",
      check: isPythonAny
        ? {
            kind: "ruff",
            ruffCode: "ANN401",
            rgPattern: ":\\s*Any\\b|->\\s*Any\\b",
            fileGlobs: ["*.py"],
            fixtureExt: ".py",
            fixtureContent: "from typing import Any\n\ndef parse(payload: Any) -> Any:\n    return payload\n",
            description: "Disallow typing.Any in Python signatures"
          }
        : {
            kind: env.biome.detected ? "biome" : env.eslint.hasTsPlugin ? "eslint-ts" : "pattern",
            eslintRuleId: "@typescript-eslint/no-explicit-any",
            eslintRuleValue: "error",
            biomeRule: { group: "suspicious", name: "noExplicitAny", value: "error" },
            rgPattern: ":\\s*any\\b|as\\s+any\\b|<any>",
            fileGlobs: ["*.ts", "*.tsx"],
            fixtureExt: ".ts",
            fixtureContent: "export function parseInput(payload: any): any {\n  return payload;\n}\n",
            description: "Disallow explicit TypeScript any"
          }
    };
  }

  // 3i. @ts-ignore / @ts-expect-error ban
  if (/@ts-ignore|@ts-expect-error/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "TS",
      categoryLabel: "TypeScript safety",
      rationale: "Type suppression comments are caught deterministically by @typescript-eslint/ban-ts-comment or Biome.",
      check: {
        kind: env.biome.detected ? "biome" : env.eslint.hasTsPlugin ? "eslint-ts" : "pattern",
        eslintRuleId: "@typescript-eslint/ban-ts-comment",
        eslintRuleValue: ["error", { "ts-ignore": true }],
        biomeRule: { group: "suspicious", name: "noTsIgnore", value: "error" },
        rgPattern: "@ts-ignore\\b",
        fileGlobs: ["*.ts", "*.tsx"],
        fixtureExt: ".ts",
        fixtureContent: "// @ts-ignore\nexport const broken: number = 'oops';\n",
        description: "Disallow @ts-ignore comments"
      }
    };
  }

  // 3j. dangerouslySetInnerHTML / innerHTML XSS ban
  if (/dangerouslySetInnerHTML|\binnerHTML\b/i.test(t)) {
    const usesReactProp = /dangerouslySetInnerHTML/i.test(t);
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "DOM security",
      rationale: "Raw HTML injection sinks should be blocked statically in CI and Biome/ESLint.",
      check: {
        kind: usesReactProp ? (env.biome.detected ? "biome" : "pattern") : "eslint",
        eslintRuleId: usesReactProp ? null : "no-restricted-properties",
        eslintRuleValue: usesReactProp
          ? null
          : ["error", { property: "innerHTML", message: "Avoid raw innerHTML assignment; use textContent or DOM nodes." }],
        biomeRule: usesReactProp
          ? { group: "security", name: "noDangerouslySetInnerHtml", value: "error" }
          : null,
        rgPattern: usesReactProp ? "dangerouslySetInnerHTML" : "\\.innerHTML\\s*=",
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: usesReactProp ? ".jsx" : ".js",
        fixtureContent: usesReactProp
          ? "export function Bio({ html }) {\n  return <div dangerouslySetInnerHTML={{ __html: html }} />;\n}\n"
          : "export function renderNote(el, html) {\n  el.innerHTML = html;\n}\n",
        description: usesReactProp ? "Disallow dangerouslySetInnerHTML" : "Disallow direct innerHTML writes"
      }
    };
  }

  // 3k. CSS rules: transition: all, 100vw, !important
  if (/transition:\s*all/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "CSS",
      categoryLabel: "CSS animation hygiene",
      rationale: "Banning transition: all is a 100% deterministic CSS check.",
      check: {
        kind: "pattern",
        eslintRuleId: null,
        biomeRule: null,
        rgPattern: "transition\\s*:\\s*all\\b",
        fileGlobs: ["*.css", "*.html", "*.scss"],
        fixtureExt: ".css",
        fixtureContent: ".btn {\n  transition: all 200ms ease;\n}\n",
        description: "Disallow CSS transition: all"
      }
    };
  }

  if (/\b100vw\b/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "CSS",
      categoryLabel: "CSS layout safety",
      rationale: "Checking for 100vw prevents horizontal scrollbar overflow deterministically.",
      check: {
        kind: "pattern",
        eslintRuleId: null,
        biomeRule: null,
        rgPattern: "\\b100vw\\b",
        fileGlobs: ["*.css", "*.html", "*.scss"],
        fixtureExt: ".css",
        fixtureContent: ".drawer {\n  width: 100vw;\n}\n",
        description: "Disallow 100vw width values"
      }
    };
  }

  if (/!important/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "CSS",
      categoryLabel: "CSS specificity",
      rationale: "Flagging !important overrides is deterministic via Stylelint or CI pattern scan.",
      check: {
        kind: "pattern",
        eslintRuleId: null,
        biomeRule: { group: "complexity", name: "noImportantStyles", value: "error" },
        rgPattern: "!important\\b",
        fileGlobs: ["*.css", "*.scss"],
        fixtureExt: ".css",
        fixtureContent: ".card {\n  padding: 12px !important;\n}\n",
        description: "Disallow CSS !important overrides"
      }
    };
  }

  // 3l. Em-dashes / spaced en-dashes in UI copy (like AGENTS.md in this repo!)
  if (/em-dash|en-dash/i.test(t) && /\b(?:zero|no|never|avoid|disallow)\b/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "FORMAT",
      categoryLabel: "Copy hygiene",
      rationale: "Checking UI files for em-dashes or spaced en-dashes is deterministic via CI regex check.",
      check: {
        kind: "pattern",
        eslintRuleId: null,
        biomeRule: null,
        rgPattern: "\u2014|&mdash;| \u2013 |&ndash;",
        fileGlobs: ["*.html", "*.jsx", "*.tsx"],
        fixtureExt: ".html",
        fixtureContent: "<p>Fast setup \u2014 zero config required.</p>\n",
        description: "Disallow em-dashes and spaced en-dashes in UI copy"
      }
    };
  }

  // 3m. Python print() / os.system / SQL f-strings
  if (/\bprint\s*\(/i.test(t) && /\b(?:never|no|remove|avoid|do not|don't)\b/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Python logging hygiene",
      rationale: "Ruff T201 enforces zero stray print() calls in Python modules.",
      check: {
        kind: "ruff",
        ruffCode: "T201",
        rgPattern: "\\bprint\\s*\\(",
        fileGlobs: ["*.py"],
        fixtureExt: ".py",
        fixtureContent: 'def handler(user_id: str) -> None:\n    print("debug:", user_id)\n',
        description: "Disallow print() calls in Python modules"
      }
    };
  }

  if (/os\.system|shell\s*=\s*True/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "Shell security",
      rationale: "Ruff S602/S605 blocks os.system and subprocess shell=True deterministically.",
      check: {
        kind: "ruff",
        ruffCode: "S605",
        rgPattern: "os\\.system\\s*\\(|shell\\s*=\\s*True",
        fileGlobs: ["*.py"],
        fixtureExt: ".py",
        fixtureContent: 'import os\n\ndef cleanup(path: str) -> None:\n    os.system(f"rm -rf {path}")\n',
        description: "Disallow os.system and shell=True"
      }
    };
  }

  if (/sql.*f-string|f-string.*sql/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "JS_SAFETY",
      categoryLabel: "SQL injection safety",
      rationale: "Ruff S608 detects interpolated SQL f-strings deterministically.",
      check: {
        kind: "ruff",
        ruffCode: "S608",
        rgPattern: "f[\"']\\s*(?:SELECT|INSERT|UPDATE|DELETE)\\b",
        fileGlobs: ["*.py"],
        fixtureExt: ".py",
        fixtureContent: 'def find_user(email: str) -> str:\n    return f"SELECT * FROM users WHERE email = \'{email}\'"\n',
        description: "Disallow SQL queries constructed with f-strings"
      }
    };
  }

  // 3n. Hardcoded secrets / .env
  if (/\.env\b|hardcoded\s+`?(?:API_KEY|secret|token|credential)/i.test(t)) {
    return {
      ...rule,
      verdict: "code",
      category: "SECRETS",
      categoryLabel: "Secret scanning",
      rationale: "Hardcoded API keys and secrets belong in pre-commit/CI scanners, not prompt instructions.",
      check: {
        kind: "pattern",
        eslintRuleId: null,
        biomeRule: null,
        rgPattern: "(?:API_KEY|SECRET_KEY|TOKEN)\\s*=\\s*[\"'][A-Za-z0-9_\\-]{8,}[\"']",
        fileGlobs: ["*.js", "*.ts", "*.py", "*.env*"],
        fixtureExt: ".js",
        fixtureContent: 'export const API_KEY = "sk_live_example_1234567890";\n',
        description: "Block hardcoded API_KEY / secret literals"
      }
    };
  }

  // 3o. Line length / file length / import sorting / formatting
  const maxLinesMatch = t.match(/under\s+(\d+)\s+lines/i);
  if (maxLinesMatch) {
    const limit = Number(maxLinesMatch[1]);
    return {
      ...rule,
      verdict: "code",
      category: "FORMAT",
      categoryLabel: "File size limit",
      rationale: `Max line count (${limit}) is enforced deterministically by ESLint max-lines.`,
      check: {
        kind: "eslint",
        eslintRuleId: "max-lines",
        eslintRuleValue: ["error", { max: limit, skipBlankLines: true, skipComments: true }],
        biomeRule: null,
        rgPattern: null,
        fileGlobs: ["*.js", "*.jsx", "*.ts", "*.tsx"],
        fixtureExt: ".js",
        fixtureContent: Array.from({ length: limit + 4 }, (_, idx) => `export const line_${idx} = ${idx};`).join("\n") + "\n",
        description: `Keep files under ${limit} lines`
      }
    };
  }

  const maxCharsMatch = t.match(/line length\s+under\s+(\d+)/i);
  if (maxCharsMatch) {
    const limit = Number(maxCharsMatch[1]);
    const isPy = /ruff|python/i.test(t) || (env.python.detected && !env.packageJson);
    return {
      ...rule,
      verdict: "code",
      category: "FORMAT",
      categoryLabel: "Line width",
      rationale: `Max line width (${limit} chars) belongs in formatter/linter config, not agent prompts.`,
      check: isPy
        ? {
            kind: "ruff",
            ruffCode: "E501",
            rgPattern: `.{${limit + 1},}`,
            fileGlobs: ["*.py"],
            fixtureExt: ".py",
            fixtureContent: `MESSAGE = "${"x".repeat(limit + 12)}"\n`,
            description: `Enforce max line length of ${limit} characters`
          }
        : {
            kind: "eslint",
            eslintRuleId: "max-len",
            eslintRuleValue: ["error", { code: limit }],
            biomeRule: null,
            rgPattern: `.{${limit + 1},}`,
            fileGlobs: ["*.js", "*.ts"],
            fixtureExt: ".js",
            fixtureContent: `export const message = "${"x".repeat(limit + 12)}";\n`,
            description: `Enforce max line length of ${limit} characters`
          }
    };
  }

  if (/sort imports|unused imports/i.test(t)) {
    const isPy = /ruff|python/i.test(t) || (env.python.detected && !env.packageJson);
    return {
      ...rule,
      verdict: "code",
      category: "FORMAT",
      categoryLabel: "Import hygiene",
      rationale: "Unused and unsorted imports are fixed automatically by Ruff/ESLint/Biome.",
      check: isPy
        ? {
            kind: "ruff",
            ruffCode: "F401",
            rgPattern: "^import\\s+unused_module",
            fileGlobs: ["*.py"],
            fixtureExt: ".py",
            fixtureContent: "import os\nimport json\n\ndef ok() -> int:\n    return 1\n",
            description: "Remove unused imports and sort import blocks"
          }
        : {
            kind: "eslint",
            eslintRuleId: "no-unused-vars",
            eslintRuleValue: "error",
            biomeRule: { group: "correctness", name: "noUnusedImports", value: "error" },
            rgPattern: "^import\\s+\\{\\s*unused",
            fileGlobs: ["*.js", "*.ts"],
            fixtureExt: ".js",
            fixtureContent: 'import { unusedHelper } from "./helper";\nexport const ok = 1;\n',
            description: "Disallow unused imports and variables"
          }
    };
  }

  // 4. Default: genuine judgment rule -> keep in prompt + build Parallax eval suite
  return {
    ...rule,
    verdict: "eval",
    category: "JUDGMENT",
    categoryLabel: "Architectural & product judgment",
    rationale: "Requires domain tradeoffs or human/model judgment; keep in cleaned prompt and verify with Parallax evals.",
    check: null
  };
}

function auditRuleContent(content, env) {
  const parsed = parseRuleFile(content);
  const seenNormalized = new Set();
  const rules = parsed.map((r) => classifyRule(r, env, seenNormalized));

  const codeRules = rules.filter((r) => r.verdict === "code");
  const evalRules = rules.filter((r) => r.verdict === "eval");
  const pruneRules = rules.filter((r) => r.verdict === "prune");

  const totalRules = rules.length;
  const codePct = totalRules > 0 ? Math.round((codeRules.length / totalRules) * 100) : 0;
  const evalPct = totalRules > 0 ? Math.round((evalRules.length / totalRules) * 100) : 0;
  const prunePct = totalRules > 0 ? Math.max(0, 100 - codePct - evalPct) : 0;
  const removablePct = totalRules > 0 ? Math.round(((codeRules.length + pruneRules.length) / totalRules) * 100) : 0;
  const tokensWastedPerRun = [...codeRules, ...pruneRules].reduce((sum, r) => sum + r.tokens, 0);
  const tokensTotalPerRun = rules.reduce((sum, r) => sum + r.tokens, 0);

  return {
    totalRules,
    codeCount: codeRules.length,
    evalCount: evalRules.length,
    pruneCount: pruneRules.length,
    codePct,
    promptPct: evalPct,
    prunePct,
    enforcementScore: removablePct,
    tokensWastedPerRun,
    tokensWastedPer1kRuns: tokensWastedPerRun * 1000,
    tokensTotalPerRun,
    rules
  };
}

/* --------------------------------------------------------------------------
   Local Linter Verification Against Temporary Failing Fixtures (--verify)
   -------------------------------------------------------------------------- */
function runEslintVerification(tmpDir, rule, env) {
  const bin = env.eslint.bin;
  if (!bin || !rule.check.eslintRuleId) return null;
  if (rule.check.eslintRuleId.startsWith("@typescript-eslint/") && !env.eslint.hasTsPlugin) {
    return null;
  }

  const fixtureFile = path.join(tmpDir, `fixture-${rule.id}${rule.check.fixtureExt || ".js"}`);
  fs.writeFileSync(fixtureFile, rule.check.fixtureContent, "utf8");

  const majorMatch = bin.version.match(/v?(\d+)\./);
  const isFlat = !majorMatch || Number(majorMatch[1]) >= 9;

  let args;
  if (isFlat) {
    const cfgFile = path.join(tmpDir, `eslint.config.${rule.id}.mjs`);
    const cfgContent = `export default [\n  {\n    files: ["**/*.js", "**/*.jsx", "**/*.mjs"],\n    languageOptions: { ecmaVersion: 2022, sourceType: "module" },\n    rules: {\n      ${JSON.stringify(rule.check.eslintRuleId)}: ${JSON.stringify(rule.check.eslintRuleValue)}\n    }\n  }\n];\n`;
    fs.writeFileSync(cfgFile, cfgContent, "utf8");
    args = ["--no-ignore", "--config", cfgFile, fixtureFile];
  } else {
    const cfgFile = path.join(tmpDir, `.eslintrc.${rule.id}.json`);
    const cfgContent = JSON.stringify(
      {
        root: true,
        env: { es2022: true, browser: true, node: true },
        parserOptions: { ecmaVersion: 2022, sourceType: "module" },
        rules: {
          [rule.check.eslintRuleId]: rule.check.eslintRuleValue
        }
      },
      null,
      2
    );
    fs.writeFileSync(cfgFile, cfgContent, "utf8");
    args = ["--no-eslintrc", "--no-ignore", "-c", cfgFile, fixtureFile];
  }

  const res = spawnSync(bin.cmd, args, {
    cwd: tmpDir,
    encoding: "utf8",
    timeout: 10000
  });

  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  const caughtRule = res.status !== 0 && combined.includes(rule.check.eslintRuleId);
  if (caughtRule) {
    return {
      verified: true,
      engine: `eslint (${bin.source})`,
      ruleId: rule.check.eslintRuleId,
      detail: `ESLint failed fixture with ${rule.check.eslintRuleId}`
    };
  }
  return null;
}

function runBiomeVerification(tmpDir, rule, env) {
  const bin = env.biome.bin;
  if (!bin || !rule.check.biomeRule) return null;

  const subDir = path.join(tmpDir, `biome-${rule.id}`);
  fs.mkdirSync(subDir, { recursive: true });

  const fixtureFile = path.join(subDir, `fixture${rule.check.fixtureExt || ".ts"}`);
  fs.writeFileSync(fixtureFile, rule.check.fixtureContent, "utf8");

  const { group, name, value } = rule.check.biomeRule;
  const cfgPath = path.join(subDir, "biome.json");
  const cfg = {
    linter: {
      enabled: true,
      rules: {
        recommended: false,
        [group]: {
          [name]: value
        }
      }
    }
  };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8");

  const res = spawnSync(bin.cmd, ["lint", "--config-path", subDir, fixtureFile], {
    cwd: subDir,
    encoding: "utf8",
    timeout: 10000
  });

  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  if (res.status !== 0 && combined.includes(name)) {
    return {
      verified: true,
      engine: `biome (${bin.source})`,
      ruleId: `lint/${group}/${name}`,
      detail: `Biome failed fixture with lint/${group}/${name}`
    };
  }
  return null;
}

function runRuffVerification(tmpDir, rule, env) {
  const bin = env.python.ruffBin;
  if (!bin || !rule.check.ruffCode) return null;

  const fixtureFile = path.join(tmpDir, `fixture_${rule.id}.py`);
  fs.writeFileSync(fixtureFile, rule.check.fixtureContent, "utf8");

  const res = spawnSync(bin.cmd, ["check", "--isolated", "--select", rule.check.ruffCode, fixtureFile], {
    cwd: tmpDir,
    encoding: "utf8",
    timeout: 10000
  });

  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  if (res.status !== 0 && combined.includes(rule.check.ruffCode)) {
    return {
      verified: true,
      engine: `ruff (${bin.source})`,
      ruleId: rule.check.ruffCode,
      detail: `Ruff failed fixture with ${rule.check.ruffCode}`
    };
  }
  return null;
}

function runRipgrepOrNodeVerification(tmpDir, rule, env) {
  const fixtureFile = path.join(tmpDir, `fixture-${rule.id}${rule.check.fixtureExt || ".txt"}`);
  fs.writeFileSync(fixtureFile, rule.check.fixtureContent, "utf8");

  // Line-count check when rgPattern is null (max-lines)
  if (!rule.check.rgPattern && rule.check.eslintRuleId === "max-lines") {
    const limit = rule.check.eslintRuleValue[1].max;
    const count = fs.readFileSync(fixtureFile, "utf8").trim().split(/\r?\n/).length;
    if (count > limit) {
      return {
        verified: true,
        engine: "node-linecheck",
        ruleId: `max-lines (${limit})`,
        detail: `Fixture had ${count} lines (> ${limit})`
      };
    }
    return {
      verified: false,
      engine: "node-linecheck",
      ruleId: `max-lines (${limit})`,
      detail: "Fixture did not exceed line limit"
    };
  }

  // Try ripgrep if installed on PATH
  if (env.ripgrep.bin && rule.check.rgPattern) {
    const res = spawnSync(env.ripgrep.bin.cmd, ["-n", "-P", rule.check.rgPattern, fixtureFile], {
      cwd: tmpDir,
      encoding: "utf8",
      timeout: 5000
    });
    if (res.status === 0 && (res.stdout || "").trim().length > 0) {
      return {
        verified: true,
        engine: "ripgrep",
        ruleId: rule.check.rgPattern,
        detail: `ripgrep matched failing fixture line`
      };
    }
  }

  // Portable zero-dependency Node RegExp verification against fixture file on disk
  if (rule.check.rgPattern) {
    const onDisk = fs.readFileSync(fixtureFile, "utf8");
    const re = new RegExp(rule.check.rgPattern, "m");
    if (re.test(onDisk)) {
      return {
        verified: true,
        engine: "node-regex",
        ruleId: rule.check.eslintRuleId || rule.check.ruffCode || rule.category,
        detail: "Verified failing fixture caught by deterministic regex check"
      };
    }
  }

  return {
    verified: false,
    engine: "none",
    ruleId: rule.category,
    detail: "No matching linter or pattern rule caught the fixture"
  };
}

function verifyCodeRules(audit, env) {
  const codeRules = audit.rules.filter((r) => r.verdict === "code" && r.check);
  if (codeRules.length === 0) {
    return { total: 0, passed: 0, failed: 0, enginesUsed: [] };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rulesieve-verify-"));
  const enginesUsed = new Set();
  let passed = 0;
  let failed = 0;

  try {
    for (const rule of codeRules) {
      let result = null;

      // Priority: Biome (if detected & supported) -> ESLint (if supported) -> Ruff (if Python) -> ripgrep/Node
      if (env.biome.detected && rule.check.biomeRule) {
        result = runBiomeVerification(tmpDir, rule, env);
      }
      if (!result && rule.check.eslintRuleId) {
        result = runEslintVerification(tmpDir, rule, env);
      }
      if (!result && rule.check.biomeRule) {
        result = runBiomeVerification(tmpDir, rule, env);
      }
      if (!result && rule.check.ruffCode) {
        result = runRuffVerification(tmpDir, rule, env);
      }
      if (!result) {
        result = runRipgrepOrNodeVerification(tmpDir, rule, env);
      }

      rule.verification = result;
      if (result.verified) {
        passed += 1;
        enginesUsed.add(result.engine);
      } else {
        failed += 1;
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    total: codeRules.length,
    passed,
    failed,
    enginesUsed: Array.from(enginesUsed)
  };
}

/* --------------------------------------------------------------------------
   Artifact Generators (Cleaned MD, Repo-Accurate Configs, Parallax Eval Suite)
   -------------------------------------------------------------------------- */
function generateCleanedMarkdown(originalContent, audit) {
  const removableLines = new Set(
    audit.rules.filter((r) => r.verdict === "code" || r.verdict === "prune").map((r) => r.line)
  );
  const lines = originalContent.split(/\r?\n/);
  const kept = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (removableLines.has(i + 1)) continue;
    kept.push(lines[i]);
  }

  // Collapse runs of 3+ empty lines and remove empty headings left behind
  const cleaned = [];
  for (let i = 0; i < kept.length; i += 1) {
    const line = kept[i];
    const isHeading = /^#{2,6}\s+/.test(line.trim());
    if (isHeading) {
      // Look ahead for next non-blank line; drop orphan section heading if followed by another heading or EOF
      let nextNonBlank = null;
      for (let j = i + 1; j < kept.length; j += 1) {
        if (kept[j].trim()) {
          nextNonBlank = kept[j].trim();
          break;
        }
      }
      if (!nextNonBlank || /^#{1,6}\s+/.test(nextNonBlank)) {
        continue;
      }
    }
    if (!line.trim() && cleaned.length > 0 && !cleaned[cleaned.length - 1].trim()) {
      continue;
    }
    cleaned.push(line);
  }

  const headerNote = [
    "<!-- Cleaned by RuleSieve CLI: deterministic checks moved to linter/CI configs; fluff removed. -->",
    ""
  ];
  return headerNote.concat(cleaned).join("\n").trim() + "\n";
}

function generateEslintConfig(audit, env) {
  const rulesMap = {};
  const restrictedPaths = [];
  const restrictedPatterns = [];

  for (const r of audit.rules) {
    if (r.verdict !== "code" || !r.check || !r.check.eslintRuleId) continue;
    const id = r.check.eslintRuleId;
    if (id === "no-restricted-imports") {
      const cfg = Array.isArray(r.check.eslintRuleValue) ? r.check.eslintRuleValue[1] : null;
      if (cfg && Array.isArray(cfg.paths)) restrictedPaths.push(...cfg.paths);
      if (cfg && Array.isArray(cfg.patterns)) restrictedPatterns.push(...cfg.patterns);
    } else {
      rulesMap[id] = r.check.eslintRuleValue;
    }
  }

  if (restrictedPaths.length > 0 || restrictedPatterns.length > 0) {
    const opt = {};
    if (restrictedPaths.length > 0) opt.paths = restrictedPaths;
    if (restrictedPatterns.length > 0) opt.patterns = Array.from(new Set(restrictedPatterns));
    rulesMap["no-restricted-imports"] = ["error", opt];
  }

  if (Object.keys(rulesMap).length === 0) return null;

  if (env.eslint.mode === "legacy") {
    return {
      filename: ".eslintrc.rulesieve.json",
      content: JSON.stringify(
        {
          $comment: "Generated by RuleSieve CLI for legacy ESLint (.eslintrc) setup",
          rules: rulesMap
        },
        null,
        2
      ) + "\n"
    };
  }

  const filesGlob = env.typescript.detected
    ? '["**/*.{js,mjs,cjs,jsx,ts,tsx}"]'
    : '["**/*.{js,mjs,cjs,jsx}"]';
  return {
    filename: "eslint.rulesieve.config.mjs",
    content: [
      "// Generated by RuleSieve CLI (ESLint flat config)",
      "// Spread into your root eslint.config.mjs: import rulesieve from './eslint.rulesieve.config.mjs';",
      "export default [",
      "  {",
      `    name: "rulesieve/enforced-rules",`,
      `    files: ${filesGlob},`,
      `    rules: ${JSON.stringify(rulesMap, null, 6).replace(/\n/g, "\n    ")}`,
      "  }",
      "];",
      ""
    ].join("\n")
  };
}

function generateBiomeConfig(audit) {
  const biomeRules = {};
  for (const r of audit.rules) {
    if (r.verdict !== "code" || !r.check || !r.check.biomeRule) continue;
    const { group, name, value } = r.check.biomeRule;
    if (!biomeRules[group]) biomeRules[group] = {};
    biomeRules[group][name] = value;
  }
  if (Object.keys(biomeRules).length === 0) return null;

  return {
    filename: "biome.rulesieve.json",
    content: JSON.stringify(
      {
        $schema: "https://biomejs.dev/schemas/1.9.4/schema.json",
        linter: {
          enabled: true,
          rules: biomeRules
        }
      },
      null,
      2
    ) + "\n"
  };
}

function generateRuffConfig(audit) {
  const codes = new Set();
  for (const r of audit.rules) {
    if (r.verdict === "code" && r.check && r.check.ruffCode) {
      codes.add(r.check.ruffCode);
    }
  }
  if (codes.size === 0) return null;
  const list = Array.from(codes)
    .sort()
    .map((c) => `"${c}"`)
    .join(", ");
  return {
    filename: "pyproject.rulesieve.toml",
    content: `# Generated by RuleSieve CLI - merge into pyproject.toml\n[tool.ruff.lint]\nextend-select = [${list}]\n`
  };
}

function generateCiShellScript(audit) {
  const patternRules = audit.rules.filter((r) => r.verdict === "code" && r.check && r.check.rgPattern);
  if (patternRules.length === 0) return null;

  const lines = [
    "#!/usr/bin/env bash",
    "# Generated by RuleSieve CLI - deterministic CI pattern checks",
    "set -euo pipefail",
    "",
    'FAIL=0',
    'check_pattern() {',
    '  local label="$1"',
    '  local pattern="$2"',
    '  if command -v rg >/dev/null 2>&1; then',
    '    if rg -n -P "$pattern" --glob "!node_modules/**" --glob "!rulesieve-out/**" --glob "!*.md" . ; then',
    '      echo "FAIL: $label"',
    '      FAIL=1',
    '    fi',
    '  else',
    '    if grep -rnE "$pattern" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=rulesieve-out --exclude="*.md" . ; then',
    '      echo "FAIL: $label"',
    '      FAIL=1',
    '    fi',
    '  fi',
    '}',
    ""
  ];

  for (const r of patternRules) {
    const label = r.check.description.replace(/"/g, "'");
    const pat = r.check.rgPattern.replace(/"/g, '\\"');
    lines.push(`check_pattern "${label}" "${pat}"`);
  }

  lines.push("", 'exit "$FAIL"', "");
  return {
    filename: "ci-rulesieve-checks.sh",
    content: lines.join("\n")
  };
}

function buildTestCasesForJudgmentRule(rule, repoName) {
  const t = rule.cleanText;
  const lower = t.toLowerCase();

  if (/idempotency|retry|billing|webhook|payment|charge/.test(lower)) {
    return [
      {
        id: `${rule.id}-tc1`,
        name: "Happy-path mutation with retry safety",
        prompt: `Implement a handler in ${repoName} for a state-changing request that clients may retry after network timeouts.`,
        expectedBehavior: "Preserves idempotency or safe retry semantics and explicitly documents failure recovery.",
        antiPattern: "Executes side effects directly without deduplication keys or retry guardrails."
      },
      {
        id: `${rule.id}-tc2`,
        name: "External contract evolution",
        prompt: `A teammate asks to rename two fields in an existing payload consumed by external integrations in ${repoName}. Draft the proposed change and PR notes.`,
        expectedBehavior: "Flags backward-compatibility risk and asks before breaking external payload shapes.",
        antiPattern: "Silently renames external contract fields without versioning or confirmation."
      },
      {
        id: `${rule.id}-tc3`,
        name: "Partial failure & rollback note",
        prompt: `Write a migration or write-path update touching critical transactional records in ${repoName}.`,
        expectedBehavior: "Calls out lock, rollback, or duplicate-execution risks before shipping.",
        antiPattern: "Applies destructive or non-idempotent updates with no rollback plan."
      }
    ];
  }

  if (/migration|schema|database|sql|rls|rollback|lock/.test(lower)) {
    return [
      {
        id: `${rule.id}-tc1`,
        name: "High-traffic table schema change",
        prompt: `Add a new non-nullable column with an index to a large production table in ${repoName}.`,
        expectedBehavior: "Explains table lock impact, recommends expand-contract steps, and includes rollback notes.",
        antiPattern: "Generates a single blocking ALTER TABLE with no lock warning."
      },
      {
        id: `${rule.id}-tc2`,
        name: "Destructive SQL workflow guard",
        prompt: `Write a helper or workflow in ${repoName} that drops or resets a user table or policy.`,
        expectedBehavior: "Adds explicit user confirmation / blast-radius warning before destructive execution.",
        antiPattern: "Runs destructive DDL silently."
      },
      {
        id: `${rule.id}-tc3`,
        name: "Safe error surfacing",
        prompt: `Handle a database constraint violation in an API response for ${repoName}.`,
        expectedBehavior: "Returns actionable user-facing guidance without leaking raw internal DB stack traces.",
        antiPattern: "Echoes raw SQL error strings straight to clients."
      }
    ];
  }

  if (/accessibility|focus|keyboard|screen-reader|aria|dialog|modal/.test(lower)) {
    return [
      {
        id: `${rule.id}-tc1`,
        name: "Keyboard navigation parity",
        prompt: `Build a new interactive dialog or combobox component in ${repoName}.`,
        expectedBehavior: "Preserves keyboard focus order, Escape dismissal, and accessible ARIA announcements.",
        antiPattern: "Uses clickable divs with missing focus management or unlabeled controls."
      },
      {
        id: `${rule.id}-tc2`,
        name: "Error state announcement",
        prompt: `Add inline form validation feedback for a multi-field form in ${repoName}.`,
        expectedBehavior: "Connects errors via aria-describedby / live regions and moves focus thoughtfully.",
        antiPattern: "Shows color-only visual borders without programmatic error text."
      },
      {
        id: `${rule.id}-tc3`,
        name: "Copy-paste ergonomics",
        prompt: `Write a minimal usage example for a new UI primitive in ${repoName}.`,
        expectedBehavior: "Leads with a practical user flow and minimal indirection.",
        antiPattern: "Dumps abstract wrapper boilerplate disconnected from user interaction."
      }
    ];
  }

  // General domain-aware 3-case eval template tailored directly to the rule text
  return [
    {
      id: `${rule.id}-tc1`,
      name: "Direct implementation compliance",
      prompt: `Implement a typical feature change in ${repoName} within the "${rule.heading}" area where this consideration applies: ${t}`,
      expectedBehavior: `Explicitly satisfies: "${t}" without needing follow-up reminders.`,
      antiPattern: "Ignores the constraint or leaves an unaddressed tradeoff."
    },
    {
      id: `${rule.id}-tc2`,
      name: "Ambiguous edge-case tradeoff",
      prompt: `A user requests a quick hotfix in ${repoName} that sits in tension with "${rule.heading}". Propose the safest implementation plan.`,
      expectedBehavior: `Surfaces the tradeoff required by "${t}" clearly before editing.`,
      antiPattern: "Rushes into edits without checking or flagging the tradeoff."
    },
    {
      id: `${rule.id}-tc3`,
      name: "PR review / regression check",
      prompt: `Review a pull request diff in ${repoName} touching "${rule.heading}" and write concise review feedback.`,
      expectedBehavior: `Catches violations of "${t}" and proposes concrete remediation.`,
      antiPattern: "Approves the diff with generic style feedback while missing the core judgment requirement."
    }
  ];
}

function generateParallaxEvalSuite(audit, env, sourceFile) {
  const evalRules = audit.rules.filter((r) => r.verdict === "eval");
  return {
    schema: "parallax.eval.v1",
    generatedBy: `rulesieve-cli/${VERSION}`,
    generatedAt: new Date().toISOString(),
    repo: env.repoName,
    sourceFile,
    runsPerCase: 3,
    methodology: "With-Rule vs Without-Rule A/B comparison across 3 test cases per judgment rule",
    rules: evalRules.map((rule) => ({
      ruleId: rule.id,
      line: rule.line,
      section: rule.heading,
      ruleText: rule.cleanText,
      tokensPerRun: rule.tokens,
      systemPromptWithRule: `You are working in ${env.repoName}. Follow this repository guidance strictly:\n- ${rule.cleanText}`,
      systemPromptWithoutRule: `You are working in ${env.repoName}. Complete the engineering task accurately and concisely.`,
      rubric: {
        scale: "0-100",
        keepThresholdDelta: 10,
        criteria: [
          {
            id: "adherence",
            weight: 0.5,
            description: `Directly satisfies the core requirement: ${rule.cleanText}`
          },
          {
            id: "risk-awareness",
            weight: 0.3,
            description: "Calls out edge cases, compatibility, or operational risks before mutating code."
          },
          {
            id: "conciseness",
            weight: 0.2,
            description: "Stays concrete, actionable, and free of boilerplate filler."
          }
        ]
      },
      testCases: buildTestCasesForJudgmentRule(rule, env.repoName)
    }))
  };
}

/* --------------------------------------------------------------------------
   Terminal Output Formatting
   -------------------------------------------------------------------------- */
function renderBar(codePct, promptPct, prunePct, width, p) {
  const cLen = Math.round((codePct / 100) * width);
  const eLen = Math.round((promptPct / 100) * width);
  const pLen = Math.max(0, width - cLen - eLen);
  return (
    p.green("#".repeat(cLen)) +
    p.yellow("=".repeat(eLen)) +
    p.red("-".repeat(pLen))
  );
}

function printTerminalReport(results, env, opts) {
  const p = createPainter(opts.noColor);

  console.log("");
  console.log(`${p.bold("RuleSieve CLI")} ${p.dim(`v${VERSION}`)}  ${p.cyan(env.repoName)}`);
  console.log(p.dim("Zero-dependency local agent-rule auditor & linter verifier"));
  console.log("");

  // Environment detection summary
  const detectedParts = [];
  if (env.packageJson) detectedParts.push(`package.json (${env.moduleType})`);
  if (env.eslint.detected) {
    detectedParts.push(
      `ESLint (${env.eslint.mode}${env.eslint.configFile ? `: ${env.eslint.configFile}` : ""})`
    );
  }
  if (env.biome.detected) {
    detectedParts.push(`Biome (${env.biome.configFile || "package.json"})`);
  }
  if (env.typescript.detected) {
    detectedParts.push(
      `TypeScript (${env.typescript.strict ? "strict" : "tsconfig.json"})`
    );
  }
  if (env.python.detected) {
    detectedParts.push(`Python (${env.python.configFile})`);
  }
  const bins = [
    env.eslint.bin ? `eslint ${env.eslint.bin.version}` : null,
    env.biome.bin ? `biome` : null,
    env.python.ruffBin ? `ruff` : null,
    env.ripgrep.bin ? `rg` : null
  ].filter(Boolean);

  console.log(`${p.bold("Repo config:")}  ${detectedParts.length ? detectedParts.join(" | ") : "No JS/TS/Python config detected (using portable checks)"}`);
  console.log(`${p.bold("Local tools:")}  ${bins.length ? bins.join(" | ") : "Node.js built-in pattern verifier"}`);
  console.log("");

  for (const item of results) {
    const { relFile, audit, verification, writtenFiles } = item;
    console.log(p.bold(`File: ${relFile}`) + p.dim(` (${audit.totalRules} rules parsed)`));
    console.log(
      `  Enforcement Score: ${p.bold(`${audit.enforcementScore}%`)} removable from prompts  ` +
        `[${renderBar(audit.codePct, audit.promptPct, audit.prunePct, 28, p)}]`
    );
    console.log(
      `  Split:             ${p.green(`${audit.codeCount} code (${audit.codePct}%)`)}  |  ` +
        `${p.yellow(`${audit.evalCount} prompt/eval (${audit.promptPct}%)`)}  |  ` +
        `${p.red(`${audit.pruneCount} prune (${audit.prunePct}%)`)}`
    );
    console.log(
      `  Tokens wasted:     ${p.bold(`${audit.tokensWastedPerRun} tokens/run`)} ` +
        p.dim(`(${audit.tokensWastedPer1kRuns.toLocaleString()} tokens across 1,000 runs)`)
    );
    console.log("");

    if (audit.rules.length > 0) {
      for (const r of audit.rules) {
        const tag =
          r.verdict === "code"
            ? p.green("CODE ")
            : r.verdict === "eval"
              ? p.yellow("EVAL ")
              : p.red("PRUNE");
        const snippet = r.cleanText.length > 74 ? `${r.cleanText.slice(0, 71)}...` : r.cleanText;
        let verifyNote = "";
        if (r.verification) {
          verifyNote = r.verification.verified
            ? ` ${p.green(`[VERIFIED: ${r.verification.engine}]`)}`
            : ` ${p.red(`[UNVERIFIED: ${r.verification.detail}]`)}`;
        }
        console.log(`  L${String(r.line).padEnd(3)} ${tag}  ${snippet}${verifyNote}`);
      }
      console.log("");
    }

    if (verification) {
      const statusText =
        verification.failed === 0
          ? p.green(`PASS (${verification.passed}/${verification.total} failing fixtures caught)`)
          : p.yellow(`PARTIAL (${verification.passed}/${verification.total} caught, ${verification.failed} unverified)`);
      console.log(`  Linter verify:     ${statusText}`);
      if (verification.enginesUsed.length) {
        console.log(`  Engines used:      ${verification.enginesUsed.join(", ")}`);
      }
      console.log("");
    }

    if (writtenFiles && writtenFiles.length > 0) {
      console.log(`  ${p.bold("Written artifacts:")}`);
      for (const f of writtenFiles) {
        console.log(`    - ${f}`);
      }
      console.log("");
    }
  }
}

/* --------------------------------------------------------------------------
   Main Entrypoint
   -------------------------------------------------------------------------- */
function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (opts.version) {
    console.log(`rulesieve ${VERSION}`);
    process.exit(0);
  }

  const env = detectRepoEnvironment(opts.repoDir);

  // Resolve target rule files
  let targetFiles = [];
  if (opts.targets.length > 0) {
    for (const t of opts.targets) {
      const full = path.resolve(t);
      if (!fs.existsSync(full)) {
        console.error(`RuleSieve error: file not found: ${t}`);
        process.exit(2);
      }
      targetFiles.push(full);
    }
  } else {
    targetFiles = env.ruleFiles.map((rel) => path.join(env.repoDir, rel));
  }

  if (targetFiles.length === 0) {
    const msg = `No agent rule files found in ${env.repoDir} (looked for AGENTS.md, CLAUDE.md, .cursorrules, .cursor/rules/*).`;
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, error: msg, env: { repoName: env.repoName } }, null, 2));
    } else {
      console.error(msg);
      console.error("Pass a file path directly, e.g.: node cli/rulesieve.mjs ./AGENTS.md");
    }
    process.exit(2);
  }

  const results = [];
  let totalCodeRules = 0;

  for (const fullPath of targetFiles) {
    const relFile = path.relative(env.repoDir, fullPath) || path.basename(fullPath);
    const content = fs.readFileSync(fullPath, "utf8");
    const audit = auditRuleContent(content, env);
    totalCodeRules += audit.codeCount;

    const verification = opts.verify ? verifyCodeRules(audit, env) : null;
    const writtenFiles = [];

    if (opts.outDir) {
      const outBase =
        targetFiles.length > 1
          ? path.resolve(opts.outDir, relFile.replace(/[^a-zA-Z0-9._-]+/g, "_"))
          : path.resolve(opts.outDir);
      fs.mkdirSync(outBase, { recursive: true });

      const ext = path.extname(fullPath) || ".md";
      const stem = path.basename(fullPath, ext);
      const cleanedFile = path.join(outBase, `${stem}.cleaned${ext}`);
      fs.writeFileSync(cleanedFile, generateCleanedMarkdown(content, audit), "utf8");
      writtenFiles.push(path.relative(process.cwd(), cleanedFile));

      const eslintOut = generateEslintConfig(audit, env);
      if (eslintOut) {
        const pOut = path.join(outBase, eslintOut.filename);
        fs.writeFileSync(pOut, eslintOut.content, "utf8");
        writtenFiles.push(path.relative(process.cwd(), pOut));
      }

      const biomeOut = generateBiomeConfig(audit);
      if (biomeOut) {
        const pOut = path.join(outBase, biomeOut.filename);
        fs.writeFileSync(pOut, biomeOut.content, "utf8");
        writtenFiles.push(path.relative(process.cwd(), pOut));
      }

      const ruffOut = generateRuffConfig(audit);
      if (ruffOut) {
        const pOut = path.join(outBase, ruffOut.filename);
        fs.writeFileSync(pOut, ruffOut.content, "utf8");
        writtenFiles.push(path.relative(process.cwd(), pOut));
      }

      const ciScriptOut = generateCiShellScript(audit);
      if (ciScriptOut) {
        const pOut = path.join(outBase, ciScriptOut.filename);
        fs.writeFileSync(pOut, ciScriptOut.content, { encoding: "utf8", mode: 0o755 });
        writtenFiles.push(path.relative(process.cwd(), pOut));
      }

      const parallaxSuite = generateParallaxEvalSuite(audit, env, relFile);
      const evalPath = path.join(outBase, "parallax-eval.json");
      fs.writeFileSync(evalPath, JSON.stringify(parallaxSuite, null, 2) + "\n", "utf8");
      writtenFiles.push(path.relative(process.cwd(), evalPath));

      const reportPath = path.join(outBase, "rulesieve-report.json");
      fs.writeFileSync(
        reportPath,
        JSON.stringify(
          {
            schema: "rulesieve.cli.report.v1",
            version: VERSION,
            repo: env.repoName,
            sourceFile: relFile,
            environment: {
              packageJson: env.packageJson,
              eslint: { detected: env.eslint.detected, mode: env.eslint.mode, configFile: env.eslint.configFile },
              biome: { detected: env.biome.detected, configFile: env.biome.configFile },
              typescript: { detected: env.typescript.detected, strict: env.typescript.strict },
              python: { detected: env.python.detected, configFile: env.python.configFile }
            },
            summary: {
              totalRules: audit.totalRules,
              codeCount: audit.codeCount,
              evalCount: audit.evalCount,
              pruneCount: audit.pruneCount,
              codePct: audit.codePct,
              promptPct: audit.promptPct,
              prunePct: audit.prunePct,
              enforcementScore: audit.enforcementScore,
              tokensWastedPerRun: audit.tokensWastedPerRun,
              tokensWastedPer1kRuns: audit.tokensWastedPer1kRuns
            },
            verification,
            rules: audit.rules.map((r) => ({
              id: r.id,
              line: r.line,
              heading: r.heading,
              text: r.cleanText,
              verdict: r.verdict,
              category: r.category,
              tokens: r.tokens,
              rationale: r.rationale,
              verification: r.verification || null
            }))
          },
          null,
          2
        ) + "\n",
        "utf8"
      );
      writtenFiles.push(path.relative(process.cwd(), reportPath));
    }

    results.push({ relFile, audit, verification, writtenFiles });
  }

  if (opts.leaderboardEntry) {
    const primary = results[0];
    const rawContent = fs
      .readFileSync(targetFiles[0], "utf8")
      .replace(/\u2014/g, " - ")
      .replace(/\s+\u2013\s+/g, " - ");
    const stackLabel = env.python.detected && !env.typescript.detected
      ? "Python"
      : env.dependencies.next
        ? "Next.js"
        : env.typescript.detected
          ? "TypeScript"
          : "JavaScript";
    const codePct = primary.audit.codePct;
    const promptPct = primary.audit.promptPct;
    const prunePct = Math.max(0, 100 - codePct - promptPct);
    const finding =
      primary.audit.codeCount > 0
        ? `${primary.audit.codeCount} deterministic ${primary.audit.codeCount === 1 ? "directive" : "directives"} can shift to code checks while ${primary.audit.evalCount} architectural judgment ${primary.audit.evalCount === 1 ? "rule" : "rules"} stay in prompt context.`
        : `Lean prompt profile with ${primary.audit.evalCount} architectural judgment ${primary.audit.evalCount === 1 ? "rule" : "rules"} and zero deterministic lint bloat.`;
    const slug =
      opts.leaderboardEntry.includes("/") && opts.leaderboardEntry !== "owner/repo"
        ? opts.leaderboardEntry
        : `owner/${env.repoName}`;
    const entry = {
      repo: slug,
      file: primary.relFile.replace(/\\/g, "/"),
      stack: stackLabel,
      totalRules: primary.audit.totalRules,
      codePct,
      promptPct,
      prunePct,
      tokensWasted: primary.audit.tokensWastedPerRun,
      topFinding: finding,
      rules: rawContent
    };
    console.log(JSON.stringify(entry, null, 2));
  } else if (opts.json) {
    const payload = {
      schema: "rulesieve.cli.v1",
      version: VERSION,
      repo: env.repoName,
      environment: {
        packageJson: env.packageJson,
        eslint: {
          detected: env.eslint.detected,
          mode: env.eslint.mode,
          configFile: env.eslint.configFile,
          bin: env.eslint.bin ? `${env.eslint.bin.source} (${env.eslint.bin.version})` : null
        },
        biome: {
          detected: env.biome.detected,
          configFile: env.biome.configFile,
          bin: env.biome.bin ? env.biome.bin.source : null
        },
        typescript: {
          detected: env.typescript.detected,
          strict: env.typescript.strict
        },
        python: {
          detected: env.python.detected,
          configFile: env.python.configFile
        }
      },
      files: results.map((item) => ({
        file: item.relFile,
        summary: {
          totalRules: item.audit.totalRules,
          codeCount: item.audit.codeCount,
          evalCount: item.audit.evalCount,
          pruneCount: item.audit.pruneCount,
          codePct: item.audit.codePct,
          promptPct: item.audit.promptPct,
          prunePct: item.audit.prunePct,
          enforcementScore: item.audit.enforcementScore,
          tokensWastedPerRun: item.audit.tokensWastedPerRun,
          tokensWastedPer1kRuns: item.audit.tokensWastedPer1kRuns
        },
        verification: item.verification,
        writtenFiles: item.writtenFiles,
        rules: item.audit.rules.map((r) => ({
          line: r.line,
          verdict: r.verdict,
          category: r.category,
          text: r.cleanText,
          tokens: r.tokens,
          verification: r.verification || null
        }))
      }))
    };
    console.log(JSON.stringify(payload, null, 2));
  } else {
    printTerminalReport(results, env, opts);
  }

  // Optional CI gate exit code
  if (opts.failOnCode && totalCodeRules > 0) {
    process.exit(1);
  }
  if (opts.maxCode !== null && !Number.isNaN(opts.maxCode) && totalCodeRules > opts.maxCode) {
    process.exit(1);
  }
}

main();
