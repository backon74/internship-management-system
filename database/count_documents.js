// Prints the number of documents in every collection (used before and after the restore test).
//   mongosh "mongodb://imsAdmin:ImsAdmin2026Pass@localhost:27017/?authSource=admin&replicaSet=rs0" database/count_documents.js
const d = db.getSiblingDB("internship_management");
print(`--- Document counts at ${new Date().toISOString()} ---`);
for (const name of ["users","students","companies","internship_opportunities","applications","placements","progress_reports","evaluations","audit_logs"]) {
  print(`${name.padEnd(26)} ${d.getCollection(name).countDocuments()}`);
}
