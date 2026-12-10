// Resets the database to realistic sample data:  npm run prepare-data
// Every person and company is fictional. Dates are calculated from today, so the demo never goes out of date.
// The tests expect this starting point, so run it before each test command.
const bcrypt = require('bcryptjs');
const { MongoClient, ObjectId } = require('mongodb');
const { DB_NAME, need, assertLocal } = require('../scripts/lib/env');

const oid = (n) => new ObjectId(n.toString(16).padStart(24, '0')); // fixed ids, so tests can refer to records
const DAY = 864e5;
const now = new Date();
const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const day = (n) => new Date(midnight.getTime() + n * DAY);                     // a date n days from today
const at = (n, h = 9, m = 0) => new Date(day(n).getTime() + (h * 60 + m) * 6e4); // the same, at a time of day

// ── People ──
const STUDENTS = [ // name, major, year, skills
  ['Maryam Al Sayed', 'Computer Science', 'Year 4', ['JavaScript', 'Node.js', 'MongoDB']],
  ['Yusuf Al Doseri', 'Software Engineering', 'Year 4', ['Java', 'Spring', 'SQL']],
  ['Noor Al Mahmood', 'Cybersecurity', 'Year 4', ['Linux', 'Networking', 'Python']],
  ['Khalid Al Zayani', 'Information Technology', 'Year 3', ['AWS', 'Docker', 'Bash']],
  ['Sara Al Ansari', 'Data Science', 'Year 3', ['Python', 'Pandas', 'Power BI']],
  ['Omar Al Haddad', 'Information Technology', 'Year 3', ['Docker', 'Git', 'Networking']],
  ['Layla Al Mannai', 'Cybersecurity', 'Year 3', ['Python', 'Wireshark', 'Linux']],
  ['Ahmed Al Buainain', 'Computer Science', 'Year 4', ['React', 'TypeScript', 'CSS']],
  ['Reem Al Jalahma', 'Software Engineering', 'Year 4', ['C#', '.NET', 'SQL']],
  ['Hassan Al Shehabi', 'Data Science', 'Year 4', ['R', 'Statistics', 'Tableau']],
  ['Dana Al Kooheji', 'Computer Science', 'Year 4', ['Python', 'TensorFlow', 'SQL']],
  ['Ali Al Sitri', 'Information Technology', 'Year 4', ['Cisco IOS', 'Networking', 'Linux']],
  ['Huda Al Arrayed', 'Data Science', 'Year 4', ['Python', 'SQL', 'Power BI']],
  ['Faisal Al Noaimi', 'Computer Science', 'Year 4', ['Vue', 'JavaScript', 'Figma']],
  ['Aisha Al Qattan', 'Software Engineering', 'Year 4', ['Flutter', 'Dart', 'Firebase']],
  ['Salman Al Qassab', 'Computer Science', 'Year 3', ['HTML', 'CSS', 'JavaScript']],
  ['Zainab Al Alawi', 'Information Technology', 'Year 3', ['SQL', 'Excel', 'Customer support']],
  ['Rashid Al Romaihi', 'Software Engineering', 'Year 3', ['Java', 'Git', 'Testing']]
];
const STAFF = [ // id, name, role, company index (company supervisors only)
  [1100, 'Nadia Al Hashimi', 'administrator'], [1101, 'Tariq Al Fardan', 'administrator'],
  [1105, 'Mona Al Rashed', 'coordinator'], [1106, 'Jassim Al Khaja', 'coordinator'],
  [1110, 'Dr. Samir Haddad', 'academic_supervisor'], [1111, 'Dr. Leila Mansoor', 'academic_supervisor'],
  [1112, 'Dr. Paul Whitman', 'academic_supervisor'], [1113, 'Dr. Rania Aziz', 'academic_supervisor'],
  [1120, 'Fatima Al Binali', 'company_supervisor', 0], [1121, 'Daniel Okafor', 'company_supervisor', 1],
  [1122, 'Hisham Al Saad', 'company_supervisor', 2], [1123, 'Dr. Amal Yousif', 'company_supervisor', 3],
  [1124, 'Vikram Nair', 'company_supervisor', 4], [1125, 'Lulwa Al Musallam', 'company_supervisor', 5],
  [1126, 'Ebrahim Al Moosa', 'company_supervisor', 6], [1127, 'Grace Fernandez', 'company_supervisor', 7],
  [1128, 'Mohammed Al Tajer', 'company_supervisor', 8], [1129, 'Sofia Petrova', 'company_supervisor', 9]
];
const emailOf = (name) => `${name.replace(/^Dr\. /, '').toLowerCase().replace(/\bal /, 'al').replace(/\s+/g, '.')}@example.edu`;

