#!/usr/bin/env node
/**
 * One-command cross-platform setup for TutorAI:
 *   1. Checks Node.js version and optional sandbox runtimes (Python, Java, R)
 *   2. Installs npm workspace dependencies (skip with --skip-install)
 *   3. Creates backend/.env and frontend/.env.local from .env.example if missing
 *   4. Copies offline Monaco Editor assets into frontend/public/monaco/vs
 */
import { copyFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skipInstall = process.argv.includes("--skip-install");
const isWin = process.platform === "win32";

function checkCmd(cmd, args = ["--version"]) {
  const res = spawnSync(cmd, args, { encoding: "utf8", shell: isWin });
  if (res.status !== 0 || res.error) return null;
  const line = (res.stdout || res.stderr || "").trim().split(/\r?\n/)[0];
  return line || "installed";
}

console.log("\n=== TutorAI Setup ===\n");

// 1. Check Node.js version
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 20) {
  console.error(`Error: Node.js 20+ is required (found v${process.versions.node}).`);
  process.exit(1);
}
console.log(`[ok] Node.js v${process.versions.node}`);

// 2. Check optional sandbox runtimes
const pyVersion = checkCmd("python3") || checkCmd("python");
const javaVersion = checkCmd("java", ["-version"]);
const rVersion = checkCmd("Rscript", ["--version"]);

console.log(pyVersion ? `[ok] Python (${pyVersion})` : "[info] Python not found (needed for Python sandbox exercises)");
console.log(javaVersion ? `[ok] Java (${javaVersion})` : "[info] Java not found (optional — only needed for Java exercises)");
console.log(rVersion ? `[ok] R (${rVersion})` : "[info] Rscript not found (optional — only needed for R exercises)");

// 3. Copy .env templates if missing
const envPairs = [
  ["backend/.env.example", "backend/.env"],
  ["frontend/.env.example", "frontend/.env.local"],
];

console.log("");
for (const [srcRel, dstRel] of envPairs) {
  const src = resolve(rootDir, srcRel);
  const dst = resolve(rootDir, dstRel);
  if (existsSync(dst)) {
    console.log(`[skip] ${dstRel} already exists`);
  } else if (existsSync(src)) {
    copyFileSync(src, dst);
    console.log(`[created] ${dstRel} from ${srcRel}`);
  }
}

// 4. Install npm workspace dependencies
if (!skipInstall) {
  console.log("\nInstalling npm workspace dependencies...\n");
  const npmCmd = isWin ? "npm.cmd" : "npm";
  const install = spawnSync(npmCmd, ["install"], {
    cwd: rootDir,
    stdio: "inherit",
    shell: isWin,
  });
  if (install.status !== 0) {
    console.error("\nnpm install failed. Please resolve the error above and re-run `npm run setup`.");
    process.exit(install.status ?? 1);
  }
}

// 5. Copy offline Monaco editor assets
console.log("");
const copyMonaco = spawnSync(process.execPath, [resolve(rootDir, "scripts/copy-monaco.mjs")], {
  cwd: rootDir,
  stdio: "inherit",
});
if (copyMonaco.status !== 0) {
  process.exit(copyMonaco.status ?? 1);
}

console.log(`
=== Setup complete! ===

Next steps:
  1. Start LM Studio locally on port 1234 (or configure OpenRouter in-app Settings).
  2. Run in web dev mode:      npm run dev
  3. Or build & run desktop:   npm run build && npm run start:app
  4. Package desktop builds:   npm run package:mac   |   npm run package:win
`);
