// Mawsim pure domain engine: crop catalog, cycle timeline, irrigation,
// economics, task generation, weather warnings, pest watch, Arabic text
// normalization, money and CSV helpers. No I/O — heavily unit-tested.

export type Season = 'summer' | 'winter' | 'shoulder';

export interface CropStage { key: string; nameAr: string; offsetDays: number }
export interface WatchItem { pestAr: string; pestEn: string; stageKey: string; noteAr: string }
export interface Crop {
  key: string; nameAr: string; nameEn: string;
  daysToHarvestMin: number; daysToHarvestMax: number;
  stages: CropStage[];
  irrigationIntervalDays: Record<Season, number>;
  waterLitersPerDunum: number; // per irrigation event
  typicalYieldKgPerDunum: number;
  watchList: WatchItem[];
}

const st = (key: string, nameAr: string, offsetDays: number): CropStage => ({ key, nameAr, offsetDays });
const vegStages = (germ: number, veg: number, flower: number, fruit: number, harvest: number): CropStage[] => [
  st('planting', 'الزراعة', 0), st('germination', 'الإنبات', germ), st('vegetative', 'النمو الخضري', veg),
  st('flowering', 'الإزهار', flower), st('fruiting', 'عقد الثمار', fruit), st('harvest', 'الحصاد', harvest),
];
const grainStages = (germ: number, tiller: number, head: number, ripen: number, harvest: number): CropStage[] => [
  st('planting', 'البذر', 0), st('germination', 'الإنبات', germ), st('tillering', 'التفريع', tiller),
  st('heading', 'طرد السنابل', head), st('ripening', 'النضج', ripen), st('harvest', 'الحصاد', harvest),
];
const treeStages = (bud: number, flower: number, fruit: number, ripen: number, harvest: number): CropStage[] => [
  st('dormancy', 'السكون', 0), st('budding', 'تفتح البراعم', bud), st('flowering', 'الإزهار', flower),
  st('fruiting', 'عقد الثمار', fruit), st('ripening', 'النضج', ripen), st('harvest', 'القطاف', harvest),
];

