import { acquireCloudBackupClaim } from '../src/lib/cloudBackup.js';
const key = process.argv[2];
const attemptId = process.argv[3];
const backupId = process.argv[4] ? Number(process.argv[4]) : null;
const result = await acquireCloudBackupClaim(key, attemptId, backupId);
console.log(JSON.stringify(result));
process.exit(0);