const COMPANIES = [ // name, industry, city, street, description, verified
  ['Dilmun Software House', 'Software', 'Manama', 'Road 2803, Seef', 'Builds web platforms for government and retail clients across the Gulf.', true],
  ['Pearl Bay Fintech', 'Finance', 'Manama', 'Bahrain Bay, Building 12', 'Payment and open-banking services for regional banks.', true],
  ['Gulf Horizon Telecom', 'Telecommunications', 'Muharraq', 'Avenue 22', 'Fibre and mobile network operator.', true],
  ['Al Waha Health Systems', 'Healthcare', 'Riffa', 'Road 41, East Riffa', 'Electronic health record systems for clinics.', true],
  ['Muharraq Logistics Group', 'Logistics', 'Muharraq', 'Cargo Village, Unit 7', 'Air and sea freight tracking.', true],
  ['Seef Digital Studio', 'Design', 'Manama', 'Road 2819, Seef', 'Product design and mobile app studio.', true],
  ['Tree of Life Energy', 'Energy', 'Sakhir', 'Sakhir Road, Plot 18', 'Solar monitoring and energy analytics.', true],
  ['Saffron Cloud Services', 'Cloud computing', 'Manama', 'Diplomatic Area, Tower 3', 'Cloud migration and managed hosting.', true],
  ['Amwaj Retail Analytics', 'Retail', 'Amwaj', 'Lagoon Plaza 5', 'Customer analytics for shopping malls.', true],
  ['Riffa Cyber Defence', 'Cybersecurity', 'Riffa', 'Road 1218, West Riffa', 'Security monitoring and penetration testing.', true],
  ['Juffair Consulting Partners', 'Consulting', 'Manama', 'Road 4012, Juffair', 'IT strategy consulting. Waiting for verification.', false],
  ['Sitra Robotics Lab', 'Manufacturing', 'Sitra', 'Industrial Area, Block 611', 'Warehouse automation. Waiting for verification.', false]
];

