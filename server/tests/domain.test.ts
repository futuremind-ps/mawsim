import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CROP_CATALOG, addDays, cropByKey, cycleEconomics, cycleTimeline, diffDays, formatMoney,
  generateTasks, inputUsageCostMinor, irrigationInterval, irrigationStatus, isValidDate, isValidSlug,
  nextIrrigationDue, normalizeArabic, normalizePhone, parseMoneyToMinor, pestFollowUp, saleTotalMinor,
  seasonOf, slugify, taskState, toCsv, wageMinor, watchForStage, waterEstimateLiters, weatherWarnings,
} from '../src/domain.js';

const tomato = cropByKey('tomato')!;

test('catalog has ~16 Levant crops with Arabic names and stages', () => {
  assert.ok(CROP_CATALOG.length >= 15);
  for (const key of ['tomato', 'olive', 'wheat', 'thyme', 'watermelon']) assert.ok(cropByKey(key), key);
  for (const c of CROP_CATALOG) {
    assert.ok(c.nameAr.length > 0 && c.daysToHarvestMax > c.daysToHarvestMin);
    assert.ok(c.stages.length >= 5 && c.typicalYieldKgPerDunum > 0);
  }
});

test('date helpers', () => {
  assert.equal(addDays('2026-01-30', 3), '2026-02-02');
  assert.equal(diffDays('2026-01-01', '2026-01-11'), 10);
  assert.ok(isValidDate('2026-02-28'));
  assert.ok(!isValidDate('2026-02-30'));
  assert.ok(!isValidDate('tomorrow'));
});

test('season detection', () => {
  assert.equal(seasonOf('2026-07-15'), 'summer');
  assert.equal(seasonOf('2026-01-15'), 'winter');
  assert.equal(seasonOf('2026-04-15'), 'shoulder');
});

test('timeline: stage dates, current stage, progress, harvest window', () => {
  const t = cycleTimeline(tomato, '2026-03-01', '2026-04-15'); // 45 days in
  assert.equal(t.elapsedDays, 45);
  assert.equal(t.currentStageKey, 'flowering');
  assert.equal(t.harvestWindowStart, '2026-05-10');
  assert.equal(t.harvestWindowEnd, '2026-05-30');
  assert.equal(t.progressPct, 50);
  assert.equal(t.daysRemaining, 45);
  assert.equal(t.overdueHarvest, false);
  assert.equal(t.stageDates[0]!.date, '2026-03-01');
});

test('timeline: overdue harvest flag only while growing', () => {
  assert.equal(cycleTimeline(tomato, '2026-03-01', '2026-06-15').overdueHarvest, true);
  assert.equal(cycleTimeline(tomato, '2026-03-01', '2026-06-15', 'harvested').overdueHarvest, false);
  assert.equal(cycleTimeline(tomato, '2026-03-01', '2026-06-15').progressPct, 100);
});

test('irrigation interval shorter in summer', () => {
  assert.ok(irrigationInterval(tomato, '2026-07-01') < irrigationInterval(tomato, '2026-01-01'));
  assert.equal(nextIrrigationDue(tomato, '2026-07-01'), '2026-07-03');
  assert.equal(nextIrrigationDue(tomato, '2026-01-01'), '2026-01-06');
});

test('water estimate scales with area', () => {
  assert.equal(waterEstimateLiters(tomato, 3), 18000);
  assert.equal(waterEstimateLiters(tomato, 0.5), 3000);
});

test('irrigation overdue status', () => {
  const s = irrigationStatus(tomato, '2026-07-01', '2026-06-01', '2026-07-06');
  assert.equal(s.nextDue, '2026-07-03');
  assert.equal(s.overdue, true);
  assert.equal(s.daysOverdue, 3);
  const fresh = irrigationStatus(tomato, null, '2026-07-05', '2026-07-06');
  assert.equal(fresh.overdue, false);
});

test('economics: profit, margin, cost per dunum, break-even', () => {
  const e = cycleEconomics({ areaDunum: 2, inputCostMinor: 100000, laborCostMinor: 50000, expenseCostMinor: 10000, harvestKg: 4000, revenueMinor: 400000, paidMinor: 300000, typicalYieldKgPerDunum: 4000 });
  assert.equal(e.totalCostMinor, 160000);
  assert.equal(e.costPerDunumMinor, 80000);
  assert.equal(e.profitMinor, 240000);
  assert.equal(e.marginPct, 60);
  assert.equal(e.breakEvenPricePerKgMinor, 40);
  assert.equal(e.owedMinor, 100000);
  assert.equal(e.yieldKgPerDunum, 2000);
  assert.equal(e.yieldVsTypicalPct, 50);
  assert.equal(e.profitPerDunumMinor, 120000);
});

test('economics: zero harvest/revenue yields nulls, loss is negative', () => {
  const e = cycleEconomics({ areaDunum: 1, inputCostMinor: 5000, laborCostMinor: 0, expenseCostMinor: 0, harvestKg: 0, revenueMinor: 0, paidMinor: 0 });
  assert.equal(e.marginPct, null);
  assert.equal(e.breakEvenPricePerKgMinor, null);
  assert.equal(e.profitMinor, -5000);
});

