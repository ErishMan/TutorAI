import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { join } from "path";
import { unlinkSync, existsSync } from "fs";
import { tmpdir } from "os";

const testConfigPath = join(process.cwd(), "tests", ".test-config.json");
process.env.TUTORAI_CONFIG_PATH = testConfigPath;

import { getLlmConfig, updateLlmConfig, testLlmConnection } from "../src/services/LmStudioClient.js";
import { loadStoredConfig } from "../src/services/ConfigStore.js";

describe("LLM Configuration & Provider Management", () => {
  it("returns the default configuration", () => {
    const config = getLlmConfig();
    expect(config).toHaveProperty("provider");
    expect(config).toHaveProperty("baseUrl");
    expect(config).toHaveProperty("model");
  });

  it("updates provider to openrouter with appropriate defaults", () => {
    const updated = updateLlmConfig({
      provider: "openrouter",
      model: "meta-llama/llama-3.3-70b-instruct",
      apiKey: "sk-or-v1-mock-key",
    });

    expect(updated.provider).toBe("openrouter");
    expect(updated.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(updated.model).toBe("meta-llama/llama-3.3-70b-instruct");
    expect(updated.apiKey).toBe("sk-or-v1-mock-key");

    const current = getLlmConfig();
    expect(current.provider).toBe("openrouter");

    // Reset back to lmstudio
    updateLlmConfig({
      provider: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
      apiKey: "lm-studio",
      model: "local-model",
    });
  });

  it("handles trailing slashes on custom baseUrl cleanly", () => {
    const updated = updateLlmConfig({
      provider: "custom",
      baseUrl: "https://my-custom-proxy.com/v1///",
      apiKey: "custom-key",
      model: "custom-model",
    });

    expect(updated.baseUrl).toBe("https://my-custom-proxy.com/v1");

    // Reset back to lmstudio
    updateLlmConfig({
      provider: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
      apiKey: "lm-studio",
      model: "local-model",
    });
  });

  it("persists configuration to disk and restores it", () => {
    updateLlmConfig({
      provider: "openrouter",
      apiKey: "sk-or-v1-persistent-key",
      model: "anthropic/claude-3.5-sonnet",
    });

    const active = getLlmConfig();
    expect(active.apiKey).toBe("sk-or-v1-persistent-key");
    expect(active.model).toBe("anthropic/claude-3.5-sonnet");

    // Verify it was actually written to disk
    const onDisk = loadStoredConfig();
    expect(onDisk.apiKey).toBe("sk-or-v1-persistent-key");
    expect(onDisk.model).toBe("anthropic/claude-3.5-sonnet");

    // Test explicit key clearing
    const cleared = updateLlmConfig({
      clearApiKey: true,
    });
    expect(cleared.apiKey).toBe("");
    expect(loadStoredConfig().apiKey).toBeUndefined();

    // Reset back to lmstudio
    updateLlmConfig({
      provider: "lmstudio",
      baseUrl: "http://localhost:1234/v1",
      apiKey: "lm-studio",
      model: "local-model",
    });
  });

  it("returns connection failure gracefully for unreachable endpoints", async () => {
    const result = await testLlmConnection({
      baseUrl: "http://127.0.0.1:59999/v1",
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
  });

  afterAll(() => {
    if (existsSync(testConfigPath)) {
      unlinkSync(testConfigPath);
    }
  });
});