export const CROP_CATALOG: Crop[] = [
  { key: 'tomato', nameAr: 'بندورة', nameEn: 'Tomato', daysToHarvestMin: 70, daysToHarvestMax: 90, stages: vegStages(7, 21, 40, 55, 70), irrigationIntervalDays: { summer: 2, shoulder: 3, winter: 5 }, waterLitersPerDunum: 6000, typicalYieldKgPerDunum: 4000,
    watchList: [{ pestAr: 'الذبابة البيضاء', pestEn: 'Whitefly', stageKey: 'vegetative', noteAr: 'افحص ظهر الأوراق أسبوعيًا' }, { pestAr: 'اللفحة المتأخرة', pestEn: 'Late blight', stageKey: 'fruiting', noteAr: 'رطوبة عالية = خطر؛ رش وقائي' }, { pestAr: 'دودة ثمار البندورة', pestEn: 'Tomato fruitworm', stageKey: 'fruiting', noteAr: 'مصائد فرمونية' }] },
  { key: 'cucumber', nameAr: 'خيار', nameEn: 'Cucumber', daysToHarvestMin: 45, daysToHarvestMax: 60, stages: vegStages(5, 14, 28, 38, 45), irrigationIntervalDays: { summer: 2, shoulder: 3, winter: 4 }, waterLitersPerDunum: 5000, typicalYieldKgPerDunum: 3000,
    watchList: [{ pestAr: 'البياض الدقيقي', pestEn: 'Powdery mildew', stageKey: 'vegetative', noteAr: 'تهوية جيدة وتقليم' }, { pestAr: 'العناكب الحمراء', pestEn: 'Red spider mite', stageKey: 'flowering', noteAr: 'يزداد مع الحر والجفاف' }] },
  { key: 'olive', nameAr: 'زيتون', nameEn: 'Olive', daysToHarvestMin: 240, daysToHarvestMax: 300, stages: treeStages(60, 110, 140, 220, 260), irrigationIntervalDays: { summer: 14, shoulder: 21, winter: 30 }, waterLitersPerDunum: 8000, typicalYieldKgPerDunum: 600,
    watchList: [{ pestAr: 'ذبابة ثمار الزيتون', pestEn: 'Olive fruit fly', stageKey: 'ripening', noteAr: 'مصائد صفراء من تموز' }, { pestAr: 'عين الطاووس', pestEn: 'Peacock spot', stageKey: 'budding', noteAr: 'رش نحاسي بعد القطاف' }] },
  { key: 'wheat', nameAr: 'قمح', nameEn: 'Wheat', daysToHarvestMin: 150, daysToHarvestMax: 180, stages: grainStages(10, 45, 100, 140, 165), irrigationIntervalDays: { summer: 10, shoulder: 14, winter: 21 }, waterLitersPerDunum: 4000, typicalYieldKgPerDunum: 350,
    watchList: [{ pestAr: 'الصدأ الأصفر', pestEn: 'Yellow rust', stageKey: 'tillering', noteAr: 'افحص الأوراق بعد المطر' }, { pestAr: 'المن', pestEn: 'Aphids', stageKey: 'heading', noteAr: 'عتبة اقتصادية قبل الرش' }] },
  { key: 'barley', nameAr: 'شعير', nameEn: 'Barley', daysToHarvestMin: 130, daysToHarvestMax: 160, stages: grainStages(8, 40, 90, 125, 145), irrigationIntervalDays: { summer: 12, shoulder: 16, winter: 24 }, waterLitersPerDunum: 3500, typicalYieldKgPerDunum: 300,
    watchList: [{ pestAr: 'التبقع الشبكي', pestEn: 'Net blotch', stageKey: 'tillering', noteAr: 'دورة زراعية تقلل الإصابة' }] },
  { key: 'potato', nameAr: 'بطاطا', nameEn: 'Potato', daysToHarvestMin: 90, daysToHarvestMax: 120, stages: vegStages(14, 30, 50, 70, 95), irrigationIntervalDays: { summer: 3, shoulder: 4, winter: 6 }, waterLitersPerDunum: 5500, typicalYieldKgPerDunum: 2500,
    watchList: [{ pestAr: 'اللفحة المتأخرة', pestEn: 'Late blight', stageKey: 'vegetative', noteAr: 'أخطر أمراض البطاطا' }, { pestAr: 'خنفساء كولورادو', pestEn: 'Colorado beetle', stageKey: 'flowering', noteAr: 'جمع يدوي مبكر' }] },
  { key: 'onion', nameAr: 'بصل', nameEn: 'Onion', daysToHarvestMin: 100, daysToHarvestMax: 130, stages: vegStages(10, 35, 60, 85, 110), irrigationIntervalDays: { summer: 4, shoulder: 6, winter: 8 }, waterLitersPerDunum: 4500, typicalYieldKgPerDunum: 3000,
    watchList: [{ pestAr: 'التربس', pestEn: 'Thrips', stageKey: 'vegetative', noteAr: 'مصائد زرقاء للرصد' }, { pestAr: 'البياض الزغبي', pestEn: 'Downy mildew', stageKey: 'fruiting', noteAr: 'رطوبة صباحية عالية' }] },
  { key: 'eggplant', nameAr: 'باذنجان', nameEn: 'Eggplant', daysToHarvestMin: 75, daysToHarvestMax: 95, stages: vegStages(10, 25, 45, 60, 75), irrigationIntervalDays: { summer: 3, shoulder: 4, winter: 6 }, waterLitersPerDunum: 6000, typicalYieldKgPerDunum: 3500,
    watchList: [{ pestAr: 'حفار الساق', pestEn: 'Stem borer', stageKey: 'fruiting', noteAr: 'إزالة الثمار المصابة' }] },
  { key: 'pepper', nameAr: 'فلفل', nameEn: 'Pepper', daysToHarvestMin: 70, daysToHarvestMax: 90, stages: vegStages(10, 28, 45, 58, 70), irrigationIntervalDays: { summer: 3, shoulder: 4, winter: 6 }, waterLitersPerDunum: 5500, typicalYieldKgPerDunum: 2500,
    watchList: [{ pestAr: 'التربس والفيروس', pestEn: 'Thrips / virus', stageKey: 'flowering', noteAr: 'شبك ضد الحشرات' }] },
  { key: 'zucchini', nameAr: 'كوسا', nameEn: 'Zucchini', daysToHarvestMin: 40, daysToHarvestMax: 55, stages: vegStages(5, 12, 25, 33, 40), irrigationIntervalDays: { summer: 2, shoulder: 3, winter: 5 }, waterLitersPerDunum: 5000, typicalYieldKgPerDunum: 2800,
    watchList: [{ pestAr: 'البياض الدقيقي', pestEn: 'Powdery mildew', stageKey: 'flowering', noteAr: 'رش كبريت وقائي' }] },
  { key: 'watermelon', nameAr: 'بطيخ', nameEn: 'Watermelon', daysToHarvestMin: 80, daysToHarvestMax: 100, stages: vegStages(7, 21, 42, 60, 80), irrigationIntervalDays: { summer: 4, shoulder: 6, winter: 9 }, waterLitersPerDunum: 7000, typicalYieldKgPerDunum: 4000,
    watchList: [{ pestAr: 'ذبابة البطيخ', pestEn: 'Melon fly', stageKey: 'fruiting', noteAr: 'تغطية الثمار الصغيرة' }] },
  { key: 'grape', nameAr: 'عنب', nameEn: 'Grape', daysToHarvestMin: 150, daysToHarvestMax: 190, stages: treeStages(30, 70, 95, 140, 165), irrigationIntervalDays: { summer: 7, shoulder: 10, winter: 21 }, waterLitersPerDunum: 6000, typicalYieldKgPerDunum: 1500,
    watchList: [{ pestAr: 'البياض الدقيقي', pestEn: 'Powdery mildew', stageKey: 'fruiting', noteAr: 'برنامج رش من الإزهار' }, { pestAr: 'دودة العناقيد', pestEn: 'Grape berry moth', stageKey: 'ripening', noteAr: 'مصائد فرمونية' }] },
  { key: 'fig', nameAr: 'تين', nameEn: 'Fig', daysToHarvestMin: 120, daysToHarvestMax: 160, stages: treeStages(25, 55, 80, 115, 135), irrigationIntervalDays: { summer: 10, shoulder: 14, winter: 30 }, waterLitersPerDunum: 5000, typicalYieldKgPerDunum: 900,
    watchList: [{ pestAr: 'ذبابة التين', pestEn: 'Fig fly', stageKey: 'ripening', noteAr: 'جمع الثمار الساقطة' }] },
  { key: 'chickpea', nameAr: 'حمص', nameEn: 'Chickpea', daysToHarvestMin: 90, daysToHarvestMax: 115, stages: grainStages(9, 35, 65, 88, 100), irrigationIntervalDays: { summer: 8, shoulder: 12, winter: 18 }, waterLitersPerDunum: 3000, typicalYieldKgPerDunum: 180,
    watchList: [{ pestAr: 'لفحة الأسكوكيتا', pestEn: 'Ascochyta blight', stageKey: 'tillering', noteAr: 'بذار معقم ودورة زراعية' }] },
  { key: 'lentil', nameAr: 'عدس', nameEn: 'Lentil', daysToHarvestMin: 95, daysToHarvestMax: 120, stages: grainStages(8, 32, 60, 85, 105), irrigationIntervalDays: { summer: 9, shoulder: 13, winter: 20 }, waterLitersPerDunum: 2800, typicalYieldKgPerDunum: 150,
    watchList: [{ pestAr: 'ذبول الفيوزاريوم', pestEn: 'Fusarium wilt', stageKey: 'tillering', noteAr: 'تجنب إعادة الزراعة بنفس الأرض' }] },
  { key: 'thyme', nameAr: 'زعتر', nameEn: 'Thyme', daysToHarvestMin: 60, daysToHarvestMax: 90, stages: vegStages(14, 30, 45, 58, 70), irrigationIntervalDays: { summer: 5, shoulder: 7, winter: 12 }, waterLitersPerDunum: 2500, typicalYieldKgPerDunum: 400,
    watchList: [{ pestAr: 'أعفان الجذور', pestEn: 'Root rot', stageKey: 'vegetative', noteAr: 'تصريف جيد، لا إفراط بالماء' }] },
];

