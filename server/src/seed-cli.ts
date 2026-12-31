import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const db = openDb(process.env.DATABASE_PATH ?? 'data/mawsim.db');
const seeded = seedDemo(db);
console.log(seeded ? 'Demo farm seeded: demo@mawsim.app / demo1234 (fictional data)' : 'Seed skipped (DB not empty or SEED_DEMO=0)');
db.close();
