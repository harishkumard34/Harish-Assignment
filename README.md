# Source Asia Backend API Service

> [!NOTE]
> **Live Deployment Note:** The API is hosted on Render's free tier. The first request might take ~50 seconds to wake up due to cold-starts. Subsequent requests will be near-instant.

A modern, production-grade REST API built using **Node.js** and **Express.js**. This service solves the backend assignment requirements with high-performance, concurrency-safe in-memory stores, robust middleware validation, and clean architectural boundaries.

---

## 🛠️ Technology Stack
- **Runtime:** Node.js (v18+)
- **Framework:** Express.js (v4.19+)
- **Format:** Modern ES Modules (`import`/`export` syntax)
- **Features:** 
  - Concurrency-safe sliding window log rate limiter.
  - Decoupled high-performance memory model.
  - Extensive JSON schemas and request query validators.

---

## 🚀 How to Run the Project

### 1. Prerequisites
Make sure you have **Node.js** installed on your system. You can verify this by running:
```bash
node -v
```

### 2. Installation
Navigate to the project root directory and install dependencies:
```bash
npm install
```
*(On Windows systems where script execution is restricted in PowerShell, run `npm.cmd install` instead)*

### 3. Running the Server
You can launch the server in production mode or development mode (with hot-reloading).

#### Development Mode (Hot-Reloading with Nodemon)
```bash
npm run dev
```

#### Production Mode
```bash
npm run start
```

The service will start and print connection details:
```
🚀 Server successfully launched on port 3000
🌐 Local address: http://localhost:3000
```

---

## 📖 Architectural Choices & Decisions

### 1. HTTP Status Choices (Documented)
- **POST `/request` Success:** Returns `201 Created`. This reflects that the transaction/request ledger has successfully generated and accepted a new event entry.
- **POST `/products` Duplicate SKU:** Returns `409 Conflict`. Creating a product with an already existing unique SKU is a direct state conflict, making `409` the industry-standard choice to communicate semantic identifier collisions.
- **Rate Limit Stats (`/stats`):** The accepted requests count is calculated on a **rolling 1-minute window** to reflect immediate bandwidth, whereas the rejected requests count is tracked **cumulatively** (lifetime total of rejections since server spin-up) to help operators track abuse rates.

### 2. High-Performance In-Memory Data Model
To satisfy the performance rule: *"With 1,000 products and 10 image URLs each, listing must not load/serialize all 10,000 URLs."*

We designed a fully decoupled in-memory database store (`store/memoryStore.js`) using two separate collections:
1. **`products` Map (`id` -> `ProductMetadata`)**: Stores lightweight core metrics:
   ```typescript
   {
     id: string;
     name: string;
     sku: string;
     image_count: number;
     video_count: number;
     thumbnail_url: string | null;
     created_at: string;
   }
   ```
2. **`productMedia` Map (`id` -> `ProductMedia`)**: Stores heavier media array payloads:
   ```typescript
   {
     image_urls: string[];
     video_urls: string[];
   }
   ```

#### How List vs. Detail Queries Differ
- **List Queries (`GET /products`)**: Accesses only the `products` Map. It slices, sorts, and serializes the metadata array directly. The media lists are **never** read, computed, or loaded.
- **Detail Queries (`GET /products/:id`)**: Looks up metadata in the `products` Map, fetches the respective arrays from the `productMedia` Map, and merges them on the fly for the response.

---

## 🌎 Production Scalability & Database Planning

### 1. Transitioning to PostgreSQL + CDN
If this service were to scale up for enterprise production, we would execute the following migrations:

```mermaid
graph TD
    Client[Web Client] -->|Fetch List / Detail| CDN[CDN Edge e.g., Cloudflare]
    CDN -->|Cache Miss| API[Express API Server]
    API -->|Fetch Metadata / Join| DB[(PostgreSQL Database)]
    API -->|Read/Write Session Rate Limits| Cache[(Redis Cache Cluster)]
```

#### Database Schema (PostgreSQL)
We would map our decoupled memory store into two highly-indexed SQL tables with a one-to-many relationship:
```sql
CREATE TABLE products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    sku VARCHAR(100) UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE product_media (
    id SERIAL PRIMARY KEY,
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    media_type VARCHAR(10) CHECK (media_type IN ('image', 'video')),
    url VARCHAR(2048) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes to maximize query speed
CREATE INDEX idx_products_created_at ON products(created_at DESC);
CREATE INDEX idx_product_media_product_id ON product_media(product_id);
```

#### Query Optimizations
- **List Queries:**
  ```sql
  SELECT p.id, p.name, p.sku, p.created_at,
         COUNT(CASE WHEN pm.media_type = 'image' THEN 1 END) as image_count,
         COUNT(CASE WHEN pm.media_type = 'video' THEN 1 END) as video_count,
         (SELECT url FROM product_media WHERE product_id = p.id AND media_type = 'image' ORDER BY id ASC LIMIT 1) as thumbnail_url
  FROM products p
  LEFT JOIN product_media pm ON p.id = pm.product_id
  GROUP BY p.id
  ORDER BY p.created_at DESC
  LIMIT 20 OFFSET 0;
  ```
