// Every index of the database, in one place. Used by schema_and_indexes.js and by the index benchmark.
// "q" says which query the index exists for. Equality fields come first, then the sort field (ESR rule).
module.exports = [
  // Unique indexes: these enforce business rules, even when requests arrive at the same moment.
  { c: 'users', key: { email: 1 }, unique: true, name: 'uq_users_email', q: 'Login; one account per email' },
  { c: 'students', key: { studentNumber: 1 }, unique: true, name: 'uq_students_studentNumber', q: 'One profile per student number' },
  { c: 'applications', key: { studentId: 1, opportunityId: 1 }, unique: true, name: 'uq_applications_student_opportunity', q: 'One application per student and opportunity' },
  { c: 'placements', key: { applicationId: 1 }, unique: true, name: 'uq_placements_application', q: 'One placement per application' },
  { c: 'placements', key: { studentId: 1 }, unique: true, name: 'uq_placements_student_live', partialFilterExpression: { status: { $in: ['scheduled', 'active'] } }, q: 'One scheduled or active placement per student' },
  { c: 'progress_reports', key: { placementId: 1, reportPeriod: 1 }, unique: true, name: 'uq_reports_placement_period', q: 'One report per placement and period' },
  { c: 'evaluations', key: { placementId: 1 }, unique: true, name: 'uq_evaluations_placement', q: 'One evaluation per placement' },

  // Query indexes.
  { c: 'users', key: { role: 1, fullName: 1 }, name: 'ix_users_role_name', q: 'Supervisor list when approving' },
  { c: 'students', key: { userId: 1 }, name: 'ix_students_userId', q: 'Student profile of the logged-in user (every request)' },
  { c: 'companies', key: { companyName: 1 }, name: 'ix_companies_companyName', q: 'Company list sorted by name' },
  { c: 'internship_opportunities', key: { status: 1, applicationDeadline: 1 }, name: 'ix_opportunities_status_deadline', q: 'Open opportunities by deadline' },
  { c: 'internship_opportunities', key: { companyId: 1, createdAt: -1 }, name: 'ix_opportunities_company_created', q: 'Postings of one company' },
  { c: 'applications', key: { studentId: 1, status: 1 }, name: 'ix_applications_student_status', q: "A student's applications by status" },
  { c: 'applications', key: { status: 1, applicationDate: -1 }, name: 'ix_applications_status_date', q: 'Review queue: one status, newest first' },
  { c: 'applications', key: { opportunityId: 1, status: 1 }, name: 'ix_applications_opportunity_status', q: 'Applicants of one opportunity' },
  { c: 'placements', key: { studentId: 1, status: 1 }, name: 'ix_placements_student_status', q: "A student's placements" },
  { c: 'placements', key: { supervisorId: 1, startDate: 1 }, name: 'ix_placements_supervisor_start', q: "A company supervisor's interns" },
  { c: 'placements', key: { academicSupervisorId: 1, startDate: 1 }, name: 'ix_placements_academic_start', q: "An academic supervisor's students" },
  { c: 'placements', key: { status: 1, startDate: 1 }, name: 'ix_placements_status_start', q: 'Placements by status' },
  { c: 'progress_reports', key: { placementId: 1, submittedAt: 1 }, name: 'ix_reports_placement_submittedAt', q: 'Reports of a placement in order' },
  { c: 'audit_logs', key: { userId: 1, timestamp: -1 }, name: 'ix_audit_user_timestamp', q: 'History of one user' },
  { c: 'audit_logs', key: { action: 1, timestamp: -1 }, name: 'ix_audit_action_timestamp', q: 'Events of one type, newest first' },
  { c: 'audit_logs', key: { timestamp: -1 }, name: 'ix_audit_timestamp', q: 'Newest events' }
];
