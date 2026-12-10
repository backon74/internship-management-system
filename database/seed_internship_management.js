// Run after schema_and_indexes.js:
// mongosh "mongodb://localhost:27017/internship_management" seed_internship_management.js
// Deterministic sample data: 10+ documents in every collection. Re-runnable via replaceOne/upsert.
const d = db.getSiblingDB("internship_management");
const oid = (n) => ObjectId(n.toString(16).padStart(24, "0"));
const now = new Date("2026-10-31T10:00:00Z");
const users = [];
const students = [];
const companies = [];
const opportunities = [];
const applications = [];
const placements = [];
const reports = [];
const evaluations = [];
const logs = [];

const roles = ["student","student","student","student","student","student","student","student","student","student",
               "administrator","coordinator",
               "academic_supervisor","academic_supervisor","academic_supervisor","academic_supervisor","academic_supervisor",
               "company_supervisor","company_supervisor","company_supervisor","company_supervisor","company_supervisor"];
roles.forEach((role, i) => users.push({
  _id: oid(1000+i), fullName: role === "student" ? `Student ${i+1}` : `${role.replace("_"," ")} ${i+1}`,
  email: `${role}.${i+1}@example.edu`, passwordHash: "$2b$12$MOCK_HASH_NOT_FOR_AUTHENTICATION",
  role, isActive: true, createdAt: now, updatedAt: now,
  // company supervisors 18-22 represent Sample Company 1-5
  ...(role === "company_supervisor" ? { companyId: oid(3000 + (i - 17)) } : {})
}));

for (let i=0;i<10;i++) {
  students.push({
    _id: oid(2000+i), userId: oid(1000+i), studentNumber: `AUB${202600+i}`,
    major: ["Computer Science","Information Technology","Data Science"][i%3],
    academicYear: ["Year 2","Year 3","Year 4"][i%3], phone: `+973 3000${String(i).padStart(3,"0")}`,
    skills: [["Python","SQL"],["JavaScript","MongoDB"],["Java","Testing"]][i%3],
    availability: { startDate: new Date("2027-01-01"), endDate: new Date("2027-06-30") }
  });
  companies.push({
    _id: oid(3000+i), companyName: `Sample Company ${i+1}`,
    industry: ["Technology","Finance","Healthcare","Telecommunications","Consulting"][i%5],
    address: { city: "Manama", country: "Bahrain", street: `Building ${i+1}` },
    contactEmail: `hr${i+1}@company.example`, phone: `+973 1700${String(i).padStart(3,"0")}`,
    description: `Mock organization used for database testing ${i+1}.`, isVerified: true
  });
  opportunities.push({
    _id: oid(4000+i), companyId: oid(3000+i), title: ["Software Developer Intern","Data Analyst Intern","IT Support Intern"][i%3],
    description: "Mock internship opportunity for schema and CRUD validation.",
    requiredSkills: ["Communication", ["Python","SQL","MongoDB"][i%3]],
    location: "Manama / Hybrid", durationWeeks: 12,
    applicationDeadline: new Date("2027-01-15T23:59:59Z"),
    availablePositions: 2, status: "open", createdAt: now
  });
  applications.push({
    _id: oid(5000+i), studentId: oid(2000+i), opportunityId: oid(4000+i),
    applicationDate: new Date(`2026-10-${String(10+i).padStart(2,"0")}T09:00:00Z`),
    status: "approved", coverLetter: `Mock cover letter for student ${i+1}.`,
    documents: [{ fileName: `cv_${i+1}.pdf`, contentType: "application/pdf", storageKey: `mock/cv_${i+1}.pdf`, uploadedAt: now }],
    reviewedBy: oid(1011), reviewDate: now, version: 1
  });
  placements.push({
    _id: oid(6000+i), applicationId: oid(5000+i), studentId: oid(2000+i),
    companyId: oid(3000+i), supervisorId: oid(1017+(i%5)),
    startDate: new Date("2027-02-01"), endDate: new Date("2027-04-30"),
    status: "scheduled", createdAt: now
  });
  reports.push({
    _id: oid(7000+i), placementId: oid(6000+i), studentId: oid(2000+i),
    reportPeriod: `Week ${i+1}`, activities: `Mock progress activities completed during week ${i+1}.`,
    skillsLearned: ["Teamwork","Technical documentation"], challenges: "No major blockers reported.",
    status: "submitted", submittedAt: now, reviewedBy: oid(1012+(i%5)),
    feedback: "Mock supervisor feedback for testing."
  });
  evaluations.push({
    _id: oid(8000+i), placementId: oid(6000+i), supervisorId: oid(1017+(i%5)),
    technicalSkillsScore: 75+(i%5), communicationScore: 78+(i%4),
    professionalismScore: 80+(i%3), overallComments: "Mock evaluation; not a real student assessment.",
    totalScore: 78+(i%5), submittedAt: now, status: "submitted"
  });
  logs.push({
    _id: oid(9000+i), userId: oid(1000+i), action: "CREATE_TEST_RECORD",
    entityType: "application", entityId: oid(5000+i), timestamp: now,
    result: "success", details: { source: "seed_script", note: "Synthetic test data" }
  });
}

function upsertAll(collection, docs) {
  docs.forEach(doc => collection.replaceOne({ _id: doc._id }, doc, { upsert: true }));
}
upsertAll(d.users, users);
upsertAll(d.students, students);
upsertAll(d.companies, companies);
upsertAll(d.internship_opportunities, opportunities);
upsertAll(d.applications, applications);
upsertAll(d.placements, placements);
upsertAll(d.progress_reports, reports);
upsertAll(d.evaluations, evaluations);
upsertAll(d.audit_logs, logs);

for (const name of ["users","students","companies","internship_opportunities","applications","placements","progress_reports","evaluations","audit_logs"]) {
  print(`${name}: ${d.getCollection(name).countDocuments()} documents`);
}
print("Seed complete. All records are synthetic and must not be used as real user data.");
