// Prints the number of documents in every collection:  npm run db:count
const d = db.getSiblingDB("internship_management");
let total = 0;
print(`--- Document counts at ${new Date().toISOString()} ---`);
for (const name of ["users","students","companies","internship_opportunities","applications","placements","progress_reports","evaluations","audit_logs"]) {
  const n = d.getCollection(name).countDocuments();
  total += n;
  print(`${name.padEnd(26)} ${n}`);
}
print(`${"TOTAL".padEnd(26)} ${total}`);
