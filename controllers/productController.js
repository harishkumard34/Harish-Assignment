import { MemoryStore } from '../store/memoryStore.js';

/**
 * Product Controller.
 * Handles product creation, listing (paginated, metadata-only), detail viewing, and media appending.
 */
export const ProductController = {
  /**
   * Handles POST /products.
   * Creates a new product and returns the saved metadata.
   */
  createProduct(req, res, next) {
    try {
      const { name, sku, image_urls, video_urls } = req.body;
      
      // MemoryStore.addProduct will handle generation of the UUID, counts, and thumbnail mapping
      const product = MemoryStore.addProduct({
        name,
        sku,
        image_urls: image_urls || [],
        video_urls: video_urls || []
      });
      
      return res.status(201).json({
        message: "Product created successfully",
        product
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Handles GET /products.
   * Returns a highly optimized paginated list of products, showing only metadata.
   * Completely complies with performance requirements: full media lists are not loaded/serialized.
   */
  getProducts(req, res, next) {
    try {
      const { limit, offset } = req.pagination; // Decoded by validatePagination middleware
      
      const { products, total } = MemoryStore.listProducts(limit, offset);
      
      return res.status(200).json({
        status: "success",
        pagination: {
          limit,
          offset,
          total_records: total,
          returned_records: products.length
        },
        data: products
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Handles GET /products/:id.
   * Returns the detail page for a single product, combining metadata with the complete media lists.
   */
  getProductById(req, res, next) {
    try {
      const { id } = req.params;
      const product = MemoryStore.getProductDetail(id);
      
      if (!product) {
        return res.status(404).json({
          error: "Not Found",
          message: `Product with ID '${id}' was not found.`
        });
      }
      
      return res.status(200).json({
        status: "success",
        data: product
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Handles POST /products/:id/media.
   * Appends new image and/or video URLs to an existing product's catalog records.
   */
  appendProductMedia(req, res, next) {
    try {
      const { id } = req.params;
      const { image_urls, video_urls } = req.body;
      
      // Perform append operation
      const updatedProduct = MemoryStore.appendMedia(
        id, 
        image_urls || [], 
        video_urls || []
      );
      
      if (!updatedProduct) {
        return res.status(404).json({
          error: "Not Found",
          message: `Product with ID '${id}' was not found. Cannot append media.`
        });
      }
      
      return res.status(200).json({
        message: "Media appended successfully",
        product: updatedProduct
      });
    } catch (err) {
      next(err);
    }
  }
};