// ── Internships ── id offset, title, company, status, seats left, deadline (days from today), weeks, skills, description
const OPPORTUNITIES = [
  [0, 'Backend Developer Intern', 0, 'filled', 0, -175, 12, ['Node.js', 'SQL'], 'Build and test REST services for a retail ordering platform.'],
  [1, 'Data Analyst Intern', 1, 'closed', 1, -175, 12, ['Python', 'SQL'], 'Analyse card payment trends and prepare weekly dashboards.'],
  [2, 'Network Operations Intern', 2, 'closed', 0, -170, 12, ['Networking', 'Linux'], 'Support the network operations centre and document incidents.'],
  [3, 'Health Informatics Intern', 3, 'filled', 0, -170, 12, ['SQL', 'Python'], 'Improve data quality reports for an electronic health record system.'],
  [4, 'Supply Chain Systems Intern', 4, 'closed', 1, -165, 12, ['SQL', 'JavaScript'], 'Maintain the shipment tracking portal used by freight agents.'],
  [5, 'UI/UX Design Intern', 5, 'filled', 0, -165, 12, ['Figma', 'CSS'], 'Design and test screens for a food delivery app.'],
  [6, 'Full-Stack Developer Intern', 0, 'filled', 0, -50, 12, ['JavaScript', 'MongoDB'], 'Develop features for a municipal services portal.'],
  [7, 'Cybersecurity Analyst Intern', 9, 'closed', 1, -45, 12, ['Linux', 'Networking'], 'Review security alerts and help with vulnerability scans.'],
  [8, 'Cloud Support Intern', 7, 'filled', 0, -45, 12, ['AWS', 'Docker'], 'Help customers move workloads to the cloud.'],
  [9, 'Energy Data Intern', 6, 'closed', 1, -20, 12, ['Python', 'Power BI'], 'Forecast solar output from sensor data.'],
  [10, 'Junior Cloud Engineer Intern', 7, 'open', 1, 30, 12, ['Docker', 'Linux'], 'Automate deployments with containers. One seat left.'],
  [11, 'Mobile App Developer Intern', 5, 'filled', 0, 30, 10, ['Flutter', 'Dart'], 'Build new screens for a booking app. All seats are taken.'],
  [12, 'Business Intelligence Intern', 8, 'open', 3, 35, 12, ['Power BI', 'SQL'], 'Create footfall and sales dashboards for mall tenants.'],
  [13, 'Machine Learning Intern', 1, 'draft', 2, 60, 16, ['Python', 'TensorFlow'], 'Prototype a fraud detection model on synthetic transactions.'],
  [14, 'Frontend Developer Intern', 0, 'open', 2, 25, 12, ['JavaScript', 'CSS'], 'Build accessible interfaces for public service websites.'],
  [15, 'Penetration Testing Intern', 9, 'open', 2, 45, 12, ['Linux', 'Python'], 'Assist with supervised security tests and reporting.'],
  [16, 'IT Support Intern', 2, 'open', 4, 20, 8, ['Networking', 'Customer support'], 'First-line support for staff laptops and phones.'],
  [17, 'Digital Marketing Analyst Intern', 8, 'open', 2, 50, 10, ['Excel', 'SQL'], 'Measure campaign results for retail clients.'],
  [18, 'Hospital Systems Intern', 3, 'open', 1, 40, 14, ['SQL', 'Testing'], 'Test releases of a hospital appointment system.'],
  [19, 'DevOps Intern', 7, 'draft', 1, 55, 12, ['Docker', 'Git'], 'Maintain build pipelines. Not published yet.'],
  [20, 'Logistics Software Intern', 4, 'closed', 2, -5, 12, ['JavaScript', 'SQL'], 'Extend the customs clearance module.']
];
const FOCUS = { // what interns on each posting write about in their reports
  0: ['Built the order history endpoint and its unit tests', 'Refactored the discount service and fixed two rounding bugs', 'REST design', 'Understanding a large existing codebase'],
  1: ['Cleaned six months of card transaction data', 'Delivered the first merchant dashboard to the payments team', 'Data cleaning', 'Some merchants used inconsistent category codes'],
  2: ['Shadowed the operations centre and learned the ticketing process', 'Wrote the runbook for fibre outage alerts', 'Incident handling', 'Night-time alerts were hard to reproduce'],
  3: ['Mapped duplicate patient identifiers in the test database', 'Automated the weekly data quality report', 'Data governance', 'Waiting for access approvals'],
  4: ['Fixed search filters in the shipment portal', 'Added export to spreadsheet for freight agents', 'Full-stack debugging', 'Browser differences on older computers'],
  5: ['Interviewed five users and drew the first wireframes', 'Tested the checkout prototype with eight participants', 'Usability testing', 'Users disagreed about the menu layout'],
  6: ['Set up the development environment and fixed the login form', 'Built the permit application page and its validation', 'Component design', 'Learning the deployment process'],
  7: ['Reviewed phishing alerts with the senior analyst', 'Ran supervised vulnerability scans on the test network', 'Threat analysis', 'Many alerts turned out to be false positives'],
  8: ['Completed cloud fundamentals training and answered five tickets', 'Moved a test website into containers', 'Containers', 'Understanding access policies']
};

