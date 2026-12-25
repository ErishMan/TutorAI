import "dotenv/config";
import "express-async-errors";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { errorHandler } from "./middleware/errorHandler.js";
import { isAllowedOrigin, originGuard } from "./middleware/originGuard.js";
import chatRouter    from "./routes/chat.js";
import executeRouter from "./routes/execute.js";
import sessionRouter from "./routes/session.js";
import healthRouter  from "./routes/health.js";
import configRouter  from "./routes/config.js";
import logger from "./utils/logger.js";

import { existsSync } from "fs";
import { resolve, join } from "path";

const app  = express();
const PORT = Number(process.env.PORT ?? 3001);

// ── Security middleware ───────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      // Everything (Monaco included) ships locally — no remote CDN, font, or
      // API origins are needed in the browser. Next.js needs inline scripts for
      // hydration, and Monaco's AMD loader still relies on inline evaluation.
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'", "'unsafe-inline'", "'unsafe-eval'", "blob:"],
      styleSrc:   ["'self'", "'unsafe-inline'"],
      fontSrc:    ["'self'", "data:"],
      imgSrc:     ["'self'", "data:", "blob:"],
      // The browser only talks to this local server; LLM provider calls are
      // made server-side, never from the renderer.
      connectSrc: ["'self'", "http://localhost:*", "http://127.0.0.1:*"],
      workerSrc:  ["'self'", "blob:"],
      objectSrc:  ["'none'"],
      baseUri:    ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

app.use(cors({
  // Only local UI origins (dev server on localhost:3000, static export / Electron
  // on 127.0.0.1:<port>) or tools with no Origin header are allowed.
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  methods: ["GET", "POST", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));
// CORS alone only hides responses; this rejects cross-origin requests outright
// (including simple GET/POSTs that skip preflight) before any route runs.
app.use(originGuard);
app.use(express.json({ limit: "1mb" }));

// ── Rate limiting ─────────────────────────────────────────────────────────────
const limiter = rateLimit({
  windowMs: 60 * 1000,   // 1 minute
  max: 60,               // 60 requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please slow down." },
});
app.use(limiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/health",   healthRouter);
app.use("/chat",     chatRouter);
app.use("/execute",  executeRouter);
app.use("/sessions", sessionRouter);
app.use("/config",   configRouter);

// ── Serve Static Frontend (Production / Desktop App) ──────────────────────────
const candidateStaticDirs = [
  process.env.STATIC_DIR,
  resolve(process.cwd(), "frontend/out"),
  resolve(process.cwd(), "../frontend/out"),
  resolve(__dirname, "../frontend/out"),
  resolve(__dirname, "../../frontend/out"),
].filter(Boolean) as string[];

const staticDir = candidateStaticDirs.find(dir => existsSync(dir) && existsSync(join(dir, "index.html")));

if (staticDir) {
  logger.info(`Serving frontend static files from: ${staticDir}`);
  app.use(express.static(staticDir));

  // Fallback to index.html for client-side routing on non-API routes
  app.get("*", (req, res, next) => {
    if (
      req.path.startsWith("/chat") ||
      req.path.startsWith("/execute") ||
      req.path.startsWith("/sessions") ||
      req.path.startsWith("/health") ||
      req.path.startsWith("/config")
    ) {
      return next();
    }
    res.sendFile(join(staticDir, "index.html"));
  });
}

// ── 404 — unknown API routes return JSON ──────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use(errorHandler);

// ── Start ─────────────────────────────────────────────────────────────────────
const server = app.listen(PORT, "127.0.0.1", () => {
  logger.info(`🎓 AI Tutor backend running on http://127.0.0.1:${PORT}`);
  logger.info(`   LM Studio: ${process.env.LM_STUDIO_BASE_URL ?? "http://127.0.0.1:1234/v1"}`);
  logger.info(`   Environment: ${process.env.NODE_ENV ?? "development"}`);
});

export { app, server };
export default app;
