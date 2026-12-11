// Creates the database users and the custom role of the API (principle of least privilege).
// Run by npm run setup. The passwords are generated during setup and read from .env.scripts, so none are in the code.
//
//   imsAdmin   root                                team members only: schema changes and test scripts
//   imsApp     imsAppRole (custom, defined below)  the API
//   imsBackup  backup, restore                     backup and restore scripts
const admin = db.getSiblingDB("admin");
const DB = "internship_management";

// The built-in readWrite role is too powerful for the API: it can also drop collections and edit the audit trail.
// This custom role lists exactly what the API does and nothing more:
//   - find, insert and update on the working collections
//   - remove only on internship_opportunities (unpublished drafts are the only records the API deletes)
//   - audit_logs is append-only: find and insert, but never update or remove
const on = (collection, actions) => ({ resource: { db: DB, collection }, actions });
const privileges = [
  ...["users", "students", "companies", "applications", "placements", "progress_reports", "evaluations"]
    .map((c) => on(c, ["find", "insert", "update"])),
  on("internship_opportunities", ["find", "insert", "update", "remove"]),
  on("audit_logs", ["find", "insert"])
];

if (admin.getRole("imsAppRole")) admin.updateRole("imsAppRole", { privileges, roles: [] });
else admin.createRole({ role: "imsAppRole", privileges, roles: [] });
print("Role imsAppRole: audit_logs is append-only, no collection can be dropped.");

function upsertUser(user, pwd, roles) {
  if (!pwd) throw new Error(`The password of ${user} is missing. Run this script through "npm run setup".`);
  if (admin.getUser(user)) admin.updateUser(user, { pwd, roles });
  else admin.createUser({ user, pwd, roles });
  print(`User ${user}: ${roles.map((r) => r.role).join(", ")}`);
}
upsertUser("imsApp", process.env.IMS_APP_PASSWORD, [{ role: "imsAppRole", db: "admin" }]);
upsertUser("imsBackup", process.env.IMS_BACKUP_PASSWORD, [{ role: "backup", db: "admin" }, { role: "restore", db: "admin" }]);
