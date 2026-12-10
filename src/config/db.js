// MongoDB connection. One MongoClient (and its connection pool) is shared by the whole API.
const { MongoClient } = require('mongodb');

const client = new MongoClient(process.env.MONGODB_URI, {
  maxPoolSize: 20,                 // up to 20 pooled connections reused across requests
  retryWrites: true,               // retry a write once if the primary changes
  writeConcern: { w: 'majority' }, // a write is confirmed only after a majority of replica set members have it
  heartbeatFrequencyMS: 2000,      // notice quickly when a replica set member goes down or comes back
  serverSelectionTimeoutMS: 8000   // wait out an election (about 3 seconds) before giving up
});

// The driver reports every change in the replica set. The latest picture is kept for GET /api/stats/cluster.
let topology = null;
client.on('topologyDescriptionChanged', (event) => { topology = event.newDescription; });

const MEMBER_STATE = { RSPrimary: 'PRIMARY', RSSecondary: 'SECONDARY' };
function clusterState() {
  if (!topology) return { name: null, primary: null, members: [] };
  const members = [...topology.servers.values()].map((s) => ({ host: s.address, state: MEMBER_STATE[s.type] || 'DOWN' }));
  const primary = members.find((m) => m.state === 'PRIMARY');
  return { name: topology.setName, primary: primary ? primary.host : null, members };
}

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

module.exports = { client, connectDB, getDb, closeDB, clusterState };
