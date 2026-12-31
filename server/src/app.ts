import express from 'express';
import type { Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { DB } from './db.js';
import { hashPassword, requireAuth, signToken, verifyPassword, type AuthedRequest } from './auth.js';
import {
  CROP_CATALOG, cropByKey, cycleEconomics, cycleTimeline, formatMoney, generateTasks, inputUsageCostMinor,
  isValidDate, isValidSlug, normalizeArabic, normalizePhone, pestFollowUp, saleTotalMinor, slugify,
  taskState, toCsv, todayIso, wageMinor, watchForStage, waterEstimateLiters, weatherWarnings, irrigationStatus,
} from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

export function createApp(db: DB): express.Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const audit = (owner: number, action: string, entity: string, entityId: number | null, detail = '') =>
    db.prepare('INSERT INTO audit_log (owner_id,action,entity,entity_id,detail,created_at) VALUES (?,?,?,?,?,?)')
      .run(owner, action, entity, entityId, detail, new Date().toISOString());
  // Notification channel abstraction: 'log' is the only wired channel.
  // WhatsApp/SMS providers can be plugged in here later (see README roadmap).
  const notify = (owner: number, kind: string, message: string) =>
    db.prepare('INSERT INTO notifications (owner_id,channel,kind,message,created_at) VALUES (?,?,?,?,?)')
      .run(owner, 'log', kind, message, new Date().toISOString());

  const farmOf = (owner: number): Row | undefined =>
    db.prepare('SELECT * FROM farms WHERE owner_id = ?').get(owner) as Row | undefined;

  function cycleEconomicsFor(owner: number, cycle: Row) {
    const id = cycle.id as number;
    const sum = (sql: string) => num((db.prepare(sql).get(owner, id) as { s: number | null }).s);
    const inputCostMinor = sum('SELECT COALESCE(SUM(cost_minor),0) s FROM input_usages WHERE owner_id=? AND cycle_id=?');
    const laborCostMinor = sum('SELECT COALESCE(SUM(wage_minor),0) s FROM work_logs WHERE owner_id=? AND cycle_id=?');
    const expenseCostMinor = sum('SELECT COALESCE(SUM(amount_minor),0) s FROM expenses WHERE owner_id=? AND cycle_id=?');
    const harvestKg = sum('SELECT COALESCE(SUM(kg),0) s FROM harvests WHERE owner_id=? AND cycle_id=?');
    const revenueMinor = sum('SELECT COALESCE(SUM(total_minor),0) s FROM sales WHERE owner_id=? AND cycle_id=?');
    const paidMinor = sum('SELECT COALESCE(SUM(paid_minor),0) s FROM sales WHERE owner_id=? AND cycle_id=?');
    const crop = cropByKey(cycle.crop_key as string);
    const econ = cycleEconomics({
      areaDunum: num(cycle.area_dunum), inputCostMinor, laborCostMinor, expenseCostMinor,
      harvestKg, revenueMinor, paidMinor, typicalYieldKgPerDunum: crop?.typicalYieldKgPerDunum,
    });
    return { ...econ, inputCostMinor, laborCostMinor, expenseCostMinor, harvestKg };
  }

  function enrichCycle(owner: number, cycle: Row, today = todayIso()): Row {
    const crop = cropByKey(cycle.crop_key as string);
    const field = db.prepare('SELECT name FROM fields WHERE id=? AND owner_id=?').get(cycle.field_id as number, owner) as Row | undefined;
    const lastIrr = db.prepare("SELECT MAX(completed_at) d FROM tasks WHERE owner_id=? AND cycle_id=? AND type='irrigation' AND status='done'")
      .get(owner, cycle.id as number) as { d: string | null };
    return {
      ...cycle,
      fieldName: field?.name ?? '',
      cropNameAr: (cycle.custom_crop_name as string) || crop?.nameAr || cycle.crop_key,
      cropNameEn: crop?.nameEn ?? '',
      timeline: crop ? cycleTimeline(crop, cycle.planting_date as string, today, cycle.status as string) : null,
      irrigation: crop ? { ...irrigationStatus(crop, lastIrr.d, cycle.planting_date as string, today), waterEstimateLiters: waterEstimateLiters(crop, num(cycle.area_dunum)) } : null,
      economics: cycleEconomicsFor(owner, cycle),
    };
  }

  // ---------- public ----------
  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'mawsim', version: '0.1.0' }));
  app.get('/api/catalog', (_req, res) => res.json({ crops: CROP_CATALOG }));

  app.get('/api/public/farm/:slug', (req, res) => {
    const farm = db.prepare('SELECT * FROM farms WHERE slug = ?').get(req.params.slug) as Row | undefined;
    if (!farm) { res.status(404).json({ error: 'المزرعة غير موجودة' }); return; }
    const owner = farm.owner_id as number;
    const rows = db.prepare(`SELECT c.crop_key, c.custom_crop_name,
        COALESCE((SELECT SUM(kg) FROM harvests h WHERE h.cycle_id=c.id),0) AS harvested,
        COALESCE((SELECT SUM(kg) FROM sales s WHERE s.cycle_id=c.id),0) AS sold
      FROM cycles c WHERE c.owner_id=?`).all(owner) as Row[];
    const byCrop = new Map<string, number>();
    for (const r of rows) {
      const name = (r.custom_crop_name as string) || cropByKey(r.crop_key as string)?.nameAr || (r.crop_key as string);
      byCrop.set(name, (byCrop.get(name) ?? 0) + Math.max(0, num(r.harvested) - num(r.sold)));
    }
    const available = [...byCrop.entries()].filter(([, kg]) => kg > 0).map(([crop, kg]) => ({ crop, availableKg: Math.round(kg * 10) / 10 }));
    res.json({ farm: { name: farm.name, slug: farm.slug, village: farm.village }, available });
  });

  const inquiryHits = new Map<string, number[]>();
  app.post('/api/public/farm/:slug/inquiries', (req: Request, res: Response) => {
    const generic = () => res.status(400).json({ error: 'تعذّر إرسال الطلب — تحقق من البيانات وحاول مجددًا' });
    const ip = req.ip ?? 'unknown';
    const nowMs = Date.now();
    const hits = (inquiryHits.get(ip) ?? []).filter((t) => nowMs - t < 10 * 60 * 1000);
    if (hits.length >= 5) { res.status(429).json({ error: 'طلبات كثيرة — حاول لاحقًا' }); return; }
    const farm = db.prepare('SELECT * FROM farms WHERE slug = ?').get(req.params.slug) as Row | undefined;
    const name = str(req.body?.name).trim();
    const phone = normalizePhone(str(req.body?.phone));
    if (!farm || !name || phone.length < 7) { generic(); return; }
    hits.push(nowMs); inquiryHits.set(ip, hits);
    db.prepare('INSERT INTO inquiries (owner_id,name,phone,crop,qty_kg,message,status,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(farm.owner_id as number, name.slice(0, 100), phone, str(req.body?.crop).slice(0, 80),
        typeof req.body?.qtyKg === 'number' ? req.body.qtyKg : null, str(req.body?.message).slice(0, 500), 'new', new Date().toISOString());
    notify(farm.owner_id as number, 'inquiry', `طلب شراء جديد من ${name}`);
    res.status(201).json({ ok: true });
  });

  // ---------- auth ----------
  app.post('/api/auth/register', (req, res) => {
    const name = str(req.body?.name).trim();
    const email = str(req.body?.email).trim().toLowerCase();
    const password = str(req.body?.password);
    const farmName = str(req.body?.farmName).trim() || `مزرعة ${name}`;
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 6) {
      res.status(400).json({ error: 'الاسم والبريد وكلمة مرور من 6 أحرف على الأقل مطلوبة' }); return;
    }
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) { res.status(409).json({ error: 'البريد مسجّل مسبقًا' }); return; }
    const user = db.prepare('INSERT INTO users (name,email,password_hash,created_at) VALUES (?,?,?,?)')
      .run(name, email, hashPassword(password), new Date().toISOString());
    const owner = Number(user.lastInsertRowid);
    let slug = slugify(str(req.body?.slug) || farmName) || slugify(email.split('@')[0] ?? '') || 'farm';
    if (!isValidSlug(slug)) slug = 'farm';
    let candidate = slug; let n = 1;
    while (db.prepare('SELECT id FROM farms WHERE slug=?').get(candidate)) candidate = `${slug}-${++n}`;
    db.prepare('INSERT INTO farms (owner_id,name,slug,village,currency,created_at) VALUES (?,?,?,?,?,?)')
      .run(owner, farmName, candidate, str(req.body?.village).trim(), str(req.body?.currency, 'ILS') || 'ILS', new Date().toISOString());
    audit(owner, 'register', 'user', owner);
    res.status(201).json({ token: signToken(owner, email), user: { id: owner, name, email }, farm: farmOf(owner) });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email) as Row | undefined;
    if (!user || !verifyPassword(str(req.body?.password), user.password_hash as string)) {
      res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة' }); return;
    }
    res.json({ token: signToken(user.id as number, email), user: { id: user.id, name: user.name, email }, farm: farmOf(user.id as number) });
  });

  app.use('/api', requireAuth);
  const uid = (req: AuthedRequest) => req.userId!;

  app.get('/api/me', (req: AuthedRequest, res) => {
    const user = db.prepare('SELECT id,name,email FROM users WHERE id=?').get(uid(req));
    res.json({ user, farm: farmOf(uid(req)) });
  });
  app.get('/api/farm', (req: AuthedRequest, res) => res.json({ farm: farmOf(uid(req)) }));
  app.put('/api/farm', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const slug = str(req.body?.slug).trim();
    if (slug && !isValidSlug(slug)) { res.status(400).json({ error: 'الرابط يجب أن يكون أحرفًا لاتينية وأرقامًا وشرطات' }); return; }
    if (slug && db.prepare('SELECT id FROM farms WHERE slug=? AND owner_id<>?').get(slug, owner)) {
      res.status(409).json({ error: 'هذا الرابط مستخدم' }); return;
    }
    const cur = farmOf(owner)!;
    db.prepare('UPDATE farms SET name=?, slug=?, village=?, currency=? WHERE owner_id=?')
      .run(str(req.body?.name).trim() || (cur.name as string), slug || (cur.slug as string), str(req.body?.village), str(req.body?.currency) || (cur.currency as string), owner);
    audit(owner, 'update', 'farm', cur.id as number);
    res.json({ farm: farmOf(owner) });
  });
  app.get('/api/farm/qr', async (req: AuthedRequest, res) => {
    const farm = farmOf(uid(req))!;
    const url = `${req.protocol}://${req.get('host')}/farm/${farm.slug as string}`;
    res.json({ url, qr: await QRCode.toDataURL(url) });
  });

  // ---------- fields ----------
  app.get('/api/fields', (req: AuthedRequest, res) => {
    const q = normalizeArabic(str(req.query.q));
    const rows = db.prepare('SELECT * FROM fields WHERE owner_id=? ORDER BY name').all(uid(req)) as Row[];
    res.json({ fields: q ? rows.filter((r) => (r.name_norm as string).includes(q)) : rows });
  });
  app.post('/api/fields', (req: AuthedRequest, res) => {
    const name = str(req.body?.name).trim(); const area = num(req.body?.areaDunum, NaN);
    if (!name || !(area > 0)) { res.status(400).json({ error: 'الاسم والمساحة بالدونم مطلوبان' }); return; }
    const r = db.prepare('INSERT INTO fields (owner_id,name,name_norm,area_dunum,soil_type,water_source,location_note,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(uid(req), name, normalizeArabic(name), area, str(req.body?.soilType), str(req.body?.waterSource, 'well'), str(req.body?.locationNote), str(req.body?.status, 'active'), new Date().toISOString());
    audit(uid(req), 'create', 'field', Number(r.lastInsertRowid), name);
    res.status(201).json({ field: db.prepare('SELECT * FROM fields WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.patch('/api/fields/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM fields WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'الحقل غير موجود' }); return; }
    const name = str(req.body?.name).trim() || (cur.name as string);
    db.prepare('UPDATE fields SET name=?,name_norm=?,area_dunum=?,soil_type=?,water_source=?,location_note=?,status=? WHERE id=? AND owner_id=?')
      .run(name, normalizeArabic(name), num(req.body?.areaDunum, num(cur.area_dunum)), str(req.body?.soilType, cur.soil_type as string),
        str(req.body?.waterSource, cur.water_source as string), str(req.body?.locationNote, cur.location_note as string),
        str(req.body?.status, cur.status as string), req.params.id, uid(req));
    audit(uid(req), 'update', 'field', Number(req.params.id));
    res.json({ field: db.prepare('SELECT * FROM fields WHERE id=?').get(req.params.id) });
  });
  app.delete('/api/fields/:id', (req: AuthedRequest, res) => {
    const used = db.prepare('SELECT id FROM cycles WHERE field_id=? AND owner_id=?').get(req.params.id, uid(req));
    if (used) { res.status(409).json({ error: 'لا يمكن حذف حقل فيه دورات زراعية' }); return; }
    const r = db.prepare('DELETE FROM fields WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'الحقل غير موجود' }); return; }
    audit(uid(req), 'delete', 'field', Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- cycles ----------
  app.get('/api/cycles', (req: AuthedRequest, res) => {
    const rows = db.prepare('SELECT * FROM cycles WHERE owner_id=? ORDER BY planting_date DESC').all(uid(req)) as Row[];
    res.json({ cycles: rows.map((c) => enrichCycle(uid(req), c)) });
  });
  app.post('/api/cycles', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const field = db.prepare('SELECT * FROM fields WHERE id=? AND owner_id=?').get(num(req.body?.fieldId), owner) as Row | undefined;
    const cropKey = str(req.body?.cropKey);
    const planting = str(req.body?.plantingDate);
    if (!field) { res.status(400).json({ error: 'اختر حقلًا صحيحًا' }); return; }
    if (!cropByKey(cropKey) && cropKey !== 'custom') { res.status(400).json({ error: 'اختر محصولًا من الكتالوج' }); return; }
    if (!isValidDate(planting)) { res.status(400).json({ error: 'تاريخ زراعة غير صحيح' }); return; }
    const area = num(req.body?.areaDunum, num(field.area_dunum));
    const r = db.prepare('INSERT INTO cycles (owner_id,field_id,crop_key,custom_crop_name,planting_date,area_dunum,expected_yield_override,status,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(owner, field.id as number, cropKey, str(req.body?.customCropName).trim(), planting, area,
        typeof req.body?.expectedYieldOverride === 'number' ? req.body.expectedYieldOverride : null,
        str(req.body?.status, 'growing'), str(req.body?.notes), new Date().toISOString());
    const id = Number(r.lastInsertRowid);
    audit(owner, 'create', 'cycle', id, cropKey);
    let generated = 0;
    const crop = cropByKey(cropKey);
    if (crop && req.body?.generateTasks !== false) generated = insertGeneratedTasks(owner, id, field.id as number, cropKey, planting);
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(id, owner) as Row;
    res.status(201).json({ cycle: enrichCycle(owner, cycle), generatedTasks: generated });
  });
  function insertGeneratedTasks(owner: number, cycleId: number, fieldId: number, cropKey: string, planting: string): number {
    const crop = cropByKey(cropKey); if (!crop) return 0;
    const ins = db.prepare('INSERT INTO tasks (owner_id,cycle_id,field_id,type,title,due_date,status,source,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    let n = 0;
    for (const t of generateTasks(crop, planting)) {
      const exists = db.prepare('SELECT id FROM tasks WHERE owner_id=? AND cycle_id=? AND type=? AND due_date=? AND source=?')
        .get(owner, cycleId, t.type, t.dueDate, 'auto');
      if (!exists) { ins.run(owner, cycleId, fieldId, t.type, t.title, t.dueDate, 'pending', 'auto', new Date().toISOString()); n++; }
    }
    return n;
  }
  app.post('/api/cycles/:id/generate-tasks', (req: AuthedRequest, res) => {
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cycle) { res.status(404).json({ error: 'الدورة غير موجودة' }); return; }
    const n = insertGeneratedTasks(uid(req), cycle.id as number, cycle.field_id as number, cycle.crop_key as string, cycle.planting_date as string);
    audit(uid(req), 'generate_tasks', 'cycle', cycle.id as number, String(n));
    res.json({ generated: n });
  });
  app.get('/api/cycles/:id', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(req.params.id, owner) as Row | undefined;
    if (!cycle) { res.status(404).json({ error: 'الدورة غير موجودة' }); return; }
    const today = todayIso();
    const enriched = enrichCycle(owner, cycle, today);
    const crop = cropByKey(cycle.crop_key as string);
    const stageKey = (enriched.timeline as Row | null)?.currentStageKey as string | undefined;
    const pests = (db.prepare('SELECT * FROM pest_logs WHERE owner_id=? AND cycle_id=? ORDER BY date DESC').all(owner, cycle.id as number) as Row[])
      .map((p) => ({ ...p, followUp: pestFollowUp(p.treatment_date as string | null, p.respray_interval_days as number | null, today) }));
    res.json({
      cycle: enriched,
      tasks: db.prepare('SELECT * FROM tasks WHERE owner_id=? AND cycle_id=? ORDER BY due_date').all(owner, cycle.id as number),
      harvests: db.prepare('SELECT * FROM harvests WHERE owner_id=? AND cycle_id=? ORDER BY date DESC').all(owner, cycle.id as number),
      sales: db.prepare('SELECT * FROM sales WHERE owner_id=? AND cycle_id=? ORDER BY date DESC').all(owner, cycle.id as number),
      usages: db.prepare('SELECT u.*, i.name AS input_name, i.unit FROM input_usages u JOIN inputs i ON i.id=u.input_id WHERE u.owner_id=? AND u.cycle_id=? ORDER BY u.date DESC').all(owner, cycle.id as number),
      workLogs: db.prepare('SELECT w.*, k.name AS worker_name FROM work_logs w JOIN workers k ON k.id=w.worker_id WHERE w.owner_id=? AND w.cycle_id=? ORDER BY w.date DESC').all(owner, cycle.id as number),
      expenses: db.prepare('SELECT * FROM expenses WHERE owner_id=? AND cycle_id=? ORDER BY date DESC').all(owner, cycle.id as number),
      pests,
      watchList: crop && stageKey ? watchForStage(crop, stageKey) : [],
      cropWatchList: crop?.watchList ?? [],
    });
  });
  app.patch('/api/cycles/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'الدورة غير موجودة' }); return; }
    db.prepare('UPDATE cycles SET status=?, notes=?, area_dunum=?, expected_yield_override=? WHERE id=? AND owner_id=?')
      .run(str(req.body?.status, cur.status as string), str(req.body?.notes, cur.notes as string),
        num(req.body?.areaDunum, num(cur.area_dunum)),
        typeof req.body?.expectedYieldOverride === 'number' ? req.body.expectedYieldOverride : cur.expected_yield_override,
        req.params.id, uid(req));
    audit(uid(req), 'update', 'cycle', Number(req.params.id));
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row;
    res.json({ cycle: enrichCycle(uid(req), cycle) });
  });
  app.delete('/api/cycles/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM cycles WHERE id=? AND owner_id=? AND id NOT IN (SELECT cycle_id FROM harvests) AND id NOT IN (SELECT cycle_id FROM sales)').run(req.params.id, uid(req));
    if (!r.changes) { res.status(409).json({ error: 'لا يمكن حذف دورة فيها حصاد أو مبيعات (أو غير موجودة)' }); return; }
    audit(uid(req), 'delete', 'cycle', Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- tasks ----------
  app.get('/api/tasks', (req: AuthedRequest, res) => {
    const today = todayIso();
    const filter = str(req.query.filter, 'all');
    const rows = db.prepare(`SELECT t.*, c.crop_key, c.custom_crop_name, f.name AS field_name FROM tasks t
      LEFT JOIN cycles c ON c.id=t.cycle_id LEFT JOIN fields f ON f.id=t.field_id
      WHERE t.owner_id=? ORDER BY t.due_date`).all(uid(req)) as Row[];
    const withState: Row[] = rows.map((t) => ({ ...t, state: taskState(t.due_date as string, t.status as string, today),
      cropNameAr: (t.custom_crop_name as string) || cropByKey(t.crop_key as string)?.nameAr || '' }));
    const filtered = filter === 'all' ? withState : withState.filter((t) => t.state === filter || (filter === 'pending' && t.status === 'pending'));
    res.json({ tasks: filtered, today });
  });
  app.post('/api/tasks', (req: AuthedRequest, res) => {
    const title = str(req.body?.title).trim(); const due = str(req.body?.dueDate);
    if (!title || !isValidDate(due)) { res.status(400).json({ error: 'العنوان وتاريخ الاستحقاق مطلوبان' }); return; }
    const r = db.prepare('INSERT INTO tasks (owner_id,cycle_id,field_id,type,title,due_date,status,source,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(uid(req), typeof req.body?.cycleId === 'number' ? req.body.cycleId : null, typeof req.body?.fieldId === 'number' ? req.body.fieldId : null,
        str(req.body?.type, 'other'), title, due, 'pending', 'manual', new Date().toISOString());
    audit(uid(req), 'create', 'task', Number(r.lastInsertRowid), title);
    res.status(201).json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.post('/api/tasks/:id/complete', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const task = db.prepare('SELECT * FROM tasks WHERE id=? AND owner_id=?').get(req.params.id, owner) as Row | undefined;
    if (!task) { res.status(404).json({ error: 'المهمة غير موجودة' }); return; }
    // Optional actuals: input usage deducts stock and posts cost to the cycle.
    if (typeof req.body?.inputId === 'number' && num(req.body?.inputQty) > 0) {
      const result = useInput(owner, req.body.inputId, task.cycle_id as number | null, num(req.body.inputQty), todayIso(), `من مهمة: ${task.title as string}`);
      if (!result.ok) { res.status(400).json({ error: result.error }); return; }
    }
    db.prepare("UPDATE tasks SET status='done', completed_at=?, actual_water_liters=?, actual_note=? WHERE id=? AND owner_id=?")
      .run(str(req.body?.date) && isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(),
        typeof req.body?.waterLiters === 'number' ? req.body.waterLiters : null, str(req.body?.note), req.params.id, owner);
    audit(owner, 'complete', 'task', Number(req.params.id));
    res.json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id) });
  });
  app.patch('/api/tasks/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM tasks WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'المهمة غير موجودة' }); return; }
    db.prepare('UPDATE tasks SET title=?, due_date=?, type=?, status=? WHERE id=? AND owner_id=?')
      .run(str(req.body?.title).trim() || (cur.title as string), isValidDate(str(req.body?.dueDate)) ? str(req.body?.dueDate) : (cur.due_date as string),
        str(req.body?.type, cur.type as string), str(req.body?.status, cur.status as string), req.params.id, uid(req));
    res.json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id) });
  });
  app.delete('/api/tasks/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM tasks WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'المهمة غير موجودة' }); return; }
    res.json({ ok: true });
  });

  // ---------- inputs ----------
  function useInput(owner: number, inputId: number, cycleId: number | null, qty: number, date: string, note: string): { ok: boolean; error?: string; costMinor?: number } {
    const input = db.prepare('SELECT * FROM inputs WHERE id=? AND owner_id=?').get(inputId, owner) as Row | undefined;
    if (!input) return { ok: false, error: 'المدخل غير موجود' };
    if (qty > num(input.stock_qty)) return { ok: false, error: 'المخزون غير كافٍ' };
    const cost = inputUsageCostMinor(qty, num(input.unit_cost_minor));
    db.prepare('UPDATE inputs SET stock_qty = stock_qty - ? WHERE id=? AND owner_id=?').run(qty, inputId, owner);
    db.prepare('INSERT INTO input_usages (owner_id,input_id,cycle_id,qty,cost_minor,date,note) VALUES (?,?,?,?,?,?,?)')
      .run(owner, inputId, cycleId, qty, cost, date, note);
    audit(owner, 'use', 'input', inputId, `${qty} ${input.unit as string}`);
    const after = db.prepare('SELECT * FROM inputs WHERE id=?').get(inputId) as Row;
    if (num(after.stock_qty) <= num(after.low_stock_threshold)) notify(owner, 'low_stock', `مخزون منخفض: ${after.name as string}`);
    return { ok: true, costMinor: cost };
  }
  app.get('/api/inputs', (req: AuthedRequest, res) => {
    const q = normalizeArabic(str(req.query.q));
    const rows = db.prepare('SELECT * FROM inputs WHERE owner_id=? ORDER BY category, name').all(uid(req)) as Row[];
    const list = (q ? rows.filter((r) => (r.name_norm as string).includes(q)) : rows)
      .map((r) => ({ ...r, lowStock: num(r.stock_qty) <= num(r.low_stock_threshold) }));
    res.json({ inputs: list });
  });
  app.post('/api/inputs', (req: AuthedRequest, res) => {
    const name = str(req.body?.name).trim();
    if (!name) { res.status(400).json({ error: 'اسم المدخل مطلوب' }); return; }
    const r = db.prepare('INSERT INTO inputs (owner_id,name,name_norm,category,unit,stock_qty,unit_cost_minor,low_stock_threshold,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(uid(req), name, normalizeArabic(name), str(req.body?.category, 'fertilizer'), str(req.body?.unit, 'kg'),
        num(req.body?.stockQty), Math.round(num(req.body?.unitCostMinor)), num(req.body?.lowStockThreshold), new Date().toISOString());
    audit(uid(req), 'create', 'input', Number(r.lastInsertRowid), name);
    res.status(201).json({ input: db.prepare('SELECT * FROM inputs WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.patch('/api/inputs/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM inputs WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'المدخل غير موجود' }); return; }
    const name = str(req.body?.name).trim() || (cur.name as string);
    db.prepare('UPDATE inputs SET name=?,name_norm=?,category=?,unit=?,unit_cost_minor=?,low_stock_threshold=? WHERE id=? AND owner_id=?')
      .run(name, normalizeArabic(name), str(req.body?.category, cur.category as string), str(req.body?.unit, cur.unit as string),
        Math.round(num(req.body?.unitCostMinor, num(cur.unit_cost_minor))), num(req.body?.lowStockThreshold, num(cur.low_stock_threshold)), req.params.id, uid(req));
    res.json({ input: db.prepare('SELECT * FROM inputs WHERE id=?').get(req.params.id) });
  });
  app.post('/api/inputs/:id/purchase', (req: AuthedRequest, res) => {
    const input = db.prepare('SELECT * FROM inputs WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    const qty = num(req.body?.qty);
    if (!input || !(qty > 0)) { res.status(400).json({ error: 'كمية غير صحيحة' }); return; }
    const unitCost = Math.round(num(req.body?.unitCostMinor, num(input.unit_cost_minor)));
    db.prepare('INSERT INTO input_purchases (owner_id,input_id,qty,unit_cost_minor,total_minor,date,supplier) VALUES (?,?,?,?,?,?,?)')
      .run(uid(req), input.id as number, qty, unitCost, Math.round(qty * unitCost),
        isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), str(req.body?.supplier));
    db.prepare('UPDATE inputs SET stock_qty = stock_qty + ?, unit_cost_minor=? WHERE id=? AND owner_id=?').run(qty, unitCost, input.id as number, uid(req));
    audit(uid(req), 'purchase', 'input', input.id as number, String(qty));
    res.status(201).json({ input: db.prepare('SELECT * FROM inputs WHERE id=?').get(input.id as number) });
  });
  app.post('/api/inputs/:id/use', (req: AuthedRequest, res) => {
    const qty = num(req.body?.qty);
    if (!(qty > 0)) { res.status(400).json({ error: 'كمية غير صحيحة' }); return; }
    const cycleId = typeof req.body?.cycleId === 'number' ? req.body.cycleId : null;
    if (cycleId !== null && !db.prepare('SELECT id FROM cycles WHERE id=? AND owner_id=?').get(cycleId, uid(req))) {
      res.status(400).json({ error: 'الدورة غير موجودة' }); return;
    }
    const result = useInput(uid(req), Number(req.params.id), cycleId, qty,
      isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), str(req.body?.note));
    if (!result.ok) { res.status(400).json({ error: result.error }); return; }
    res.status(201).json({ ok: true, costMinor: result.costMinor, input: db.prepare('SELECT * FROM inputs WHERE id=?').get(req.params.id) });
  });
  app.delete('/api/inputs/:id', (req: AuthedRequest, res) => {
    const used = db.prepare('SELECT id FROM input_usages WHERE input_id=? AND owner_id=?').get(req.params.id, uid(req));
    if (used) { res.status(409).json({ error: 'لا يمكن حذف مدخل له استخدامات مسجلة' }); return; }
    const r = db.prepare('DELETE FROM inputs WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'المدخل غير موجود' }); return; }
    res.json({ ok: true });
  });

  // ---------- workers ----------
  app.get('/api/workers', (req: AuthedRequest, res) => {
    const q = normalizeArabic(str(req.query.q));
    const rows = db.prepare('SELECT * FROM workers WHERE owner_id=? ORDER BY name').all(uid(req)) as Row[];
    const list = (q ? rows.filter((r) => (r.name_norm as string).includes(q)) : rows).map((w) => {
      const earned = num((db.prepare('SELECT COALESCE(SUM(wage_minor),0) s FROM work_logs WHERE owner_id=? AND worker_id=?').get(uid(req), w.id as number) as { s: number }).s);
      const paid = num((db.prepare('SELECT COALESCE(SUM(amount_minor),0) s FROM wage_payments WHERE owner_id=? AND worker_id=?').get(uid(req), w.id as number) as { s: number }).s);
      return { ...w, earnedMinor: earned, paidMinor: paid, owedMinor: earned - paid };
    });
    res.json({ workers: list });
  });
  app.post('/api/workers', (req: AuthedRequest, res) => {
    const name = str(req.body?.name).trim();
    if (!name) { res.status(400).json({ error: 'اسم العامل مطلوب' }); return; }
    const r = db.prepare('INSERT INTO workers (owner_id,name,name_norm,phone,daily_wage_minor,active,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(uid(req), name, normalizeArabic(name), normalizePhone(str(req.body?.phone)), Math.round(num(req.body?.dailyWageMinor)), 1, new Date().toISOString());
    audit(uid(req), 'create', 'worker', Number(r.lastInsertRowid), name);
    res.status(201).json({ worker: db.prepare('SELECT * FROM workers WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.patch('/api/workers/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM workers WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'العامل غير موجود' }); return; }
    const name = str(req.body?.name).trim() || (cur.name as string);
    db.prepare('UPDATE workers SET name=?,name_norm=?,phone=?,daily_wage_minor=?,active=? WHERE id=? AND owner_id=?')
      .run(name, normalizeArabic(name), normalizePhone(str(req.body?.phone, cur.phone as string)),
        Math.round(num(req.body?.dailyWageMinor, num(cur.daily_wage_minor))),
        typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : (cur.active as number), req.params.id, uid(req));
    res.json({ worker: db.prepare('SELECT * FROM workers WHERE id=?').get(req.params.id) });
  });
  app.post('/api/workers/:id/work-logs', (req: AuthedRequest, res) => {
    const worker = db.prepare('SELECT * FROM workers WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    const days = num(req.body?.days, 1);
    if (!worker || !(days > 0)) { res.status(400).json({ error: 'عامل أو أيام غير صحيحة' }); return; }
    const wage = wageMinor(days, num(worker.daily_wage_minor));
    const r = db.prepare('INSERT INTO work_logs (owner_id,worker_id,field_id,cycle_id,date,days,wage_minor,note) VALUES (?,?,?,?,?,?,?,?)')
      .run(uid(req), worker.id as number, typeof req.body?.fieldId === 'number' ? req.body.fieldId : null,
        typeof req.body?.cycleId === 'number' ? req.body.cycleId : null,
        isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), days, wage, str(req.body?.note));
    audit(uid(req), 'work_log', 'worker', worker.id as number, `${days} يوم`);
    res.status(201).json({ workLog: db.prepare('SELECT * FROM work_logs WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.post('/api/workers/:id/payments', (req: AuthedRequest, res) => {
    const worker = db.prepare('SELECT * FROM workers WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    const amount = Math.round(num(req.body?.amountMinor));
    if (!worker || !(amount > 0)) { res.status(400).json({ error: 'مبلغ غير صحيح' }); return; }
    const r = db.prepare('INSERT INTO wage_payments (owner_id,worker_id,amount_minor,date,note) VALUES (?,?,?,?,?)')
      .run(uid(req), worker.id as number, amount, isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), str(req.body?.note));
    audit(uid(req), 'wage_payment', 'worker', worker.id as number, formatMoney(amount));
    res.status(201).json({ payment: db.prepare('SELECT * FROM wage_payments WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.get('/api/workers/:id', (req: AuthedRequest, res) => {
    const worker = db.prepare('SELECT * FROM workers WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!worker) { res.status(404).json({ error: 'العامل غير موجود' }); return; }
    res.json({
      worker,
      workLogs: db.prepare('SELECT * FROM work_logs WHERE owner_id=? AND worker_id=? ORDER BY date DESC').all(uid(req), worker.id as number),
      payments: db.prepare('SELECT * FROM wage_payments WHERE owner_id=? AND worker_id=? ORDER BY date DESC').all(uid(req), worker.id as number),
    });
  });

  // ---------- harvest & sales ----------
  app.get('/api/harvests', (req: AuthedRequest, res) => {
    res.json({ harvests: db.prepare(`SELECT h.*, c.crop_key, c.custom_crop_name FROM harvests h JOIN cycles c ON c.id=h.cycle_id
      WHERE h.owner_id=? ORDER BY h.date DESC`).all(uid(req)) });
  });
  app.post('/api/harvests', (req: AuthedRequest, res) => {
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(num(req.body?.cycleId), uid(req)) as Row | undefined;
    const kg = num(req.body?.kg);
    if (!cycle || !(kg > 0)) { res.status(400).json({ error: 'دورة أو كمية غير صحيحة' }); return; }
    const r = db.prepare('INSERT INTO harvests (owner_id,cycle_id,date,kg,grade,note) VALUES (?,?,?,?,?,?)')
      .run(uid(req), cycle.id as number, isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), kg, str(req.body?.grade), str(req.body?.note));
    audit(uid(req), 'create', 'harvest', Number(r.lastInsertRowid), `${kg} كغ`);
    res.status(201).json({ harvest: db.prepare('SELECT * FROM harvests WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.delete('/api/harvests/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM harvests WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'سجل الحصاد غير موجود' }); return; }
    res.json({ ok: true });
  });
  app.get('/api/sales', (req: AuthedRequest, res) => {
    const sales = db.prepare(`SELECT s.*, c.crop_key, c.custom_crop_name FROM sales s JOIN cycles c ON c.id=s.cycle_id
      WHERE s.owner_id=? ORDER BY s.date DESC`).all(uid(req)) as Row[];
    const buyers = new Map<string, { buyer: string; phone: string; totalMinor: number; paidMinor: number; owedMinor: number }>();
    for (const s of sales) {
      const key = s.buyer_name_norm as string;
      const b = buyers.get(key) ?? { buyer: s.buyer_name as string, phone: s.buyer_phone as string, totalMinor: 0, paidMinor: 0, owedMinor: 0 };
      b.totalMinor += num(s.total_minor); b.paidMinor += num(s.paid_minor); b.owedMinor = b.totalMinor - b.paidMinor;
      buyers.set(key, b);
    }
    res.json({ sales, buyers: [...buyers.values()] });
  });
  app.post('/api/sales', (req: AuthedRequest, res) => {
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(num(req.body?.cycleId), uid(req)) as Row | undefined;
    const kg = num(req.body?.kg); const price = Math.round(num(req.body?.pricePerKgMinor));
    const buyer = str(req.body?.buyerName).trim();
    if (!cycle || !(kg > 0) || !(price >= 0) || !buyer) { res.status(400).json({ error: 'بيانات البيع ناقصة' }); return; }
    const total = saleTotalMinor(kg, price);
    const paid = Math.min(total, Math.max(0, Math.round(num(req.body?.paidMinor))));
    const r = db.prepare('INSERT INTO sales (owner_id,cycle_id,buyer_name,buyer_name_norm,buyer_phone,date,kg,price_per_kg_minor,total_minor,paid_minor,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(uid(req), cycle.id as number, buyer, normalizeArabic(buyer), normalizePhone(str(req.body?.buyerPhone)),
        isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), kg, price, total, paid, str(req.body?.note));
    audit(uid(req), 'create', 'sale', Number(r.lastInsertRowid), formatMoney(total));
    res.status(201).json({ sale: db.prepare('SELECT * FROM sales WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.post('/api/sales/:id/payment', (req: AuthedRequest, res) => {
    const sale = db.prepare('SELECT * FROM sales WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    const amount = Math.round(num(req.body?.amountMinor));
    if (!sale || !(amount > 0)) { res.status(400).json({ error: 'مبلغ غير صحيح' }); return; }
    const paid = Math.min(num(sale.total_minor), num(sale.paid_minor) + amount);
    db.prepare('UPDATE sales SET paid_minor=? WHERE id=? AND owner_id=?').run(paid, req.params.id, uid(req));
    audit(uid(req), 'sale_payment', 'sale', Number(req.params.id), formatMoney(amount));
    res.json({ sale: db.prepare('SELECT * FROM sales WHERE id=?').get(req.params.id) });
  });
  app.delete('/api/sales/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM sales WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'عملية البيع غير موجودة' }); return; }
    res.json({ ok: true });
  });

  // ---------- expenses ----------
  app.get('/api/expenses', (req: AuthedRequest, res) => {
    res.json({ expenses: db.prepare('SELECT * FROM expenses WHERE owner_id=? ORDER BY date DESC').all(uid(req)) });
  });
  app.post('/api/expenses', (req: AuthedRequest, res) => {
    const amount = Math.round(num(req.body?.amountMinor));
    if (!(amount > 0)) { res.status(400).json({ error: 'مبلغ غير صحيح' }); return; }
    const cycleId = typeof req.body?.cycleId === 'number' ? req.body.cycleId : null;
    if (cycleId !== null && !db.prepare('SELECT id FROM cycles WHERE id=? AND owner_id=?').get(cycleId, uid(req))) {
      res.status(400).json({ error: 'الدورة غير موجودة' }); return;
    }
    const r = db.prepare('INSERT INTO expenses (owner_id,cycle_id,category,amount_minor,date,note) VALUES (?,?,?,?,?,?)')
      .run(uid(req), cycleId, str(req.body?.category, 'other'), amount,
        isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), str(req.body?.note));
    audit(uid(req), 'create', 'expense', Number(r.lastInsertRowid), formatMoney(amount));
    res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.delete('/api/expenses/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM expenses WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'المصروف غير موجود' }); return; }
    res.json({ ok: true });
  });

  // ---------- weather & pests ----------
  app.get('/api/weather', (req: AuthedRequest, res) => {
    const logs = db.prepare('SELECT * FROM weather_logs WHERE owner_id=? ORDER BY date DESC LIMIT 60').all(uid(req)) as Row[];
    const warnings = logs.slice(0, 7).flatMap((l) => weatherWarnings({ date: l.date as string, tempC: l.temp_c as number | null, rainMm: l.rain_mm as number | null, windKmh: l.wind_kmh as number | null }));
    res.json({ logs, warnings });
  });
  app.post('/api/weather', (req: AuthedRequest, res) => {
    const date = isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso();
    const entry = { date, tempC: typeof req.body?.tempC === 'number' ? req.body.tempC : null, rainMm: typeof req.body?.rainMm === 'number' ? req.body.rainMm : null, windKmh: typeof req.body?.windKmh === 'number' ? req.body.windKmh : null };
    const r = db.prepare('INSERT INTO weather_logs (owner_id,date,temp_c,rain_mm,wind_kmh,note) VALUES (?,?,?,?,?,?)')
      .run(uid(req), date, entry.tempC, entry.rainMm, entry.windKmh, str(req.body?.note));
    const warnings = weatherWarnings(entry);
    for (const w of warnings) notify(uid(req), `weather_${w.kind}`, w.messageAr);
    audit(uid(req), 'create', 'weather', Number(r.lastInsertRowid));
    res.status(201).json({ log: db.prepare('SELECT * FROM weather_logs WHERE id=?').get(Number(r.lastInsertRowid)), warnings });
  });
  app.delete('/api/weather/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM weather_logs WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'سجل الطقس غير موجود' }); return; }
    res.json({ ok: true });
  });
  app.get('/api/pests', (req: AuthedRequest, res) => {
    const today = todayIso();
    const rows = db.prepare(`SELECT p.*, c.crop_key, c.custom_crop_name FROM pest_logs p JOIN cycles c ON c.id=p.cycle_id
      WHERE p.owner_id=? ORDER BY p.date DESC`).all(uid(req)) as Row[];
    res.json({ pests: rows.map((p) => ({ ...p, followUp: pestFollowUp(p.treatment_date as string | null, p.respray_interval_days as number | null, today) })) });
  });
  app.post('/api/pests', (req: AuthedRequest, res) => {
    const cycle = db.prepare('SELECT * FROM cycles WHERE id=? AND owner_id=?').get(num(req.body?.cycleId), uid(req)) as Row | undefined;
    const pest = str(req.body?.pestName).trim();
    if (!cycle || !pest) { res.status(400).json({ error: 'الدورة واسم الآفة مطلوبان' }); return; }
    const r = db.prepare('INSERT INTO pest_logs (owner_id,cycle_id,date,pest_name,severity,treatment,treatment_date,respray_interval_days,note) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(uid(req), cycle.id as number, isValidDate(str(req.body?.date)) ? str(req.body?.date) : todayIso(), pest,
        str(req.body?.severity, 'medium'), str(req.body?.treatment),
        isValidDate(str(req.body?.treatmentDate)) ? str(req.body?.treatmentDate) : null,
        typeof req.body?.resprayIntervalDays === 'number' ? req.body.resprayIntervalDays : null, str(req.body?.note));
    audit(uid(req), 'create', 'pest', Number(r.lastInsertRowid), pest);
    res.status(201).json({ pest: db.prepare('SELECT * FROM pest_logs WHERE id=?').get(Number(r.lastInsertRowid)) });
  });
  app.patch('/api/pests/:id', (req: AuthedRequest, res) => {
    const cur = db.prepare('SELECT * FROM pest_logs WHERE id=? AND owner_id=?').get(req.params.id, uid(req)) as Row | undefined;
    if (!cur) { res.status(404).json({ error: 'سجل الآفة غير موجود' }); return; }
    db.prepare('UPDATE pest_logs SET severity=?, treatment=?, treatment_date=?, respray_interval_days=?, note=? WHERE id=? AND owner_id=?')
      .run(str(req.body?.severity, cur.severity as string), str(req.body?.treatment, cur.treatment as string),
        isValidDate(str(req.body?.treatmentDate)) ? str(req.body?.treatmentDate) : (cur.treatment_date as string | null),
        typeof req.body?.resprayIntervalDays === 'number' ? req.body.resprayIntervalDays : (cur.respray_interval_days as number | null),
        str(req.body?.note, cur.note as string), req.params.id, uid(req));
    res.json({ pest: db.prepare('SELECT * FROM pest_logs WHERE id=?').get(req.params.id) });
  });
  app.delete('/api/pests/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('DELETE FROM pest_logs WHERE id=? AND owner_id=?').run(req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'سجل الآفة غير موجود' }); return; }
    res.json({ ok: true });
  });

  // ---------- inquiries ----------
  app.get('/api/inquiries', (req: AuthedRequest, res) => {
    res.json({ inquiries: db.prepare('SELECT * FROM inquiries WHERE owner_id=? ORDER BY created_at DESC').all(uid(req)) });
  });
  app.patch('/api/inquiries/:id', (req: AuthedRequest, res) => {
    const r = db.prepare('UPDATE inquiries SET status=? WHERE id=? AND owner_id=?')
      .run(str(req.body?.status, 'read'), req.params.id, uid(req));
    if (!r.changes) { res.status(404).json({ error: 'الطلب غير موجود' }); return; }
    res.json({ inquiry: db.prepare('SELECT * FROM inquiries WHERE id=?').get(req.params.id) });
  });

  // ---------- dashboard & reports ----------
  app.get('/api/dashboard', (req: AuthedRequest, res) => {
    const owner = uid(req); const today = todayIso();
    const cycles = (db.prepare('SELECT * FROM cycles WHERE owner_id=?').all(owner) as Row[]).map((c) => enrichCycle(owner, c, today));
    const active = cycles.filter((c) => c.status === 'growing');
    const byStage: Record<string, number> = {};
    for (const c of active) { const s = (c.timeline as Row | null)?.currentStageAr as string ?? '—'; byStage[s] = (byStage[s] ?? 0) + 1; }
    const tasks = db.prepare("SELECT * FROM tasks WHERE owner_id=? AND status='pending' ORDER BY due_date").all(owner) as Row[];
    const sum = (sql: string) => num((db.prepare(sql).get(owner) as { s: number | null }).s);
    const totalCost = sum('SELECT COALESCE(SUM(cost_minor),0) s FROM input_usages WHERE owner_id=?')
      + sum('SELECT COALESCE(SUM(wage_minor),0) s FROM work_logs WHERE owner_id=?')
      + sum('SELECT COALESCE(SUM(amount_minor),0) s FROM expenses WHERE owner_id=?');
    const revenue = sum('SELECT COALESCE(SUM(total_minor),0) s FROM sales WHERE owner_id=?');
    const paid = sum('SELECT COALESCE(SUM(paid_minor),0) s FROM sales WHERE owner_id=?');
    const weather = db.prepare('SELECT * FROM weather_logs WHERE owner_id=? ORDER BY date DESC LIMIT 7').all(owner) as Row[];
    res.json({
      farm: farmOf(owner), today,
      fieldsCount: sum('SELECT COUNT(*) s FROM fields WHERE owner_id=?'),
      totalAreaDunum: sum('SELECT COALESCE(SUM(area_dunum),0) s FROM fields WHERE owner_id=?'),
      activeCycles: active.length, cyclesByStage: byStage,
      overdueHarvest: active.filter((c) => (c.timeline as Row | null)?.overdueHarvest).length,
      tasksToday: tasks.filter((t) => t.due_date === today).length,
      tasksOverdue: tasks.filter((t) => (t.due_date as string) < today).length,
      upcomingTasks: tasks.slice(0, 8).map((t) => ({ ...t, state: taskState(t.due_date as string, t.status as string, today) })),
      season: { totalCostMinor: totalCost, revenueMinor: revenue, paidMinor: paid, owedMinor: revenue - paid, profitMinor: revenue - totalCost },
      lowStock: (db.prepare('SELECT * FROM inputs WHERE owner_id=? AND stock_qty <= low_stock_threshold').all(owner) as Row[]),
      weatherWarnings: weather.flatMap((l) => weatherWarnings({ date: l.date as string, tempC: l.temp_c as number | null, rainMm: l.rain_mm as number | null, windKmh: l.wind_kmh as number | null })),
      newInquiries: sum("SELECT COUNT(*) s FROM inquiries WHERE owner_id=? AND status='new'"),
      workersOwedMinor: sum('SELECT COALESCE(SUM(wage_minor),0) s FROM work_logs WHERE owner_id=?') - sum('SELECT COALESCE(SUM(amount_minor),0) s FROM wage_payments WHERE owner_id=?'),
    });
  });

  app.get('/api/reports/season.csv', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const cycles = (db.prepare('SELECT * FROM cycles WHERE owner_id=? ORDER BY planting_date').all(owner) as Row[])
      .map((c) => enrichCycle(owner, c));
    const rows: (string | number)[][] = [['المحصول', 'الحقل', 'تاريخ الزراعة', 'المساحة (دونم)', 'الحالة', 'كلفة المدخلات', 'كلفة العمالة', 'مصاريف أخرى', 'إجمالي الكلفة', 'الكلفة/دونم', 'الحصاد (كغ)', 'الإنتاجية كغ/دونم', 'الإيراد', 'المدفوع', 'المتبقي', 'الربح', 'الهامش %', 'سعر التعادل/كغ']];
    for (const c of cycles) {
      const e = c.economics as Row;
      const m = (v: unknown) => (num(v) / 100).toFixed(2);
      rows.push([c.cropNameAr as string, c.fieldName as string, c.planting_date as string, num(c.area_dunum), c.status as string,
        m(e.inputCostMinor), m(e.laborCostMinor), m(e.expenseCostMinor), m(e.totalCostMinor), m(e.costPerDunumMinor),
        num(e.harvestKg), num(e.yieldKgPerDunum), m(e.revenueMinor), m(e.paidMinor), m(e.owedMinor), m(e.profitMinor),
        e.marginPct === null ? '' : num(e.marginPct), e.breakEvenPricePerKgMinor === null ? '' : m(e.breakEvenPricePerKgMinor)]);
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mawsim-season.csv"');
    res.send(toCsv(rows));
  });
  app.get('/api/reports/sales.csv', (req: AuthedRequest, res) => {
    const sales = db.prepare(`SELECT s.*, c.crop_key, c.custom_crop_name FROM sales s JOIN cycles c ON c.id=s.cycle_id
      WHERE s.owner_id=? ORDER BY s.date`).all(uid(req)) as Row[];
    const rows: (string | number)[][] = [['التاريخ', 'المشتري', 'الهاتف', 'المحصول', 'الكمية (كغ)', 'السعر/كغ', 'الإجمالي', 'المدفوع', 'المتبقي']];
    for (const s of sales) {
      const m = (v: unknown) => (num(v) / 100).toFixed(2);
      rows.push([s.date as string, s.buyer_name as string, s.buyer_phone as string,
        (s.custom_crop_name as string) || cropByKey(s.crop_key as string)?.nameAr || '', num(s.kg),
        m(s.price_per_kg_minor), m(s.total_minor), m(s.paid_minor), m(num(s.total_minor) - num(s.paid_minor))]);
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mawsim-sales.csv"');
    res.send(toCsv(rows));
  });
  app.get('/api/reports/summary', (req: AuthedRequest, res) => {
    const owner = uid(req);
    const cycles = (db.prepare('SELECT * FROM cycles WHERE owner_id=? ORDER BY planting_date').all(owner) as Row[])
      .map((c) => enrichCycle(owner, c));
    const costsByCategory = db.prepare(`SELECT category, COALESCE(SUM(amount_minor),0) AS total FROM expenses WHERE owner_id=? GROUP BY category`).all(owner);
    res.json({ farm: farmOf(owner), cycles, costsByCategory, generatedAt: new Date().toISOString() });
  });
  app.get('/api/audit', (req: AuthedRequest, res) => {
    res.json({ audit: db.prepare('SELECT * FROM audit_log WHERE owner_id=? ORDER BY id DESC LIMIT 100').all(uid(req)) });
  });
  app.get('/api/notifications', (req: AuthedRequest, res) => {
    res.json({ notifications: db.prepare('SELECT * FROM notifications WHERE owner_id=? ORDER BY id DESC LIMIT 100').all(uid(req)) });
  });

  // ---------- static client (production) ----------
  const clientDir = join(process.cwd(), 'dist-client');
  if (existsSync(clientDir)) {
    app.use(express.static(clientDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(clientDir, 'index.html')));
  }
  return app;
}
