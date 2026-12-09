// Manual check (not CI): tries each MongoDB connection string in app-backend/.env and prints OK or FAIL (never the secret).
//   node app-backend/scripts/check-connections.cjs
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const env = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8');
const get = (key) => (env.match(new RegExp(`^${key}=(.*)$`, 'm')) || [])[1]?.replace(/^"|"$/g, '');

(async () => {
  for (const key of ['MDB_MCP_CONNECTION_STRING', 'MONGODB_URI_AI', 'MONGODB_URI']) {
    const uri = get(key);
    if (!uri) {
      console.log(key, 'unset');
      continue;
    }
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    try {
      await client.connect();
      await client.db('mmm_AI').listCollections().toArray();
      console.log(key, 'OK');
    } catch (error) {
      console.log(key, 'FAIL', error.message.slice(0, 100));
    } finally {
      await client.close().catch(() => {});
    }
  }
})();
