// Run with: mongosh "mongodb://localhost:27017/internship_management" schema_and_indexes.js
// Creates collections with basic validators and the indexes listed in the report (safe to re-run).
const dbName = "internship_management";
const target = db.getSiblingDB(dbName);

const definitions = {
  users: {
    required: ["fullName", "email", "passwordHash", "role", "isActive", "createdAt"],
    properties: {
      fullName: { bsonType: "string" }, email: { bsonType: "string" },
      passwordHash: { bsonType: "string" },
      role: { enum: ["administrator", "student", "coordinator", "academic_supervisor", "company_supervisor"] },
      isActive: { bsonType: "bool" }, createdAt: { bsonType: "date" },
      updatedAt: { bsonType: ["date", "null"] },
      // Only company supervisors carry this: the company they represent and may post for.
      companyId: { bsonType: ["objectId", "null"] }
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
    required: ["companyId", "title", "applicationDeadline", "availablePositions", "status"],
    properties: {
      companyId: { bsonType: "objectId" }, title: { bsonType: "string" },
      requiredSkills: { bsonType: "array", items: { bsonType: "string" } },
      applicationDeadline: { bsonType: "date" }, availablePositions: { bsonType: "int", minimum: 0 },
      status: { enum: ["draft", "open", "closed", "filled"] }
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
    required: ["applicationId", "studentId", "companyId", "supervisorId", "startDate", "endDate", "status"],
    properties: {
      applicationId: { bsonType: "objectId" }, studentId: { bsonType: "objectId" },
      companyId: { bsonType: "objectId" }, supervisorId: { bsonType: "objectId" },
      startDate: { bsonType: "date" }, endDate: { bsonType: "date" },
      status: { enum: ["scheduled", "active", "completed", "terminated"] }
    }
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
      status: { enum: ["draft", "submitted"] }
    }
  },
  audit_logs: {
    required: ["userId", "action", "entityType", "timestamp", "result"],
    properties: {
      userId: { bsonType: "objectId" }, action: { bsonType: "string" },
      entityType: { bsonType: "string" }, entityId: { bsonType: ["objectId", "null"] },
      timestamp: { bsonType: "date" }, result: { enum: ["success", "failure"] }
    }
  }
};

for (const [name, schema] of Object.entries(definitions)) {
  const exists = target.getCollectionNames().includes(name);
  if (!exists) {
    target.createCollection(name, {
      validator: { $jsonSchema: { bsonType: "object", required: schema.required, properties: schema.properties } },
      validationLevel: "strict",
      validationAction: "error"
    });
  } else {
    target.runCommand({
      collMod: name,
      validator: { $jsonSchema: { bsonType: "object", required: schema.required, properties: schema.properties } },
      validationLevel: "strict",
      validationAction: "error"
    });
  }
}

// Each index is created under a fixed name. An older index on the same fields under another name,
// direction or uniqueness (for example the default "userId_1_timestamp_1" left by an earlier
// version of this script) is dropped first, so every database ends up with exactly this set.
function ensureIndex(collection, key, options) {
  const fields = Object.keys(key).join(",");
  for (const existing of collection.getIndexes()) {
    if (existing.name === "_id_" || Object.keys(existing.key).join(",") !== fields) continue;
    const same = existing.name === options.name &&
      JSON.stringify(existing.key) === JSON.stringify(key) &&
      Boolean(existing.unique) === Boolean(options.unique);
    if (!same) {
      collection.dropIndex(existing.name);
      print(`Dropped outdated index ${collection.getName()}.${existing.name} ${JSON.stringify(existing.key)}`);
    }
  }
  collection.createIndex(key, options);
}

ensureIndex(target.users, { email: 1 }, { unique: true, name: "uq_users_email" });
ensureIndex(target.students, { studentNumber: 1 }, { unique: true, name: "uq_students_studentNumber" });
ensureIndex(target.students, { userId: 1 }, { name: "ix_students_userId" });
ensureIndex(target.companies, { companyName: 1 }, { name: "ix_companies_companyName" });
ensureIndex(target.internship_opportunities, { status: 1, applicationDeadline: 1 }, { name: "ix_opportunities_status_deadline" });
ensureIndex(target.applications, { studentId: 1, opportunityId: 1 }, { unique: true, name: "uq_applications_student_opportunity" });
ensureIndex(target.applications, { studentId: 1, status: 1 }, { name: "ix_applications_student_status" });
ensureIndex(target.placements, { studentId: 1, status: 1 }, { name: "ix_placements_student_status" });
ensureIndex(target.progress_reports, { placementId: 1, submittedAt: 1 }, { name: "ix_reports_placement_submittedAt" });
ensureIndex(target.evaluations, { placementId: 1 }, { name: "ix_evaluations_placement" });
// Newest-first per user: matches GET /api/audit-logs?userId=..., which sorts by timestamp descending.
ensureIndex(target.audit_logs, { userId: 1, timestamp: -1 }, { name: "ix_audit_user_timestamp" });

print(`Schema validators and indexes configured for ${dbName}.`);
