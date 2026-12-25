/**
 * SandboxExecutor — safely runs learner code.
 *
 * JavaScript/TypeScript: executed with the built-in `node:vm` module in a
 * fresh context with a hard timeout. vm2 was removed (discontinued Jan 2024;
 * CVE-2023-37466 sandbox escape → RCE). The context receives NO host-realm
 * objects or functions (console/prompt are defined inside the VM realm) and
 * code generation from strings (eval/Function) is disabled, which closes the
 * classic constructor-chain escapes. node:vm still is NOT a formal security
 * boundary, so don't run code you wouldn't trust on your machine.
 * Python:     spawns a child process with timeout, isolated mode (-I), a
 *             minimal environment and a temp working directory (requires
 *             Python 3 on host).
 * Java:       compiles with javac then runs with java (requires JDK on host).
 * R:          runs with Rscript --vanilla.
 *
 * Subprocesses do NOT receive host environment variables (API keys etc.) and
 * run with their cwd set to the temp directory. This is isolation from
 * accidents, not an OS sandbox: the host filesystem and network are still
 * reachable. Never paste untrusted third-party code into a session.
 */
import { execFile } from "child_process";
import { writeFile, rm, mkdir } from "fs/promises";
import { tmpdir } from "os";
import { join, delimiter } from "path";
import { createContext, runInContext, type Context } from "node:vm";
import { v4 as uuidv4 } from "uuid";
import { ExecutionResult, Language } from "../types/index.js";
import logger from "../utils/logger.js";

const MAX_OUT_CHARS = Number(process.env.MAX_OUTPUT_CHARS ?? 4000);

function runSubprocess(
  file: string,
  args: string[],
  options: { timeout?: number; maxBuffer?: number; env?: NodeJS.ProcessEnv; cwd?: string; stdin?: string },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        Object.assign(err, { stdout, stderr });
        return reject(err);
      }
      resolve({ stdout: stdout ?? "", stderr: stderr ?? "" });
    });
    // If standard input was provided, write it to stdin; then close stdin so
    // EOF is sent cleanly and interactive prompts don't hang indefinitely.
    if (options.stdin !== undefined) {
      child.stdin?.write(options.stdin);
    }
    child.stdin?.end();
  });
}

// Lazy (per-call) read so tests / operators can tune the budget per execution,
// and guarded so a non-numeric value falls back to 5000 instead of NaN.
function maxExecMs(): number {
  const v = Number(process.env.MAX_SANDBOX_EXECUTION_MS ?? 5000);
  return Number.isFinite(v) && v > 0 ? v : 5000;
}

// Subprocess runtime lookup — inherit the host PATH (so the developer's actual
// python3/javac are found) and layer common fallbacks on top. A hardcoded
// minimal PATH broke on macOS setups where runtimes live in /opt/homebrew/bin
// (Apple Silicon Homebrew) rather than /usr/local/bin.
const SANDBOX_PATH_FALLBACKS = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
  "/usr/lib/jvm/default/bin", // Linux default JDK
];

function subprocessEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const basePaths = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const fallbacks = process.platform === "win32" ? [] : SANDBOX_PATH_FALLBACKS;
  const allPaths  = Array.from(new Set([...basePaths, ...fallbacks]));
  const scratch   = tmpdir();

  // Minimal allowlist only — deliberately do NOT spread process.env, so learner
  // code cannot read API keys or other host secrets from its environment.
  const env: NodeJS.ProcessEnv = {
    PATH: allPaths.join(delimiter),
    TMPDIR: scratch,
    TMP: scratch,
    TEMP: scratch,
    ...extra,
  };

  if (process.platform === "win32") {
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    if (process.env.COMSPEC)   env.COMSPEC   = process.env.COMSPEC;
    if (process.env.PATHEXT)   env.PATHEXT   = process.env.PATHEXT;
    if (process.env.USERPROFILE) env.USERPROFILE = process.env.USERPROFILE;
  } else {
    env.HOME = scratch; // keep runtime preferences/caches out of the real home dir
    env.LANG = "C.UTF-8";
    env.LC_ALL = "C.UTF-8";
  }

  return env;
}

// ── JS sandbox (node:vm) — vm2 replacement ────────────────────────────────────
// runInContext with { timeout } is the hard backstop against infinite loops:
// it throws "Script execution timed out" and the VM worker is abandoned.
//
// Isolation notes:
// - The host only passes PRIMITIVE values (the stdin string) into the context.
//   console/prompt/log capture are defined inside the VM realm by the
//   bootstrap script below, so no host function/object is reachable from
//   learner code (the classic `this.constructor.constructor` escape needs one).
// - codeGeneration.strings=false blocks eval() and the Function constructor in
//   the context, closing that escape path even if the realm were reachable.
// - Output is serialized to a primitive string INSIDE the context, so a
//   malicious valueOf/toString can't execute host-side after the VM returns.

