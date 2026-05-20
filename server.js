import express from 'express';
import cors from 'cors';
import requestRoutes from './routes/requestRoutes.js';
import productRoutes from './routes/productRoutes.js';

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Standard Global Middlewares
app.use(cors());

// Configure express.json() with error handling for malformed JSON inputs
app.use(express.json({
  limit: '10mb' // Sensible payload limitation
}));

// 2. Global Middleware to catch and handle JSON parsing errors (required for 400 Bad Request)
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: "Bad Request",
      message: "Malformed JSON payload: The request body contains invalid JSON formatting."
    });
  }
  next(err);
});

// 3. Welcome / Health Check Endpoint (Premium Touchpoint)
app.get('/', (req, res) => {
  res.status(200).json({
    name: "Source Asia Backend API Service",
    status: "Healthy",
    timestamp: new Date().toISOString(),
    endpoints: {
      rate_limited_api: {
        post_request: "POST /request",
        get_stats: "GET /stats"
      },
      product_catalog: {
        post_products: "POST /products",
        get_products: "GET /products",
        get_product_detail: "GET /products/:id",
        post_append_media: "POST /products/:id/media"
      }
    }
  });
});

// 4. Mount Application Routes directly on root path for exact routing matches
app.use('/', requestRoutes);
app.use('/', productRoutes);

// 5. Catch-all for Undefined Routes (404 Handler)
app.use((req, res, next) => {
  res.status(404).json({
    error: "Not Found",
    message: `Cannot ${req.method} ${req.originalUrl}. Please refer to API docs or root URL for valid endpoints.`
  });
});

// 6. Global Unhandled Internal Error Handler
app.use((err, req, res, next) => {
  console.error("Unhandled Exception caught:", err);
  res.status(500).json({
    error: "Internal Server Error",
    message: "An unexpected error occurred on the server. Please try again later."
  });
});

// 7. Bind Server to Port
app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`🚀 Server successfully launched on port ${PORT}`);
  console.log(`🌐 Local address: http://localhost:${PORT}`);
  console.log(`==================================================`);
});

export default app;
