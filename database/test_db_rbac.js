// Tests database-level RBAC: run it while logged in as the application user imsApp.
//   mongosh "mongodb://imsApp:ImsApp2026Pass@localhost:27017/internship_management?authSource=admin&replicaSet=rs0" database/test_db_rbac.js
const d = db.getSiblingDB("internship_management");
function attempt(label, fn) {
  try { const r = fn(); print(`ALLOWED  | ${label} -> ${JSON.stringify(r)}`); }
  catch (e) { print(`DENIED   | ${label} -> ${e.codeName || e.message}`); }
}
print(`Connected as: ${JSON.stringify(db.runCommand({ connectionStatus: 1 }).authInfo.authenticatedUsers)}`);
attempt("Read users count in internship_management", () => d.users.countDocuments());
attempt("Insert a test audit log in internship_management", () => {
  const r = d.audit_logs.insertOne({ userId: ObjectId("0000000000000000000003e8"), action: "DB_RBAC_TEST", entityType: "test", entityId: null, timestamp: new Date(), result: "success" });
  d.audit_logs.deleteOne({ _id: r.insertedId });
  return "inserted and removed";
});
attempt("Drop the internship_management database", () => d.dropDatabase());
attempt("Create a new database user", () => d.createUser({ user: "hacker", pwd: "x", roles: ["root"] }));
attempt("Write to another database (admin)", () => db.getSiblingDB("admin").test.insertOne({ a: 1 }));
attempt("Shut down the server", () => db.getSiblingDB("admin").shutdownServer());
