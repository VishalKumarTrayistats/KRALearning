const { MongoClient } = require('mongodb');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAMES = ['db_alpha', 'db_beta', 'db_gamma'];

let client;
let dbs = [];
let dbConnected = false;

async function connectMongo(instanceId) {
  try {
    client = new MongoClient(MONGO_URI, {
      maxPoolSize: 100,
      minPoolSize: 10,
      serverSelectionTimeoutMS: 3000,
      connectTimeoutMS: 3000,
    });
    await client.connect();
    dbs = DB_NAMES.map((name) => ({
      name,
      db: client.db(name),
      collection: client.db(name).collection('events'),
    }));
    await Promise.all(
      dbs.map((d) => d.collection.createIndex({ createdAt: -1 }).catch(() => {}))
    );
    dbConnected = true;
    console.log(`[${instanceId}] Connected to MongoDB at ${MONGO_URI} (${DB_NAMES.join(', ')})`);
  } catch (err) {
    dbConnected = false;
    console.error(`[${instanceId}] MongoDB connection failed:`, err.message);
  }
}

function getDatabases() {
  return dbs;
}

function isDbConnected() {
  return dbConnected;
}

module.exports = {
  DB_NAMES,
  connectMongo,
  getDatabases,
  isDbConnected,
};