export function cropByKey(key: string): Crop | undefined { return CROP_CATALOG.find((c) => c.key === key); }

// ---------- dates (ISO yyyy-mm-dd, UTC arithmetic) ----------
export function parseDate(iso: string): Date { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)); }
export function toIso(d: Date): string { return d.toISOString().slice(0, 10); }
export function todayIso(now = new Date()): string { return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))); }
export function addDays(iso: string, days: number): string { const d = parseDate(iso); d.setUTCDate(d.getUTCDate() + days); return toIso(d); }
export function diffDays(fromIso: string, toIsoDate: string): number { return Math.round((parseDate(toIsoDate).getTime() - parseDate(fromIso).getTime()) / 86400000); }
export function isValidDate(iso: unknown): iso is string { return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && toIso(parseDate(iso)) === iso; }

export function seasonOf(iso: string): Season {
  const m = Number(iso.slice(5, 7));
  if (m >= 6 && m <= 9) return 'summer';
  if (m === 12 || m <= 2) return 'winter';
  return 'shoulder';
}

// ---------- cycle timeline ----------
export interface Timeline {
  stageDates: { key: string; nameAr: string; date: string; offsetDays: number }[];
  harvestWindowStart: string; harvestWindowEnd: string;
  elapsedDays: number; currentStageKey: string; currentStageAr: string;
  progressPct: number; daysRemaining: number; overdueHarvest: boolean;
}
export function cycleTimeline(crop: Crop, plantingDate: string, today: string, status = 'growing'): Timeline {
  const elapsed = diffDays(plantingDate, today);
  const stageDates = crop.stages.map((s) => ({ key: s.key, nameAr: s.nameAr, date: addDays(plantingDate, s.offsetDays), offsetDays: s.offsetDays }));
  let current = crop.stages[0]!;
  for (const s of crop.stages) if (elapsed >= s.offsetDays) current = s;
  const progressPct = Math.max(0, Math.min(100, Math.round((elapsed / crop.daysToHarvestMax) * 100)));
  return {
    stageDates,
    harvestWindowStart: addDays(plantingDate, crop.daysToHarvestMin),
    harvestWindowEnd: addDays(plantingDate, crop.daysToHarvestMax),
    elapsedDays: elapsed,
    currentStageKey: current.key, currentStageAr: current.nameAr,
    progressPct,
    daysRemaining: Math.max(0, crop.daysToHarvestMax - elapsed),
    overdueHarvest: status === 'growing' && elapsed > crop.daysToHarvestMax,
  };
}

