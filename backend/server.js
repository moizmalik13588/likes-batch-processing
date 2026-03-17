const express = require('express');
const Redis = require('ioredis');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
redis.on('connect', () => console.log('✅ Redis connected'));
redis.on('error', (err) => console.error('❌ Redis error:', err.message));

const QUEUE_KEY = 'likes:queue';
const sseClients = [];

function broadcast(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach(res => res.write(msg));
}

// POST /likes
app.post('/likes', async (req, res) => {
  const { post_id, user_id } = req.body;
  if (!post_id || !user_id) return res.status(400).json({ error: 'post_id and user_id are required' });
  try {
    const message = JSON.stringify({ post_id, user_id, timestamp: new Date().toISOString() });
    await redis.rpush(QUEUE_KEY, message);
    const queueLength = await redis.llen(QUEUE_KEY);
    broadcast({ type: 'like_queued', post_id, user_id, queue: queueLength });
    return res.status(202).json({ success: true, message: 'Like queued' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to queue like' });
  }
});

// GET /stats
app.get('/stats', async (req, res) => {
  try {
    const queueLength = await redis.llen(QUEUE_KEY);
    return res.json({ pending_likes_in_queue: queueLength, queue_key: QUEUE_KEY });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /events — SSE real-time stream
app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  sseClients.push(res);
  req.on('close', () => {
    const idx = sseClients.indexOf(res);
    if (idx !== -1) sseClients.splice(idx, 1);
  });
});

// Broadcast queue stats every second
setInterval(async () => {
  try {
    const q = await redis.llen(QUEUE_KEY);
    broadcast({ type: 'stats', queue: q });
  } catch {}
}, 1000);

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Backend running on port ${PORT}`));
