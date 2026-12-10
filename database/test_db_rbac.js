// Tests database-level RBAC while logged in as imsApp, the API's user:  npm run test:dbrbac
// Even if the API were fully compromised, these are the limits the attacker would still face.
const d = db.getSiblingDB("internship_management");
let failed = 0;
function attempt(expected, label, fn) {
  let got; let note;
  try { note = JSON.stringify(fn()); got = "ALLOWED"; } catch (e) { note = e.codeName || e.message; got = "DENIED"; }
  // Any other kind of error would be a false "denied", so only Unauthorized counts.
  const ok = got === expected && (got === "ALLOWED" || /Unauthorized|not authorized|AtlasError/i.test(note));
  if (!ok) failed++;
  print(`${ok ? "PASS" : "FAIL"} | ${got.padEnd(7)} | ${label}${got === "ALLOWED" ? ` -> ${note}` : ""}`);
}
print(`Connected as: ${db.runCommand({ connectionStatus: 1 }).authInfo.authenticatedUsers.map((u) => u.user)}\n`);

attempt("ALLOWED", "Read users", () => d.users.countDocuments());
attempt("ALLOWED", "Append to audit_logs", () => d.audit_logs.insertOne({ userId: null, action: "DB_RBAC_TEST", entityType: "test", entityId: null, timestamp: new Date(), result: "success" }).acknowledged);
attempt("DENIED", "Edit an audit log", () => d.audit_logs.updateOne({}, { $set: { result: "failure" } }));
attempt("DENIED", "Delete an audit log", () => d.audit_logs.deleteOne({}));
attempt("DENIED", "Delete an application", () => d.applications.deleteOne({ _id: ObjectId() }));
attempt("DENIED", "Drop a collection", () => { const r = d.runCommand({ drop: "evaluations" }); if (!r.ok) throw r; return r.ok; });
attempt("DENIED", "Remove a schema validator", () => { const r = d.runCommand({ collMod: "applications", validator: {} }); if (!r.ok) throw r; return r.ok; });
attempt("DENIED", "Drop the database", () => d.dropDatabase());
attempt("DENIED", "Create a database user", () => d.createUser({ user: "hacker", pwd: "x", roles: ["readWrite"] }));
attempt("DENIED", "Write to another database", () => db.getSiblingDB("other").test.insertOne({ a: 1 }));
attempt("DENIED", "Shut down the server", () => { const r = db.getSiblingDB("admin").runCommand({ shutdown: 1 }); if (!r.ok) throw r; return r.ok; });

print(failed ? `\n${failed} check(s) FAILED` : "\nAll 11 database permission checks passed.");
if (failed) quit(1);
