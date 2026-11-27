// Isolated test configuration: separate database, Redis DB and storage folder.
const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://vox:vox@localhost:5432/vox_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
  JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-test-secret',
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: './test-artifacts/storage',
  STORAGE_SIGNING_SECRET: 'test-storage-signing-secret',
  RENDER_TMP_DIR: './test-artifacts/tmp',
  MAIL_TRANSPORT: 'log',
  LOG_LEVEL: 'silent',
  PUBLIC_API_URL: 'http://localhost:3999',
  REVENUECAT_WEBHOOK_AUTH: 'rc-webhook-secret',
  REQUIRE_EMAIL_VERIFICATION: 'true',
  DISABLE_RATE_LIMIT: '1',
  APPLE_AUDIENCES: 'ai.voxstudio.app',
};
for (const [k, v] of Object.entries(defaults)) {
  if (k === 'NODE_ENV' || process.env[k] === undefined || ['DATABASE_URL', 'REDIS_URL', 'STORAGE_LOCAL_DIR', 'RENDER_TMP_DIR', 'LOG_LEVEL', 'MAIL_TRANSPORT', 'PUBLIC_API_URL'].includes(k)) {
    process.env[k] = v;
  }
}
// Unit/e2e tests must never call real providers. The live suite opts in explicitly.
if (process.env.RUN_LIVE_TTS !== '1') {
  process.env.ELEVENLABS_API_KEY = 'test-key-not-used';
  process.env.FORCED_ALIGNMENT_PROVIDER = 'none';
}
