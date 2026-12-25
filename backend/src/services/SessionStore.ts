import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync } from "fs";
import { join } from "path";
import { Session, LearnerState, Language } from "../types/index.js";
import { v4 as uuidv4 } from "uuid";
import logger from "../utils/logger.js";

import { homedir } from "os";

const TTL_MS = Number(process.env.SESSION_TTL_MS ?? 7_200_000); // 2h default

function resolveSessionDir(): string {
  if (process.env.SESSION_DIR) return process.env.SESSION_DIR;
  const cwd = process.cwd();
  if (!cwd || cwd === "/") {
    return join(homedir(), ".tutorai", "sessions");
  }
  return join(cwd, ".sessions");
}

const SESSION_DIR = resolveSessionDir();

// Ensure session directory exists
try {
  if (!existsSync(SESSION_DIR)) {
    mkdirSync(SESSION_DIR, { recursive: true });
  }
} catch (err) {
  logger.warn(`SessionStore: could not create session directory ${SESSION_DIR}`, err);
}

const store = new Map<string, Session>();

function sessionFilePath(id: string): string {
  return join(SESSION_DIR, `${id}.json`);
}

function persistToDisk(session: Session): void {
  try {
    writeFileSync(sessionFilePath(session.id), JSON.stringify(session, null, 2), "utf8");
  } catch (err) {
    logger.warn(`SessionStore: failed to persist session ${session.id} to disk`, err);
  }
}

function removeFromDisk(id: string): void {
  try {
    const file = sessionFilePath(id);
    if (existsSync(file)) {
      unlinkSync(file);
    }
  } catch (err) {
    logger.warn(`SessionStore: failed to delete session file for ${id}`, err);
  }
}

// Load existing non-expired sessions from disk on startup
function initFromDisk(): void {
  try {
    if (!existsSync(SESSION_DIR)) return;
    const files = readdirSync(SESSION_DIR).filter(f => f.endsWith(".json"));
    const now = Date.now();
    let loaded = 0;
    let expired = 0;

    for (const file of files) {
      try {
        const raw = readFileSync(join(SESSION_DIR, file), "utf8");
        const session = JSON.parse(raw) as Session;
        if (session && session.id) {
          if (now - session.updatedAt > TTL_MS) {
            unlinkSync(join(SESSION_DIR, file));
            expired++;
          } else {
            store.set(session.id, session);
            loaded++;
          }
        }
      } catch {
        // Skip corrupt files
      }
    }
    if (loaded > 0 || expired > 0) {
      logger.info(`SessionStore: restored ${loaded} sessions from disk (${expired} expired pruned)`);
    }
  } catch (err) {
    logger.warn("SessionStore: error initializing from disk", err);
  }
}

initFromDisk();

// Evict stale sessions every 30 minutes
const ttlInterval = setInterval(() => {
  const now = Date.now();
  let evicted = 0;
  for (const [id, session] of store) {
    if (now - session.updatedAt > TTL_MS) {
      store.delete(id);
      removeFromDisk(id);
      evicted++;
    }
  }
  if (evicted > 0) logger.info(`SessionStore: evicted ${evicted} stale sessions`);
}, 30 * 60 * 1000);
ttlInterval.unref(); // don't keep the process alive on this timer alone

const defaultLearnerState: LearnerState = {
  estimatedSkill:   0.3,
  confusion:        0,
  mastery:          0,
  frustration:      0,
  misconceptions:   [],
  masteredConcepts: [],
  preferredPace:    "normal",
};

export function createSession(
  language:   Language  = "python",
  topic:      string    = "programming fundamentals",
  difficulty: Session["difficulty"] = "beginner",
): Session {
  const session: Session = {
    id:           uuidv4(),
    createdAt:    Date.now(),
    updatedAt:    Date.now(),
    language,
    topic,
    difficulty,
    turns:        [],
    learnerState: { ...defaultLearnerState },
    currentMode:  "chat",
  };
  store.set(session.id, session);
  persistToDisk(session);
  logger.info(`Session created: ${session.id} topic=${topic} lang=${language}`);
  return session;
}

export function getSession(id: string): Session | undefined {
  return store.get(id);
}

export function updateSession(
  id:    string,
  patch: Partial<Session>,
): Session {
  const existing = store.get(id);
  if (!existing) throw new Error(`Session not found: ${id}`);
  const updated: Session = { ...existing, ...patch, updatedAt: Date.now() };
  store.set(id, updated);
  persistToDisk(updated);
  return updated;
}

export function deleteSession(id: string): void {
  store.delete(id);
  removeFromDisk(id);
}

export function getSessionCount(): number {
  return store.size;
}