- **Detail Queries:** A single simple fast query joining the products and their media URLs, or two separate fast indexed queries.

#### Content Delivery Network (CDN) Integration
- Instead of keeping raw URL lists that point directly to application servers, we would host all media items in a Cloud Object Storage bucket (e.g., AWS S3, Google Cloud Storage).
- We would front the storage bucket with a CDN (e.g., Cloudflare, Amazon CloudFront). 
- The API database would store the optimized cached CDN URLs (e.g., `https://cdn.yourdomain.com/sku-001/image1.jpg`).
- The CDN caches images and videos at edge servers worldwide, ensuring loading times are near-zero and offloading 99% of bandwidth from our core servers.

### 2. Multi-Instance Rate Limiting
#### In-Memory Limitations
1. **Volatile State:** Restarting the server wipes out all rate limit timestamps and statistics.
2. **Horizontal Scaling Failure:** In a multi-instance, load-balanced environment, a user's requests are distributed across multiple servers. An in-memory map would only track requests hitting that specific instance, allowing the user to bypass their rate limit (e.g., making 5 requests per minute *per server instance*).

#### Production Redis Architecture
To support multi-instance load balancing, we would implement rate limiting in a centralized, highly available **Redis Cache Cluster**:
- **Sliding Window Log implementation in Redis:**
  - We use a Redis **Sorted Set (ZSET)** for each `user_id`.
  - The member and score are both set to the current Unix timestamp in milliseconds (`Date.now()`).
  - When a request comes in:
    1. Run `ZREMRANGEBYSCORE limit:user123 -inf (now - 60000)` to atomically evict expired timestamps outside the rolling window.
    2. Run `ZCARD limit:user123` to count the remaining active requests.
    3. If the count is less than 5, run `ZADD limit:user123 now memberId` to allow, and set an expiration on the key with `EXPIRE limit:user123 60` to automatically clean up inactive users.
    4. If the count is 5 or more, reject the request.
- All operations are wrapped in an atomic Redis **transaction (MULTI/EXEC)** or evaluated inside an atomic **Lua Script** to eliminate any possible race conditions under parallel/concurrent traffic.

---

## 🧪 API Route Reference & Manual Testing

### Part 1: Rate Limiter Endpoints

#### 1. POST `/request`
Accepts a JSON payload. Rate limited to a maximum of 5 accepted requests per rolling 1-minute window per `user_id`.

- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "user_id": "alice_key",
  "payload": {
    "test_data": "important information",
    "value": 42
  }
}
```
- **Example Curl Command:**
```bash
curl -X POST http://localhost:3000/request \
  -H "Content-Type: application/json" \
  -d '{"user_id": "alice_key", "payload": {"test_data": "important info", "value": 42}}'
```
- **Example Success Response (`201 Created`):**
```json
{
  "status": "success",
  "message": "Request successfully accepted and recorded.",
  "user_id": "alice_key",
  "timestamp": "2026-05-20T19:46:00.000Z",
  "data": {
    "payload": {
      "test_data": "important info",
      "value": 42
    }
  },
  "rate_limit": {
    "remaining": 4,
    "accepted_in_window": 1,
    "rejected_cumulative": 0
  }
}
```
- **Example Rejection Response (`429 Too Many Requests`):**
```json
{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. You are allowed a maximum of 5 requests per rolling 1-minute window.",
  "user_id": "alice_key",
  "stats": {
    "accepted_in_window": 5,
    "rejected_cumulative": 1
  }
}
```

#### 2. GET `/stats`
Retrieves rate-limiting statistics.

- **Example Curl Command (All tracked users):**
```bash
curl http://localhost:3000/stats
```
- **Example Curl Command (Specific user):**
```bash
curl http://localhost:3000/stats?user_id=alice_key
```
- **Example Specific User Response (`200 OK`):**
```json
{
  "status": "success",
  "data": {
    "user_id": "alice_key",
    "accepted_in_window": 3,
    "rejected_cumulative": 2
  }
}
```

---

### Part 2: Product Catalog Endpoints

#### 1. POST `/products`
Registers a new product.
- **Request Body:**
```json
{
  "name": "Sony WH-1000XM5 Headphones",
  "sku": "SONY-XM5-BLK",
  "image_urls": [
    "https://cdn.example.com/products/xm5/img1.jpg",
    "https://cdn.example.com/products/xm5/img2.jpg"
  ],
  "video_urls": [
    "https://cdn.example.com/products/xm5/demo.mp4"
  ]
}
```
- **Example Curl Command:**
```bash
curl -X POST http://localhost:3000/products \
  -H "Content-Type: application/json" \
  -d '{"name": "Sony WH-1000XM5 Headphones", "sku": "SONY-XM5-BLK", "image_urls": ["https://cdn.example.com/products/xm5/img1.jpg"], "video_urls": ["https://cdn.example.com/products/xm5/demo.mp4"]}'
