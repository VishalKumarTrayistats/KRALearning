const { DB_NAMES, isDbConnected } = require('../config/db');
const EventModel = require('../models/eventModel');

const PORT = parseInt(process.env.PORT || '3001', 10);
const INSTANCE_ID = process.env.INSTANCE_ID || `node-${PORT}`;

let localHits = 0;

function health(req, res) {
  res.json({
    status: 'ok',
    architecture: 'MERN + MVC',
    instance: INSTANCE_ID,
    port: PORT,
    dbConnected: isDbConnected(),
    databases: DB_NAMES,
    uptime: Math.floor(process.uptime()),
  });
}

async function recordHit(req, res) {
  try {
    localHits++;
    const payload = req.body || {};
    const dbName = await EventModel.insertEvent({
      instanceId: INSTANCE_ID,
      type: payload.type || 'benchmark',
      preferredDb: payload.db,
    });

    if (!dbName) {
      return res.status(503).json({
        ok: false,
        instance: INSTANCE_ID,
        error: 'MongoDB not connected',
      });
    }

    res.json({
      ok: true,
      instance: INSTANCE_ID,
      db: dbName,
      localHits,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

async function getStats(req, res) {
  try {
    const databases = await EventModel.getAllDatabaseCounts();
    const totalCount = databases.reduce((sum, c) => sum + c.count, 0);

    res.json({
      ok: isDbConnected(),
      architecture: 'MERN + MVC',
      instance: INSTANCE_ID,
      port: PORT,
      dbConnected: isDbConnected(),
      localHits,
      totalCount,
      databases,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

async function resetAll(req, res) {
  try {
    const cleared = await EventModel.clearAllDatabases();
    if (!cleared) {
      return res.status(503).json({ ok: false, error: 'MongoDB not connected' });
    }
    localHits = 0;
    res.json({ ok: true, message: 'All 3 databases cleared', instance: INSTANCE_ID });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

module.exports = {
  health,
  recordHit,
  getStats,
  resetAll,
};