// ── Applications ── id, student, opportunity, status, days ago, reviewed by (0 = Mona, 1 = Jassim)
const APPLICATIONS = [
  // approved: each one has a placement below
  [0, 7, 0, 'approved', 190], [1, 8, 0, 'approved', 188], [2, 9, 1, 'approved', 189], [3, 10, 1, 'approved', 186], [4, 11, 2, 'approved', 185],
  [5, 12, 3, 'approved', 184], [6, 13, 3, 'approved', 183], [7, 14, 4, 'approved', 182], [8, 15, 5, 'approved', 181], [9, 16, 5, 'approved', 180],
  [10, 17, 4, 'approved', 179], [11, 5, 2, 'approved', 178],
  [12, 0, 6, 'approved', 64], [13, 1, 6, 'approved', 63], [14, 2, 7, 'approved', 60], [15, 3, 8, 'approved', 59],
  [16, 4, 9, 'approved', 30], [17, 5, 8, 'approved', 52], [18, 6, 7, 'approved', 50],
  // finished without a placement
  [20, 10, 0, 'rejected', 187], [21, 14, 5, 'rejected', 180], [22, 17, 0, 'rejected', 186], [23, 6, 6, 'rejected', 62], [24, 11, 1, 'rejected', 184],
  [25, 12, 2, 'withdrawn', 183], [26, 15, 4, 'withdrawn', 179],
  // waiting for a decision
  [30, 13, 14, 'under_review', 6], [31, 9, 15, 'under_review', 5], [32, 16, 17, 'under_review', 4],
  [33, 17, 16, 'pending', 2], [34, 16, 18, 'pending', 1],
  // used by the tests
  [40, 7, 10, 'pending', 3], [41, 8, 10, 'pending', 3], [42, 9, 10, 'pending', 2], [43, 10, 10, 'pending', 2], [44, 11, 10, 'pending', 1], // race for the last seat
  [45, 12, 11, 'pending', 2],                             // no seats left: the transaction aborts
  [46, 13, 12, 'pending', 2],                             // optimistic locking
  [47, 14, 12, 'pending', 1],                             // the transaction commits
  [48, 15, 14, 'pending', 1], [49, 15, 16, 'pending', 1], // one student, two approvals at the same time
  [50, 1, 12, 'pending', 1]                               // this student already has an active placement
];
// ── Placements ── id, application, status, start and end (days from today), academic supervisor
const PLACEMENTS = [
  [0, 0, 'completed', -155, -71, 1110], [1, 1, 'completed', -155, -71, 1111], [2, 2, 'completed', -150, -66, 1112], [3, 3, 'completed', -150, -66, 1113],
  [4, 4, 'completed', -148, -64, 1110], [5, 5, 'completed', -148, -64, 1111], [6, 6, 'completed', -145, -61, 1112], [7, 7, 'completed', -145, -61, 1113],
  [8, 8, 'completed', -140, -56, 1110], [9, 9, 'completed', -140, -56, 1111], [10, 10, 'terminated', -145, -61, 1112], [11, 11, 'terminated', -148, -64, 1113],
  [12, 12, 'active', -28, 56, 1110], [13, 13, 'active', -28, 56, 1111], [14, 14, 'active', -24, 60, 1112], [15, 15, 'active', -24, 60, 1113],
  [16, 16, 'scheduled', 14, 98, 1110], [17, 17, 'scheduled', 14, 98, 1111], [18, 18, 'scheduled', 21, 105, 1112]
];
// ── Evaluations ── placement, technical, communication, professionalism, comments
const EVALUATIONS = [
  [0, 92, 88, 95, 'Excellent work. Took full ownership of the order history feature and mentored a newer intern.'],
  [1, 81, 76, 88, 'Reliable and careful. Should speak up earlier when blocked.'],
  [2, 85, 91, 90, 'Presented findings clearly to managers. The dashboard is still in use.'],
  [3, 90, 79, 84, 'Strong analytical skills. Documentation could be more detailed.'],
  [4, 74, 82, 91, 'Very dependable on shift. Technical depth improved steadily.'],
  [5, 88, 85, 93, 'Handled sensitive data responsibly and automated a slow weekly task.'],
  [6, 79, 73, 80, 'Good contribution after a slow start.'],
  [7, 83, 87, 86, 'Quick learner who worked well with the freight agents.'],
  [8, 95, 93, 92, 'Outstanding design sense and user research. We have offered a return position.'],
  [9, 70, 84, 89, 'Great attitude. Needs more practice with design systems.']
];

