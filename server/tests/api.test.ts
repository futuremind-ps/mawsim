import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { addDays, todayIso } from '../src/domain.js';

let server: Server; let base = '';
let tokenA = ''; let tokenB = '';
const today = todayIso();

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* csv */ }
  return { status: res.status, json, text, headers: res.headers };
}
type AnyRow = Record<string, unknown>;
const row = (v: unknown) => v as AnyRow;
const rows = (v: unknown) => v as AnyRow[];

before(async () => {
  const db = openDb(':memory:');
  assert.equal(seedDemo(db), true);
  assert.equal(seedDemo(db), false); // idempotent on non-empty DB
  const app = createApp(db);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
});
after(() => server.close());

test('health + catalog are public', async () => {
  const h = await call('GET', '/api/health');
  assert.equal(h.status, 200); assert.equal(h.json.ok, true);
  const c = await call('GET', '/api/catalog');
  assert.ok(rows(c.json.crops).length >= 15);
});

test('demo login works, wrong password rejected', async () => {
  const ok = await call('POST', '/api/auth/login', { email: 'demo@mawsim.app', password: 'demo1234' });
  assert.equal(ok.status, 200);
  tokenA = ok.json.token as string;
  assert.equal(row(ok.json.farm).slug, 'zaytoun');
  const bad = await call('POST', '/api/auth/login', { email: 'demo@mawsim.app', password: 'wrong-pass' });
  assert.equal(bad.status, 401);
});

test('unauthenticated access is rejected', async () => {
  assert.equal((await call('GET', '/api/dashboard')).status, 401);
  assert.equal((await call('GET', '/api/fields', undefined, 'garbage.token.here')).status, 401);
});

test('register creates farm with unique slug', async () => {
  const r = await call('POST', '/api/auth/register', { name: 'مزارعة ثانية', email: 'b@mawsim.app', password: 'secret123', farmName: 'Zaytoun', village: 'قرية' });
  assert.equal(r.status, 201);
  tokenB = r.json.token as string;
  assert.notEqual(row(r.json.farm).slug, 'zaytoun'); // taken by demo
  const dup = await call('POST', '/api/auth/register', { name: 'x', email: 'b@mawsim.app', password: 'secret123' });
  assert.equal(dup.status, 409);
});

test('per-owner isolation: B sees none of A data', async () => {
  const fields = await call('GET', '/api/fields', undefined, tokenB);
  assert.equal(rows(fields.json.fields).length, 0);
  const dash = await call('GET', '/api/dashboard', undefined, tokenB);
  assert.equal(dash.json.activeCycles, 0);
  const aFields = await call('GET', '/api/fields', undefined, tokenA);
  const aFieldId = rows(aFields.json.fields)[0]!.id as number;
  const steal = await call('PATCH', `/api/fields/${aFieldId}`, { name: 'مسروق' }, tokenB);
  assert.equal(steal.status, 404);
});

test('seeded dashboard: cycles, overdue irrigation, frost, low stock, inquiries', async () => {
  const d = await call('GET', '/api/dashboard', undefined, tokenA);
  assert.equal(d.status, 200);
  assert.equal(d.json.fieldsCount, 4);
  assert.equal(d.json.activeCycles, 4);
  assert.ok((d.json.tasksOverdue as number) >= 1);
  assert.ok(rows(d.json.lowStock).length >= 1);
  assert.ok(rows(d.json.weatherWarnings).some((w) => w.kind === 'frost'));
  assert.equal(d.json.newInquiries, 2);
  assert.ok((d.json.workersOwedMinor as number) > 0);
  const season = row(d.json.season);
  assert.ok((season.revenueMinor as number) > 0 && (season.owedMinor as number) > 0);
});

test('field CRUD + Arabic search normalization', async () => {
  const created = await call('POST', '/api/fields', { name: 'حقل البندورة الجديد', areaDunum: 2.5, soilType: 'طينية', waterSource: 'well' }, tokenB);
  assert.equal(created.status, 201);
  const id = row(created.json.field).id as number;
  const search = await call('GET', `/api/fields?q=${encodeURIComponent('البندوره')}`, undefined, tokenB); // ه for ة
  assert.equal(rows(search.json.fields).length, 1);
  const patched = await call('PATCH', `/api/fields/${id}`, { areaDunum: 3 }, tokenB);
  assert.equal(row(patched.json.field).area_dunum, 3);
  assert.equal((await call('DELETE', `/api/fields/${id}`, undefined, tokenB)).status, 200);
});

test('cycle creation auto-generates tasks with timeline', async () => {
  const f = await call('POST', '/api/fields', { name: 'حقل اختبار', areaDunum: 5 }, tokenB);
  const fieldId = row(f.json.field).id as number;
  const c = await call('POST', '/api/cycles', { fieldId, cropKey: 'cucumber', plantingDate: addDays(today, -10), areaDunum: 2 }, tokenB);
  assert.equal(c.status, 201);
  assert.ok((c.json.generatedTasks as number) > 10);
  const cycle = row(c.json.cycle);
  assert.equal(row(cycle.timeline).currentStageKey, 'germination');
  const tasks = await call('GET', '/api/tasks?filter=overdue', undefined, tokenB);
  assert.ok(rows(tasks.json.tasks).length >= 1); // past irrigations pending
  // regenerating does not duplicate
  const again = await call('POST', `/api/cycles/${cycle.id as number}/generate-tasks`, {}, tokenB);
  assert.equal(again.json.generated, 0);
});

