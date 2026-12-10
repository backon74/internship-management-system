// Prepares (and resets) the test data used for the Progress Report 2 tests.
// Safe to run many times. Run it before the Postman tests and before the concurrency test:
//   npm run prepare-data
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { MongoClient, ObjectId } = require('mongodb');

const oid = (n) => new ObjectId(n.toString(16).padStart(24, '0'));
const deadline = new Date('2027-01-15T23:59:59Z');
const now = new Date();

async function main() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME || 'internship_management');

  // 1. Give every seeded account a real bcrypt hash so the team can log in (the seed used a mock hash).
  const password = process.env.TEST_PASSWORD || 'Test@1234';
  const passwordHash = await bcrypt.hash(password, 12);
  const userIds = Array.from({ length: 22 }, (_, i) => oid(1000 + i));
  const users = await db.collection('users').updateMany(
    { _id: { $in: userIds } }, { $set: { passwordHash, isActive: true, updatedAt: now } }
  );

  // Link each company supervisor (users 1017-1021) to the company they post for (companies 3000-3004).
  for (let k = 0; k < 5; k++) {
    await db.collection('users').updateOne({ _id: oid(1017 + k) }, { $set: { companyId: oid(3000 + k) } });
  }

  // 2. Remove anything created by earlier test runs.
  const testOpportunities = [oid(4010), oid(4011), oid(4012), oid(4013)];
  const testApps = await db.collection('applications').find({ opportunityId: { $in: testOpportunities } }, { projection: { _id: 1 } }).toArray();
  await db.collection('placements').deleteMany({ applicationId: { $in: testApps.map((a) => a._id) } });
  await db.collection('applications').deleteMany({ opportunityId: { $in: testOpportunities } });
  await db.collection('applications').deleteMany({ studentId: oid(2000), opportunityId: { $ne: oid(4000) } });
  await db.collection('progress_reports').deleteMany({ _id: { $nin: Array.from({ length: 10 }, (_, i) => oid(7000 + i)) } });
  await db.collection('evaluations').deleteMany({ placementId: oid(6005) });
  await db.collection('internship_opportunities').deleteMany({ title: /^Postman Test/ });
  const removedUsers = await db.collection('users').find({ email: { $in: ['new.student@example.edu', 'new.coordinator@example.edu', 'mass.assign@example.edu'] } }).toArray();
  await db.collection('students').deleteMany({ userId: { $in: removedUsers.map((u) => u._id) } });
  await db.collection('users').deleteMany({ _id: { $in: removedUsers.map((u) => u._id) } });

  // 3. Reset seeded opportunities and placements used in the tests.
  await db.collection('internship_opportunities').updateMany(
    { _id: { $in: Array.from({ length: 10 }, (_, i) => oid(4000 + i)) } },
    { $set: { status: 'open', availablePositions: 2 } }
  );
  await db.collection('placements').updateMany(
    { _id: { $in: Array.from({ length: 10 }, (_, i) => oid(6000 + i)) } },
    { $set: { status: 'scheduled' }, $unset: { updatedAt: '' } }
  );
  await db.collection('placements').updateOne({ _id: oid(6005) }, { $set: { status: 'active' } });

  // 4. Test opportunities.
  const opportunity = (n, title, positions, status, companyN) => ({
    _id: oid(n), companyId: oid(companyN), title, description: 'Test opportunity used for Progress Report 2.',
    requiredSkills: ['Communication', 'MongoDB'], location: 'Manama / Hybrid', durationWeeks: 12,
    applicationDeadline: deadline, availablePositions: positions, status, createdAt: now
  });
  const opportunities = [
    opportunity(4010, 'Race Test Intern (1 position left)', 1, 'open', 3000),
    opportunity(4011, 'Zero Position Intern (no positions left)', 0, 'open', 3001),
    opportunity(4012, 'Concurrency Test Intern', 3, 'open', 3002),
    opportunity(4013, 'Draft Backend Intern', 2, 'draft', 3003)
  ];
  for (const o of opportunities) await db.collection('internship_opportunities').replaceOne({ _id: o._id }, o, { upsert: true });

  // 5. Pending test applications (version 1).
  const application = (n, studentN, opportunityN) => ({
    _id: oid(n), studentId: oid(studentN), opportunityId: oid(opportunityN), applicationDate: now,
    status: 'pending', coverLetter: 'Test application for Progress Report 2.', documents: [],
    reviewedBy: null, reviewDate: null, version: 1
  });
  const applications = [
    application(5010, 2000, 4010), application(5011, 2001, 4010), application(5012, 2002, 4010),
    application(5013, 2003, 4010), application(5014, 2004, 4010),   // Test C: five applications, one position
    application(5015, 2005, 4011),                                   // Test B: opportunity has 0 positions
    application(5016, 2006, 4012),                                   // Test D: optimistic locking
    application(5017, 2008, 4012)                                    // Test A: successful transaction
  ];
  for (const a of applications) await db.collection('applications').replaceOne({ _id: a._id }, a, { upsert: true });

  console.log('Progress Report 2 test data is ready.');
  console.log(`- ${users.matchedCount} seeded accounts now use the password "${password}"`);
  console.log('- Opportunities 4010 (1 position), 4011 (0 positions), 4012 (3 positions), 4013 (draft)');
  console.log('- Pending applications 5010-5017 (version 1), placement 6005 set to active');
  await client.close();
}

main().catch((err) => {
  console.error('Failed to prepare data:', err.message);
  process.exit(1);
});