const JS_BOOTSTRAP = `
(function () {
  var __logs = [];
  var __stdinLines = String(__stdin || "").split("\\n");
  var __stdinIdx = 0;
  function __fmtArg(a) {
    if (typeof a === "string") return a;
    if (typeof a === "undefined") return "undefined";
    if (typeof a === "function") return String(a);
    var s;
    try { s = JSON.stringify(a); } catch (_) { s = undefined; }
    if (s === undefined) { try { s = String(a); } catch (_) { s = "[unprintable]"; } }
    return s;
  }
  function __fmt(args) {
    var out = [];
    for (var i = 0; i < args.length; i++) out.push(__fmtArg(args[i]));
    return out.join(" ");
  }
  function __push(prefix, args) {
    if (__logs.length < 2000) __logs.push(prefix + __fmt(args));
  }
  globalThis.console = {
    log:   function () { __push("", arguments); },
    info:  function () { __push("", arguments); },
    warn:  function () { __push("[warn] ", arguments); },
    error: function () { __push("[error] ", arguments); },
    debug: function () { __push("[debug] ", arguments); }
  };
  globalThis.prompt = function (msg) {
    if (msg !== undefined) __logs.push(String(msg));
    return __stdinIdx < __stdinLines.length ? __stdinLines[__stdinIdx++] : "";
  };
  globalThis.readline = globalThis.prompt;
  globalThis.__tutorDumpLogs = function () { return __logs.join("\\n"); };
  globalThis.__tutorSetError = function (e) {
    var m;
    try { m = (e && e.message !== undefined) ? String(e.message) : String(e); }
    catch (_) { m = "Error"; }
    globalThis.__tutorError = m;
  };
})();
`;

function wrapLearnerSource(source: string): string {
  return `(function () {\n  try {\n${source}\n  } catch (__tutorErr) {\n    globalThis.__tutorSetError(__tutorErr);\n  }\n})();`;
}

function readContextPrimitive(context: Context, expr: string): string {
  try {
    const value = runInContext(expr, context, { timeout: 1000 });
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function dumpLogs(context: Context): string {
  return readContextPrimitive(
    context,
    "typeof __tutorDumpLogs === 'function' ? __tutorDumpLogs() : ''",
  );
}

async function executeJavaScript(source: string, stdin?: string): Promise<ExecutionResult> {
  const start = Date.now();
  // Null-prototype sandbox: a plain {} carries the HOST Object prototype into
  // the context, and `this.constructor.constructor("return process")()` then
  // reaches the host Function constructor. With a null prototype the global's
  // constructor chain stays in the VM realm, where codeGeneration.strings=false
  // blocks eval/Function.
  const sandbox = Object.create(null) as Record<string, unknown>;
  sandbox.__stdin = stdin ?? "";
  const toResult = (
    stdout: string,
    stderr: string,
    exitCode: number,
    timedOut: boolean,
  ): ExecutionResult => ({
    stdout: stdout.slice(0, MAX_OUT_CHARS),
    stderr: stderr.slice(0, MAX_OUT_CHARS),
    exitCode,
    timedOut,
    runtimeMs: Date.now() - start,
  });

  try {
    const context = createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });

    // Define console/prompt/log capture inside the VM realm.
    runInContext(JS_BOOTSTRAP, context, { timeout: 1000 });

    try {
      runInContext(wrapLearnerSource(source), context, {
        timeout:  maxExecMs(),
        filename: "learner-code.js",
      });
    } catch (runErr) {
      // NOT `runErr instanceof Error` for the timeout signal: when this code
      // runs under tsx/vitest workers the thrown vm error comes from a different
      // realm, so instanceof is false and the timeout silently fell through to
      // the generic error path (timedOut:false). The message text is reliable.
      const message  = runErr instanceof Error ? runErr.message : String(runErr);
      if (/timed out/i.test(message)) {
        return toResult(dumpLogs(context), "Execution timed out.", 1, true);
      }
      // Compile-time syntax errors surface here; runtime errors were captured
      // inside the VM by the wrapper.
      return toResult(dumpLogs(context), message, 1, false);
    }

    const stdout = dumpLogs(context);
    const errorText = readContextPrimitive(
      context,
      "globalThis.__tutorError === undefined ? '' : String(globalThis.__tutorError)",
    );
    return errorText
      ? toResult(stdout, errorText, 1, false)
      : toResult(stdout, "", 0, false);
  } catch (err: unknown) {
    // Defensive — catches setup bugs (or unexpected VM errors).
    return toResult("", err instanceof Error ? err.message : String(err), 1, false);
  }
}

