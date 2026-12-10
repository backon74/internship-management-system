// Reusable $lookup stages that attach readable names to referenced documents.
// MongoDB has no joins on find(), so list endpoints use the aggregation pipeline instead.
// Each lookup uses an inner pipeline with $project so only the few fields the interface needs are returned
// (never passwordHash or other sensitive fields).

const studentLookup = (localField = 'studentId', as = 'student') => [
  {
    $lookup: {
      from: 'students',
      let: { sid: `$${localField}` },
      pipeline: [
        { $match: { $expr: { $eq: ['$_id', '$$sid'] } } },
        { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u', pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
        { $project: { _id: 1, studentNumber: 1, major: 1, fullName: { $first: '$u.fullName' }, email: { $first: '$u.email' } } }
      ],
      as
    }
  },
  { $set: { [as]: { $first: `$${as}` } } }
];

const companyLookup = (localField = 'companyId', as = 'company') => [
  { $lookup: { from: 'companies', localField, foreignField: '_id', as, pipeline: [{ $project: { companyName: 1, industry: 1 } }] } },
  { $set: { [as]: { $first: `$${as}` } } }
];

const opportunityLookup = (localField = 'opportunityId', as = 'opportunity') => [
  {
    $lookup: {
      from: 'internship_opportunities',
      let: { oid: `$${localField}` },
      pipeline: [
        { $match: { $expr: { $eq: ['$_id', '$$oid'] } } },
        { $lookup: { from: 'companies', localField: 'companyId', foreignField: '_id', as: 'c', pipeline: [{ $project: { companyName: 1 } }] } },
        { $project: { title: 1, status: 1, availablePositions: 1, location: 1, companyId: 1, companyName: { $first: '$c.companyName' } } }
      ],
      as
    }
  },
  { $set: { [as]: { $first: `$${as}` } } }
];

const userLookup = (localField, as) => [
  { $lookup: { from: 'users', localField, foreignField: '_id', as, pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
  { $set: { [as]: { $first: `$${as}` } } }
];

module.exports = { studentLookup, companyLookup, opportunityLookup, userLookup };
