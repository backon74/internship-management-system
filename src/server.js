require('dotenv').config();

for (const name of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[name]) {
    console.error(`Missing ${name} in .env (copy .env.example to .env first).`);
    process.exit(1);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be at least 32 characters long.');
  process.exit(1);
}

const app = require('./app');
const { connectDB, closeDB } = require('./config/db');

const PORT = Number(process.env.PORT || 3000);

connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`Internship Management API listening on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('Could not connect to MongoDB:', err.message);
    process.exit(1);
  });

process.on('SIGINT', async () => {
  await closeDB();
  console.log('MongoDB connection closed.');
  process.exit(0);
});
