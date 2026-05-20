import { Router } from 'express';
import { RequestController } from '../controllers/requestController.js';
import { rateLimiter } from '../middleware/rateLimiter.js';
import { validateRequestInput } from '../middleware/validator.js';

const router = Router();

// POST /request endpoint: Rate limited to 5 requests per user_id per minute
router.post(
  '/request', 
  validateRequestInput, // First validate format (user_id presence)
  rateLimiter(5, 60000), // Then apply sliding window rate limiter
  RequestController.handleRequest // Finally execute business logic
);

// GET /stats endpoint: Retrieve current statistics per user
router.get(
  '/stats', 
  RequestController.handleStats
);

export default router;