```
- **Success Response (`201 Created`):**
```json
{
  "message": "Product created successfully",
  "product": {
    "id": "e963bc15-a74c-47a8-8e6f-cb36c6adfe94",
    "name": "Sony WH-1000XM5 Headphones",
    "sku": "SONY-XM5-BLK",
    "image_count": 1,
    "video_count": 1,
    "thumbnail_url": "https://cdn.example.com/products/xm5/img1.jpg",
    "created_at": "2026-05-20T19:48:30.124Z"
  }
}
```

#### 2. GET `/products` (Optimized & Paginated List)
Returns a fast metadata list of all products. Fully supports `limit`, `offset` (and standard `page`, `page_size`) query parameters.
- **Example Curl Command:**
```bash
curl "http://localhost:3000/products?limit=10&offset=0"
```
- **Success Response (`200 OK`):**
```json
{
  "status": "success",
  "pagination": {
    "limit": 10,
    "offset": 0,
    "total_records": 1,
    "returned_records": 1
  },
  "data": [
    {
      "id": "e963bc15-a74c-47a8-8e6f-cb36c6adfe94",
      "name": "Sony WH-1000XM5 Headphones",
      "sku": "SONY-XM5-BLK",
      "image_count": 1,
      "video_count": 1,
      "thumbnail_url": "https://cdn.example.com/products/xm5/img1.jpg",
      "created_at": "2026-05-20T19:48:30.124Z"
    }
  ]
}
```
*(Notice how the full array of `image_urls` is omitted here, staying extremely performant!)*

#### 3. GET `/products/:id` (Full Details)
Fetches the full metadata combined with complete media arrays for a detailed product sheet.
- **Example Curl Command:**
```bash
curl http://localhost:3000/products/e963bc15-a74c-47a8-8e6f-cb36c6adfe94
```
- **Success Response (`200 OK`):**
```json
{
  "status": "success",
  "data": {
    "id": "e963bc15-a74c-47a8-8e6f-cb36c6adfe94",
    "name": "Sony WH-1000XM5 Headphones",
    "sku": "SONY-XM5-BLK",
    "image_count": 1,
    "video_count": 1,
    "thumbnail_url": "https://cdn.example.com/products/xm5/img1.jpg",
    "created_at": "2026-05-20T19:48:30.124Z",
    "image_urls": [
      "https://cdn.example.com/products/xm5/img1.jpg"
    ],
    "video_urls": [
      "https://cdn.example.com/products/xm5/demo.mp4"
    ]
  }
}
```

#### 4. POST `/products/:id/media` (Append Media)
Appends additional valid URLs to an existing product's catalog registry.
- **Request Body:**
```json
{
  "image_urls": [
    "https://cdn.example.com/products/xm5/additional-img3.jpg"
  ]
}
```
- **Example Curl Command:**
```bash
curl -X POST http://localhost:3000/products/e963bc15-a74c-47a8-8e6f-cb36c6adfe94/media \
  -H "Content-Type: application/json" \
  -d '{"image_urls": ["https://cdn.example.com/products/xm5/additional-img3.jpg"]}'
```
- **Success Response (`200 OK`):**
```json
{
  "message": "Media appended successfully",
  "product": {
    "id": "e963bc15-a74c-47a8-8e6f-cb36c6adfe94",
    "name": "Sony WH-1000XM5 Headphones",
    "sku": "SONY-XM5-BLK",
    "image_count": 2,
    "video_count": 1,
    "thumbnail_url": "https://cdn.example.com/products/xm5/img1.jpg",
    "created_at": "2026-05-20T19:48:30.124Z",
    "image_urls": [
      "https://cdn.example.com/products/xm5/img1.jpg",
      "https://cdn.example.com/products/xm5/additional-img3.jpg"
    ],
    "video_urls": [
      "https://cdn.example.com/products/xm5/demo.mp4"
    ]
  }
}
```

---

## 🎯 Verification & Integrity Controls
- **Duplicate SKU Protection:** Rejecting same-sku product registrations with an immediate `409 Conflict`.
- **Maximum Media Limits:** Enforcing limit of `20` items in both image/video arrays per request to prevent buffer overflow/memory exploitation.
- **Invalid URL Rejection:** Ensuring every media link uses `http://` or `https://` schemas, is well-formed, and strictly less than `2048` characters.
- **Malformed Payload Handling:** Global error catches that return standard `400 Bad Request` on syntax breaches (such as unbalanced brackets or invalid characters in incoming JSON arrays).