function build(passwordHash) {
  const users = []; const students = [];
  STUDENTS.forEach(([fullName, major, academicYear, skills], i) => {
    users.push({ _id: oid(1000 + i), fullName, email: emailOf(fullName), passwordHash, role: 'student', isActive: true, createdAt: at(-220), updatedAt: at(-220), tokenVersion: 0 });
    students.push({ _id: oid(2000 + i), userId: oid(1000 + i), studentNumber: `S2026${String(i + 1).padStart(3, '0')}`, major, academicYear,
      phone: `+973 3600 ${1200 + i}`, skills, availability: { startDate: day(30), endDate: day(210) } });
  });
  STAFF.forEach(([n, fullName, role, c]) => users.push({ _id: oid(n), fullName, email: emailOf(fullName), passwordHash, role, isActive: true,
    createdAt: at(-230), updatedAt: at(-230), tokenVersion: 0, ...(c !== undefined ? { companyId: oid(3000 + c) } : {}) }));

  const companies = COMPANIES.map(([companyName, industry, city, street, description, isVerified], i) => ({
    _id: oid(3000 + i), companyName, industry, address: { street, city, country: 'Bahrain' },
    contactEmail: `careers@${companyName.toLowerCase().replace(/[^a-z]/g, '')}.example`, phone: `+973 1700 ${4100 + i}`, description, isVerified, createdAt: at(-225)
  }));
  const opportunities = OPPORTUNITIES.map(([n, title, c, status, seats, deadline, weeks, requiredSkills, description]) => ({
    _id: oid(4000 + n), companyId: oid(3000 + c), title, description, requiredSkills,
    location: ['Manama / Hybrid', 'On site', 'Remote'][n % 3], durationWeeks: weeks,
    applicationDeadline: new Date(day(deadline).getTime() + DAY - 1000), availablePositions: seats, status, version: 1, createdAt: at(Math.min(deadline - 30, -3))
  }));

  const coordinator = (n) => oid(n % 2 ? 1106 : 1105);
  const applications = APPLICATIONS.map(([n, s, o, status, ago]) => {
    const reviewed = !['pending', 'withdrawn'].includes(status);
    const first = STUDENTS[s][0].split(' ')[0].toLowerCase();
    const appliedAt = at(-ago, 8 + (n % 9), (n * 7) % 60);
    return {
      _id: oid(5000 + n), studentId: oid(2000 + s), opportunityId: oid(4000 + o), applicationDate: appliedAt, status,
      coverLetter: `I am a ${STUDENTS[s][2].toLowerCase()} ${STUDENTS[s][1]} student with experience in ${STUDENTS[s][3].slice(0, 2).join(' and ')}, and I would like to join your team as a ${OPPORTUNITIES[o][1]}.`,
      documents: [{ fileName: `cv_${first}.pdf`, contentType: 'application/pdf', storageKey: `uploads/${oid(2000 + s)}/cv_${first}.pdf`, uploadedAt: appliedAt }],
      reviewedBy: reviewed ? coordinator(n) : null, reviewDate: reviewed ? at(Math.min(-ago + 4, -1), 13) : null,
      version: { pending: 1, under_review: 2, withdrawn: 2, rejected: 2, approved: 3 }[status]
    };
  });

  const supervisorOf = (c) => oid(1120 + c);
  const placements = PLACEMENTS.map(([n, a, status, start, end, academic]) => {
    const [, s, o, , ago] = APPLICATIONS.find((x) => x[0] === a);
    const c = OPPORTUNITIES[o][2];
    return { _id: oid(6000 + n), applicationId: oid(5000 + a), studentId: oid(2000 + s), companyId: oid(3000 + c), supervisorId: supervisorOf(c),
      academicSupervisorId: oid(academic), startDate: day(start), endDate: day(end), status, createdAt: at(-ago + 4, 13) };
  });

  const reports = [];
  const report = (p, week, status, feedback) => {
    const place = PLACEMENTS[p]; const [, s, o] = APPLICATIONS.find((x) => x[0] === place[1]);
    const [first, second, skill, challenge] = FOCUS[o];
    const sent = at(place[3] + week * 7 - 2, 15, p);
    reports.push({ _id: oid(7000 + reports.length), placementId: oid(6000 + p), studentId: oid(2000 + s), reportPeriod: `Week ${week}`,
      activities: week === 1 ? `${first}.` : week === 2 ? `${second}.` : 'Joined the sprint planning meeting and started work on the next feature.',
      skillsLearned: week === 1 ? [skill, 'Teamwork'] : [skill, 'Documentation'], challenges: week === 1 ? `${challenge}.` : '',
      status, submittedAt: status === 'draft' ? null : sent, reviewedBy: feedback ? oid(place[5]) : null, feedback: feedback || null });
  };
  for (let p = 0; p < 10; p++) {
    report(p, 1, 'reviewed', 'Good start. Keep linking your tasks to the learning outcomes.');
    report(p, 2, 'reviewed', 'Clear and specific. Well done.');
  }
  report(10, 1, 'reviewed', 'Please contact me about the attendance issue.');
  report(12, 1, 'reviewed', 'Great first week. Mention which technologies you used.');
  report(12, 2, 'returned', 'Please add more detail about your own part in the permit page.');
  report(12, 3, 'submitted');
  report(13, 1, 'reviewed', 'Good summary.');
  report(13, 2, 'submitted');
  report(13, 3, 'draft');
  report(14, 1, 'submitted');
  report(15, 1, 'reviewed', 'Well written. Continue.');
  report(15, 2, 'submitted');

  const evaluations = EVALUATIONS.map(([p, t, c, pr, overallComments], i) => ({
    _id: oid(8000 + i), placementId: oid(6000 + p), supervisorId: placements[p].supervisorId, technicalSkillsScore: t, communicationScore: c, professionalismScore: pr,
    overallComments, totalScore: Math.round(((t + c + pr) / 3) * 100) / 100, submittedAt: at(PLACEMENTS[p][4] + 2, 11), status: 'submitted'
  }));

  const logs = [];
  const log = (userId, action, entityType, entityId, when, result = 'success', details = {}) => logs.push({ _id: oid(9000 + logs.length), userId, action, entityType, entityId, timestamp: when, result, details });
  log(oid(1100), 'COMPANY_VERIFY', 'company', oid(3009), at(-220, 10));
  log(oid(1105), 'OPPORTUNITY_CREATE', 'internship_opportunity', oid(4006), at(-80, 10));
  log(oid(1000), 'APPLICATION_SUBMIT', 'application', oid(5012), at(-64, 11));
  log(oid(1105), 'APPLICATION_STATUS_CHANGE', 'application', oid(5012), at(-61, 9), 'success', { status: 'under_review', version: 2 });
  log(oid(1105), 'APPLICATION_APPROVE', 'application', oid(5012), at(-60, 13), 'success', { placementId: oid(6012) });
  log(oid(1106), 'APPLICATION_APPROVE', 'application', oid(5013), at(-59, 13), 'success', { placementId: oid(6013) });
  log(oid(1120), 'PLACEMENT_STATUS_CHANGE', 'placement', oid(6012), at(-28, 8), 'success', { status: 'active' });
  log(oid(1000), 'REPORT_SUBMIT', 'progress_report', oid(7021), at(-23, 15));
  log(oid(1110), 'REPORT_FEEDBACK', 'progress_report', oid(7021), at(-22, 9), 'success', { status: 'reviewed' });
  log(oid(1120), 'EVALUATION_SUBMIT', 'evaluation', oid(8000), at(-69, 11));
  log(oid(1004), 'LOGIN_FAILED', 'user', oid(1004), at(-4, 19), 'failure');
  log(oid(1004), 'LOGIN_SUCCESS', 'user', oid(1004), at(-4, 19, 1));
  log(null, 'LOGIN_FAILED', 'user', null, at(-3, 23), 'failure', { reason: 'unknown email' });
  log(oid(1009), 'ACCESS_DENIED', 'endpoint', null, at(-3, 12), 'failure', { method: 'GET', path: '/api/audit-logs', role: 'student' });
  log(oid(1105), 'APPLICATION_STATUS_CHANGE', 'application', oid(5030), at(-2, 13), 'success', { status: 'under_review', version: 2 });

  return { users, students, companies, internship_opportunities: opportunities, applications, placements, progress_reports: reports, evaluations, audit_logs: logs };
}

(async () => {
  const uri = need('ADMIN_URI');
  assertLocal(uri);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, writeConcern: { w: 'majority' } });
  try {
    await client.connect();
    const password = process.env.TEST_PASSWORD || 'Test@1234';
    const data = build(await bcrypt.hash(password, 12));
    const db = client.db(DB_NAME);
    for (const name of Object.keys(data)) await db.collection(name).deleteMany({});
    for (const [name, docs] of Object.entries(data)) {
      await db.collection(name).insertMany(docs);
      console.log(`${name.padEnd(26)} ${docs.length}`);
    }
    console.log(`Sample data is ready. Every account uses the password "${password}".`);
  } finally { await client.close(); }
})().catch((err) => {
  console.error('Could not load the sample data:', err.message);
  if (err.errInfo) console.error(JSON.stringify(err.errInfo, null, 2));
  process.exit(1);
});
