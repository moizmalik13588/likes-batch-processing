const Redis = require('ioredis');
const { Pool } = require('pg');

// ─── Config ───────────────────────────────────────────────────────────────────
const QUEUE_KEY    = 'likes:queue';
const BATCH_SIZE   = parseInt(process.env.BATCH_SIZE   || '10');
const POLL_INTERVAL = parseInt(process.env.POLL_INTERVAL_MS || '2000');

// ─── Connections ──────────────────────────────────────────────────────────────
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
const db = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://admin:secret@localhost:5432/likesdb',
});

redis.on('connect', () => console.log('✅ Worker → Redis connected'));
db.on('connect',    () => console.log('✅ Worker → PostgreSQL connected'));

// ─── Core: Fetch a Batch from Redis ──────────────────────────────────────────
async function fetchBatch() {
  const pipeline = redis.pipeline();

  // Atomically pop up to BATCH_SIZE items from the LEFT of the list
  for (let i = 0; i < BATCH_SIZE; i++) {
    pipeline.lpop(QUEUE_KEY);
  }

  const results = await pipeline.exec();

  // Filter out null responses (queue had fewer items than BATCH_SIZE)
  return results
    .map(([err, val]) => {
      if (err || !val) return null;
      try { return JSON.parse(val); }
      catch { return null; }
    })
    .filter(Boolean);
}

// ─── Core: Mass Insert into PostgreSQL ───────────────────────────────────────
async function insertBatch(batch) {
  if (batch.length === 0) return;

  // Build a single multi-row INSERT for efficiency
  // e.g. INSERT INTO post_likes VALUES ($1,$2,$3), ($4,$5,$6) ...
  const values = [];
  const placeholders = batch.map((item, i) => {
    const base = i * 3;
    values.push(item.post_id, item.user_id, item.timestamp);
    return `($${base + 1}, $${base + 2}, $${base + 3})`;
  });

  const query = `
    INSERT INTO post_likes (post_id, user_id, liked_at)
    VALUES ${placeholders.join(', ')}
    ON CONFLICT (post_id, user_id) DO NOTHING
  `;
  // ON CONFLICT → silently skip if user already liked this post

  const result = await db.query(query, values);
  console.log(`✅ Batch inserted: ${batch.length} items | rows affected: ${result.rowCount}`);
}

// ─── Error Handling: Re-queue Failed Items ────────────────────────────────────
async function requeueItems(items) {
  if (items.length === 0) return;
  const pipeline = redis.pipeline();
  items.forEach(item => pipeline.rpush(QUEUE_KEY, JSON.stringify(item)));
  await pipeline.exec();
  console.warn(`⚠️  Re-queued ${items.length} failed items`);
}

// ─── Main Poll Loop ───────────────────────────────────────────────────────────
async function processQueue() {
  try {
    const queueLength = await redis.llen(QUEUE_KEY);

    if (queueLength === 0) {
      // Nothing to do — sleep quietly
      return;
    }

    console.log(`\n📦 Queue has ${queueLength} items. Fetching batch of ${BATCH_SIZE}...`);

    const batch = await fetchBatch();

    if (batch.length === 0) return;

    console.log(`🔄 Processing ${batch.length} likes...`);

    try {
      await insertBatch(batch);
    } catch (dbErr) {
      // ── Error Handling ────────────────────────────────────────────────────
      // If DB insert fails, push items BACK to queue so they're not lost
      console.error('❌ DB insert failed:', dbErr.message);
      await requeueItems(batch);
    }

  } catch (err) {
    console.error('❌ Worker error:', err.message);
  }
}

// ─── Start the Worker ─────────────────────────────────────────────────────────
console.log(`🚀 Worker started`);
console.log(`   Batch size    : ${BATCH_SIZE}`);
console.log(`   Poll interval : ${POLL_INTERVAL}ms`);
console.log(`   Queue key     : ${QUEUE_KEY}\n`);

// Run immediately, then on interval
processQueue();
setInterval(processQueue, POLL_INTERVAL);

// Graceful shutdown
process.on('SIGINT',  () => { console.log('\n👋 Worker shutting down'); process.exit(0); });
process.on('SIGTERM', () => { console.log('\n👋 Worker shutting down'); process.exit(0); });
