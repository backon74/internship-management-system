// Run after schema_and_indexes.js and seed_internship_management.js.
// mongosh "mongodb://localhost:27017/internship_management" crud_validation_queries.js
const d = db.getSiblingDB("internship_management");

// READ: open opportunities ordered by deadline.
print("Open opportunities:");
printjson(d.internship_opportunities.find(
  { status: "open", applicationDeadline: { $gte: new Date() } },
  { title: 1, companyId: 1, applicationDeadline: 1, availablePositions: 1 }
).sort({ applicationDeadline: 1 }).toArray());

// READ: a student's applications and status.
print("Student applications:");
printjson(d.applications.find({ studentId: ObjectId("0000000000000000000007d0") }).toArray());

// AGGREGATION: number of applications per status.
print("Applications grouped by status:");
printjson(d.applications.aggregate([
  { $group: { _id: "$status", total: { $sum: 1 } } },
  { $sort: { total: -1 } }
]).toArray());

// UPDATE: optimistic concurrency; only updates review metadata if version still equals 1.
const appId = ObjectId("000000000000000000001388");
const updateResult = d.applications.updateOne(
  { _id: appId, version: 1 },
  { $set: { reviewDate: new Date(), reviewedBy: ObjectId("0000000000000000000003f3") }, $inc: { version: 1 } }
);
print("Optimistic update result:");
printjson(updateResult);

// ATOMIC INVENTORY UPDATE: decrement only if at least one position remains.
const opportunityId = ObjectId("000000000000000000000fa0");
const positionResult = d.internship_opportunities.updateOne(
  { _id: opportunityId, status: "open", availablePositions: { $gt: 0 } },
  { $inc: { availablePositions: -1 } }
);
print("Conditional position update:");
printjson(positionResult);

// CREATE + DELETE: isolated temporary CRUD demonstration; deletes only its own test document.
const tempId = ObjectId("00000000000000000000270f");
d.audit_logs.insertOne({
  _id: tempId, userId: ObjectId("0000000000000000000003e8"),
  action: "CRUD_DEMO", entityType: "test", entityId: null,
  timestamp: new Date(), result: "success", details: { temporary: true }
});
print("Created temporary CRUD record:");
printjson(d.audit_logs.findOne({ _id: tempId }));
print("Delete result:");
printjson(d.audit_logs.deleteOne({ _id: tempId }));

// INDEX VALIDATION: inspect index definitions and query plan.
print("Application indexes:");
printjson(d.applications.getIndexes());
print("Explain plan for student/status query:");
printjson(d.applications.find({ studentId: ObjectId("0000000000000000000007d0"), status: "approved" }).explain("executionStats"));
