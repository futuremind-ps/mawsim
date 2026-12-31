import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const port = Number(process.env.PORT ?? 4000);
const db = openDb(process.env.DATABASE_PATH ?? 'data/mawsim.db');
if (seedDemo(db)) console.log('[mawsim] demo farm seeded (fictional): demo@mawsim.app / demo1234');
const app = createApp(db);
app.listen(port, () => console.log(`[mawsim] listening on http://localhost:${port}`));