// ---------- irrigation ----------
export function irrigationInterval(crop: Crop, onDate: string): number { return crop.irrigationIntervalDays[seasonOf(onDate)]; }
export function nextIrrigationDue(crop: Crop, lastIrrigationDate: string): string {
  return addDays(lastIrrigationDate, irrigationInterval(crop, lastIrrigationDate));
}
export function waterEstimateLiters(crop: Crop, areaDunum: number): number {
  return Math.round(crop.waterLitersPerDunum * areaDunum);
}
export function irrigationStatus(crop: Crop, lastIrrigationDate: string | null, plantingDate: string, today: string): { nextDue: string; overdue: boolean; daysOverdue: number } {
  const base = lastIrrigationDate ?? plantingDate;
  const nextDue = nextIrrigationDue(crop, base);
  const daysOverdue = Math.max(0, diffDays(nextDue, today));
  return { nextDue, overdue: diffDays(nextDue, today) > 0, daysOverdue };
}

// ---------- economics (money = integer minor units) ----------
export interface CycleEconomicsInput {
  areaDunum: number; inputCostMinor: number; laborCostMinor: number; expenseCostMinor: number;
  harvestKg: number; revenueMinor: number; paidMinor: number; typicalYieldKgPerDunum?: number;
}
export interface CycleEconomics {
  totalCostMinor: number; costPerDunumMinor: number; revenueMinor: number; paidMinor: number; owedMinor: number;
  profitMinor: number; marginPct: number | null; breakEvenPricePerKgMinor: number | null;
  yieldKgPerDunum: number; yieldVsTypicalPct: number | null; profitPerDunumMinor: number;
}
export function cycleEconomics(i: CycleEconomicsInput): CycleEconomics {
  const total = i.inputCostMinor + i.laborCostMinor + i.expenseCostMinor;
  const profit = i.revenueMinor - total;
  const area = i.areaDunum > 0 ? i.areaDunum : 1;
  const yieldPerDunum = i.harvestKg / area;
  return {
    totalCostMinor: total,
    costPerDunumMinor: Math.round(total / area),
    revenueMinor: i.revenueMinor, paidMinor: i.paidMinor, owedMinor: i.revenueMinor - i.paidMinor,
    profitMinor: profit,
    marginPct: i.revenueMinor > 0 ? Math.round((profit / i.revenueMinor) * 1000) / 10 : null,
    breakEvenPricePerKgMinor: i.harvestKg > 0 ? Math.round(total / i.harvestKg) : null,
    yieldKgPerDunum: Math.round(yieldPerDunum * 10) / 10,
    yieldVsTypicalPct: i.typicalYieldKgPerDunum && i.typicalYieldKgPerDunum > 0 ? Math.round((yieldPerDunum / i.typicalYieldKgPerDunum) * 1000) / 10 : null,
    profitPerDunumMinor: Math.round(profit / area),
  };
}
export function saleTotalMinor(kg: number, pricePerKgMinor: number): number { return Math.round(kg * pricePerKgMinor); }
export function wageMinor(days: number, dailyWageMinor: number): number { return Math.round(days * dailyWageMinor); }
export function inputUsageCostMinor(qty: number, unitCostMinor: number): number { return Math.round(qty * unitCostMinor); }

