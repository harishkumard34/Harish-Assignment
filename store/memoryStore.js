import crypto from 'crypto';

// In-memory collections
const rateLimitLogs = new Map(); // user_id -> number[] (timestamps)
const rateLimitStats = new Map(); // user_id -> { acceptedCount: number, rejectedCount: number }

const products = new Map(); // id -> ProductMetadata (excluding heavy media lists)
const productMedia = new Map(); // id -> { image_urls: string[], video_urls: string[] }
const skuIndex = new Map(); // sku (string) -> id (string) (for O(1) uniqueness validation)

export const MemoryStore = {
  // ==========================================
  // RATE LIMIT STORE METHODS
  // ==========================================
  
  /**
   * Evaluates the rate limit for a user using a sliding window log of 1 minute.
   * Since Node.js runs in a single-threaded event loop, all synchronous operations
   * are atomic and completely thread/concurrency safe.
   * 
   * @param {string} userId - The unique identifier of the user/client
   * @param {number} limit - Maximum number of requests allowed in the window (default: 5)
   * @param {number} windowMs - Duration of the rolling window in milliseconds (default: 60000ms)
   * @returns {Object} Rate limit evaluation results
   */
  checkRateLimit(userId, limit = 5, windowMs = 60000) {
    const now = Date.now();
    
    // Initialize logs for new users
    if (!rateLimitLogs.has(userId)) {
      rateLimitLogs.set(userId, []);
    }
    
    // Initialize statistics tracking for new users
    if (!rateLimitStats.has(userId)) {
      rateLimitStats.set(userId, { acceptedCount: 0, rejectedCount: 0 });
    }
    
    const timestamps = rateLimitLogs.get(userId);
    const stats = rateLimitStats.get(userId);
    
    // 1. Filter out timestamps older than the rolling window (sliding window logic)
    const windowStart = now - windowMs;
    const currentWindowTimestamps = timestamps.filter(t => t >= windowStart);
    
    // Update store with only active timestamps
    rateLimitLogs.set(userId, currentWindowTimestamps);
    
    const countInWindow = currentWindowTimestamps.length;
    
    if (countInWindow < limit) {
      // Request is ALLOWED
      currentWindowTimestamps.push(now);
      stats.acceptedCount += 1;
      
      return {
        allowed: true,
        remaining: limit - currentWindowTimestamps.length,
        acceptedInWindow: currentWindowTimestamps.length,
        rejectedCumulative: stats.rejectedCount
      };
    } else {
      // Request is REJECTED (Rate limit exceeded)
      stats.rejectedCount += 1;
      
      return {
        allowed: false,
        remaining: 0,
        acceptedInWindow: countInWindow,
        rejectedCumulative: stats.rejectedCount
      };
    }
  },

  /**
   * Retrieves statistics for a specific user.
   * 
   * @param {string} userId - Unique identifier of the user
   * @param {number} windowMs - Rolling window duration in ms (default: 60000ms)
   * @returns {Object} User stats
   */
  getStats(userId, windowMs = 60000) {
    const now = Date.now();
    const timestamps = rateLimitLogs.get(userId) || [];
    const stats = rateLimitStats.get(userId) || { acceptedCount: 0, rejectedCount: 0 };
    
    // Calculate number of accepted requests inside the current rolling 1-minute window
    const windowStart = now - windowMs;
    const acceptedInWindow = timestamps.filter(t => t >= windowStart).length;
    
    return {
      user_id: userId,
      accepted_in_window: acceptedInWindow,
      rejected_cumulative: stats.rejectedCount
    };
  },

  /**
   * Retrieves statistics for all users tracked by the rate limiter.
   * 
   * @param {number} windowMs - Rolling window duration in ms (default: 60000ms)
   * @returns {Array<Object>} List of all users' statistics
   */
  getAllStats(windowMs = 60000) {
    const allUsers = Array.from(rateLimitStats.keys());
    return allUsers.map(userId => this.getStats(userId, windowMs));
  },

  // ==========================================
  // PRODUCT CATALOG STORE METHODS
  // ==========================================

  /**
   * Checks if an SKU is already registered in the system (case-insensitive).
   * 
   * @param {string} sku - Stock Keeping Unit string
   * @returns {boolean} True if duplicate, false if unique
   */
  skuExists(sku) {
    if (!sku) return false;
    return skuIndex.has(sku.trim().toLowerCase());
  },

  /**
   * Adds a new product to the catalog.
   * Splits product metadata and heavy media arrays into separate Map collections.
   * 
   * @param {Object} productData
   * @param {string} productData.name - Product name
   * @param {string} productData.sku - Unique SKU
   * @param {Array<string>} [productData.image_urls] - Array of product image URLs
   * @param {Array<string>} [productData.video_urls] - Array of product video URLs
   * @returns {Object} The created product's metadata
   */
  addProduct({ name, sku, image_urls = [], video_urls = [] }) {
    const id = crypto.randomUUID();
    const trimmedSku = sku.trim();
    const normalizedSkuKey = trimmedSku.toLowerCase();
    
    const imageCount = image_urls.length;
    const videoCount = video_urls.length;
    const thumbnailUrl = imageCount > 0 ? image_urls[0] : null;
    const createdAt = new Date().toISOString();
    
    // 1. Store only lightweight metadata in the products Map
    const metadata = {
      id,
      name: name.trim(),
      sku: trimmedSku,
      image_count: imageCount,
      video_count: videoCount,
      thumbnail_url: thumbnailUrl,
      created_at: createdAt
    };
    products.set(id, metadata);
    
    // 2. Store heavier media arrays in the separate productMedia Map
    productMedia.set(id, {
      image_urls: [...image_urls],
      video_urls: [...video_urls]
    });
    
    // 3. Register SKU mapping for O(1) duplicate checks
    skuIndex.set(normalizedSkuKey, id);
    
    return metadata;
  },

  /**
   * Lists products with metadata only (high-performance pagination).
   * Decoupled design guarantees high performance: full media arrays are never 
   * accessed, scanned, or serialized during list operations.
   * 
   * @param {number} limit - Maximum number of products to return
   * @param {number} offset - Offset index to start retrieving from
   * @returns {Object} Paginated product items and overall count
   */
  listProducts(limit = 10, offset = 0) {
    const allProducts = Array.from(products.values());
    
    // Sort products by creation time (newest first)
    allProducts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    
    const paginatedItems = allProducts.slice(offset, offset + limit);
    
    return {
      products: paginatedItems,
      total: allProducts.length
    };
  },

  /**
   * Retrieves complete product details by combining metadata with its media arrays.
   * Used for the product detail view where detailed media is requested.
   * 
   * @param {string} id - Product ID
   * @returns {Object|null} Full product object or null if not found
   */
  getProductDetail(id) {
    const metadata = products.get(id);
    if (!metadata) return null;
    
    const media = productMedia.get(id) || { image_urls: [], video_urls: [] };
    
    return {
      ...metadata,
      image_urls: media.image_urls,
      video_urls: media.video_urls
    };
  },

  /**
   * Appends image and video URLs to an existing product.
   * 
   * @param {string} id - Product ID
   * @param {Array<string>} image_urls - New image URLs to append
   * @param {Array<string>} video_urls - New video URLs to append
   * @returns {Object|null} The updated full product details, or null if not found
   */
  appendMedia(id, image_urls = [], video_urls = []) {
    const metadata = products.get(id);
    if (!metadata) return null;
    
    const media = productMedia.get(id) || { image_urls: [], video_urls: [] };
    
    // Append the new URLs
    if (image_urls && image_urls.length > 0) {
      media.image_urls.push(...image_urls);
    }
    if (video_urls && video_urls.length > 0) {
      media.video_urls.push(...video_urls);
    }
    
    // Recalculate counts and update thumbnail if it was null previously
    metadata.image_count = media.image_urls.length;
    metadata.video_count = media.video_urls.length;
    if (!metadata.thumbnail_url && media.image_urls.length > 0) {
      metadata.thumbnail_url = media.image_urls[0];
    }
    
    // Save updates in maps
    products.set(id, metadata);
    productMedia.set(id, media);
    
    return {
      ...metadata,
      image_urls: media.image_urls,
      video_urls: media.video_urls
    };
  }
};