// ── Python sandbox (subprocess) ───────────────────────────────────────────────

async function executePython(source: string, stdin?: string): Promise<ExecutionResult> {
  const start   = Date.now();
  const tmpFile = join(tmpdir(), `tutor_${uuidv4()}.py`);

  try {
    await writeFile(tmpFile, source, "utf8");

    const pythonBin = process.platform === "win32" ? "python" : "python3";
    const { stdout, stderr } = await runSubprocess(
      pythonBin,
      // -I = isolated mode (ignores PYTHON* env vars and user site-packages);
      // -B = no .pyc files, -X utf8 = UTF-8 stdio on every locale.
      ["-I", "-u", "-B", "-X", "utf8", tmpFile],
      {
        timeout:   maxExecMs(),
        maxBuffer: MAX_OUT_CHARS * 2,
        stdin,
        cwd:       tmpdir(),
        env:       subprocessEnv(),
      }
    );

    return {
      stdout:    stdout.slice(0, MAX_OUT_CHARS),
      stderr:    stderr.slice(0, MAX_OUT_CHARS),
      exitCode:  0,
      timedOut:  false,
      runtimeMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException & {
      code?: string; stdout?: string; stderr?: string; killed?: boolean;
    };
    const timedOut = e.killed === true || e.code === "ETIMEDOUT";
    return {
      stdout:    (e.stdout ?? "").slice(0, MAX_OUT_CHARS),
      stderr:    timedOut
        ? "Execution timed out."
        : (e.stderr ?? String(e)).slice(0, MAX_OUT_CHARS),
      exitCode:  1,
      timedOut,
      runtimeMs: Date.now() - start,
    };
  } finally {
    await rm(tmpFile, { force: true, recursive: true }).catch(() => {});
  }
}

// ── TypeScript sandbox (strip types → execute as JS) ──────────────────────────

async function executeTypeScript(source: string, stdin?: string): Promise<ExecutionResult> {
  // Fix: previous regex was too greedy and would mangle object literal values
  // (e.g. `{ a: number }` → `{ a }`). The tighter regex below only strips
  // type annotations that appear in function/variable declaration positions.
  const stripped = source
    // Remove return-type annotations: `): SomeType {` → `){`
    .replace(/\)\s*:\s*[\w<>\[\]|&., ]+(?=\s*\{)/g, ")")
    // Remove parameter/variable type annotations: `name: Type` before = , ) ; {
    .replace(/(\w)\s*:\s*[\w<>\[\]|&., ]+(?=\s*[=,);])/g, "$1")
    // Remove generic type params on declarations only
    .replace(/(?<=(?:function|class)\s+\w+)<[^>]+>/g, "")
    // Remove `export default` and `export` keywords
    .replace(/^export\s+(default\s+)?/gm, "");
  return executeJavaScript(stripped, stdin);
}

// ── Java sandbox (javac + java subprocess) ────────────────────────────────────

