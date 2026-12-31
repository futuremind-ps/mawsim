import type { DB } from './db.js';
import { hashPassword } from './auth.js';
import { addDays, cropByKey, generateTasks, normalizeArabic, normalizePhone, saleTotalMinor, todayIso, wageMinor } from './domain.js';

// Fictional demo farm — all names, people and numbers are invented for demo.
export function seedDemo(db: DB): boolean {
  if (process.env.SEED_DEMO === '0') return false;
  const count = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  if (count > 0) return false;
  const today = todayIso();
  const now = new Date().toISOString();
  const ago = (d: number) => addDays(today, -d);

  const user = db.prepare('INSERT INTO users (name,email,password_hash,created_at) VALUES (?,?,?,?)')
    .run('مزارع تجريبي', 'demo@mawsim.app', hashPassword('demo1234'), now);
  const owner = Number(user.lastInsertRowid);
  db.prepare('INSERT INTO farms (owner_id,name,slug,village,currency,created_at) VALUES (?,?,?,?,?,?)')
    .run(owner, 'مزرعة الزيتون (تجريبية)', 'zaytoun', 'قرية تجريبية — فلسطين', 'ILS', now);

  const insField = db.prepare('INSERT INTO fields (owner_id,name,name_norm,area_dunum,soil_type,water_source,location_note,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const f1 = Number(insField.run(owner, 'الحقل الشرقي', normalizeArabic('الحقل الشرقي'), 6, 'طينية', 'well', 'بجانب البئر', 'active', now).lastInsertRowid);
  const f2 = Number(insField.run(owner, 'أرض الوادي', normalizeArabic('أرض الوادي'), 4.5, 'رملية طينية', 'spring', 'قرب النبع', 'active', now).lastInsertRowid);
  const f3 = Number(insField.run(owner, 'كرم الزيتون', normalizeArabic('كرم الزيتون'), 10, 'حمراء', 'rain', 'على التلة', 'active', now).lastInsertRowid);
  const f4 = Number(insField.run(owner, 'الحقل الشمالي', normalizeArabic('الحقل الشمالي'), 8, 'طينية', 'network', '', 'active', now).lastInsertRowid);

  const insCycle = db.prepare('INSERT INTO cycles (owner_id,field_id,crop_key,custom_crop_name,planting_date,area_dunum,expected_yield_override,status,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const tomato = Number(insCycle.run(owner, f1, 'tomato', '', ago(78), 3, null, 'growing', 'بندورة بلدية — بيانات تجريبية', now).lastInsertRowid);
  const cucumber = Number(insCycle.run(owner, f2, 'cucumber', '', ago(22), 2, null, 'growing', '', now).lastInsertRowid);
  const potato = Number(insCycle.run(owner, f1, 'potato', '', ago(48), 2.5, null, 'growing', '', now).lastInsertRowid);
  const olive = Number(insCycle.run(owner, f3, 'olive', '', ago(200), 10, null, 'growing', 'زيتون بعلي مع ري تكميلي', now).lastInsertRowid);
  const wheat = Number(insCycle.run(owner, f4, 'wheat', '', ago(175), 8, null, 'harvested', 'موسم قمح منتهٍ', now).lastInsertRowid);

  // Tasks: generate for active cycles; past ones mostly done, one irrigation overdue.
  const insTask = db.prepare('INSERT INTO tasks (owner_id,cycle_id,field_id,type,title,due_date,status,completed_at,actual_water_liters,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  let overduePlanted = false;
  for (const [cycleId, fieldId, cropKey, planted] of [[tomato, f1, 'tomato', ago(78)], [cucumber, f2, 'cucumber', ago(22)], [potato, f1, 'potato', ago(48)]] as const) {
    const crop = cropByKey(cropKey)!;
    for (const t of generateTasks(crop, planted)) {
      const past = t.dueDate < today;
      let status = 'pending';
      if (past) {
        // Keep exactly one recent tomato irrigation overdue for the demo.
        if (!overduePlanted && cropKey === 'tomato' && t.type === 'irrigation' && t.dueDate >= ago(3)) { overduePlanted = true; }
        else status = 'done';
      }
      insTask.run(owner, cycleId, fieldId, t.type, t.title, t.dueDate, status, status === 'done' ? t.dueDate : null,
        status === 'done' && t.type === 'irrigation' ? 15000 : null, 'auto', now);
    }
  }
  // Guarantee the demo always shows an overdue irrigation, whatever the season alignment.
  if (!overduePlanted) insTask.run(owner, tomato, f1, 'irrigation', 'ري البندورة — متأخر (تجريبي)', ago(1), 'pending', null, null, 'manual', now);
  insTask.run(owner, olive, f3, 'prune', 'تقليم الزيتون وتجهيز المصائد', today, 'pending', null, null, 'manual', now);

  // Inputs (one low-stock)
  const insInput = db.prepare('INSERT INTO inputs (owner_id,name,name_norm,category,unit,stock_qty,unit_cost_minor,low_stock_threshold,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const fert = Number(insInput.run(owner, 'سماد 20-20-20', normalizeArabic('سماد 20-20-20'), 'fertilizer', 'kg', 120, 450, 30, now).lastInsertRowid);
  const pesticide = Number(insInput.run(owner, 'مبيد حشري عام', normalizeArabic('مبيد حشري عام'), 'pesticide', 'liter', 3, 9000, 5, now).lastInsertRowid);
  const seeds = Number(insInput.run(owner, 'بذار بندورة', normalizeArabic('بذار بندورة'), 'seed', 'packet', 8, 12000, 2, now).lastInsertRowid);
  const diesel = Number(insInput.run(owner, 'ديزل', normalizeArabic('ديزل'), 'fuel', 'liter', 200, 650, 50, now).lastInsertRowid);
  const insPurchase = db.prepare('INSERT INTO input_purchases (owner_id,input_id,qty,unit_cost_minor,total_minor,date,supplier) VALUES (?,?,?,?,?,?,?)');
  insPurchase.run(owner, fert, 200, 450, 200 * 450, ago(80), 'محل زراعي تجريبي');
  insPurchase.run(owner, pesticide, 10, 9000, 10 * 9000, ago(60), 'محل زراعي تجريبي');
  const insUsage = db.prepare('INSERT INTO input_usages (owner_id,input_id,cycle_id,qty,cost_minor,date,note) VALUES (?,?,?,?,?,?,?)');
  insUsage.run(owner, fert, tomato, 45, 45 * 450, ago(55), 'تسميد مرحلة النمو');
  insUsage.run(owner, fert, cucumber, 20, 20 * 450, ago(8), '');
  insUsage.run(owner, fert, wheat, 15, 15 * 450, ago(120), '');
  insUsage.run(owner, pesticide, tomato, 4, 4 * 9000, ago(10), 'رش ضد الذبابة البيضاء');
  insUsage.run(owner, seeds, tomato, 3, 3 * 12000, ago(78), '');
  insUsage.run(owner, diesel, wheat, 60, 60 * 650, ago(12), 'حصّادة');

  // Workers + logs + payments
  const insWorker = db.prepare('INSERT INTO workers (owner_id,name,name_norm,phone,daily_wage_minor,active,created_at) VALUES (?,?,?,?,?,?,?)');
  const workers: [string, string, number][] = [
    ['أبو سامي (تجريبي)', '0599000001', 12000], ['أم لينا (تجريبي)', '0599000002', 10000],
    ['خالد (تجريبي)', '0599000003', 11000], ['سارة (تجريبي)', '0599000004', 10000],
  ];
  const workerIds = workers.map(([n, p, w]) => Number(insWorker.run(owner, n, normalizeArabic(n), normalizePhone(p), w, 1, now).lastInsertRowid));
  const insLog = db.prepare('INSERT INTO work_logs (owner_id,worker_id,field_id,cycle_id,date,days,wage_minor,note) VALUES (?,?,?,?,?,?,?,?)');
  const logPlan: [number, number, number, number, number][] = [
    [0, f1, tomato, 30, 5], [1, f1, tomato, 20, 4], [2, f4, wheat, 12, 3], [3, f2, cucumber, 6, 2],
    [0, f1, potato, 15, 3], [1, f4, wheat, 10, 2.5], [2, f1, tomato, 3, 1],
  ];
  for (const [wi, fieldId, cycleId, daysAgo, days] of logPlan) {
    insLog.run(owner, workerIds[wi], fieldId, cycleId, ago(daysAgo), days, wageMinor(days, workers[wi]![2]), 'يومية تجريبية');
  }
  const insPay = db.prepare('INSERT INTO wage_payments (owner_id,worker_id,amount_minor,date,note) VALUES (?,?,?,?,?)');
  insPay.run(owner, workerIds[0], 50000, ago(7), 'دفعة جزئية');
  insPay.run(owner, workerIds[1], 40000, ago(5), '');
  insPay.run(owner, workerIds[2], 33000, ago(9), '');

  // Harvest + sales (wheat fully harvested, partially paid; tomato first pick)
  const insHarvest = db.prepare('INSERT INTO harvests (owner_id,cycle_id,date,kg,grade,note) VALUES (?,?,?,?,?,?)');
  insHarvest.run(owner, wheat, ago(10), 2600, 'أولى', 'حصاد تجريبي');
  insHarvest.run(owner, tomato, ago(2), 450, 'أولى', 'قطفة أولى');
  const insSale = db.prepare('INSERT INTO sales (owner_id,cycle_id,buyer_name,buyer_name_norm,buyer_phone,date,kg,price_per_kg_minor,total_minor,paid_minor,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insSale.run(owner, wheat, 'مطحنة تجريبية', normalizeArabic('مطحنة تجريبية'), '0599000010', ago(8), 2000, 180, saleTotalMinor(2000, 180), 200000, 'باقي عند الاستلام');
  insSale.run(owner, tomato, 'تاجر خضار تجريبي', normalizeArabic('تاجر خضار تجريبي'), '0599000011', ago(1), 300, 350, saleTotalMinor(300, 350), saleTotalMinor(300, 350), 'مدفوع كاملًا');

  const insExpense = db.prepare('INSERT INTO expenses (owner_id,cycle_id,category,amount_minor,date,note) VALUES (?,?,?,?,?,?)');
  insExpense.run(owner, wheat, 'transport', 45000, ago(9), 'نقل القمح');
  insExpense.run(owner, tomato, 'transport', 12000, ago(1), 'نقل للسوق');
  insExpense.run(owner, null, 'rent', 300000, ago(90), 'إيجار أرض موسمي (تجريبي)');
  insExpense.run(owner, null, 'fuel', 25000, ago(4), 'ديزل مضخة');

  // Weather (frost warning today) + pest log + inquiries
  const insWeather = db.prepare('INSERT INTO weather_logs (owner_id,date,temp_c,rain_mm,wind_kmh,note) VALUES (?,?,?,?,?,?)');
  insWeather.run(owner, today, 1.5, 0, 12, 'ليلة باردة — بيانات تجريبية');
  insWeather.run(owner, ago(1), 6, 14, 20, '');
  insWeather.run(owner, ago(3), 18, 0, 8, '');
  db.prepare('INSERT INTO pest_logs (owner_id,cycle_id,date,pest_name,severity,treatment,treatment_date,respray_interval_days,note) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(owner, tomato, ago(11), 'الذبابة البيضاء', 'high', 'رش مبيد حشري', ago(10), 14, 'إصابة على ظهر الأوراق (تجريبي)');
  const insInquiry = db.prepare('INSERT INTO inquiries (owner_id,name,phone,crop,qty_kg,message,status,created_at) VALUES (?,?,?,?,?,?,?,?)');
  insInquiry.run(owner, 'زائر تجريبي', '0599000020', 'بندورة', 100, 'هل تتوفر بندورة بلدية هذا الأسبوع؟', 'new', now);
  insInquiry.run(owner, 'مطعم تجريبي', '0599000021', 'قمح', 500, 'نحتاج قمحًا للمخبز', 'new', now);

  db.prepare('INSERT INTO notifications (owner_id,channel,kind,message,created_at) VALUES (?,?,?,?,?)')
    .run(owner, 'log', 'seed', 'تم إنشاء المزرعة التجريبية (بيانات وهمية)', now);
  db.prepare('INSERT INTO audit_log (owner_id,action,entity,entity_id,detail,created_at) VALUES (?,?,?,?,?,?)')
    .run(owner, 'seed', 'farm', owner, 'demo seed', now);
  return true;
}
