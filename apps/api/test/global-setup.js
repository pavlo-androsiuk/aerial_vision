const { execSync } = require('node:child_process');

/** Applies migrations to the isolated test database before any suite runs. */
module.exports = async () => {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://vox:vox@localhost:5432/vox_test';
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } });
};
