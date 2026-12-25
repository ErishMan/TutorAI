#!/usr/bin/env node
/**
 * Copies Monaco Editor static assets from node_modules into frontend/public/monaco/vs
 * so the code editor runs 100% offline on macOS, Linux, and Windows.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetDir = resolve(rootDir, "frontend/public/monaco/vs");

const candidateSources = [
  resolve(rootDir, "node_modules/monaco-editor/min/vs"),
  resolve(rootDir, "frontend/node_modules/monaco-editor/min/vs"),
];

const sourceDir = candidateSources.find((p) => existsSync(p));

if (!sourceDir) {
  console.warn(
    "[copy-monaco] Warning: monaco-editor not found in node_modules. Run `npm install` at the repository root first."
  );
  process.exit(0);
}

rmSync(targetDir, { recursive: true, force: true });
mkdirSync(dirname(targetDir), { recursive: true });
cpSync(sourceDir, targetDir, { recursive: true });
console.log("[copy-monaco] Copied Monaco static assets to frontend/public/monaco/vs");
