// CRUD queries run directly on the database, without the API:  npm run db:queries
// Temporary records are removed again and updates are rolled back, so the sample data does not change.
const d = db.getSiblingDB("internship_management");
const oid = (n) => ObjectId(n.toString(16).padStart(24, "0"));

print("\n1. CREATE - insert a temporary audit log");
const temp = ObjectId();
d.audit_logs.insertOne({ _id: temp, userId: oid(1000), action: "CRUD_DEMO", entityType: "test", entityId: null, timestamp: new Date(), result: "success" });
printjson(d.audit_logs.findOne({ _id: temp }));

print("\n2. CREATE - the validator rejects an invalid document");
try { d.applications.insertOne({ studentId: "not an id", status: "hired" }); print("INSERTED (this should not happen)"); }
catch (e) { print(`Rejected: ${e.codeName || e.message}`); }

print("\n3. READ - open opportunities, earliest deadline first");
printjson(d.internship_opportunities.find({ status: "open", applicationDeadline: { $gte: new Date() } },
  { _id: 0, title: 1, applicationDeadline: 1, availablePositions: 1 }).sort({ applicationDeadline: 1 }).toArray());

print("\n4. READ - one placement joined with its student and company ($lookup)");
printjson(d.placements.aggregate([
  { $match: { _id: oid(6012) } },
  { $lookup: { from: "students", localField: "studentId", foreignField: "_id", as: "student" } },
  { $lookup: { from: "users", localField: "student.userId", foreignField: "_id", as: "user" } },
  { $lookup: { from: "companies", localField: "companyId", foreignField: "_id", as: "company" } },
  { $project: { _id: 0, student: { $first: "$user.fullName" }, company: { $first: "$company.companyName" }, status: 1, startDate: 1, endDate: 1 } }
]).toArray());

print("\n5. READ - applications per status (aggregation)");
printjson(d.applications.aggregate([{ $group: { _id: "$status", total: { $sum: 1 } } }, { $sort: { total: -1 } }]).toArray());

print("\n6. UPDATE - inside a transaction that is rolled back");
const session = db.getMongo().startSession();
session.startTransaction({ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
const s = session.getDatabase("internship_management");
const optimistic = s.applications.updateOne({ _id: oid(5046), version: 1 }, { $set: { status: "under_review" }, $inc: { version: 1 } });
print(`Optimistic lock, version 1 is current: ${optimistic.modifiedCount} document changed`);
const stale = s.applications.updateOne({ _id: oid(5046), version: 1 }, { $set: { status: "rejected" }, $inc: { version: 1 } });
print(`Optimistic lock, version 1 is now outdated: ${stale.modifiedCount} documents changed`);
const seat = s.internship_opportunities.updateOne({ _id: oid(4011), availablePositions: { $gt: 0 } }, { $inc: { availablePositions: -1 } });
print(`Take a seat when none are left: ${seat.modifiedCount} documents changed`);
session.abortTransaction();
session.endSession();
print(`After the rollback the application is: ${d.applications.findOne({ _id: oid(5046) }).status}`);

print("\n7. DELETE - remove the temporary audit log");
printjson(d.audit_logs.deleteOne({ _id: temp }));
