# Internship Management System

COSC 412 Implementation of Database Systems, American University of Bahrain
**Team:** Alya Altawash (F2300202) and Hamza Alkhaldi (F2300066)

A web application for managing internships from the first application to the final evaluation. The data is stored in
MongoDB, accessed through a secured Node.js and Express REST API, and shown in a web interface for five user roles.

**Contents:** [Quick start](#quick-start) · [Demo accounts](#demo-accounts) · [Tests](#tests) · [Demonstrations](#demonstrations) ·
[Backup and restore](#backup-and-restore) · [How it works](#how-it-works) · [API endpoints](#api-endpoints) · [Troubleshooting](#troubleshooting)

## Quick start

### 1. Install the tools

| Tool | Version | Download |
| --- | --- | --- |
| Node.js (includes npm) | 20.19 or newer (tested with 22) | https://nodejs.org/en/download |
| MongoDB Community Server | 8.0 | https://www.mongodb.com/try/download/community |
| MongoDB Shell (mongosh) | 2.3 or newer | https://www.mongodb.com/try/download/shell |
| MongoDB Database Tools | 100.11 or newer | https://www.mongodb.com/try/download/database-tools |
| Git | 2.30 or newer | https://git-scm.com/downloads |
| Postman (optional) | any | https://www.postman.com/downloads/ |
| MongoDB Compass (optional) | any | https://www.mongodb.com/try/download/compass |

On macOS, [Homebrew](https://brew.sh) installs the MongoDB tools in one step:

```bash
brew tap mongodb/brew
brew install mongodb-community@8.0 mongosh mongodb-database-tools
```

Do not start MongoDB yourself (no `mongod`, no `brew services start`): the setup below starts it.
On Windows, use [WSL 2](https://learn.microsoft.com/windows/wsl/install) and follow the Linux instructions of each download page.

Check that everything is found:

```bash
node -v && mongod --version && mongosh --version && mongodump --version
```

### 2. Get the project

Unzip the submitted file, or clone the repository, and open a Terminal in the project folder:

```bash
git clone https://github.com/backon74/internship-management-system.git
cd internship-management-system
```

### 3. Set it up (first time only)

```bash
npm install
npm run setup
```

`npm run setup` takes about 20 seconds. It creates the TLS certificates, starts a three-member MongoDB replica set on ports
27017 to 27019, creates the database users with random passwords, the collections, validators and indexes, loads the
sample data and writes the `.env` files. It is safe to run again.

### 4. Start the application

```bash
npm start
```

Open **http://localhost:3000** and choose a demo role. Press `Ctrl+C` in the Terminal to stop the application.

### Next time

```bash
npm run db:start      # start the database (after restarting the computer)
npm start             # start the application
npm run db:stop       # stop the database when you are finished
```

## Demo accounts

Every account uses the password `Test@1234`. The sign-in page fills them in with one click.

| Role | Email | What to try |
| --- | --- | --- |
| Student | `maryam.alsayed@example.edu` | Apply, write progress reports, correct a returned report |
| Coordinator | `mona.alrashed@example.edu` | Approve an application, use the Concurrency Lab |
| Administrator | `nadia.alhashimi@example.edu` | Manage users and roles, verify companies, read the audit trail |
| Academic supervisor | `samir.haddad@example.edu` | Give feedback to assigned students |
| Company supervisor | `fatima.albinali@example.edu` | Post internships, evaluate interns |

All people and companies are fictional. `npm run prepare-data` resets everything to the sample data.

## Tests

The database and the application must be running. Use a second Terminal.

```bash
npm test
```

This runs every test below and prints a summary. Each one can also be run alone; run `npm run prepare-data` first.

| Command | What it tests |
| --- | --- |
| `npm run test:postman` | All 110 API requests (the five folders below) |
| `npm run test:crud` | Create, read, update and delete on all nine collections |
| `npm run test:rbac` | Roles, ownership and missing tokens (401, 403, 404) |
| `npm run test:validation` | Invalid input, NoSQL injection, mass assignment, forged tokens |
| `npm run test:transactions` | Approve transaction: commit and rollback |
| `npm run test:rules` | Business rules, passwords and roles |
| `npm run test:concurrency` | Simultaneous requests: overbooking, lost updates, duplicates, rate limit |
| `npm run test:dbrbac` | What the API's database user may and may not do |
| `npm run test:indexes` | `explain()` of the 19 main queries |
| `npm run test:restore` | Deletes data, restores it and compares checksums |

To use Postman instead, import `postman/IMS_API.postman_collection.json` and run folder **1. Login** first.

## Demonstrations

| Command | What it shows |
| --- | --- |
| `npm run demo:failover` | Crashes the primary database while data is being written, and shows that a new primary takes over and no confirmed write is lost. Open **Concurrency Lab** in the application as the coordinator to watch it live. |
| `npm run benchmark` | Speed of the main queries on 100,000 records, without and with indexes |
| `npm run start:https` | Also serves the application encrypted, on https://localhost:3443. The browser warns that it does not know our local certificate authority, which is expected. |
| `npm run db:queries` | CRUD and aggregation queries directly in mongosh |

## Backup and restore

```bash
npm run backup                                        # creates backups/daily/<date>.archive.gz
npm run restore                                       # lists the backups
npm run restore -- backups/daily/<file>.archive.gz                 # restores the whole database
npm run restore -- backups/daily/<file>.archive.gz applications    # restores one collection
```

The newest 7 daily and 4 weekly backups are kept. To run the backup every day at 2:00, add this line with `crontab -e`:

```
0 2 * * * cd /path/to/internship-management-system && PATH=/opt/homebrew/bin:/usr/local/bin:$PATH bash scripts/backup.sh >> backups/backup.log 2>&1
```

## How it works

```
database/   schema, validators, indexes, database users, sample data, queries
docs/       architecture and schema diagrams
postman/    API tests
public/     web interface (HTML, CSS and JavaScript, no build step)
scripts/    setup, replica set control, backup, tests and demonstrations
src/        the API: config, middleware, routes
```

![Architecture](docs/architecture_diagram.png)

![Schema](docs/schema_diagram.png)

**Database users** (passwords are generated by `npm run setup` and are never stored in Git)

| User | Permissions | Used by |
| --- | --- | --- |
| `imsApp` | Custom role `imsAppRole`: find, insert and update. Deletes only draft opportunities. `audit_logs` is append-only. | The API (`.env`) |
| `imsBackup` | `backup` and `restore` | Backup scripts (`.env.scripts`) |
| `imsAdmin` | `root` | Setup and test scripts (`.env.scripts`) |

**Main libraries:** express 4.22, mongodb (official driver) 7.10, bcryptjs 2.4, jsonwebtoken 9.0, express-validator 7.3,
express-mongo-sanitize 2.2, express-rate-limit 7.5, helmet 8.3, cors 2.8

## API endpoints

Every endpoint starts with `/api`. All except register, login and health need the header `Authorization: Bearer <token>`.

| Method | Endpoint | Roles |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Public |
| PATCH | `/auth/password` | Any logged-in user |
| GET | `/students/me` | Student |
| PATCH | `/students/me` | Student |
| GET, POST | `/users` | Administrator |
| PATCH | `/users/:id/status`, `/users/:id/role` | Administrator |
| GET | `/users/supervisors` | Administrator, coordinator |
| GET | `/companies` | Any logged-in user (verified companies only, except staff) |
| GET | `/companies/mine` | Company supervisor |
| POST | `/companies` | Administrator, coordinator |
| PATCH | `/companies/:id` | Administrator, coordinator (only an administrator can verify) |
| GET | `/opportunities`, `/opportunities/:id` | Any logged-in user (open ones only, except staff and the posting company) |
| GET | `/opportunities?scope=company` | Company supervisor (own company) |
| POST | `/opportunities` | Administrator, coordinator, company supervisor |
| PATCH, DELETE | `/opportunities/:id` | Administrator, coordinator, company supervisor (own company) |
| POST | `/applications` | Student |
| GET | `/applications/my` | Student |
| GET | `/applications` | Administrator, coordinator |
| GET | `/applications/:id` | Administrator, coordinator, owner |
| PATCH | `/applications/:id/status` | Administrator, coordinator |
| POST | `/applications/:id/approve` | Administrator, coordinator (transaction) |
| PATCH | `/applications/:id/withdraw` | Owner |
| GET | `/placements/my` | Student, company supervisor |
| GET | `/placements` | Administrator, coordinator, academic supervisor (assigned students only) |
| GET | `/placements/:id`, `/placements/:id/reports` | Owner, assigned supervisors, staff |
| PATCH | `/placements/:id/status` | Administrator, coordinator, assigned company supervisor |
| PATCH | `/placements/:id/supervisors` | Administrator, coordinator |
| POST | `/progress-reports` | Student |
| PATCH | `/progress-reports/:id` | Owner (drafts and returned reports) |
| PATCH | `/progress-reports/:id/feedback` | Assigned supervisors |
| POST | `/evaluations` | Assigned company supervisor |
| PATCH | `/evaluations/:id` | Author (drafts) |
| GET | `/evaluations/placement/:placementId` | Owner, assigned company supervisor, staff |
| GET | `/stats/overview`, `/stats/cluster` | Administrator, coordinator |
| GET | `/audit-logs` | Administrator |
| GET | `/health` | Public |

## Troubleshooting

| Problem | Solution |
| --- | --- |
| `Port 27017 is already used by another program` | Another MongoDB is running. Press `Ctrl+C` in its Terminal window, or run `brew services stop mongodb-community@8.0`. |
| `Could not connect to MongoDB` | Run `npm run db:start`, then `npm run db:status`. One member must be PRIMARY. |
| `"mongod" was not found` | Install MongoDB (step 1) and open a new Terminal window. |
| A member does not start because of a TLS certificate error | Run `npm run db:reset`, then `IMS_TLS=off npm run setup` to set up without TLS. |
| `Too many failed login attempts` | Restart the application, or wait 15 minutes. |
| `Port 3000 is already in use` | The application is already running in another Terminal, or set another `PORT` in `.env`. |
| Passwords lost (`.env.scripts` deleted) | Run `npm run db:reset` and then `npm run setup`. This deletes the local data. |
