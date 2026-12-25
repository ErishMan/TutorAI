import { Request, Response, NextFunction } from "express";
import logger from "../utils/logger.js";

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // Thrown values are not always Error instances (e.g. a bare string) — guard
  // so err.message can't silently become undefined.
  const msg   = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;

  logger.error(`Unhandled error: ${msg}`, { stack });

  const status = (err as { status?: number }).status ?? (msg.toLowerCase().includes("timed out") ? 504 : 500);
  
  // Safe messages to surface to users even in production
  const isSafeMessage =
    status === 504 ||
    msg.toLowerCase().includes("timed out") ||
    msg.toLowerCase().includes("rate limit") ||
    msg.toLowerCase().includes("llm provider") ||
    msg.toLowerCase().includes("model");

  const message =
    process.env.NODE_ENV === "production" && !isSafeMessage
      ? "An internal error occurred."
      : msg;

  res.status(status).json({ error: message });
}