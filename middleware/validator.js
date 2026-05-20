import { MemoryStore } from '../store/memoryStore.js';

/**
 * Validates whether a string is a well-formed HTTP/HTTPS URL and complies
 * with maximum character length constraints.
 * 
 * @param {string} urlStr - The URL string to test
 * @returns {boolean} True if valid, false otherwise
 */
const isValidUrl = (urlStr) => {
  if (typeof urlStr !== 'string') return false;
  if (urlStr.length > 2048) return false;
  
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (err) {
    return false;
  }
};

/**
 * Validator middleware for POST /request (Part 1).
 * Verifies presence of user_id (non-empty string) and payload (any valid JSON).
 */
export const validateRequestInput = (req, res, next) => {
  const { user_id, payload } = req.body;
  
  if (user_id === undefined || user_id === null || typeof user_id !== 'string' || user_id.trim() === '') {
    return res.status(400).json({
      error: "Bad Request",
      message: "The field 'user_id' is required and must be a non-empty string."
    });
  }
  
  if (payload === undefined) {
    return res.status(400).json({
      error: "Bad Request",
      message: "The field 'payload' is required and can be any valid JSON value."
    });
  }
  
  next();
};

/**
 * Validator middleware for POST /products (Part 2).
 * Enforces schema requirements: name and unique SKU.
 * Implements media array size limits (max 20 URLs) and exact URL formatting.
 */
export const validateProductCreate = (req, res, next) => {
  const { name, sku, image_urls, video_urls } = req.body;
  
  // 1. Validate Name
  if (!name || typeof name !== 'string' || name.trim() === '') {
    return res.status(400).json({
      error: "Bad Request",
      message: "The field 'name' is required and must be a non-empty string."
    });
  }
  
  // 2. Validate SKU
  if (!sku || typeof sku !== 'string' || sku.trim() === '') {
    return res.status(400).json({
      error: "Bad Request",
      message: "The field 'sku' is required and must be a non-empty string."
    });
  }
  
  // 3. Reject duplicate SKU (409 Conflict)
  if (MemoryStore.skuExists(sku)) {
    return res.status(409).json({
      error: "Conflict",
      message: `Duplicate sku: A product with SKU '${sku.trim()}' already exists in the catalog.`
    });
  }
  
  // 4. Validate Image URLs Array (max 20)
  if (image_urls !== undefined) {
    if (!Array.isArray(image_urls)) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'image_urls' must be an array of strings."
      });
    }
    
    if (image_urls.length > 20) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'image_urls' exceeds the maximum limit of 20 URLs per request."
      });
    }
    
    for (let i = 0; i < image_urls.length; i++) {
      if (!isValidUrl(image_urls[i])) {
        return res.status(400).json({
          error: "Bad Request",
          message: `Invalid URL at image_urls[${i}]. URLs must begin with http:// or https:// and not exceed 2048 characters.`
        });
      }
    }
  }
  
  // 5. Validate Video URLs Array (max 20)
  if (video_urls !== undefined) {
    if (!Array.isArray(video_urls)) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'video_urls' must be an array of strings."
      });
    }
    
    if (video_urls.length > 20) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'video_urls' exceeds the maximum limit of 20 URLs per request."
      });
    }
    
    for (let i = 0; i < video_urls.length; i++) {
      if (!isValidUrl(video_urls[i])) {
        return res.status(400).json({
          error: "Bad Request",
          message: `Invalid URL at video_urls[${i}]. URLs must begin with http:// or https:// and not exceed 2048 characters.`
        });
      }
    }
  }
  
  next();
};

/**
 * Validator middleware for POST /products/:id/media (Part 2).
 * Assures at least one media array is provided, enforces size and content restrictions.
 */
export const validateMediaAppend = (req, res, next) => {
  const { image_urls, video_urls } = req.body;
  
  const hasImages = Array.isArray(image_urls) && image_urls.length > 0;
  const hasVideos = Array.isArray(video_urls) && video_urls.length > 0;
  
  if (!hasImages && !hasVideos) {
    return res.status(400).json({
      error: "Bad Request",
      message: "Empty body. At least one of 'image_urls' or 'video_urls' is required with non-empty values."
    });
  }
  
  if (image_urls !== undefined) {
    if (!Array.isArray(image_urls)) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'image_urls' must be an array of strings."
      });
    }
    
    if (image_urls.length > 20) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'image_urls' exceeds the maximum limit of 20 URLs."
      });
    }
    
    for (let i = 0; i < image_urls.length; i++) {
      if (!isValidUrl(image_urls[i])) {
        return res.status(400).json({
          error: "Bad Request",
          message: `Invalid URL at image_urls[${i}]. Must start with http:// or https:// and be under 2048 characters.`
        });
      }
    }
  }
  
  if (video_urls !== undefined) {
    if (!Array.isArray(video_urls)) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'video_urls' must be an array of strings."
      });
    }
    
    if (video_urls.length > 20) {
      return res.status(400).json({
        error: "Bad Request",
        message: "'video_urls' exceeds the maximum limit of 20 URLs."
      });
    }
    
    for (let i = 0; i < video_urls.length; i++) {
      if (!isValidUrl(video_urls[i])) {
        return res.status(400).json({
          error: "Bad Request",
          message: `Invalid URL at video_urls[${i}]. Must start with http:// or https:// and be under 2048 characters.`
        });
      }
    }
  }
  
  next();
};

/**
 * Validator middleware for GET /products pagination query parameters.
 * Automatically handles page/page_size, mapping them to limit/offset.
 * Limits page bounds to prevent abuse.
 */
export const validatePagination = (req, res, next) => {
  let { limit, offset, page, page_size } = req.query;
  
  let finalLimit = 10;
  let finalOffset = 0;
  
  // 1. Support for limit / offset parameters
  if (limit !== undefined) {
    const parsedLimit = parseInt(limit, 10);
    if (isNaN(parsedLimit) || parsedLimit < 1) {
      return res.status(400).json({
        error: "Bad Request",
        message: "Query parameter 'limit' must be a positive integer."
      });
    }
    finalLimit = parsedLimit;
  }
  
  if (offset !== undefined) {
    const parsedOffset = parseInt(offset, 10);
    if (isNaN(parsedOffset) || parsedOffset < 0) {
      return res.status(400).json({
        error: "Bad Request",
        message: "Query parameter 'offset' must be a non-negative integer."
      });
    }
    finalOffset = parsedOffset;
  }
  
  // 2. Support for page / page_size parameters (alternative standard)
  if (page !== undefined || page_size !== undefined) {
    const parsedPage = page !== undefined ? parseInt(page, 10) : 1;
    const parsedPageSize = page_size !== undefined ? parseInt(page_size, 10) : 10;
    
    if (isNaN(parsedPage) || parsedPage < 1) {
      return res.status(400).json({
        error: "Bad Request",
        message: "Query parameter 'page' must be a positive integer starting from 1."
      });
    }
    
    if (isNaN(parsedPageSize) || parsedPageSize < 1) {
      return res.status(400).json({
        error: "Bad Request",
        message: "Query parameter 'page_size' must be a positive integer."
      });
    }
    
    finalLimit = parsedPageSize;
    finalOffset = (parsedPage - 1) * parsedPageSize;
  }
  
  // Enforce a hard maximum of 100 items per request for performance safety
  if (finalLimit > 100) {
    finalLimit = 100;
  }
  
  // Attach resolved pagination numbers to request
  req.pagination = { limit: finalLimit, offset: finalOffset };
  
  next();
};
