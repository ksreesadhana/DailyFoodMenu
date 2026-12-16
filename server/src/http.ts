import type { ErrorRequestHandler, RequestHandler } from 'express';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Invalid id');
  }
  return id;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // A database constraint caught something the route's own checks did not, for
  // example two requests creating the same name at once
  if (err?.code === 'ERR_SQLITE_ERROR' && /constraint failed/i.test(String(err.message))) {
    res.status(409).json({ error: 'That change conflicts with existing data.' });
    return;
  }
  // Malformed JSON bodies and similar client errors raised by Express middleware
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  const message =
    status === 500 ? 'Internal server error' : err?.type === 'entity.parse.failed' ? 'Request body is not valid JSON' : String(err.message);
  res.status(status).json({ error: message });
};
