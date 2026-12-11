const express = require('express');
const { getDb, clusterState } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();

// Turns [{ _id: 'pending', n: 3 }, ...] into { pending: 3, ... }.
const toMap = (rows) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
const byStatus = [{ $group: { _id: '$status', n: { $sum: 1 } } }];

// GET /api/stats/overview  (administrator, coordinator)
// Analytical summary built with aggregation pipelines ($group, $facet, $lookup) instead of a separate data warehouse.
router.get('/overview', authenticate, authorize('administrator', 'coordinator'), asyncHandler(async (req, res) => {
  const db = getDb();
  const [applications, opportunities, placements, evaluations, topCompanies, students, companies] = await Promise.all([
    db.collection('applications').aggregate(byStatus).toArray(),
    db.collection('internship_opportunities').aggregate(byStatus).toArray(),
    db.collection('placements').aggregate(byStatus).toArray(),
    db.collection('evaluations').aggregate([
      { $match: { status: 'submitted' } },
      { $group: {
        _id: null, count: { $sum: 1 },
        technical: { $avg: '$technicalSkillsScore' },
        communication: { $avg: '$communicationScore' },
        professionalism: { $avg: '$professionalismScore' },
        total: { $avg: '$totalScore' }
      } },
      { $project: { _id: 0 } }
    ]).toArray(),
    // Companies ranked by the number of applications their opportunities received.
    db.collection('applications').aggregate([
      { $lookup: { from: 'internship_opportunities', localField: 'opportunityId', foreignField: '_id', as: 'o', pipeline: [{ $project: { companyId: 1 } }] } },
      { $group: { _id: { $first: '$o.companyId' }, applications: { $sum: 1 } } },
      { $lookup: { from: 'companies', localField: '_id', foreignField: '_id', as: 'c', pipeline: [{ $project: { companyName: 1 } }] } },
      { $project: { _id: 0, companyName: { $first: '$c.companyName' }, applications: 1 } },
      { $sort: { applications: -1, companyName: 1 } },
      { $limit: 5 }
    ]).toArray(),
    db.collection('students').countDocuments(),
    db.collection('companies').countDocuments()
  ]);

  const round = (x) => (typeof x === 'number' ? Math.round(x * 10) / 10 : null);
  const ev = evaluations[0] || {};
  res.json({
    applications: toMap(applications),
    opportunities: toMap(opportunities),
    placements: toMap(placements),
    evaluations: {
      count: ev.count || 0,
      technical: round(ev.technical), communication: round(ev.communication),
      professionalism: round(ev.professionalism), total: round(ev.total)
    },
    topCompanies,
    totals: { students, companies }
  });
}));

// GET /api/stats/cluster  (administrator, coordinator) - which replica set member is primary right now
router.get('/cluster', authenticate, authorize('administrator', 'coordinator'), (req, res) => res.json(clusterState()));

module.exports = router;
