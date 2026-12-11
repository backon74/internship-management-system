// Run with: npm run db:schema   (also run by npm run setup)
// Creates the nine collections with their validators and indexes. Safe to run again.
const dbName = "internship_management";
const target = db.getSiblingDB(dbName);

const definitions = {
  users: {
    required: ["fullName", "email", "passwordHash", "role", "isActive", "createdAt"],
    properties: {
      fullName: { bsonType: "string" }, email: { bsonType: "string", pattern: "^[^@\\s]+@[^@\\s]+$" },
      passwordHash: { bsonType: "string" },
      role: { enum: ["administrator", "student", "coordinator", "academic_supervisor", "company_supervisor"] },
      isActive: { bsonType: "bool" }, createdAt: { bsonType: "date" },
      updatedAt: { bsonType: ["date", "null"] },
      // Only company supervisors carry this: the company they represent and may post for.
      companyId: { bsonType: ["objectId", "null"] },
      // Increased when the password or role changes or the account is deactivated: older login tokens stop working.
      tokenVersion: { bsonType: "int", minimum: 0 }
    }
  },
  students: {
    required: ["userId", "studentNumber", "major", "academicYear"],
    properties: {
      userId: { bsonType: "objectId" }, studentNumber: { bsonType: "string" },
      major: { bsonType: "string" }, academicYear: { bsonType: "string" },
      phone: { bsonType: "string" }, skills: { bsonType: "array", items: { bsonType: "string" } }
    }
  },
  companies: {
    required: ["companyName", "industry", "contactEmail", "isVerified"],
    properties: {
      companyName: { bsonType: "string" }, industry: { bsonType: "string" },
      contactEmail: { bsonType: "string" }, phone: { bsonType: "string" },
      isVerified: { bsonType: "bool" }
    }
  },
  internship_opportunities: {
    required: ["companyId", "title", "applicationDeadline", "availablePositions", "status", "version"],
    properties: {
      companyId: { bsonType: "objectId" }, title: { bsonType: "string" },
      requiredSkills: { bsonType: "array", items: { bsonType: "string" } },
      applicationDeadline: { bsonType: "date" }, availablePositions: { bsonType: "int", minimum: 0 },
      status: { enum: ["draft", "open", "closed", "filled"] }, version: { bsonType: "int", minimum: 1 }
    }
  },
  applications: {
    required: ["studentId", "opportunityId", "applicationDate", "status", "version"],
    properties: {
      studentId: { bsonType: "objectId" }, opportunityId: { bsonType: "objectId" },
      applicationDate: { bsonType: "date" },
      status: { enum: ["pending", "under_review", "approved", "rejected", "withdrawn"] },
      documents: { bsonType: "array" }, version: { bsonType: "int", minimum: 1 }
    }
  },
  placements: {
    required: ["applicationId", "studentId", "companyId", "supervisorId", "academicSupervisorId", "startDate", "endDate", "status"],
    properties: {
      applicationId: { bsonType: "objectId" }, studentId: { bsonType: "objectId" },
      companyId: { bsonType: "objectId" }, supervisorId: { bsonType: "objectId" },
      academicSupervisorId: { bsonType: "objectId" },
      startDate: { bsonType: "date" }, endDate: { bsonType: "date" },
      status: { enum: ["scheduled", "active", "completed", "terminated"] }
    },
    // A rule that compares two fields cannot be written in $jsonSchema, so it uses $expr.
    rule: { $expr: { $gt: ["$endDate", "$startDate"] } }
  },
  progress_reports: {
    required: ["placementId", "studentId", "reportPeriod", "activities", "status"],
    properties: {
      placementId: { bsonType: "objectId" }, studentId: { bsonType: "objectId" },
      reportPeriod: { bsonType: "string" }, activities: { bsonType: "string" },
      skillsLearned: { bsonType: "array", items: { bsonType: "string" } },
      status: { enum: ["draft", "submitted", "reviewed", "returned"] }
    }
  },
  evaluations: {
    required: ["placementId", "supervisorId", "technicalSkillsScore", "communicationScore", "professionalismScore", "status"],
    properties: {
      placementId: { bsonType: "objectId" }, supervisorId: { bsonType: "objectId" },
      technicalSkillsScore: { bsonType: ["int", "double"], minimum: 0, maximum: 100 },
      communicationScore: { bsonType: ["int", "double"], minimum: 0, maximum: 100 },
      professionalismScore: { bsonType: ["int", "double"], minimum: 0, maximum: 100 },
      totalScore: { bsonType: ["int", "double"], minimum: 0, maximum: 100 },
      status: { enum: ["draft", "submitted"] }
    }
  },
  audit_logs: {
    required: ["userId", "action", "entityType", "timestamp", "result"],
    properties: {
      userId: { bsonType: ["objectId", "null"] }, // null: failed login with an unknown email
      action: { bsonType: "string" },
      entityType: { bsonType: "string" }, entityId: { bsonType: ["objectId", "null"] },
      timestamp: { bsonType: "date" }, result: { enum: ["success", "failure"] }
    }
  }
};

for (const [name, schema] of Object.entries(definitions)) {
  const validator = {
    $jsonSchema: { bsonType: "object", required: schema.required, properties: schema.properties },
    ...(schema.rule || {})
  };
  const options = { validator, validationLevel: "strict", validationAction: "error" };
  if (target.getCollectionNames().includes(name)) target.runCommand({ collMod: name, ...options });
  else target.createCollection(name, options);
}

// Index replaced by a unique one.
if (target.evaluations.getIndexes().some((i) => i.name === "ix_evaluations_placement")) target.evaluations.dropIndex("ix_evaluations_placement");

const indexes = require(`${__dirname}/indexes.js`);
for (const { c, key, q, ...options } of indexes) target.getCollection(c).createIndex(key, options);

print(`Validators on ${Object.keys(definitions).length} collections and ${indexes.length} indexes are in place in ${dbName}.`);
