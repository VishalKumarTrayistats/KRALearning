const { getDatabases, isDbConnected, DB_NAMES } = require('../config/db');

let rrIndex = 0;
const buffers = new Map();
const BATCH_SIZE = 500;
const FLUSH_INTERVAL_MS = 50;

function pickDatabase(preferredName) {
  const dbs = getDatabases();
  if (!dbs.length) return null;
  const targetName = preferredName || process.env.TARGET_DB;
  if (targetName) {
    const found = dbs.find((d) => d.name === targetName);
    if (found) return found;
  }
  const db = dbs[rrIndex % dbs.length];
  rrIndex = (rrIndex + 1) % dbs.length;
  return db;
}

async function flushBuffer(dbName) {
  const buf = buffers.get(dbName);
  if (!buf || buf.length === 0 || !isDbConnected()) return;

  const target = getDatabases().find((d) => d.name === dbName);
  if (!target) return;

  const docs = buf.splice(0, buf.length);
  try {
    await target.collection.insertMany(docs, { ordered: false, writeConcern: { w: 1 } });
  } catch (err) {
    console.error(`Batch flush failed for ${dbName}:`, err.message);
  }
}

setInterval(() => {
  for (const dbName of buffers.keys()) {
    flushBuffer(dbName);
  }
}, FLUSH_INTERVAL_MS).unref();

async function insertEvent({ instanceId, type = 'benchmark', preferredDb }) {
  if (!isDbConnected()) return null;
  const target = pickDatabase(preferredDb);
  if (!target) return null;

  if (!buffers.has(target.name)) {
    buffers.set(target.name, []);
  }
  const buf = buffers.get(target.name);
  buf.push({
    instance: instanceId,
    db: target.name,
    type,
    createdAt: Date.now(),
  });

  if (buf.length >= BATCH_SIZE) {
    setImmediate(() => flushBuffer(target.name));
  }

  return target.name;
}

async function getAllDatabaseCounts() {
  if (!isDbConnected()) {
    return DB_NAMES.map((name) => ({ name, count: 0 }));
  }
  const dbs = getDatabases();
  return Promise.all(
    dbs.map(async (d) => ({
      name: d.name,
      count: await d.collection.estimatedDocumentCount(),
    }))
  );
}

async function clearAllDatabases() {
  if (!isDbConnected()) return false;
  buffers.clear();
  const dbs = getDatabases();
  await Promise.all(dbs.map((d) => d.collection.deleteMany({})));
  return true;
}

module.exports = {
  insertEvent,
  getAllDatabaseCounts,
  clearAllDatabases,
};
