import { Router } from 'express';
import { ProductController } from '../controllers/productController.js';
import { 
  validateProductCreate, 
  validateMediaAppend, 
  validatePagination 
} from '../middleware/validator.js';

const router = Router();

// POST /products: Create a product with schema validation and uniqueness checks
router.post(
  '/products', 
  validateProductCreate, 
  ProductController.createProduct
);

// GET /products: Optimized listing of product metadata (paginated limit/offset)
router.get(
  '/products', 
  validatePagination, 
  ProductController.getProducts
);

// GET /products/:id: Retrieve full details of a single product including all media
router.get(
  '/products/:id', 
  ProductController.getProductById
);

// POST /products/:id/media: Append new URLs to the image/video collections of a product
router.post(
  '/products/:id/media', 
  validateMediaAppend, 
  ProductController.appendProductMedia
);

export default router;
