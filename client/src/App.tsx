import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, downloadCsv, getToken, money, setToken, toMinor, today, type Row } from './api';

// ---------- toast ----------
let toastFn: (msg: string, ok?: boolean) => void = () => undefined;
const toast = (msg: string, ok = true) => toastFn(msg, ok);
function Toasts() {
  const [items, setItems] = useState<{ id: number; msg: string; ok: boolean }[]>([]);
  useEffect(() => {
    toastFn = (msg, ok = true) => {
      const id = Date.now() + Math.random();
      setItems((p) => [...p, { id, msg, ok }]);
      setTimeout(() => setItems((p) => p.filter((i) => i.id !== id)), 3500);
    };
  }, []);
  return <div className="toasts">{items.map((i) => <div key={i.id} className={`toast ${i.ok ? '' : 'err'}`}>{i.msg}</div>)}</div>;
}

// ---------- helpers ----------
function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    fn().then((d) => { setData(d); setError(''); }).catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}
const Loading = () => <div className="state">جارٍ التحميل…</div>;
const ErrorBox = ({ msg }: { msg: string }) => <div className="state error">{msg}</div>;
const Empty = ({ msg }: { msg: string }) => <div className="state">{msg}</div>;
function F({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
const TASK_TYPES: Record<string, string> = { irrigation: 'ري', fertilize: 'تسميد', spray: 'رش', prune: 'تقليم', harvest: 'حصاد', other: 'أخرى' };
const WATER: Record<string, string> = { well: 'بئر', spring: 'نبع', network: 'شبكة', rain: 'بعلي (مطر)' };
const INPUT_CATS: Record<string, string> = { fertilizer: 'سماد', pesticide: 'مبيد', seed: 'بذار', fuel: 'وقود', other: 'أخرى' };
const EXP_CATS: Record<string, string> = { fuel: 'وقود', transport: 'نقل', rent: 'إيجار', repair: 'صيانة', other: 'أخرى' };
const STATUS_AR: Record<string, string> = { growing: 'قيد النمو', harvested: 'تم الحصاد', failed: 'فشلت', active: 'نشط', fallow: 'بور', new: 'جديد', read: 'تمت قراءته', done: 'منجزة', pending: 'قيد الانتظار' };
const SEVERITY: Record<string, string> = { low: 'خفيفة', medium: 'متوسطة', high: 'شديدة' };

async function act(fn: () => Promise<unknown>, okMsg: string, reload?: () => void) {
  try { await fn(); toast(okMsg); reload?.(); } catch (e) { toast((e as Error).message, false); }
}

// ---------- root ----------
type View = 'landing' | 'login' | 'register' | 'app' | 'public';
export default function App() {
  const publicSlug = window.location.pathname.match(/^\/farm\/([a-z0-9-]+)/)?.[1];
  const [view, setView] = useState<View>(publicSlug ? 'public' : getToken() ? 'app' : 'landing');
  return (
    <>
      <Toasts />
      {view === 'public' && publicSlug && <PublicFarm slug={publicSlug} />}
      {view === 'landing' && <Landing go={setView} />}
      {view === 'login' && <Login go={setView} />}
      {view === 'register' && <Register go={setView} />}
      {view === 'app' && <Shell go={setView} />}
    </>
  );
}

function Landing({ go }: { go: (v: View) => void }) {
  const { data } = useLoad(() => api('GET', '/api/catalog'));
  const crops = (data?.crops ?? []) as Row[];
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="brand"><img src="/icon.svg" alt="" /> موسم <span>Mawsim</span></div>
        <div>
          <button className="btn ghost" onClick={() => go('login')}>تسجيل الدخول</button>
          <button className="btn primary" onClick={() => go('register')}>ابدأ مجانًا</button>
        </div>
      </header>
      <section className="hero">
        <h1>من الزراعة إلى الحصاد،<br />كل دونم محسوب</h1>
        <p>موسم هو مدير المزرعة والموسم العربي أولًا للمزارعين في فلسطين والشام: حقول ودورات زراعية ومهام ريّ وتسميد، مدخلات وعمال وحصاد ومبيعات — وربح حقيقي لكل دونم، لا تخمين في نهاية الموسم.</p>
        <div className="hero-actions">
          <button className="btn primary big" onClick={() => go('register')}>أنشئ مزرعتك</button>
          <button className="btn big" onClick={() => go('login')}>جرّب الحساب التجريبي</button>
        </div>
        <p className="muted">حساب تجريبي ببيانات وهمية: demo@mawsim.app / demo1234</p>
      </section>
      <section className="features">
        {[
          ['🌱 خط زمني للمحصول', 'مراحل النمو ونافذة الحصاد المتوقعة من تاريخ الزراعة، مع تنبيه عند تأخر الحصاد.'],
          ['💧 ريّ في وقته', 'جدول ريّ يتكيف مع الموسم (الصيف أقصر) وتقدير كمية الماء لكل ريّة، وتنبيهات تأخير.'],
          ['🧮 ربح كل دونم', 'كلفة المدخلات والعمالة والمصاريف مقابل الإيراد: هامش الربح وسعر التعادل لكل كيلو.'],
          ['👷 أجور بلا نزاع', 'يوميات العمال ودفعاتهم والرصيد المستحق لكل عامل، موثقة بالتاريخ والدورة.'],
          ['📦 مخزون المدخلات', 'أسمدة ومبيدات وبذار ووقود: شراء واستخدام يخصم من المخزون ويُحمَّل على الدورة.'],
          ['🌦️ طقس وآفات', 'سجل طقس يدوي مع تحذيرات صقيع وحر ومطر، وسجل آفات ومواعيد إعادة الرش.'],
          ['🛒 صفحة مزرعة عامة', 'رابط عام يعرض المحصول المتاح ويستقبل طلبات الشراء — دون كشف أسعارك أو بياناتك.'],
          ['📊 تقارير الموسم', 'أرباح وخسائر كل دورة وتصدير CSV بالعربية يفتح في Excel مباشرة.'],
        ].map(([t, d]) => <div className="card feature" key={t}><h3>{t}</h3><p>{d}</p></div>)}
      </section>
      <section className="catalog-strip">
        <h2>كتالوج محاصيل الشام</h2>
        <div className="chips">{crops.map((c) => <span className="chip" key={c.key}>{c.nameAr} · {c.daysToHarvestMin}–{c.daysToHarvestMax} يوم</span>)}</div>
      </section>
      <footer className="landing-foot">موسم · Mawsim — مشروع مفتوح المصدر من FutureMind Technologies · الدونم = 1000 م²</footer>
    </div>
  );
}

function Login({ go }: { go: (v: View) => void }) {
  const [email, setEmail] = useState('demo@mawsim.app');
  const [password, setPassword] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(async () => { const r = await api('POST', '/api/auth/login', { email, password }); setToken(r.token as string); go('app'); }, 'أهلًا بعودتك');
  };
  return (
    <div className="auth-wrap"><form className="card auth" onSubmit={submit}>
      <div className="brand center"><img src="/icon.svg" alt="" /> موسم</div>
      <h2>تسجيل الدخول</h2>
      <F label="البريد الإلكتروني"><input dir="ltr" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></F>
      <F label="كلمة المرور"><input dir="ltr" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="demo1234 للحساب التجريبي" /></F>
      <button className="btn primary block">دخول</button>
      <p className="muted center">ليس لديك حساب؟ <a href="#" onClick={(e) => { e.preventDefault(); go('register'); }}>أنشئ مزرعة</a></p>
    </form></div>
  );
}

