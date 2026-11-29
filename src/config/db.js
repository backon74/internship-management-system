// MongoDB connection. One MongoClient (and its connection pool) is shared by the whole API.
const { MongoClient } = require('mongodb');

const client = new MongoClient(process.env.MONGODB_URI, {
  maxPoolSize: 20,                 // up to 20 pooled connections reused across requests
  retryWrites: true,               // retry a write once if the primary changes
  writeConcern: { w: 'majority' }, // a write is confirmed only after a majority of replica set members have it
  serverSelectionTimeoutMS: 5000   // fail fast if MongoDB is not running
});

let db;

async function connectDB() {
  await client.connect();
  db = client.db(process.env.DB_NAME || 'internship_management');
  await db.command({ ping: 1 });
  console.log(`Connected to MongoDB database "${db.databaseName}"`);
  return db;
}

function getDb() {
  if (!db) throw new Error('Database is not connected yet.');
  return db;
}

async function closeDB() {
  await client.close();
}

module.exports = { client, connectDB, getDb, closeDB };
