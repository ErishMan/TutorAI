/**
 * ConfigStore — manages persistent storage for user LLM configurations,
 * including OpenRouter API keys and model choices.
 *
 * Stored at ~/.tutorai/config.json with restricted permissions (0600)
 * so sensitive API keys survive server/app restarts across sessions.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { homedir } from "os";
import { join, dirname } from "path";
import logger from "../utils/logger.js";

export interface StoredConfig {
  provider?:   "lmstudio" | "openrouter" | "custom";
  baseUrl?:    string;
  apiKey?:     string;
  model?:      string;
  maxTokens?:  number;
}

export function getConfigFilePath(): string {
  if (process.env.TUTORAI_CONFIG_PATH) {
    return process.env.TUTORAI_CONFIG_PATH;
  }
  return join(homedir(), ".tutorai", "config.json");
}

export function loadStoredConfig(): StoredConfig {
  const filePath = getConfigFilePath();
  try {
    if (!existsSync(filePath)) {
      return {};
    }
    const raw = readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw) as StoredConfig;
    if (typeof parsed === "object" && parsed !== null) {
      return parsed;
    }
  } catch (err) {
    logger.warn(`Failed to read stored config from ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {};
}

export function saveStoredConfig(updates: StoredConfig): void {
  const filePath = getConfigFilePath();
  try {
    const dir = dirname(filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const existing = loadStoredConfig();
    const merged: StoredConfig = {
      ...existing,
      ...updates,
    };
    writeFileSync(filePath, JSON.stringify(merged, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
    logger.info(`Persisted configuration to ${filePath}`);
  } catch (err) {
    logger.error(`Failed to save config to ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function clearStoredApiKey(): void {
  const filePath = getConfigFilePath();
  try {
    if (!existsSync(filePath)) return;
    const existing = loadStoredConfig();
    delete existing.apiKey;
    writeFileSync(filePath, JSON.stringify(existing, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
    logger.info(`Cleared stored API key from ${filePath}`);
  } catch (err) {
    logger.error(`Failed to clear stored API key: ${err instanceof Error ? err.message : String(err)}`);
  }
}
