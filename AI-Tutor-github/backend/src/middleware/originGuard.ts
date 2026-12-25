import { Request, Response, NextFunction } from "express";

/**
 * Origin allowlist for the local backend.
 *
 * The server only ever talks to the local UI: the Next.js dev server
 * (http://localhost:3000) or the static export served by the backend /
 * Electron shell (http://127.0.0.1:<port>). Requests without an Origin header
 * (curl, scripts, same-process health probes) are allowed. Anything else — an
 * arbitrary website trying to reach 127.0.0.1:3001 from the user's browser —
 * is rejected, so a random tab can't execute code or rewrite LLM config.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  // Optional explicit extra origins (comma-separated) via CORS_ORIGIN.
  const extra = (process.env.CORS_ORIGIN ?? "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

export function originGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  next();
}
