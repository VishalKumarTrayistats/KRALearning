module.exports = {
  apps: [
    {
      name: 'api-instance-1',
      script: './server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
        INSTANCE_ID: 'pm2-instance-1',
        TARGET_DB: 'db_alpha',
        MONGO_URI: 'mongodb://localhost:27017',
      },
    },
    {
      name: 'api-instance-2',
      script: './server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 3002,
        INSTANCE_ID: 'pm2-instance-2',
        TARGET_DB: 'db_beta',
        MONGO_URI: 'mongodb://localhost:27017',
      },
    },
    {
      name: 'api-instance-3',
      script: './server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 3003,
        INSTANCE_ID: 'pm2-instance-3',
        TARGET_DB: 'db_gamma',
        MONGO_URI: 'mongodb://localhost:27017',
      },
    },
  ],
};
