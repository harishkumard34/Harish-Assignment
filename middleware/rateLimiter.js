import { MemoryStore } from '../store/memoryStore.js';

/**
 * Custom Rate Limiting Middleware.
 * Implements a highly precise Sliding Window Log algorithm.
 * 
 * It automatically identifies the client:
 * 1. By `req.body.user_id` if present (Part 1 requirement)
 * 2. Falls back to Client IP address (`req.ip`) for endpoints without explicit user IDs.
 * 
 * @param {number} limit - Maximum allowed requests in the window (default: 5)
 * @param {number} windowMs - Rolling window duration in milliseconds (default: 60000ms / 1 min)
 */
export const rateLimiter = (limit = 5, windowMs = 60000) => {
  return (req, res, next) => {
    // 1. Identify the rate limit client key
    const rawUserId = req.body && req.body.user_id;
    const userId = typeof rawUserId === 'string' && rawUserId.trim() !== '' 
      ? rawUserId.trim() 
      : req.ip;

    // 2. Perform atomic in-memory rate limit check
    const result = MemoryStore.checkRateLimit(userId, limit, windowMs);

    // 3. Attach standard rate-limiting headers to response
    res.setHeader('X-RateLimit-Limit', limit);
    res.setHeader('X-RateLimit-Remaining', result.remaining);
    res.setHeader('X-RateLimit-Reset-Time', new Date(Date.now() + windowMs).toISOString());

    // 4. Reject request if limit is breached
    if (!result.allowed) {
      return res.status(429).json({
        error: "Too Many Requests",
        message: `Rate limit exceeded. You are allowed a maximum of ${limit} requests per rolling 1-minute window.`,
        user_id: userId,
        stats: {
          accepted_in_window: result.acceptedInWindow,
          rejected_cumulative: result.rejectedCumulative
        }
      });
    }

    // 5. Attach rate limit statistics to req object for controllers
    req.rateLimit = {
      userId,
      remaining: result.remaining,
      acceptedInWindow: result.acceptedInWindow,
      rejectedCumulative: result.rejectedCumulative
    };

    next();
  };
};