test('task complete with water actuals + manual task', async () => {
  const tasks = await call('GET', '/api/tasks?filter=overdue', undefined, tokenB);
  const first = rows(tasks.json.tasks)[0]!;
  const done = await call('POST', `/api/tasks/${first.id as number}/complete`, { waterLiters: 9000, note: 'ري صباحي' }, tokenB);
  assert.equal(row(done.json.task).status, 'done');
  assert.equal(row(done.json.task).actual_water_liters, 9000);
  const manual = await call('POST', '/api/tasks', { title: 'إصلاح الأنبوب', dueDate: today, type: 'other' }, tokenB);
  assert.equal(manual.status, 201);
  const todayTasks = await call('GET', '/api/tasks?filter=today', undefined, tokenB);
  assert.ok(rows(todayTasks.json.tasks).some((t) => t.title === 'إصلاح الأنبوب'));
});

test('input purchase, usage deducts stock and posts cycle cost; oversell blocked', async () => {
  const cycles = await call('GET', '/api/cycles', undefined, tokenB);
  const cycleId = rows(cycles.json.cycles)[0]!.id as number;
  const inp = await call('POST', '/api/inputs', { name: 'سماد اختبار', category: 'fertilizer', unit: 'kg', stockQty: 0, unitCostMinor: 500, lowStockThreshold: 5 }, tokenB);
  const inputId = row(inp.json.input).id as number;
  const buy = await call('POST', `/api/inputs/${inputId}/purchase`, { qty: 50, unitCostMinor: 500, supplier: 'محل' }, tokenB);
  assert.equal(row(buy.json.input).stock_qty, 50);
  const use = await call('POST', `/api/inputs/${inputId}/use`, { cycleId, qty: 10 }, tokenB);
  assert.equal(use.status, 201);
  assert.equal(use.json.costMinor, 5000);
  assert.equal(row(use.json.input).stock_qty, 40);
  const tooMuch = await call('POST', `/api/inputs/${inputId}/use`, { cycleId, qty: 999 }, tokenB);
  assert.equal(tooMuch.status, 400);
  const detail = await call('GET', `/api/cycles/${cycleId}`, undefined, tokenB);
  assert.equal(row(row(detail.json.cycle).economics).inputCostMinor, 5000);
});

test('worker wages: logs, payments, balance owed', async () => {
  const cycles = await call('GET', '/api/cycles', undefined, tokenB);
  const cycleId = rows(cycles.json.cycles)[0]!.id as number;
  const w = await call('POST', '/api/workers', { name: 'عامل اختبار', phone: '+970599111222', dailyWageMinor: 12000 }, tokenB);
  const workerId = row(w.json.worker).id as number;
  assert.equal(row(w.json.worker).phone, '0599111222');
  await call('POST', `/api/workers/${workerId}/work-logs`, { cycleId, days: 2.5, date: today }, tokenB);
  await call('POST', `/api/workers/${workerId}/payments`, { amountMinor: 20000, date: today }, tokenB);
  const list = await call('GET', '/api/workers', undefined, tokenB);
  const me = rows(list.json.workers).find((x) => x.id === workerId)!;
  assert.equal(me.earnedMinor, 30000);
  assert.equal(me.owedMinor, 10000);
});

test('harvest + sale economics: profit, break-even, buyer balance, payment', async () => {
  const cycles = await call('GET', '/api/cycles', undefined, tokenB);
  const cycleId = rows(cycles.json.cycles)[0]!.id as number;
  await call('POST', '/api/harvests', { cycleId, kg: 1000, date: today, grade: 'أولى' }, tokenB);
  const sale = await call('POST', '/api/sales', { cycleId, buyerName: 'تاجر اختبار', kg: 800, pricePerKgMinor: 200, paidMinor: 100000, date: today }, tokenB);
  assert.equal(row(sale.json.sale).total_minor, 160000);
  const detail = await call('GET', `/api/cycles/${cycleId}`, undefined, tokenB);
  const econ = row(row(detail.json.cycle).economics);
  // costs: inputs 5000 + labor 30000 = 35000; revenue 160000
  assert.equal(econ.totalCostMinor, 35000);
  assert.equal(econ.profitMinor, 125000);
  assert.equal(econ.breakEvenPricePerKgMinor, 35);
  assert.equal(econ.owedMinor, 60000);
  const pay = await call('POST', `/api/sales/${row(sale.json.sale).id as number}/payment`, { amountMinor: 60000 }, tokenB);
  assert.equal(row(pay.json.sale).paid_minor, 160000);
  const sales = await call('GET', '/api/sales', undefined, tokenB);
  assert.equal(rows(sales.json.buyers)[0]!.owedMinor, 0);
});

