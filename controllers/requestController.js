import { MemoryStore } from '../store/memoryStore.js';

/**
 * Request Controller.
 * Handles rate-limited requests and system stats reporting.
 */
export const RequestController = {
  /**
   * Handles POST /request.
   * Responds only when the rateLimiter middleware allows the request to pass.
   * Returns a 201 Created status containing transaction receipt.
   */
  handleRequest(req, res, next) {
    try {
      const { user_id, payload } = req.body;
      const rateLimitDetails = req.rateLimit; // Attached by rateLimiter middleware
      
      // Construct a premium transaction confirmation payload
      return res.status(201).json({
        status: "success",
        message: "Request successfully accepted and recorded.",
        user_id: rateLimitDetails.userId,
        timestamp: new Date().toISOString(),
        data: {
          payload
        },
        rate_limit: {
          remaining: rateLimitDetails.remaining,
          accepted_in_window: rateLimitDetails.acceptedInWindow,
          rejected_cumulative: rateLimitDetails.rejectedCumulative
        }
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Handles GET /stats.
   * Retrieves statistics showing number of accepted requests in the current window
   * and the cumulative number of rate-limit rejections.
   * 
   * Supports:
   * - Optional `user_id` query parameter: GET /stats?user_id=user123
   * - If omitted, lists statistics for all currently tracked users.
   */
  handleStats(req, res, next) {
    try {
      const { user_id } = req.query;
      
      if (user_id && typeof user_id === 'string' && user_id.trim() !== '') {
        const stats = MemoryStore.getStats(user_id.trim());
        return res.status(200).json({
          status: "success",
          data: stats
        });
      }
      
      // Retrieve stats for all users in memory
      const allStats = MemoryStore.getAllStats();
      return res.status(200).json({
        status: "success",
        total_tracked_users: allStats.length,
        data: allStats
      });
    } catch (err) {
      next(err);
    }
  }
};
