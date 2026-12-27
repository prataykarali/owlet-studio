import type { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  maxPerMinute: number;
  windowMs?: number;
  maxBuckets?: number;
}

export interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const cleaned = (rawIp || '').trim();
  if (!cleaned) return 'unknown';
  if (cleaned.startsWith('::ffff:')) {
    return cleaned.slice('::ffff:'.length);
  }
  return cleaned;
}

export function extractClientIp(req: Pick<Request, 'ip' | 'socket'>): string {
  // Rely on Express's req.ip (which respects app.set('trust proxy', ...))
  // rather than blindly trusting spoofable X-Forwarded-For headers.
  return normalizeClientIp(req.ip || req.socket?.remoteAddress || 'unknown');
}

export function createRateLimiter(options: RateLimitOptions) {
  const maxPerMinute = Math.max(1, options.maxPerMinute);
  const windowMs = Math.max(1_000, options.windowMs ?? 60_000);
  const maxBuckets = Math.max(10, options.maxBuckets ?? 5_000);
  const buckets = new Map<string, RateLimitBucket>();

  const evictIfNeeded = (now: number) => {
    if (buckets.size < maxBuckets) return;
    // First pass: remove expired entries
    for (const [key, entry] of buckets) {
      if (now > entry.resetAt) {
        buckets.delete(key);
      }
    }
    // Second pass: if still at/above hard cap, evict oldest entries (Map preserves insertion order)
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  const check = (ip: string, now = Date.now()): { allowed: boolean; remaining: number; resetAt: number } => {
    const key = normalizeClientIp(ip);
    const existing = buckets.get(key);
    if (!existing || now > existing.resetAt) {
      if (existing) buckets.delete(key);
      evictIfNeeded(now);
      const resetAt = now + windowMs;
      buckets.set(key, { count: 1, resetAt });
      return { allowed: true, remaining: Math.max(0, maxPerMinute - 1), resetAt };
    }
    // Refresh recency in Map
    buckets.delete(key);
    buckets.set(key, existing);
    if (existing.count >= maxPerMinute) {
      return { allowed: false, remaining: 0, resetAt: existing.resetAt };
    }
    existing.count += 1;
    return { allowed: true, remaining: Math.max(0, maxPerMinute - existing.count), resetAt: existing.resetAt };
  };

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const ip = extractClientIp(req);
    const result = check(ip);
    if (!result.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Too many requests in a minute. Please pause briefly and try again.',
      });
    }
    return next();
  };

  return {
    middleware,
    check,
    getBucketCount: () => buckets.size,
    clear: () => buckets.clear(),
  };
}