// ---------- task generation ----------
export type TaskType = 'irrigation' | 'fertilize' | 'spray' | 'prune' | 'harvest' | 'other';
export interface GeneratedTask { type: TaskType; title: string; dueDate: string }
export function generateTasks(crop: Crop, plantingDate: string): GeneratedTask[] {
  const tasks: GeneratedTask[] = [];
  // Irrigation: walk forward, interval depends on the season at each date.
  let cursor = plantingDate;
  const end = addDays(plantingDate, crop.daysToHarvestMax);
  let guard = 0;
  while (guard++ < 120) {
    cursor = addDays(cursor, irrigationInterval(crop, cursor));
    if (diffDays(cursor, end) < 0) break;
    tasks.push({ type: 'irrigation', title: `ري ${crop.nameAr}`, dueDate: cursor });
  }
  // Fertilize at vegetative + flowering/fruiting stage offsets; spray before fruiting.
  for (const s of crop.stages) {
    if (s.key === 'vegetative' || s.key === 'tillering' || s.key === 'budding') {
      tasks.push({ type: 'fertilize', title: `تسميد ${crop.nameAr} (${s.nameAr})`, dueDate: addDays(plantingDate, s.offsetDays) });
    }
    if (s.key === 'flowering') {
      tasks.push({ type: 'fertilize', title: `تسميد ${crop.nameAr} (${s.nameAr})`, dueDate: addDays(plantingDate, s.offsetDays) });
      tasks.push({ type: 'spray', title: `رش وقائي ${crop.nameAr}`, dueDate: addDays(plantingDate, Math.max(0, s.offsetDays - 3)) });
    }
    if (s.key === 'fruiting' || s.key === 'ripening') {
      tasks.push({ type: 'spray', title: `رش وقائي ${crop.nameAr} (${s.nameAr})`, dueDate: addDays(plantingDate, s.offsetDays) });
    }
  }
  tasks.push({ type: 'harvest', title: `حصاد ${crop.nameAr}`, dueDate: addDays(plantingDate, crop.daysToHarvestMin) });
  return tasks.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
export function taskState(dueDate: string, status: string, today: string): 'done' | 'overdue' | 'today' | 'upcoming' {
  if (status === 'done') return 'done';
  const d = diffDays(today, dueDate);
  return d < 0 ? 'overdue' : d === 0 ? 'today' : 'upcoming';
}

// ---------- weather warnings ----------
export interface WeatherEntry { date: string; tempC: number | null; rainMm: number | null; windKmh: number | null }
export interface WeatherWarning { kind: 'frost' | 'heat' | 'heavy_rain' | 'strong_wind'; date: string; messageAr: string }
export function weatherWarnings(e: WeatherEntry): WeatherWarning[] {
  const w: WeatherWarning[] = [];
  if (e.tempC !== null && e.tempC <= 2) w.push({ kind: 'frost', date: e.date, messageAr: `تحذير صقيع: الحرارة ${e.tempC}° — غطِّ الشتلات الحساسة وارفع الري قبل الفجر` });
  if (e.tempC !== null && e.tempC >= 38) w.push({ kind: 'heat', date: e.date, messageAr: `موجة حر: الحرارة ${e.tempC}° — ريّ إضافي وتجنب الرش ظهرًا` });
  if (e.rainMm !== null && e.rainMm >= 20) w.push({ kind: 'heavy_rain', date: e.date, messageAr: `مطر غزير: ${e.rainMm} مم — افحص التصريف وخطر الأمراض الفطرية` });
  if (e.windKmh !== null && e.windKmh >= 50) w.push({ kind: 'strong_wind', date: e.date, messageAr: `رياح قوية: ${e.windKmh} كم/س — ثبّت الأغطية والدعامات` });
  return w;
}

// ---------- pest log ----------
export function pestFollowUp(treatmentDate: string | null, resprayIntervalDays: number | null, today: string): { daysSinceTreatment: number | null; resprayDue: string | null; resprayOverdue: boolean } {
  if (!treatmentDate) return { daysSinceTreatment: null, resprayDue: null, resprayOverdue: false };
  const due = resprayIntervalDays ? addDays(treatmentDate, resprayIntervalDays) : null;
  return { daysSinceTreatment: diffDays(treatmentDate, today), resprayDue: due, resprayOverdue: due !== null && diffDays(due, today) > 0 };
}
export function watchForStage(crop: Crop, stageKey: string): WatchItem[] { return crop.watchList.filter((w) => w.stageKey === stageKey); }

// ---------- Arabic normalization & text ----------
export function normalizeArabic(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[ً-ٰٟ]/g, '') // diacritics
    .replace(/ـ/g, '') // tatweel
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export function normalizePhone(input: string): string {
  let digits = normalizeArabic(input).replace(/[^\d+]/g, '');
  if (digits.startsWith('+970') || digits.startsWith('+972')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('00970') || digits.startsWith('00972')) digits = '0' + digits.slice(5);
  else if (digits.startsWith('+')) digits = digits.slice(1);
  return digits;
}
export function slugify(input: string): string {
  const s = normalizeArabic(input).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 48);
}
export function isValidSlug(s: string): boolean { return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length >= 2 && s.length <= 48; }

// ---------- money ----------
export const CURRENCY_SYMBOLS: Record<string, string> = { ILS: '₪', JOD: 'د.أ', USD: '$', EUR: '€', EGP: 'ج.م', SYP: 'ل.س', LBP: 'ل.ل' };
export function formatMoney(minor: number, currency = 'ILS'): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac} ${CURRENCY_SYMBOLS[currency] ?? currency}`;
}
export function parseMoneyToMinor(input: string | number): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null;
  const cleaned = normalizeArabic(input).replace(/٫/g, '.').replace(/٬/g, '').replace(/[^0-9.]/g, '');
  if (!cleaned || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

// ---------- CSV (UTF-8 BOM for Excel Arabic) ----------
export function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '﻿' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}
