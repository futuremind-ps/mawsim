import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE farms (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL UNIQUE REFERENCES users(id), name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, village TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS', created_at TEXT NOT NULL);
  CREATE TABLE fields (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, name_norm TEXT NOT NULL, area_dunum REAL NOT NULL, soil_type TEXT NOT NULL DEFAULT '', water_source TEXT NOT NULL DEFAULT 'well', location_note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL);
  CREATE TABLE cycles (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), field_id INTEGER NOT NULL REFERENCES fields(id), crop_key TEXT NOT NULL, custom_crop_name TEXT NOT NULL DEFAULT '', planting_date TEXT NOT NULL, area_dunum REAL NOT NULL, expected_yield_override REAL, status TEXT NOT NULL DEFAULT 'growing', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  CREATE TABLE tasks (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), cycle_id INTEGER REFERENCES cycles(id), field_id INTEGER REFERENCES fields(id), type TEXT NOT NULL DEFAULT 'other', title TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', completed_at TEXT, actual_water_liters REAL, actual_note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'manual', created_at TEXT NOT NULL);
  CREATE TABLE inputs (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, name_norm TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'fertilizer', unit TEXT NOT NULL DEFAULT 'kg', stock_qty REAL NOT NULL DEFAULT 0, unit_cost_minor INTEGER NOT NULL DEFAULT 0, low_stock_threshold REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE input_purchases (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, input_id INTEGER NOT NULL REFERENCES inputs(id), qty REAL NOT NULL, unit_cost_minor INTEGER NOT NULL, total_minor INTEGER NOT NULL, date TEXT NOT NULL, supplier TEXT NOT NULL DEFAULT '');
  CREATE TABLE input_usages (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, input_id INTEGER NOT NULL REFERENCES inputs(id), cycle_id INTEGER REFERENCES cycles(id), qty REAL NOT NULL, cost_minor INTEGER NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE workers (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, name_norm TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', daily_wage_minor INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  CREATE TABLE work_logs (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, worker_id INTEGER NOT NULL REFERENCES workers(id), field_id INTEGER REFERENCES fields(id), cycle_id INTEGER REFERENCES cycles(id), date TEXT NOT NULL, days REAL NOT NULL DEFAULT 1, wage_minor INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE wage_payments (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, worker_id INTEGER NOT NULL REFERENCES workers(id), amount_minor INTEGER NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE harvests (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, cycle_id INTEGER NOT NULL REFERENCES cycles(id), date TEXT NOT NULL, kg REAL NOT NULL, grade TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '');
  CREATE TABLE sales (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, cycle_id INTEGER NOT NULL REFERENCES cycles(id), buyer_name TEXT NOT NULL, buyer_name_norm TEXT NOT NULL, buyer_phone TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, kg REAL NOT NULL, price_per_kg_minor INTEGER NOT NULL, total_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE expenses (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, cycle_id INTEGER REFERENCES cycles(id), category TEXT NOT NULL DEFAULT 'other', amount_minor INTEGER NOT NULL, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE weather_logs (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, date TEXT NOT NULL, temp_c REAL, rain_mm REAL, wind_kmh REAL, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE pest_logs (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, cycle_id INTEGER NOT NULL REFERENCES cycles(id), date TEXT NOT NULL, pest_name TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'medium', treatment TEXT NOT NULL DEFAULT '', treatment_date TEXT, respray_interval_days INTEGER, note TEXT NOT NULL DEFAULT '');
  CREATE TABLE inquiries (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, crop TEXT NOT NULL DEFAULT '', qty_kg REAL, message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL);
  CREATE TABLE notifications (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, channel TEXT NOT NULL DEFAULT 'log', kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE audit_log (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id INTEGER, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  CREATE INDEX idx_fields_owner ON fields(owner_id);
  CREATE INDEX idx_cycles_owner ON cycles(owner_id);
  CREATE INDEX idx_tasks_owner_due ON tasks(owner_id, due_date);
  CREATE INDEX idx_sales_owner ON sales(owner_id);
  `,
];

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path) || '.', { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec(MIGRATIONS[i]!);
    db.exec(`PRAGMA user_version = ${i + 1}`);
  }
  return db;
}