async function executeJava(source: string, stdin?: string): Promise<ExecutionResult> {
  const start   = Date.now();

  // Extract public class name from source — javac requires filename to match class name
  const classMatch = source.match(/public\s+class\s+(\w+)/);
  const className  = classMatch?.[1] ?? "Main";

  const tmpDir  = join(tmpdir(), `tutor_java_${uuidv4()}`);
  const srcFile = join(tmpDir, `${className}.java`);

  try {
    await mkdir(tmpDir, { recursive: true });
    await writeFile(srcFile, source, "utf8");

    // Step 1 — compile
    try {
      await runSubprocess("javac", [srcFile], {
        timeout:   maxExecMs(),
        maxBuffer: MAX_OUT_CHARS * 2,
        cwd:       tmpDir,
        env:       subprocessEnv(),
      });
    } catch (compileErr: unknown) {
      const e = compileErr as { stderr?: string; stdout?: string };
      return {
        stdout:    "",
        stderr:    (e.stderr ?? String(compileErr)).slice(0, MAX_OUT_CHARS),
        exitCode:  1,
        timedOut:  false,
        runtimeMs: Date.now() - start,
      };
    }

    // Step 2 — run
    const { stdout, stderr } = await runSubprocess(
      "java",
      ["-cp", tmpDir, className],
      {
        timeout:   maxExecMs(),
        maxBuffer: MAX_OUT_CHARS * 2,
        stdin,
        cwd:       tmpDir,
        env:       subprocessEnv(),
      }
    );

    return {
      stdout:    stdout.slice(0, MAX_OUT_CHARS),
      stderr:    stderr.slice(0, MAX_OUT_CHARS),
      exitCode:  0,
      timedOut:  false,
      runtimeMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException & {
      code?: string; stdout?: string; stderr?: string; killed?: boolean;
    };
    const timedOut = e.killed === true || e.code === "ETIMEDOUT";
    return {
      stdout:    (e.stdout ?? "").slice(0, MAX_OUT_CHARS),
      stderr:    timedOut
        ? "Execution timed out."
        : (e.stderr ?? String(e)).slice(0, MAX_OUT_CHARS),
      exitCode:  1,
      timedOut,
      runtimeMs: Date.now() - start,
    };
  } finally {
    // Clean up temp dir — blocking (not fire-and-forget) so killed/errored
    // runs don't leak directories on disk.
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── R sandbox (Rscript subprocess) ────────────────────────────────────────────

async function executeR(source: string, stdin?: string): Promise<ExecutionResult> {
  const start   = Date.now();
  const tmpFile = join(tmpdir(), `tutor_${uuidv4()}.R`);

  try {
    await writeFile(tmpFile, source, "utf8");

    const rscriptBin = process.platform === "win32" ? "Rscript.exe" : "Rscript";
    const { stdout, stderr } = await runSubprocess(
      rscriptBin,
      ["--vanilla", tmpFile],
      {
        timeout:   maxExecMs(),
        maxBuffer: MAX_OUT_CHARS * 2,
        stdin,
        cwd:       tmpdir(),
        env:       subprocessEnv(),
      }
    );

    return {
      stdout:    stdout.slice(0, MAX_OUT_CHARS),
      stderr:    stderr.slice(0, MAX_OUT_CHARS),
      exitCode:  0,
      timedOut:  false,
      runtimeMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException & {
      code?: string; stdout?: string; stderr?: string; killed?: boolean;
    };
    const timedOut = e.killed === true || e.code === "ETIMEDOUT";
    return {
      stdout:    (e.stdout ?? "").slice(0, MAX_OUT_CHARS),
      stderr:    timedOut
        ? "Execution timed out."
        : (e.stderr ?? String(e)).slice(0, MAX_OUT_CHARS),
      exitCode:  1,
      timedOut,
      runtimeMs: Date.now() - start,
    };
  } finally {
    await rm(tmpFile, { force: true, recursive: true }).catch(() => {});
  }
}

// ── Lightweight concurrency cap ───────────────────────────────────────────────
// Prevents a single client from spawning unbounded parallel subprocess/VM runs.
// Max 2 concurrent executions; additional requests wait on a FIFO queue.

const MAX_CONCURRENT_EXECUTIONS = Number(process.env.MAX_CONCURRENT_EXECUTIONS ?? 2);

let activeExecutions = 0;
const waitQueue: Array<() => void> = [];

async function acquire(): Promise<() => void> {
  if (activeExecutions < MAX_CONCURRENT_EXECUTIONS) {
    activeExecutions++;
    return release;
  }
  await new Promise<void>(resolve => waitQueue.push(resolve));
  activeExecutions++;
  return release;

  function release(): void {
    activeExecutions = Math.max(0, activeExecutions - 1);
    const next = waitQueue.shift();
    if (next) next();
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function execute(
  source:   string,
  language: Language,
  options?: { stdin?: string },
): Promise<ExecutionResult> {
  if (!process.env.ENABLE_CODE_EXECUTION || process.env.ENABLE_CODE_EXECUTION === "false") {
    return {
      stdout:    "",
      stderr:    "Code execution is disabled. Set ENABLE_CODE_EXECUTION=true in your .env file.",
      exitCode:  1,
      timedOut:  false,
      runtimeMs: 0,
    };
  }

  logger.info(`Executing ${language} code (${source.split("\n").length} lines)`);

  const release = await acquire();
  try {
    const stdin = options?.stdin;
    switch (language) {
      case "javascript": return await executeJavaScript(source, stdin);
      case "typescript": return await executeTypeScript(source, stdin);
      case "python":     return await executePython(source, stdin);
      case "java":       return await executeJava(source, stdin);
      case "r":          return await executeR(source, stdin);
      default:
        return {
          stdout:    "",
          stderr:    `Language "${language}" is not supported.`,
          exitCode:  1,
          timedOut:  false,
          runtimeMs: 0,
        };
    }
  } finally {
    release();
  }
}
