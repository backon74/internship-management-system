// Creates the three database users (principle of least privilege).
// Run ONCE while MongoDB is still running WITHOUT --auth (see run guide, step 2):
//   mongosh "mongodb://localhost:27017/?replicaSet=rs0" database/create_db_users.js
// These passwords are for local development only. Change them for any real deployment.
const admin = db.getSiblingDB("admin");

function upsertUser(user, pwd, roles) {
  if (admin.getUser(user)) {
    admin.updateUser(user, { pwd, roles });
    print(`Updated user ${user}`);
  } else {
    admin.createUser({ user, pwd, roles });
    print(`Created user ${user}`);
  }
}

// Database administrator - used only by the team for schema changes, never by the API.
upsertUser("imsAdmin", "ImsAdmin2026Pass", [{ role: "root", db: "admin" }]);

// Application user - the API connects with this account. It can read and write
// internship_management only. It cannot create users, drop the database or touch other databases.
upsertUser("imsApp", "ImsApp2026Pass", [{ role: "readWrite", db: "internship_management" }]);

// Backup user - used only by scripts/backup.sh and scripts/restore.sh.
upsertUser("imsBackup", "ImsBackup2026Pass", [{ role: "backup", db: "admin" }, { role: "restore", db: "admin" }]);

printjson(admin.getUsers({ showCredentials: false }).users.map(u => ({ user: u.user, roles: u.roles })));
