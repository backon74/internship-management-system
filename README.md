# Internship Management System – Database & API

COSC 412 (Implementation of Database Systems) course project, American University of Bahrain.
A MongoDB database for managing internship opportunities, applications, placements, progress reports and evaluations,
connected to a secure Node.js / Express.js REST API.

**Team:** Alya Altawash (F2300202) · Hamza Alkhaldi (F2300066)

## Features
- 26 REST endpoints with CRUD operations on 9 MongoDB collections
- `$jsonSchema` validators and indexes on every collection
- Authentication with bcrypt and JWT; role-based access control (5 roles) with ownership checks
- Database-level RBAC with three least-privilege MongoDB users
- Input validation, NoSQL injection prevention and login rate limiting
- Multi-document ACID transaction for approving applications
- Optimistic concurrency control with a `version` field, tested with simultaneous requests
- Automated backup and restore scripts (mongodump / mongorestore)
- Audit logging of logins, denied access and important changes

## Tech stack
MongoDB Community Server 8.0 (replica set) · Node.js 18+ · Express.js 4 · MongoDB Node.js driver 6 ·
bcryptjs · jsonwebtoken · express-validator · express-mongo-sanitize · express-rate-limit · helmet · Postman

## Project structure
```
database/   mongosh scripts: schema and indexes, seed data, CRUD queries, database users, DB RBAC test, document counts
docs/       architecture diagram
postman/    Postman collection with 44 requests and automatic tests
scripts/    test data preparation, concurrency test, backup.sh, restore.sh
src/
  config/db.js       MongoDB connection (one shared client and connection pool)
  middleware/        authenticate / authorize, validation, error handler
  routes/            auth, users, opportunities, applications, placements, progress reports, evaluations, audit logs
  utils/helpers.js   HttpError, field allow-listing, regex escaping, audit logging
  app.js             security middleware and routes
  server.js          loads .env, connects to MongoDB, starts the server
```

## Requirements (macOS)
```bash
brew tap mongodb/brew
brew install mongodb-community@8.0 mongosh mongodb-database-tools
node -v   # 18 or newer
```

## Setup (one time)
Transactions need a replica set, so MongoDB runs as a single-node replica set with authentication.

```bash
# 1. Start MongoDB as a replica set (Terminal 1, leave it open)
mkdir -p ~/ims-mongo/data
openssl rand -base64 756 > ~/ims-mongo/keyfile && chmod 400 ~/ims-mongo/keyfile
mongod --dbpath ~/ims-mongo/data --port 27017 --replSet rs0 --bind_ip localhost

# 2. In Terminal 2: create the replica set, schema, seed data and database users
mongosh --eval 'rs.initiate({_id: "rs0", members: [{_id: 0, host: "localhost:27017"}]})'
mongosh "mongodb://localhost:27017/internship_management?replicaSet=rs0" database/schema_and_indexes.js
mongosh "mongodb://localhost:27017/internship_management?replicaSet=rs0" database/seed_internship_management.js
mongosh "mongodb://localhost:27017/?replicaSet=rs0" database/create_db_users.js

# 3. Back in Terminal 1: press Ctrl+C and restart MongoDB with authentication (use this every time from now on)
mongod --dbpath ~/ims-mongo/data --port 27017 --replSet rs0 --bind_ip localhost --keyFile ~/ims-mongo/keyfile --auth

# 4. Install the API and create .env
npm install
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # paste the output after JWT_SECRET= in .env
```

## Run
```bash
npm run prepare-data   # test passwords and test records (resets them, safe to run again)
npm start              # http://localhost:3000
```
Every seeded account uses the password `Test@1234`, for example `administrator.11@example.edu`,
`coordinator.12@example.edu`, `student.1@example.edu`, `academic_supervisor.13@example.edu`, `company_supervisor.18@example.edu`.

## Tests
Run `npm run prepare-data` before each test command. The API must be running.

| Command | What it tests |
| --- | --- |
| `npm run test:crud` | Create, read, update and delete requests |
| `npm run test:rbac` | Role and ownership checks (401 / 403 / 404) |
| `npm run test:validation` | Validation, NoSQL injection and mass assignment |
| `npm run test:transactions` | Transaction commit and abort |
| `npm run test:all` | The whole Postman collection (44 requests) |
| `npm run test:concurrency` | Simultaneous requests: last position, optimistic locking, duplicate submit |

The same collection can be imported into Postman or the Postman VS Code extension: `postman/IMS_PR2.postman_collection.json`.
Run folder **1. Login** first; it saves the tokens the other folders use.

Database-level RBAC test (run as the API's database user):
```bash
mongosh "mongodb://imsApp:ImsApp2026Pass@localhost:27017/internship_management?authSource=admin&replicaSet=rs0" database/test_db_rbac.js
```

## Backup and restore
```bash
chmod +x scripts/*.sh
./scripts/backup.sh                                          # creates backups/daily/<timestamp>.archive.gz (keeps 7 daily + 4 weekly)
./scripts/restore.sh backups/daily/<file>.archive.gz           # restore the whole database
./scripts/restore.sh backups/daily/<file>.archive.gz applications   # restore one collection
```
Daily schedule with cron: `0 2 * * * cd /path/to/project && ./scripts/backup.sh >> backups/backup.log 2>&1`

## Database users
| User | Role | Used by |
| --- | --- | --- |
| imsAdmin | root | Team members, schema changes only |
| imsApp | readWrite on internship_management | The API |
| imsBackup | backup, restore | Backup and restore scripts |

The passwords in `database/create_db_users.js` and `.env.example` are for local development only.
`.env` is excluded from Git.

## API endpoints
| Resource | Endpoints | Roles |
| --- | --- | --- |
| Auth | `POST /api/auth/register`, `POST /api/auth/login` | Public |
| Users | `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id/status` | Administrator |
| Opportunities | `GET /api/opportunities`, `GET /api/opportunities/:id` | All logged-in users |
| Opportunities | `POST /api/opportunities`, `PATCH /api/opportunities/:id`, `DELETE /api/opportunities/:id` | Administrator, Coordinator |
| Applications | `POST /api/applications`, `GET /api/applications/my`, `PATCH /api/applications/:id/withdraw` | Student |
| Applications | `GET /api/applications`, `GET /api/applications/:id`, `PATCH /api/applications/:id/status`, `POST /api/applications/:id/approve` | Administrator, Coordinator |
| Placements | `GET /api/placements/my`, `GET /api/placements/:id`, `PATCH /api/placements/:id/status`, `GET /api/placements/:id/reports` | Owner, assigned supervisor, staff |
| Progress reports | `POST /api/progress-reports`, `PATCH /api/progress-reports/:id/feedback` | Student, supervisors |
| Evaluations | `POST /api/evaluations`, `GET /api/evaluations/placement/:placementId` | Company supervisor, owner, staff |
| Audit logs | `GET /api/audit-logs` | Administrator |