function Register({ go }: { go: (v: View) => void }) {
  const [form, setForm] = useState({ name: '', email: '', password: '', farmName: '', village: '', currency: 'ILS' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(async () => { const r = await api('POST', '/api/auth/register', form); setToken(r.token as string); go('app'); }, 'تم إنشاء مزرعتك — موسم مبارك');
  };
  return (
    <div className="auth-wrap"><form className="card auth" onSubmit={submit}>
      <div className="brand center"><img src="/icon.svg" alt="" /> موسم</div>
      <h2>أنشئ حسابك ومزرعتك</h2>
      <F label="اسمك"><input required value={form.name} onChange={set('name')} /></F>
      <F label="البريد الإلكتروني"><input dir="ltr" type="email" required value={form.email} onChange={set('email')} /></F>
      <F label="كلمة المرور (6 أحرف على الأقل)"><input dir="ltr" type="password" required minLength={6} value={form.password} onChange={set('password')} /></F>
      <F label="اسم المزرعة"><input value={form.farmName} onChange={set('farmName')} placeholder="مزرعة الزيتون" /></F>
      <F label="القرية / المدينة"><input value={form.village} onChange={set('village')} /></F>
      <F label="العملة"><select value={form.currency} onChange={set('currency')}>
        <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option><option value="USD">دولار $</option>
        <option value="EUR">يورو €</option><option value="EGP">جنيه مصري</option><option value="SYP">ليرة سورية</option><option value="LBP">ليرة لبنانية</option>
      </select></F>
      <button className="btn primary block">إنشاء الحساب</button>
      <p className="muted center">لديك حساب؟ <a href="#" onClick={(e) => { e.preventDefault(); go('login'); }}>تسجيل الدخول</a></p>
    </form></div>
  );
}

function PublicFarm({ slug }: { slug: string }) {
  const { data, error, loading } = useLoad(() => api('GET', `/api/public/farm/${slug}`), [slug]);
  const [form, setForm] = useState({ name: '', phone: '', crop: '', qtyKg: '', message: '' });
  const [sent, setSent] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  if (loading) return <Loading />;
  if (error || !data) return <div className="auth-wrap"><div className="card auth"><h2>المزرعة غير موجودة</h2><p className="muted">تحقق من الرابط وحاول مجددًا.</p></div></div>;
  const farm = data.farm as Row; const available = data.available as Row[];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(async () => {
      await api('POST', `/api/public/farm/${slug}/inquiries`, { ...form, qtyKg: form.qtyKg ? Number(form.qtyKg) : undefined });
      setSent(true);
    }, 'وصل طلبك إلى المزرعة');
  };
  return (
    <div className="public-wrap">
      <div className="card public-card">
        <div className="brand center"><img src="/icon.svg" alt="" /> موسم</div>
        <h1>{farm.name}</h1>
        {farm.village && <p className="muted center">📍 {farm.village}</p>}
        <h3>المحصول المتاح حاليًا</h3>
        {available.length === 0 ? <Empty msg="لا محصول متاح للبيع حاليًا — عد قريبًا" /> : (
          <div className="chips">{available.map((a) => <span className="chip big-chip" key={a.crop}>{a.crop}: {a.availableKg} كغ</span>)}</div>
        )}
        <h3>اطلب من المزرعة</h3>
        {sent ? <div className="state ok">شكرًا! وصل طلبك وستتواصل معك المزرعة قريبًا.</div> : (
          <form onSubmit={submit}>
            <F label="الاسم"><input required value={form.name} onChange={set('name')} /></F>
            <F label="رقم الهاتف"><input dir="ltr" required value={form.phone} onChange={set('phone')} placeholder="0599..." /></F>
            <F label="المحصول المطلوب"><input value={form.crop} onChange={set('crop')} /></F>
            <F label="الكمية (كغ)"><input type="number" min="0" step="any" value={form.qtyKg} onChange={set('qtyKg')} /></F>
            <F label="رسالة"><textarea value={form.message} onChange={set('message')} rows={3} /></F>
            <button className="btn primary block">إرسال الطلب</button>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------- app shell ----------
type Page = 'dashboard' | 'fields' | 'cycles' | 'cycle' | 'tasks' | 'inputs' | 'workers' | 'sales' | 'weather' | 'inquiries' | 'reports' | 'settings';
const NAV: [Page, string][] = [
  ['dashboard', '🏠 لوحة الموسم'], ['fields', '🗺️ الحقول'], ['cycles', '🌱 الدورات الزراعية'], ['tasks', '✅ المهام'],
  ['inputs', '📦 المدخلات'], ['workers', '👷 العمال'], ['sales', '🧺 الحصاد والمبيعات'], ['weather', '🌦️ الطقس والآفات'],
  ['inquiries', '📩 طلبات الشراء'], ['reports', '📊 التقارير'], ['settings', '⚙️ الإعدادات'],
];

function Shell({ go }: { go: (v: View) => void }) {
  const [page, setPage] = useState<Page>('dashboard');
  const [cycleId, setCycleId] = useState<number | null>(null);
  const { data, error, loading } = useLoad(() => api('GET', '/api/me'));
  if (loading) return <Loading />;
  if (error || !data) return <div className="auth-wrap"><div className="card auth"><ErrorBox msg={error || 'انتهت الجلسة'} />
    <button className="btn primary block" onClick={() => { setToken(null); go('login'); }}>تسجيل الدخول مجددًا</button></div></div>;
  const farm = data.farm as Row; const currency = (farm?.currency as string) ?? 'ILS';
  const openCycle = (id: number) => { setCycleId(id); setPage('cycle'); };
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><img src="/icon.svg" alt="" /> موسم</div>
        <div className="farm-name">{farm?.name}<div className="muted small">{farm?.village}</div></div>
        <nav>{NAV.map(([p, label]) => (
          <button key={p} className={`nav-item ${page === p || (p === 'cycles' && page === 'cycle') ? 'active' : ''}`} onClick={() => setPage(p)}>{label}</button>
        ))}</nav>
        <button className="nav-item logout" onClick={() => { setToken(null); go('landing'); }}>تسجيل الخروج</button>
      </aside>
      <main className="main">
        {page === 'dashboard' && <Dashboard currency={currency} goPage={setPage} />}
        {page === 'fields' && <Fields />}
        {page === 'cycles' && <Cycles currency={currency} openCycle={openCycle} />}
        {page === 'cycle' && cycleId !== null && <CycleDetail id={cycleId} currency={currency} back={() => setPage('cycles')} />}
        {page === 'tasks' && <Tasks />}
        {page === 'inputs' && <Inputs currency={currency} />}
        {page === 'workers' && <Workers currency={currency} />}
        {page === 'sales' && <HarvestSales currency={currency} />}
        {page === 'weather' && <WeatherPests />}
        {page === 'inquiries' && <Inquiries />}
        {page === 'reports' && <Reports currency={currency} />}
        {page === 'settings' && <Settings farm={farm} />}
      </main>
    </div>
  );
}

function Dashboard({ currency, goPage }: { currency: string; goPage: (p: Page) => void }) {
  const { data, error, loading } = useLoad(() => api('GET', '/api/dashboard'));
  if (loading) return <Loading />; if (error || !data) return <ErrorBox msg={error} />;
  const s = data.season as Row;
  const warnings = data.weatherWarnings as Row[];
  return (
    <div>
      <h1>لوحة الموسم <span className="muted small">{data.today as string}</span></h1>
      {warnings.length > 0 && <div className="banner warn">{warnings.map((w, i) => <div key={i}>⚠️ {w.messageAr} <span className="muted">({w.date})</span></div>)}</div>}
      {(data.tasksOverdue as number) > 0 && <div className="banner danger">⏰ {data.tasksOverdue as number} مهمة متأخرة — <a href="#" onClick={(e) => { e.preventDefault(); goPage('tasks'); }}>عرض المهام</a></div>}
      <div className="stats">
        <div className="stat"><span>الحقول</span><strong>{data.fieldsCount as number}</strong><small>{data.totalAreaDunum as number} دونم</small></div>
        <div className="stat"><span>دورات نشطة</span><strong>{data.activeCycles as number}</strong><small>{Object.entries(data.cyclesByStage as Row).map(([k, v]) => `${k}: ${v}`).join(' · ') || '—'}</small></div>
        <div className="stat"><span>مهام اليوم / متأخرة</span><strong>{data.tasksToday as number} / {data.tasksOverdue as number}</strong><small>{(data.overdueHarvest as number) > 0 ? `${data.overdueHarvest as number} حصاد متأخر` : 'لا حصاد متأخر'}</small></div>
        <div className="stat"><span>طلبات شراء جديدة</span><strong>{data.newInquiries as number}</strong><small>من الصفحة العامة</small></div>
        <div className="stat"><span>كلفة الموسم</span><strong>{money(s.totalCostMinor, currency)}</strong><small>مدخلات + عمالة + مصاريف</small></div>
        <div className="stat"><span>الإيراد / المتبقي</span><strong>{money(s.revenueMinor, currency)}</strong><small>متبقٍّ على المشترين: {money(s.owedMinor, currency)}</small></div>
        <div className={`stat ${s.profitMinor >= 0 ? 'good' : 'bad'}`}><span>ربح الموسم حتى الآن</span><strong>{money(s.profitMinor, currency)}</strong><small>أجور مستحقة للعمال: {money(data.workersOwedMinor as number, currency)}</small></div>
        <div className="stat"><span>مخزون منخفض</span><strong>{(data.lowStock as Row[]).length}</strong><small>{(data.lowStock as Row[]).map((i) => i.name).join('، ') || 'المخزون جيد'}</small></div>
      </div>
      <div className="card">
        <h3>المهام القادمة</h3>
        {(data.upcomingTasks as Row[]).length === 0 ? <Empty msg="لا مهام قادمة — أنشئ دورة زراعية لتوليد المهام تلقائيًا" /> : (
          <table className="table"><thead><tr><th>المهمة</th><th>النوع</th><th>الاستحقاق</th><th>الحالة</th></tr></thead>
            <tbody>{(data.upcomingTasks as Row[]).map((t) => <tr key={t.id}><td>{t.title}</td><td>{TASK_TYPES[t.type] ?? t.type}</td><td>{t.due_date}</td>
              <td><span className={`badge ${t.state}`}>{t.state === 'overdue' ? 'متأخرة' : t.state === 'today' ? 'اليوم' : 'قادمة'}</span></td></tr>)}</tbody></table>
        )}
      </div>
    </div>
  );
}

function Fields() {
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => api('GET', `/api/fields?q=${encodeURIComponent(q)}`), [q]);
  const [form, setForm] = useState({ name: '', areaDunum: '', soilType: '', waterSource: 'well', locationNote: '' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => { e.preventDefault(); act(() => api('POST', '/api/fields', { ...form, areaDunum: Number(form.areaDunum) }), 'تمت إضافة الحقل', reload); };
  return (
    <div>
      <h1>الحقول والقطع</h1>
      <p className="muted">الدونم = 1000 م² (التعريف الفلسطيني/الشامي الشائع).</p>
      <form className="card form-grid" onSubmit={submit}>
        <F label="اسم الحقل"><input required value={form.name} onChange={set('name')} placeholder="الحقل الشرقي" /></F>
        <F label="المساحة (دونم)"><input required type="number" min="0" step="any" value={form.areaDunum} onChange={set('areaDunum')} /></F>
        <F label="نوع التربة"><input value={form.soilType} onChange={set('soilType')} placeholder="طينية / حمراء / رملية" /></F>
        <F label="مصدر الماء"><select value={form.waterSource} onChange={set('waterSource')}>
          {Object.entries(WATER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
        <F label="ملاحظة الموقع"><input value={form.locationNote} onChange={set('locationNote')} /></F>
        <button className="btn primary">إضافة حقل</button>
      </form>
      <input className="search" placeholder="ابحث بالاسم (يتجاهل ة/ه والهمزات)…" value={q} onChange={(e) => setQ(e.target.value)} />
      {loading ? <Loading /> : error ? <ErrorBox msg={error} /> : (data!.fields as Row[]).length === 0 ? <Empty msg="لا حقول بعد — أضف أول حقل" /> : (
        <div className="grid">{(data!.fields as Row[]).map((f) => (
          <div className="card" key={f.id}>
            <h3>{f.name} <span className="badge">{STATUS_AR[f.status] ?? f.status}</span></h3>
            <p>{f.area_dunum} دونم · تربة {f.soil_type || '—'} · ماء: {WATER[f.water_source] ?? f.water_source}</p>
            {f.location_note && <p className="muted">📍 {f.location_note}</p>}
            <button className="btn small danger-ghost" onClick={() => act(() => api('DELETE', `/api/fields/${f.id}`), 'تم حذف الحقل', reload)}>حذف</button>
          </div>))}</div>
      )}
    </div>
  );
}

function Cycles({ currency, openCycle }: { currency: string; openCycle: (id: number) => void }) {
  const cycles = useLoad(() => api('GET', '/api/cycles'));
  const fields = useLoad(() => api('GET', '/api/fields'));
  const catalog = useLoad(() => api('GET', '/api/catalog'));
  const [form, setForm] = useState({ fieldId: '', cropKey: 'tomato', customCropName: '', plantingDate: today(), areaDunum: '' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(() => api('POST', '/api/cycles', { fieldId: Number(form.fieldId), cropKey: form.cropKey, customCropName: form.customCropName, plantingDate: form.plantingDate, areaDunum: form.areaDunum ? Number(form.areaDunum) : undefined }),
      'تم إنشاء الدورة وتوليد مهامها', cycles.reload);
  };
  return (
    <div>
      <h1>الدورات الزراعية</h1>
      <form className="card form-grid" onSubmit={submit}>
        <F label="الحقل"><select required value={form.fieldId} onChange={set('fieldId')}>
          <option value="">اختر حقلًا…</option>
          {((fields.data?.fields ?? []) as Row[]).map((f) => <option key={f.id} value={f.id}>{f.name} ({f.area_dunum} دونم)</option>)}
        </select></F>
        <F label="المحصول"><select value={form.cropKey} onChange={set('cropKey')}>
          {((catalog.data?.crops ?? []) as Row[]).map((c) => <option key={c.key} value={c.key}>{c.nameAr} ({c.nameEn})</option>)}
          <option value="custom">محصول آخر (يدوي)</option>
        </select></F>
        {form.cropKey === 'custom' && <F label="اسم المحصول"><input value={form.customCropName} onChange={set('customCropName')} /></F>}
        <F label="تاريخ الزراعة"><input type="date" required value={form.plantingDate} onChange={set('plantingDate')} /></F>
        <F label="المساحة المزروعة (دونم)"><input type="number" min="0" step="any" value={form.areaDunum} onChange={set('areaDunum')} placeholder="كامل الحقل إن تُرك فارغًا" /></F>
        <button className="btn primary">إنشاء دورة + توليد المهام</button>
      </form>
      {cycles.loading ? <Loading /> : cycles.error ? <ErrorBox msg={cycles.error} /> : (cycles.data!.cycles as Row[]).length === 0 ? <Empty msg="لا دورات بعد — ازرع أول دورة" /> : (
        <div className="grid">{(cycles.data!.cycles as Row[]).map((c) => (
          <div className="card clickable" key={c.id} onClick={() => openCycle(c.id)}>
            <h3>{c.cropNameAr} <span className="badge">{STATUS_AR[c.status] ?? c.status}</span>
              {c.timeline?.overdueHarvest && <span className="badge overdue">حصاد متأخر</span>}</h3>
            <p className="muted">{c.fieldName} · {c.area_dunum} دونم · زُرع {c.planting_date}</p>
            {c.timeline && <>
              <div className="progress"><div style={{ width: `${c.timeline.progressPct}%` }} /></div>
              <p className="small">المرحلة: {c.timeline.currentStageAr} · {c.timeline.progressPct}% · الحصاد {c.timeline.harvestWindowStart} ← {c.timeline.harvestWindowEnd}</p>
            </>}
            <p className="small">الكلفة {money(c.economics.totalCostMinor, currency)} · الإيراد {money(c.economics.revenueMinor, currency)} ·
              الربح <strong className={c.economics.profitMinor >= 0 ? 'pos' : 'neg'}>{money(c.economics.profitMinor, currency)}</strong></p>
          </div>))}</div>
      )}
    </div>
  );
}

function CycleDetail({ id, currency, back }: { id: number; currency: string; back: () => void }) {
  const { data, error, loading, reload } = useLoad(() => api('GET', `/api/cycles/${id}`), [id]);
  if (loading) return <Loading />; if (error || !data) return <ErrorBox msg={error} />;
  const c = data.cycle as Row; const e = c.economics as Row; const t = c.timeline as Row | null;
  return (
    <div>
      <button className="btn ghost" onClick={back}>→ كل الدورات</button>
      <h1>{c.cropNameAr} — {c.fieldName} <span className="badge">{STATUS_AR[c.status] ?? c.status}</span></h1>
      <p className="muted">{c.area_dunum} دونم · زُرع {c.planting_date}{c.notes ? ` · ${c.notes}` : ''}</p>
      <div className="row-actions">
        {c.status === 'growing' && <button className="btn" onClick={() => act(() => api('PATCH', `/api/cycles/${id}`, { status: 'harvested' }), 'تم وضع علامة الحصاد', reload)}>وضع علامة: تم الحصاد</button>}
        <button className="btn" onClick={() => act(() => api('POST', `/api/cycles/${id}/generate-tasks`, {}), 'تم توليد المهام الناقصة', reload)}>توليد المهام</button>
      </div>
      {t && <div className="card">
        <h3>الخط الزمني — {t.currentStageAr} ({t.progressPct}%)</h3>
        <div className="progress big"><div style={{ width: `${t.progressPct}%` }} /></div>
        <div className="timeline">{(t.stageDates as Row[]).map((s) => (
          <div key={s.key} className={`stage ${s.key === t.currentStageKey ? 'current' : ''}`}><strong>{s.nameAr}</strong><small>{s.date}</small></div>
        ))}</div>
        <p className="small">نافذة الحصاد: {t.harvestWindowStart} ← {t.harvestWindowEnd} · متبقٍّ {t.daysRemaining} يوم
          {t.overdueHarvest && <span className="badge overdue">تجاوز نافذة الحصاد</span>}</p>
        {c.irrigation && <p className="small">💧 الري القادم: {c.irrigation.nextDue} {c.irrigation.overdue && <span className="badge overdue">متأخر {c.irrigation.daysOverdue} يوم</span>}
          {' '}· كمية مقدرة {c.irrigation.waterEstimateLiters.toLocaleString()} لتر</p>}
      </div>}
      <div className="card">
        <h3>اقتصاديات الدورة</h3>
        <div className="stats">
          <div className="stat"><span>كلفة المدخلات</span><strong>{money(e.inputCostMinor, currency)}</strong></div>
          <div className="stat"><span>كلفة العمالة</span><strong>{money(e.laborCostMinor, currency)}</strong></div>
          <div className="stat"><span>مصاريف أخرى</span><strong>{money(e.expenseCostMinor, currency)}</strong></div>
          <div className="stat"><span>إجمالي الكلفة / دونم</span><strong>{money(e.costPerDunumMinor, currency)}</strong><small>الإجمالي {money(e.totalCostMinor, currency)}</small></div>
          <div className="stat"><span>الحصاد</span><strong>{e.harvestKg} كغ</strong><small>{e.yieldKgPerDunum} كغ/دونم{e.yieldVsTypicalPct !== null ? ` (${e.yieldVsTypicalPct}% من المعتاد)` : ''}</small></div>
          <div className="stat"><span>الإيراد / المتبقي</span><strong>{money(e.revenueMinor, currency)}</strong><small>متبقٍّ {money(e.owedMinor, currency)}</small></div>
          <div className={`stat ${e.profitMinor >= 0 ? 'good' : 'bad'}`}><span>الربح{e.marginPct !== null ? ` (هامش ${e.marginPct}%)` : ''}</span><strong>{money(e.profitMinor, currency)}</strong><small>{money(e.profitPerDunumMinor, currency)} / دونم</small></div>
          <div className="stat"><span>سعر التعادل / كغ</span><strong>{e.breakEvenPricePerKgMinor === null ? '—' : money(e.breakEvenPricePerKgMinor, currency)}</strong><small>أقل سعر بيع يغطي الكلفة</small></div>
        </div>
      </div>
      {(data.watchList as Row[]).length > 0 && <div className="banner warn">
        <strong>👀 راقب في هذه المرحلة:</strong>{(data.watchList as Row[]).map((w, i) => <div key={i}>{w.pestAr} — {w.noteAr}</div>)}
      </div>}
      <div className="card"><h3>مهام الدورة</h3>
        {(data.tasks as Row[]).length === 0 ? <Empty msg="لا مهام" /> : <table className="table"><thead><tr><th>المهمة</th><th>الاستحقاق</th><th>الحالة</th></tr></thead>
          <tbody>{(data.tasks as Row[]).slice(0, 30).map((x) => <tr key={x.id}><td>{x.title}</td><td>{x.due_date}</td><td>{STATUS_AR[x.status] ?? x.status}</td></tr>)}</tbody></table>}
      </div>
      <div className="two-col">
        <div className="card"><h3>الحصاد</h3>{(data.harvests as Row[]).length === 0 ? <Empty msg="لا حصاد مسجل" /> :
          (data.harvests as Row[]).map((h) => <p key={h.id}>{h.date}: {h.kg} كغ {h.grade && `(${h.grade})`}</p>)}</div>
        <div className="card"><h3>المبيعات</h3>{(data.sales as Row[]).length === 0 ? <Empty msg="لا مبيعات" /> :
          (data.sales as Row[]).map((s) => <p key={s.id}>{s.date}: {s.buyer_name} — {s.kg} كغ × {money(s.price_per_kg_minor, currency)} = {money(s.total_minor, currency)} (مدفوع {money(s.paid_minor, currency)})</p>)}</div>
        <div className="card"><h3>المدخلات المستخدمة</h3>{(data.usages as Row[]).length === 0 ? <Empty msg="لا استخدام مسجل" /> :
          (data.usages as Row[]).map((u) => <p key={u.id}>{u.date}: {u.input_name} {u.qty} {u.unit} — {money(u.cost_minor, currency)}</p>)}</div>
        <div className="card"><h3>العمالة</h3>{(data.workLogs as Row[]).length === 0 ? <Empty msg="لا يوميات" /> :
          (data.workLogs as Row[]).map((w) => <p key={w.id}>{w.date}: {w.worker_name} — {w.days} يوم ({money(w.wage_minor, currency)})</p>)}</div>
        <div className="card"><h3>الآفات والأمراض</h3>{(data.pests as Row[]).length === 0 ? <Empty msg="لا إصابات مسجلة" /> :
          (data.pests as Row[]).map((p) => <p key={p.id}>{p.date}: {p.pest_name} ({SEVERITY[p.severity] ?? p.severity}){p.treatment ? ` — ${p.treatment}` : ''}
            {p.followUp?.resprayDue ? ` · إعادة رش ${p.followUp.resprayDue}` : ''}{p.followUp?.resprayOverdue && <span className="badge overdue">متأخرة</span>}</p>)}</div>
      </div>
    </div>
  );
}

function Tasks() {
  const [filter, setFilter] = useState('pending');
  const { data, error, loading, reload } = useLoad(() => api('GET', `/api/tasks?filter=${filter}`), [filter]);
  const inputs = useLoad(() => api('GET', '/api/inputs'));
  const [form, setForm] = useState({ title: '', type: 'other', dueDate: today() });
  const [actuals, setActuals] = useState<Record<number, { water: string; inputId: string; qty: string }>>({});
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => { e.preventDefault(); act(() => api('POST', '/api/tasks', form), 'تمت إضافة المهمة', reload); };
  const complete = (t: Row) => {
    const a = actuals[t.id] ?? { water: '', inputId: '', qty: '' };
    act(() => api('POST', `/api/tasks/${t.id}/complete`, {
      waterLiters: a.water ? Number(a.water) : undefined,
      inputId: a.inputId ? Number(a.inputId) : undefined,
      inputQty: a.qty ? Number(a.qty) : undefined,
    }), 'أنجزت المهمة', reload);
  };
  return (
    <div>
      <h1>المهام</h1>
      <div className="tabs">{[['today', 'اليوم'], ['overdue', 'المتأخرة'], ['pending', 'القادمة كلها'], ['done', 'المنجزة'], ['all', 'الكل']].map(([k, v]) => (
        <button key={k} className={`tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{v}</button>))}</div>
      <form className="card form-grid" onSubmit={submit}>
        <F label="مهمة يدوية"><input required value={form.title} onChange={set('title')} placeholder="إصلاح خط الري" /></F>
        <F label="النوع"><select value={form.type} onChange={set('type')}>{Object.entries(TASK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
        <F label="تاريخ الاستحقاق"><input type="date" required value={form.dueDate} onChange={set('dueDate')} /></F>
        <button className="btn primary">إضافة</button>
      </form>
      {loading ? <Loading /> : error ? <ErrorBox msg={error} /> : (data!.tasks as Row[]).length === 0 ? <Empty msg="لا مهام في هذا العرض" /> : (
        <div className="card"><table className="table"><thead><tr><th>المهمة</th><th>المحصول/الحقل</th><th>الاستحقاق</th><th>الحالة</th><th>إنجاز بفعليات</th></tr></thead>
          <tbody>{(data!.tasks as Row[]).map((t) => {
            const a = actuals[t.id] ?? { water: '', inputId: '', qty: '' };
            const setA = (k: string) => (e: { target: { value: string } }) => setActuals({ ...actuals, [t.id]: { ...a, [k]: e.target.value } });
            return <tr key={t.id} className={t.state === 'overdue' ? 'row-overdue' : ''}>
              <td>{t.title} <span className="muted small">({TASK_TYPES[t.type] ?? t.type}{t.source === 'auto' ? ' · تلقائية' : ''})</span></td>
              <td>{t.cropNameAr || '—'}{t.field_name ? ` / ${t.field_name}` : ''}</td>
              <td>{t.due_date}</td>
              <td><span className={`badge ${t.state}`}>{t.state === 'overdue' ? 'متأخرة' : t.state === 'today' ? 'اليوم' : t.state === 'done' ? 'منجزة' : 'قادمة'}</span></td>
              <td>{t.status === 'pending' ? <span className="inline-form">
                {t.type === 'irrigation' && <input type="number" placeholder="لتر ماء" value={a.water} onChange={setA('water')} style={{ width: 90 }} />}
                <select value={a.inputId} onChange={setA('inputId')}><option value="">مدخل مستخدم؟</option>
                  {((inputs.data?.inputs ?? []) as Row[]).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stock_qty} {i.unit})</option>)}</select>
                {a.inputId && <input type="number" step="any" placeholder="الكمية" value={a.qty} onChange={setA('qty')} style={{ width: 80 }} />}
                <button className="btn small primary" onClick={() => complete(t)}>إنجاز ✓</button>
              </span> : <span className="muted small">{t.completed_at ?? ''}{t.actual_water_liters ? ` · ${t.actual_water_liters} لتر` : ''}</span>}</td>
            </tr>;
          })}</tbody></table></div>
      )}
    </div>
  );
}

function Inputs({ currency }: { currency: string }) {
  const { data, error, loading, reload } = useLoad(() => api('GET', '/api/inputs'));
  const cycles = useLoad(() => api('GET', '/api/cycles'));
  const [form, setForm] = useState({ name: '', category: 'fertilizer', unit: 'kg', stockQty: '0', unitCost: '', lowStockThreshold: '0' });
  const [ops, setOps] = useState<Record<number, { qty: string; cycleId: string }>>({});
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(() => api('POST', '/api/inputs', { name: form.name, category: form.category, unit: form.unit, stockQty: Number(form.stockQty), unitCostMinor: toMinor(form.unitCost), lowStockThreshold: Number(form.lowStockThreshold) }), 'تمت إضافة المدخل', reload);
  };
  return (
    <div>
      <h1>المدخلات والمخزون</h1>
      <form className="card form-grid" onSubmit={submit}>
        <F label="الاسم"><input required value={form.name} onChange={set('name')} placeholder="سماد 20-20-20" /></F>
        <F label="الفئة"><select value={form.category} onChange={set('category')}>{Object.entries(INPUT_CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
        <F label="الوحدة"><input value={form.unit} onChange={set('unit')} placeholder="kg / liter / packet" /></F>
        <F label="المخزون الابتدائي"><input type="number" step="any" value={form.stockQty} onChange={set('stockQty')} /></F>
        <F label="كلفة الوحدة"><input type="number" step="any" value={form.unitCost} onChange={set('unitCost')} /></F>
        <F label="حد التنبيه المنخفض"><input type="number" step="any" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} /></F>
        <button className="btn primary">إضافة مدخل</button>
      </form>
      {loading ? <Loading /> : error ? <ErrorBox msg={error} /> : (data!.inputs as Row[]).length === 0 ? <Empty msg="لا مدخلات بعد" /> : (
        <div className="card"><table className="table"><thead><tr><th>المدخل</th><th>المخزون</th><th>كلفة الوحدة</th><th>شراء / استخدام</th></tr></thead>
          <tbody>{(data!.inputs as Row[]).map((i) => {
            const op = ops[i.id] ?? { qty: '', cycleId: '' };
            const setOp = (k: string) => (e: { target: { value: string } }) => setOps({ ...ops, [i.id]: { ...op, [k]: e.target.value } });
            return <tr key={i.id}>
              <td>{i.name} <span className="muted small">({INPUT_CATS[i.category] ?? i.category})</span>{i.lowStock && <span className="badge overdue">مخزون منخفض</span>}</td>
              <td>{i.stock_qty} {i.unit}</td><td>{money(i.unit_cost_minor, currency)}</td>
              <td><span className="inline-form">
                <input type="number" step="any" placeholder="الكمية" value={op.qty} onChange={setOp('qty')} style={{ width: 90 }} />
                <button className="btn small" onClick={() => act(() => api('POST', `/api/inputs/${i.id}/purchase`, { qty: Number(op.qty) }), 'تم الشراء وإضافة المخزون', reload)}>شراء +</button>
                <select value={op.cycleId} onChange={setOp('cycleId')}><option value="">لأي دورة؟</option>
                  {((cycles.data?.cycles ?? []) as Row[]).map((c) => <option key={c.id} value={c.id}>{c.cropNameAr} — {c.fieldName}</option>)}</select>
                <button className="btn small primary" onClick={() => act(() => api('POST', `/api/inputs/${i.id}/use`, { qty: Number(op.qty), cycleId: op.cycleId ? Number(op.cycleId) : undefined }), 'تم الاستخدام وخصم المخزون', reload)}>استخدام −</button>
              </span></td></tr>;
          })}</tbody></table></div>
      )}
    </div>
  );
}

function Workers({ currency }: { currency: string }) {
  const { data, error, loading, reload } = useLoad(() => api('GET', '/api/workers'));
  const cycles = useLoad(() => api('GET', '/api/cycles'));
  const [form, setForm] = useState({ name: '', phone: '', dailyWage: '' });
  const [ops, setOps] = useState<Record<number, { days: string; cycleId: string; pay: string }>>({});
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act(() => api('POST', '/api/workers', { name: form.name, phone: form.phone, dailyWageMinor: toMinor(form.dailyWage) }), 'تمت إضافة العامل', reload);
  };
  return (
    <div>
      <h1>العمال والأجور</h1>
      <form className="card form-grid" onSubmit={submit}>
        <F label="الاسم"><input required value={form.name} onChange={set('name')} /></F>
        <F label="الهاتف"><input dir="ltr" value={form.phone} onChange={set('phone')} placeholder="0599..." /></F>
        <F label="الأجر اليومي"><input type="number" step="any" value={form.dailyWage} onChange={set('dailyWage')} /></F>
        <button className="btn primary">إضافة عامل</button>
      </form>
      {loading ? <Loading /> : error ? <ErrorBox msg={error} /> : (data!.workers as Row[]).length === 0 ? <Empty msg="لا عمال بعد" /> : (
        <div className="grid">{(data!.workers as Row[]).map((w) => {
          const op = ops[w.id] ?? { days: '1', cycleId: '', pay: '' };
          const setOp = (k: string) => (e: { target: { value: string } }) => setOps({ ...ops, [w.id]: { ...op, [k]: e.target.value } });
          return <div className="card" key={w.id}>
            <h3>{w.name}</h3>
            <p className="muted small" dir="ltr">{w.phone}</p>
            <p>اليومية {money(w.daily_wage_minor, currency)} · مستحق <strong className={w.owedMinor > 0 ? 'neg' : 'pos'}>{money(w.owedMinor, currency)}</strong>
              <span className="muted small"> (كسب {money(w.earnedMinor, currency)}، قُبض {money(w.paidMinor, currency)})</span></p>
            <div className="inline-form">
              <input type="number" step="any" value={op.days} onChange={setOp('days')} style={{ width: 70 }} title="أيام" />
              <select value={op.cycleId} onChange={setOp('cycleId')}><option value="">دورة؟</option>
                {((cycles.data?.cycles ?? []) as Row[]).map((c) => <option key={c.id} value={c.id}>{c.cropNameAr}</option>)}</select>
              <button className="btn small" onClick={() => act(() => api('POST', `/api/workers/${w.id}/work-logs`, { days: Number(op.days), cycleId: op.cycleId ? Number(op.cycleId) : undefined, date: today() }), 'سُجلت اليومية', reload)}>تسجيل يومية</button>
            </div>
            <div className="inline-form">
              <input type="number" step="any" placeholder="مبلغ الدفعة" value={op.pay} onChange={setOp('pay')} style={{ width: 110 }} />
              <button className="btn small primary" onClick={() => act(() => api('POST', `/api/workers/${w.id}/payments`, { amountMinor: toMinor(op.pay), date: today() }), 'سُجلت الدفعة', reload)}>دفع أجر</button>
            </div>
          </div>;
        })}</div>
      )}
    </div>
  );
}

function HarvestSales({ currency }: { currency: string }) {
  const cycles = useLoad(() => api('GET', '/api/cycles'));
  const harvests = useLoad(() => api('GET', '/api/harvests'));
  const sales = useLoad(() => api('GET', '/api/sales'));
  const expenses = useLoad(() => api('GET', '/api/expenses'));
  const reloadAll = () => { harvests.reload(); sales.reload(); expenses.reload(); cycles.reload(); };
  const [h, setH] = useState({ cycleId: '', kg: '', grade: '', date: today() });
  const [s, setS] = useState({ cycleId: '', buyerName: '', buyerPhone: '', kg: '', price: '', paid: '', date: today() });
  const [x, setX] = useState({ cycleId: '', category: 'transport', amount: '', date: today(), note: '' });
  const cycleOptions = ((cycles.data?.cycles ?? []) as Row[]).map((c) => <option key={c.id} value={c.id}>{c.cropNameAr} — {c.fieldName}</option>);
  return (
    <div>
      <h1>الحصاد والمبيعات والمصاريف</h1>
      <div className="two-col">
        <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('POST', '/api/harvests', { cycleId: Number(h.cycleId), kg: Number(h.kg), grade: h.grade, date: h.date }), 'سُجل الحصاد', reloadAll); }}>
          <h3>🧺 تسجيل حصاد</h3>
          <F label="الدورة"><select required value={h.cycleId} onChange={(e) => setH({ ...h, cycleId: e.target.value })}><option value="">اختر…</option>{cycleOptions}</select></F>
          <F label="الكمية (كغ)"><input required type="number" step="any" value={h.kg} onChange={(e) => setH({ ...h, kg: e.target.value })} /></F>
          <F label="الدرجة"><input value={h.grade} onChange={(e) => setH({ ...h, grade: e.target.value })} placeholder="أولى / ثانية" /></F>
          <F label="التاريخ"><input type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} /></F>
          <button className="btn primary">تسجيل</button>
        </form>
        <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('POST', '/api/sales', { cycleId: Number(s.cycleId), buyerName: s.buyerName, buyerPhone: s.buyerPhone, kg: Number(s.kg), pricePerKgMinor: toMinor(s.price), paidMinor: toMinor(s.paid || '0'), date: s.date }), 'سُجل البيع', reloadAll); }}>
          <h3>💰 تسجيل بيع</h3>
          <F label="الدورة"><select required value={s.cycleId} onChange={(e) => setS({ ...s, cycleId: e.target.value })}><option value="">اختر…</option>{cycleOptions}</select></F>
          <F label="المشتري"><input required value={s.buyerName} onChange={(e) => setS({ ...s, buyerName: e.target.value })} /></F>
          <F label="هاتف المشتري"><input dir="ltr" value={s.buyerPhone} onChange={(e) => setS({ ...s, buyerPhone: e.target.value })} /></F>
          <F label="الكمية (كغ)"><input required type="number" step="any" value={s.kg} onChange={(e) => setS({ ...s, kg: e.target.value })} /></F>
          <F label="السعر / كغ"><input required type="number" step="any" value={s.price} onChange={(e) => setS({ ...s, price: e.target.value })} /></F>
          <F label="المدفوع الآن"><input type="number" step="any" value={s.paid} onChange={(e) => setS({ ...s, paid: e.target.value })} placeholder="0 = دين كامل" /></F>
          <F label="التاريخ"><input type="date" value={s.date} onChange={(e) => setS({ ...s, date: e.target.value })} /></F>
          <button className="btn primary">تسجيل البيع</button>
        </form>
        <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('POST', '/api/expenses', { cycleId: x.cycleId ? Number(x.cycleId) : undefined, category: x.category, amountMinor: toMinor(x.amount), date: x.date, note: x.note }), 'سُجل المصروف', reloadAll); }}>
          <h3>🧾 مصروف</h3>
          <F label="الفئة"><select value={x.category} onChange={(e) => setX({ ...x, category: e.target.value })}>{Object.entries(EXP_CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
          <F label="المبلغ"><input required type="number" step="any" value={x.amount} onChange={(e) => setX({ ...x, amount: e.target.value })} /></F>
          <F label="يُحمَّل على دورة؟"><select value={x.cycleId} onChange={(e) => setX({ ...x, cycleId: e.target.value })}><option value="">المزرعة عمومًا</option>{cycleOptions}</select></F>
          <F label="التاريخ"><input type="date" value={x.date} onChange={(e) => setX({ ...x, date: e.target.value })} /></F>
          <F label="ملاحظة"><input value={x.note} onChange={(e) => setX({ ...x, note: e.target.value })} /></F>
          <button className="btn primary">تسجيل</button>
        </form>
        <div className="card">
          <h3>أرصدة المشترين</h3>
          {sales.loading ? <Loading /> : (sales.data!.buyers as Row[]).length === 0 ? <Empty msg="لا مبيعات بعد" /> :
            (sales.data!.buyers as Row[]).map((b, i) => <p key={i}>{b.buyer}: إجمالي {money(b.totalMinor, currency)} · متبقٍّ <strong className={b.owedMinor > 0 ? 'neg' : 'pos'}>{money(b.owedMinor, currency)}</strong></p>)}
        </div>
      </div>
      <div className="card"><h3>المبيعات</h3>
        {sales.loading ? <Loading /> : (sales.data!.sales as Row[]).length === 0 ? <Empty msg="لا مبيعات" /> :
          <table className="table"><thead><tr><th>التاريخ</th><th>المشتري</th><th>الكمية</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
            <tbody>{(sales.data!.sales as Row[]).map((v) => <tr key={v.id}><td>{v.date}</td><td>{v.buyer_name}</td><td>{v.kg} كغ</td>
              <td>{money(v.total_minor, currency)}</td><td>{money(v.paid_minor, currency)}</td><td>{money(v.total_minor - v.paid_minor, currency)}</td>
              <td>{v.total_minor > v.paid_minor && <button className="btn small" onClick={() => act(() => api('POST', `/api/sales/${v.id}/payment`, { amountMinor: v.total_minor - v.paid_minor }), 'سُدد المتبقي', reloadAll)}>تسديد المتبقي</button>}</td></tr>)}</tbody></table>}
      </div>
      <div className="two-col">
        <div className="card"><h3>سجل الحصاد</h3>
          {harvests.loading ? <Loading /> : (harvests.data!.harvests as Row[]).length === 0 ? <Empty msg="لا حصاد" /> :
            (harvests.data!.harvests as Row[]).map((v) => <p key={v.id}>{v.date}: {v.kg} كغ {v.grade && `(${v.grade})`}</p>)}</div>
        <div className="card"><h3>المصاريف</h3>
          {expenses.loading ? <Loading /> : (expenses.data!.expenses as Row[]).length === 0 ? <Empty msg="لا مصاريف" /> :
            (expenses.data!.expenses as Row[]).map((v) => <p key={v.id}>{v.date}: {EXP_CATS[v.category] ?? v.category} — {money(v.amount_minor, currency)}{v.note ? ` · ${v.note}` : ''}{v.cycle_id ? ' (على دورة)' : ' (مزرعة)'}</p>)}</div>
      </div>
    </div>
  );
}

function WeatherPests() {
  const weather = useLoad(() => api('GET', '/api/weather'));
  const pests = useLoad(() => api('GET', '/api/pests'));
  const cycles = useLoad(() => api('GET', '/api/cycles'));
  const [w, setW] = useState({ date: today(), tempC: '', rainMm: '', windKmh: '', note: '' });
  const [p, setP] = useState({ cycleId: '', pestName: '', severity: 'medium', treatment: '', treatmentDate: '', resprayIntervalDays: '14', date: today() });
  return (
    <div>
      <h1>الطقس والآفات</h1>
      {((weather.data?.warnings ?? []) as Row[]).length > 0 && <div className="banner warn">
        {((weather.data!.warnings) as Row[]).map((x, i) => <div key={i}>⚠️ {x.messageAr} <span className="muted">({x.date})</span></div>)}</div>}
      <div className="two-col">
        <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('POST', '/api/weather', { date: w.date, tempC: w.tempC ? Number(w.tempC) : undefined, rainMm: w.rainMm ? Number(w.rainMm) : undefined, windKmh: w.windKmh ? Number(w.windKmh) : undefined, note: w.note }), 'سُجل الطقس', weather.reload); }}>
          <h3>🌦️ تسجيل طقس اليوم</h3>
          <F label="التاريخ"><input type="date" value={w.date} onChange={(e) => setW({ ...w, date: e.target.value })} /></F>
          <F label="الحرارة °م"><input type="number" step="any" value={w.tempC} onChange={(e) => setW({ ...w, tempC: e.target.value })} placeholder="≤2 صقيع · ≥38 حر" /></F>
          <F label="المطر (مم)"><input type="number" step="any" value={w.rainMm} onChange={(e) => setW({ ...w, rainMm: e.target.value })} /></F>
          <F label="الرياح (كم/س)"><input type="number" step="any" value={w.windKmh} onChange={(e) => setW({ ...w, windKmh: e.target.value })} /></F>
          <F label="ملاحظة"><input value={w.note} onChange={(e) => setW({ ...w, note: e.target.value })} /></F>
          <button className="btn primary">تسجيل</button>
        </form>
        <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('POST', '/api/pests', { cycleId: Number(p.cycleId), pestName: p.pestName, severity: p.severity, treatment: p.treatment, treatmentDate: p.treatmentDate || undefined, resprayIntervalDays: p.resprayIntervalDays ? Number(p.resprayIntervalDays) : undefined, date: p.date }), 'سُجلت الإصابة', pests.reload); }}>
          <h3>🐛 تسجيل آفة / مرض</h3>
          <F label="الدورة"><select required value={p.cycleId} onChange={(e) => setP({ ...p, cycleId: e.target.value })}><option value="">اختر…</option>
            {((cycles.data?.cycles ?? []) as Row[]).map((c) => <option key={c.id} value={c.id}>{c.cropNameAr} — {c.fieldName}</option>)}</select></F>
          <F label="الآفة / المرض"><input required value={p.pestName} onChange={(e) => setP({ ...p, pestName: e.target.value })} placeholder="الذبابة البيضاء" /></F>
          <F label="الشدّة"><select value={p.severity} onChange={(e) => setP({ ...p, severity: e.target.value })}>{Object.entries(SEVERITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
          <F label="العلاج"><input value={p.treatment} onChange={(e) => setP({ ...p, treatment: e.target.value })} /></F>
          <F label="تاريخ العلاج"><input type="date" value={p.treatmentDate} onChange={(e) => setP({ ...p, treatmentDate: e.target.value })} /></F>
          <F label="إعادة الرش بعد (يوم)"><input type="number" value={p.resprayIntervalDays} onChange={(e) => setP({ ...p, resprayIntervalDays: e.target.value })} /></F>
          <button className="btn primary">تسجيل</button>
        </form>
      </div>
      <div className="two-col">
        <div className="card"><h3>سجل الطقس</h3>
          {weather.loading ? <Loading /> : (weather.data!.logs as Row[]).length === 0 ? <Empty msg="لا سجلات طقس" /> :
            (weather.data!.logs as Row[]).map((l) => <p key={l.id}>{l.date}: {l.temp_c !== null ? `${l.temp_c}°` : '—'} · مطر {l.rain_mm ?? 0} مم · رياح {l.wind_kmh ?? 0} كم/س{l.note ? ` · ${l.note}` : ''}</p>)}</div>
        <div className="card"><h3>سجل الآفات</h3>
          {pests.loading ? <Loading /> : (pests.data!.pests as Row[]).length === 0 ? <Empty msg="لا إصابات مسجلة — الحمد لله" /> :
            (pests.data!.pests as Row[]).map((x) => <p key={x.id}>{x.date}: {x.pest_name} ({SEVERITY[x.severity] ?? x.severity})
              {x.followUp?.daysSinceTreatment !== null && x.followUp?.daysSinceTreatment !== undefined ? ` · عولجت قبل ${x.followUp.daysSinceTreatment} يوم` : ''}
              {x.followUp?.resprayDue ? ` · إعادة رش ${x.followUp.resprayDue}` : ''}
              {x.followUp?.resprayOverdue && <span className="badge overdue">إعادة رش متأخرة</span>}</p>)}</div>
      </div>
    </div>
  );
}

function Inquiries() {
  const { data, error, loading, reload } = useLoad(() => api('GET', '/api/inquiries'));
  return (
    <div>
      <h1>طلبات الشراء من الصفحة العامة</h1>
      {loading ? <Loading /> : error ? <ErrorBox msg={error} /> : (data!.inquiries as Row[]).length === 0 ? <Empty msg="لا طلبات بعد — شارك رابط صفحتك العامة من الإعدادات" /> : (
        <div className="grid">{(data!.inquiries as Row[]).map((i) => (
          <div className="card" key={i.id}>
            <h3>{i.name} <span className={`badge ${i.status === 'new' ? 'today' : ''}`}>{STATUS_AR[i.status] ?? i.status}</span></h3>
            <p dir="ltr" className="muted">{i.phone}</p>
            <p>{i.crop || '—'}{i.qty_kg ? ` · ${i.qty_kg} كغ` : ''}</p>
            {i.message && <p>{i.message}</p>}
            {i.status === 'new' && <button className="btn small" onClick={() => act(() => api('PATCH', `/api/inquiries/${i.id}`, { status: 'read' }), 'عُلّم كمقروء', reload)}>تعليم كمقروء</button>}
          </div>))}</div>
      )}
    </div>
  );
}

function Reports({ currency }: { currency: string }) {
  const { data, error, loading } = useLoad(() => api('GET', '/api/reports/summary'));
  if (loading) return <Loading />; if (error || !data) return <ErrorBox msg={error} />;
  const cycles = data.cycles as Row[];
  const totals = cycles.reduce((acc, c) => ({
    cost: acc.cost + c.economics.totalCostMinor, revenue: acc.revenue + c.economics.revenueMinor, profit: acc.profit + c.economics.profitMinor,
  }), { cost: 0, revenue: 0, profit: 0 });
  return (
    <div className="report">
      <h1>تقارير الموسم</h1>
      <div className="row-actions no-print">
        <button className="btn primary" onClick={() => act(() => downloadCsv('/api/reports/season.csv', 'mawsim-season.csv'), 'نُزّل تقرير الموسم')}>⬇ أرباح وخسائر الدورات CSV</button>
        <button className="btn" onClick={() => act(() => downloadCsv('/api/reports/sales.csv', 'mawsim-sales.csv'), 'نُزّل تقرير المبيعات')}>⬇ المبيعات والمشترون CSV</button>
        <button className="btn" onClick={() => window.print()}>🖨️ طباعة ملخص الموسم</button>
      </div>
      <div className="card">
        <h3>ملخص الموسم — {(data.farm as Row)?.name}</h3>
        {cycles.length === 0 ? <Empty msg="لا دورات بعد" /> : (
          <table className="table"><thead><tr><th>المحصول</th><th>الحقل</th><th>دونم</th><th>الكلفة</th><th>كلفة/دونم</th><th>الحصاد كغ</th><th>الإيراد</th><th>الربح</th><th>الهامش</th><th>تعادل/كغ</th></tr></thead>
            <tbody>{cycles.map((c) => <tr key={c.id}><td>{c.cropNameAr}</td><td>{c.fieldName}</td><td>{c.area_dunum}</td>
              <td>{money(c.economics.totalCostMinor, currency)}</td><td>{money(c.economics.costPerDunumMinor, currency)}</td>
              <td>{c.economics.harvestKg}</td><td>{money(c.economics.revenueMinor, currency)}</td>
              <td className={c.economics.profitMinor >= 0 ? 'pos' : 'neg'}>{money(c.economics.profitMinor, currency)}</td>
              <td>{c.economics.marginPct === null ? '—' : `${c.economics.marginPct}%`}</td>
              <td>{c.economics.breakEvenPricePerKgMinor === null ? '—' : money(c.economics.breakEvenPricePerKgMinor, currency)}</td></tr>)}
              <tr className="total-row"><td colSpan={3}>المجموع</td><td>{money(totals.cost, currency)}</td><td></td><td></td>
                <td>{money(totals.revenue, currency)}</td><td className={totals.profit >= 0 ? 'pos' : 'neg'}>{money(totals.profit, currency)}</td><td></td><td></td></tr>
            </tbody></table>
        )}
        <h4>المصاريف حسب الفئة</h4>
        {(data.costsByCategory as Row[]).length === 0 ? <p className="muted">لا مصاريف مسجلة</p> :
          (data.costsByCategory as Row[]).map((x, i) => <p key={i}>{EXP_CATS[x.category] ?? x.category}: {money(x.total, currency)}</p>)}
      </div>
    </div>
  );
}

function Settings({ farm }: { farm: Row }) {
  const [form, setForm] = useState({ name: farm?.name ?? '', slug: farm?.slug ?? '', village: farm?.village ?? '', currency: farm?.currency ?? 'ILS' });
  const qr = useLoad(() => api('GET', '/api/farm/qr'));
  const audit = useLoad(() => api('GET', '/api/audit'));
  const notifications = useLoad(() => api('GET', '/api/notifications'));
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <div>
      <h1>إعدادات المزرعة</h1>
      <form className="card form-grid" onSubmit={(e) => { e.preventDefault(); act(() => api('PUT', '/api/farm', form), 'حُفظت الإعدادات — حدّث الصفحة لرؤية الاسم الجديد'); }}>
        <F label="اسم المزرعة"><input value={form.name} onChange={set('name')} /></F>
        <F label="رابط الصفحة العامة (لاتيني)"><input dir="ltr" value={form.slug} onChange={set('slug')} /></F>
        <F label="القرية / المدينة"><input value={form.village} onChange={set('village')} /></F>
        <F label="العملة"><select value={form.currency} onChange={set('currency')}>
          <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option><option value="USD">دولار $</option>
          <option value="EUR">يورو €</option><option value="EGP">جنيه مصري</option><option value="SYP">ليرة سورية</option><option value="LBP">ليرة لبنانية</option>
        </select></F>
        <button className="btn primary">حفظ</button>
      </form>
      <div className="card">
        <h3>صفحتك العامة للمشترين</h3>
        {qr.loading ? <Loading /> : qr.data ? <>
          <p dir="ltr"><a href={qr.data.url as string} target="_blank" rel="noreferrer">{qr.data.url as string}</a></p>
          <img src={qr.data.qr as string} alt="QR" width={160} height={160} />
          <p className="muted small">اطبع رمز QR وضعه على صناديق المحصول — يعرض المتاح ويستقبل طلبات الشراء فقط.</p>
        </> : <ErrorBox msg={qr.error} />}
      </div>
      <div className="two-col">
        <div className="card"><h3>سجل الإشعارات</h3>
          {notifications.loading ? <Loading /> : ((notifications.data?.notifications ?? []) as Row[]).length === 0 ? <Empty msg="لا إشعارات" /> :
            ((notifications.data!.notifications) as Row[]).slice(0, 15).map((n) => <p key={n.id} className="small">{n.message} <span className="muted">({n.channel})</span></p>)}</div>
        <div className="card"><h3>سجل التدقيق</h3>
          {audit.loading ? <Loading /> : ((audit.data?.audit ?? []) as Row[]).length === 0 ? <Empty msg="لا سجل" /> :
            ((audit.data!.audit) as Row[]).slice(0, 15).map((a) => <p key={a.id} className="small" dir="ltr">{a.action} {a.entity}#{a.entity_id ?? ''} {a.detail}</p>)}</div>
      </div>
    </div>
  );
}
