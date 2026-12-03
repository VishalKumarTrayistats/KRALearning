const http = require('http');

const TARGETS = process.env.TARGET_URL
  ? [process.env.TARGET_URL]
  : ['http://127.0.0.1:3001', 'http://127.0.0.1:3002', 'http://127.0.0.1:3003'];

const CONCURRENCY = parseInt(process.env.CONCURRENCY || '64', 10);
const DURATION_MS = parseInt(process.env.DURATION_MS || '5000', 10);
const ENDPOINT = process.env.ENDPOINT || '/api/health';

const agent = new http.Agent({ keepAlive: true, maxSockets: CONCURRENCY * 2 });

let completed = 0;
let errors = 0;
let running = true;
let idx = 0;

function nextUrl() {
  const base = TARGETS[idx % TARGETS.length];
  idx = (idx + 1) % TARGETS.length;
  return `${base}${ENDPOINT}`;
}

function worker() {
  if (!running) return;
  const req = http.get(nextUrl(), { agent }, (res) => {
    res.resume();
    res.on('end', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) completed++;
      else errors++;
      if (running) worker();
    });
  });
  req.on('error', () => {
    errors++;
    if (running) worker();
  });
}

console.log(`Benchmarking ${TARGETS.join(', ')}${ENDPOINT} with ${CONCURRENCY} concurrent workers for ${DURATION_MS / 1000}s...`);
const start = Date.now();
for (let i = 0; i < CONCURRENCY; i++) worker();

setTimeout(() => {
  running = false;
  const elapsed = (Date.now() - start) / 1000;
  const rps = Math.round(completed / elapsed);
  const rph = rps * 3600;
  console.log(`\nResults:`);
  console.log(`  Completed : ${completed.toLocaleString()} requests`);
  console.log(`  Errors    : ${errors}`);
  console.log(`  Throughput: ${rps.toLocaleString()} req/sec`);
  console.log(`  Projected : ${rph.toLocaleString()} req/hr`);
  console.log(`  1M/hr Goal: ${rph >= 1_000_000 ? 'PASSED' : 'BELOW TARGET'}`);
  process.exit(0);
}, DURATION_MS);
