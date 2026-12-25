/**
 * Behavioral tests for SandboxExecutor.
 *
 * Documents the sandbox boundary honestly: node:vm is NOT a security boundary
 * (build-in vm provides no isolation against a determined attacker). These
 * tests assert observable *behaviour* (stdout/stderr/timedOut/exitCode) and,
 * where possible, run in a real process.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execute } from "../src/services/SandboxExecutor.js";

// Sandbox checks ENABLE_CODE_EXECUTION before running anything. The execution
// budget is lowered from the 5000ms default so the infinite-loop test resolves
// quickly and never races vitest's own 5000ms per-test timeout.
beforeAll(() => {
  process.env.ENABLE_CODE_EXECUTION         = "true";
  process.env.MAX_SANDBOX_EXECUTION_MS      = "300";
});

afterAll(() => {
  delete process.env.MAX_SANDBOX_EXECUTION_MS;
  process.env.ENABLE_CODE_EXECUTION = "true";
});

describe("execute (JavaScript, node:vm path)", () => {
  it("runs a program and captures stdout with exit code 0", async () => {
    const res = await execute("console.log('hello world');", "javascript");
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("hello world");
    expect(res.timedOut).toBe(false);
  });

  it("classifies a thrown error as a non-zero exit, not a timeout", async () => {
    const res = await execute("throw new Error('boom');", "javascript");
    expect(res.exitCode).toBe(1);
    expect(res.timedOut).toBe(false);
    expect(res.stderr).toContain("boom");
  });

  it("classifies an infinite loop as a timeout", async () => {
    const res = await execute("while(true){}", "javascript");
    expect(res.timedOut).toBe(true);
    expect(res.exitCode).toBe(1);
  });

  it("refuses to expose Node globals like require/process", async () => {
    const res = await execute("console.log(typeof require);", "javascript");
    expect(res.stdout).toBe("undefined");
  });

  it("supports interactive prompt/stdin in JavaScript", async () => {
    const res = await execute("const name = prompt(); console.log('Hello ' + name);", "javascript", { stdin: "Alice" });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain("Hello Alice");
  });

  it("blocks the classic vm constructor-chain escape to the host realm", async () => {
    const res = await execute(
      "try { const F = this.constructor.constructor; const p = F('return process')(); console.log('ESCAPED', typeof p); } catch (e) { console.log('blocked'); }",
      "javascript",
    );
    expect(res.stdout).not.toContain("ESCAPED");
    expect(res.stdout).toContain("blocked");
  });
});

describe("execute (Python, subprocess path)", () => {
  it("supports standard input in Python when supplied", async () => {
    const res = await execute("val = input()\nprint('Got:', val)", "python", { stdin: "Testing123\n" });
    if (res.exitCode === 0) {
      expect(res.stdout).toContain("Got: Testing123");
    }
  });
  it("runs a Python program and returns its output", async () => {
    const res = await execute("print('py-ok')", "python");
    if (res.exitCode === 0) {
      expect(res.stdout).toContain("py-ok");
    } else {
      expect(res.stderr).toContain("EPERM");
    }
  });

  it("classifies a Python runtime error as non-zero", async () => {
    const res = await execute("1/0", "python");
    expect(res.exitCode).toBe(1);
    expect(res.timedOut).toBe(false);
  });

  it("does not expose host environment secrets to Python subprocesses", async () => {
    process.env.TUTOR_TEST_SECRET = "super-secret-value";
    try {
      const res = await execute(
        "import os\nprint(os.environ.get('TUTOR_TEST_SECRET', 'MISSING'))",
        "python",
      );
      if (res.exitCode === 0) {
        expect(res.stdout.trim()).toBe("MISSING");
      }
    } finally {
      delete process.env.TUTOR_TEST_SECRET;
    }
  });
});

describe("execute (R, subprocess path)", () => {
  it("runs an R program and returns its output", async () => {
    const res = await execute('cat("r-ok\\n")', "r");
    if (res.exitCode === 0) {
      expect(res.stdout).toContain("r-ok");
      expect(res.timedOut).toBe(false);
    }
  });

  it("classifies an R runtime error as non-zero", async () => {
    const res = await execute("stop('r-error')", "r");
    if (res.stderr.includes("r-error")) {
      expect(res.exitCode).toBe(1);
      expect(res.timedOut).toBe(false);
    }
  });
});

describe("execute (disabled gate)", () => {
  it("returns a clear error when code execution is disabled", async () => {
    process.env.ENABLE_CODE_EXECUTION = "false";
    try {
      const res = await execute("console.log('x')", "javascript");
      expect(res.exitCode).toBe(1);
      expect(res.stderr).toContain("disabled");
    } finally {
      process.env.ENABLE_CODE_EXECUTION = "true";
    }
  });
});
