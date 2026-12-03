const express = require('express');
const cors = require('cors');
const { connectMongo } = require('./config/db');
const eventRoutes = require('./routes/eventRoutes');

const PORT = parseInt(process.env.PORT || '3001', 10);
const INSTANCE_ID = process.env.INSTANCE_ID || `node-${PORT}`;

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json());

// Mount MVC routes
app.use('/api', eventRoutes);

async function start() {
  await connectMongo(INSTANCE_ID);
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[${INSTANCE_ID}] MVC Express server listening on http://0.0.0.0:${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
