import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { z } from "zod";

/** An error the browser can explain. `code` is translated there. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, "invalid");
  return result.data;
}

export function onError(error: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) return void res.status(error.status).json({ error: error.code });
  const status = (error as { status?: number }).status;
  if (status && status >= 400 && status < 500) return void res.status(status).json({ error: "invalid" });
  console.error("[http]", error);
  res.status(500).json({ error: "server" });
}

/** Fixed window for each address. Enough for one process, which is how the office runs. */
export function rateLimit(max: number, windowMs: number): RequestHandler {
  const hits = new Map<string, { count: number; until: number }>();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [key, h] of hits) if (h.until < now) hits.delete(key);
    const key = req.ip ?? "";
    const hit = hits.get(key);
    if (!hit || hit.until < now) hits.set(key, { count: 1, until: now + windowMs });
    else if (++hit.count > max) return next(new HttpError(429, "tooMany"));
    next();
  };
}

/** Browsers cannot send JSON to another site without a preflight, so asking for it stops cross-site requests. */
export const jsonOnly: RequestHandler = (req, _res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && !req.is("application/json")) return next(new HttpError(415, "invalid"));
  next();
};
