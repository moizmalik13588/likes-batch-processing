// load-test.js — Simulate a viral post getting thousands of likes
// Run: node load-test.js

const BACKEND_URL  = 'http://localhost:3000';
const POST_ID      = 'post_viral_123';        // the celebrity's post
const TOTAL_LIKES  = 500;                     // simulate 500 users
const CONCURRENCY  = 50;                      // 50 requests at a time

async function sendLike(userId) {
  const res = await fetch(`${BACKEND_URL}/likes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post_id: POST_ID, user_id: `user_${userId}` }),
  });
  return res.status;
}

async function runBatch(start, size) {
  const promises = [];
  for (let i = start; i < start + size; i++) {
    promises.push(sendLike(i));
  }
  return Promise.all(promises);
}

async function main() {
  console.log(`🚀 Load test starting...`);
  console.log(`   Post     : ${POST_ID}`);
  console.log(`   Likes    : ${TOTAL_LIKES}`);
  console.log(`   Concurrency: ${CONCURRENCY}\n`);

  const start = Date.now();
  let sent = 0;

  for (let i = 0; i < TOTAL_LIKES; i += CONCURRENCY) {
    const batchSize = Math.min(CONCURRENCY, TOTAL_LIKES - i);
    const statuses = await runBatch(i, batchSize);
    sent += batchSize;

    const success = statuses.filter(s => s === 202).length;
    process.stdout.write(`\r📤 Sent: ${sent}/${TOTAL_LIKES} | Success: ${success}/${batchSize}`);
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`\n\n✅ Done! ${TOTAL_LIKES} likes sent in ${elapsed}s`);
  console.log(`\nNow check the queue:`);
  console.log(`  curl http://localhost:3000/stats`);
  console.log(`\nAnd watch the worker drain it in the Docker logs!`);
}

main().catch(console.error);