test('sale/wage/input money math in minor units', () => {
  assert.equal(saleTotalMinor(300, 350), 105000);
  assert.equal(saleTotalMinor(2.5, 333), 833);
  assert.equal(wageMinor(2.5, 10000), 25000);
  assert.equal(inputUsageCostMinor(4, 9000), 36000);
});

test('task generation: irrigation series, fertilize, spray, harvest', () => {
  const tasks = generateTasks(tomato, '2026-03-01');
  const byType = (t: string) => tasks.filter((x) => x.type === t);
  assert.ok(byType('irrigation').length >= 15);
  assert.ok(byType('fertilize').length >= 2);
  assert.ok(byType('spray').length >= 2);
  assert.equal(byType('harvest').length, 1);
  assert.equal(byType('harvest')[0]!.dueDate, '2026-05-10');
  const sorted = [...tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  assert.deepEqual(tasks.map((t) => t.dueDate), sorted.map((t) => t.dueDate));
  assert.ok(tasks.every((t) => diffDays('2026-03-01', t.dueDate) <= tomato.daysToHarvestMax));
});

test('task state logic', () => {
  assert.equal(taskState('2026-05-01', 'pending', '2026-05-02'), 'overdue');
  assert.equal(taskState('2026-05-02', 'pending', '2026-05-02'), 'today');
  assert.equal(taskState('2026-05-03', 'pending', '2026-05-02'), 'upcoming');
  assert.equal(taskState('2026-05-01', 'done', '2026-05-02'), 'done');
});

test('weather warnings thresholds', () => {
  assert.equal(weatherWarnings({ date: '2026-01-01', tempC: 2, rainMm: null, windKmh: null })[0]!.kind, 'frost');
  assert.equal(weatherWarnings({ date: '2026-01-01', tempC: 2.1, rainMm: null, windKmh: null }).length, 0);
  assert.equal(weatherWarnings({ date: '2026-08-01', tempC: 38, rainMm: null, windKmh: null })[0]!.kind, 'heat');
  assert.equal(weatherWarnings({ date: '2026-01-01', tempC: 10, rainMm: 20, windKmh: 55 }).length, 2);
  assert.equal(weatherWarnings({ date: '2026-01-01', tempC: null, rainMm: null, windKmh: null }).length, 0);
});

test('pest follow-up: days since treatment and re-spray due', () => {
  const f = pestFollowUp('2026-05-01', 14, '2026-05-20');
  assert.equal(f.daysSinceTreatment, 19);
  assert.equal(f.resprayDue, '2026-05-15');
  assert.equal(f.resprayOverdue, true);
  assert.equal(pestFollowUp(null, 14, '2026-05-20').daysSinceTreatment, null);
});

test('stage watch list', () => {
  const w = watchForStage(tomato, 'fruiting');
  assert.ok(w.length >= 2);
  assert.ok(w.every((x) => x.stageKey === 'fruiting'));
});

test('Arabic normalization: ة/ه ي/ى إ/أ diacritics tatweel digits', () => {
  assert.equal(normalizeArabic('مَزْرَعَةُ الزيتون'), 'مزرعه الزيتون');
  assert.equal(normalizeArabic('إبراهيم'), 'ابراهيم');
  assert.equal(normalizeArabic('موسى'), 'موسي');
  assert.equal(normalizeArabic('حقل ٣'), 'حقل 3');
  assert.equal(normalizeArabic('حقل ۳'), 'حقل 3');
  assert.equal(normalizeArabic('الزيتــون'), 'الزيتون');
  assert.equal(normalizeArabic('  بندورة   بلدية '), 'بندوره بلديه');
});

test('phone normalization', () => {
  assert.equal(normalizePhone('+970 599 000 001'), '0599000001');
  assert.equal(normalizePhone('00972599000001'), '0599000001');
  assert.equal(normalizePhone('٠٥٩٩٠٠٠٠٠١'), '0599000001');
  assert.equal(normalizePhone('0599-000-001'), '0599000001');
});

test('slugify and slug validation', () => {
  assert.equal(slugify('Zaytoun Farm!'), 'zaytoun-farm');
  assert.ok(isValidSlug('zaytoun'));
  assert.ok(!isValidSlug('مزرعة'));
  assert.ok(!isValidSlug('-bad-'));
  assert.ok(!isValidSlug('a'));
});

test('money format/parse round-trip', () => {
  assert.equal(formatMoney(123456, 'ILS'), '1,234.56 ₪');
  assert.equal(formatMoney(-5000, 'ILS'), '-50.00 ₪');
  assert.equal(parseMoneyToMinor('١٢٫٥'), 1250);
  assert.equal(parseMoneyToMinor('12.50'), 1250);
  assert.equal(parseMoneyToMinor(7), 700);
  assert.equal(parseMoneyToMinor('abc'), null);
});

test('CSV has UTF-8 BOM and escapes quotes/commas', () => {
  const csv = toCsv([['المحصول', 'ملاحظة'], ['بندورة', 'قال "ممتاز", جدًا']]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes('"قال ""ممتاز"", جدًا"'));
  assert.ok(csv.endsWith('\r\n'));
});
