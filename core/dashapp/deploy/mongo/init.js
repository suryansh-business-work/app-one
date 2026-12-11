// Runs once, when the MongoDB volume is empty: creates the least-privilege user the API connects with.
const name = process.env.MONGO_APP_DB || 'dashapp';
db.getSiblingDB(name).createUser({
  user: process.env.MONGO_APP_USER,
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [
    { role: 'readWrite', db: name },
    { role: 'dbAdmin', db: name }, // collMod and index changes for schema validation
  ],
});