test('expense allocated to cycle changes economics; farm expense does not', async () => {
  const cycles = await call('GET', '/api/cycles', undefined, tokenB);
  const cycleId = rows(cycles.json.cycles)[0]!.id as number;
  await call('POST', '/api/expenses', { cycleId, category: 'transport', amountMinor: 5000, date: today }, tokenB);
  await call('POST', '/api/expenses', { category: 'rent', amountMinor: 999999, date: today }, tokenB);
  const detail = await call('GET', `/api/cycles/${cycleId}`, undefined, tokenB);
  assert.equal(row(row(detail.json.cycle).economics).totalCostMinor, 40000);
});

test('weather warnings via API + pest respray tracking', async () => {
  const hot = await call('POST', '/api/weather', { date: today, tempC: 39, rainMm: 0, windKmh: 10 }, tokenB);
  assert.equal(rows(hot.json.warnings)[0]!.kind, 'heat');
  const cycles = await call('GET', '/api/cycles', undefined, tokenB);
  const cycleId = rows(cycles.json.cycles)[0]!.id as number;
  await call('POST', '/api/pests', { cycleId, pestName: 'البياض الدقيقي', severity: 'medium', treatment: 'رش كبريت', treatmentDate: addDays(today, -20), resprayIntervalDays: 14, date: addDays(today, -21) }, tokenB);
  const pests = await call('GET', '/api/pests', undefined, tokenB);
  const p = rows(pests.json.pests)[0]!;
  assert.equal(row(p.followUp).resprayOverdue, true);
  assert.equal(row(p.followUp).daysSinceTreatment, 20);
});

test('public farm page: available produce only, no private data', async () => {
  const pub = await call('GET', '/api/public/farm/zaytoun');
  assert.equal(pub.status, 200);
  assert.ok(String(row(pub.json.farm).name).includes('الزيتون'));
  const avail = rows(pub.json.available);
  assert.ok(avail.some((a) => a.crop === 'قمح' && (a.availableKg as number) === 600));
  assert.ok(!pub.text.includes('demo@mawsim.app'));
  assert.ok(!pub.text.includes('0599'));
  assert.equal((await call('GET', '/api/public/farm/nope-nope')).status, 404);
});

test('public inquiry stored, generic error on bad input, owner sees it', async () => {
  const ok = await call('POST', '/api/public/farm/zaytoun/inquiries', { name: 'مشتري', phone: '0599123456', crop: 'بندورة', qtyKg: 50, message: 'سعر الجملة؟' });
  assert.equal(ok.status, 201);
  const bad = await call('POST', '/api/public/farm/zaytoun/inquiries', { name: '', phone: 'x' });
  assert.equal(bad.status, 400);
  const list = await call('GET', '/api/inquiries', undefined, tokenA);
  assert.ok(rows(list.json.inquiries).some((i) => i.name === 'مشتري'));
  const id = rows(list.json.inquiries).find((i) => i.name === 'مشتري')!.id as number;
  const patched = await call('PATCH', `/api/inquiries/${id}`, { status: 'read' }, tokenA);
  assert.equal(row(patched.json.inquiry).status, 'read');
});

test('CSV export starts with UTF-8 BOM bytes', async () => {
  const res = await fetch(`${base}/api/reports/season.csv`, { headers: { Authorization: `Bearer ${tokenA}` } });
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(buf.toString('utf8').includes('بندورة'));
  const sales = await call('GET', '/api/reports/sales.csv', undefined, tokenA);
  assert.ok(sales.text.includes('مطحنة تجريبية'));
});

test('audit + notifications recorded; farm QR endpoint', async () => {
  const audit = await call('GET', '/api/audit', undefined, tokenB);
  assert.ok(rows(audit.json.audit).length >= 5);
  const notif = await call('GET', '/api/notifications', undefined, tokenB);
  assert.ok(rows(notif.json.notifications).some((n) => n.channel === 'log'));
  const qr = await call('GET', '/api/farm/qr', undefined, tokenA);
  assert.ok(String(qr.json.url).endsWith('/farm/zaytoun'));
  assert.ok(String(qr.json.qr).startsWith('data:image/png'));
});

test('seeded cycle detail: tomato near harvest with economics + watch list', async () => {
  const cycles = await call('GET', '/api/cycles', undefined, tokenA);
  const tomato = rows(cycles.json.cycles).find((c) => c.crop_key === 'tomato')!;
  assert.ok((row(tomato.timeline).progressPct as number) >= 80);
  const detail = await call('GET', `/api/cycles/${tomato.id as number}`, undefined, tokenA);
  assert.ok(rows(detail.json.pests).length >= 1);
  assert.ok(rows(detail.json.cropWatchList).length >= 3);
  assert.ok((row(row(detail.json.cycle).economics).harvestKg as number) === 450);
});
