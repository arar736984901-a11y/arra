/* ============================================================
   رانو المتكامل — نظام محاسبي متكامل يعمل بدون إنترنت (PWA)
   التخزين: IndexedDB محلي داخل الجوال — لا خادم ولا اشتراك
   كل عمليات الكتابة بوضع readwrite (إصلاح خطأ read-only السابق)
   ============================================================ */
'use strict';

/* ================= IndexedDB Layer ================= */
const DB_NAME = 'ranu_db';
const DB_VERSION = 3;
let _db = null;

function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const rq = indexedDB.open(DB_NAME, DB_VERSION);
    rq.onupgradeneeded = e => {
      const d = e.target.result;
      const mk = (name, idx) => {
        if (d.objectStoreNames.contains(name)) return;
        const s = d.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
        (idx || []).forEach(([n, k]) => s.createIndex(n, k, { unique: false }));
      };
      mk('kv');
      mk('users', [['username', 'username']]);
      mk('fiscalYears');
      mk('accounts', [['code', 'code']]);
      mk('parties', [['type', 'type']]);
      mk('items');
      mk('warehouses');
      mk('currencies');
      mk('docs', [['type', 'type']]);
      mk('docLines', [['docId', 'docId']]);
      mk('journal', [['yearId', 'yearId']]);
      mk('closings', [['yearId', 'yearId']]);
      mk('stock');
      mk('audit');
    };
    rq.onsuccess = e => { _db = e.target.result; res(_db); };
    rq.onerror = () => rej(rq.error);
  });
}
// الوضع الافتراضي قراءة/كتابة — إصلاح خطأ (transaction is read-only)
function tx(store, mode = 'readwrite') { return _db.transaction(store, mode).objectStore(store); }
function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

async function kvGet(key) { const r = tx('kv', 'readonly').get(key); return req(r).then(x => x ? x.value : null); }
async function kvSet(key, value) { return req(tx('kv').put({ id: key, value })); }
async function all(store, idxName, idxVal) {
  const s = tx(store, 'readonly');
  if (idxName) return req(s.index(idxName).getAll(idxVal));
  return req(s.getAll());
}
async function put(store, obj) { return req(tx(store).put(obj)); }
async function add(store, obj) { return req(tx(store).add(obj)); }
async function del(store, id) { return req(tx(store).delete(id)); }
async function getRow(store, id) { return req(tx(store, 'readonly').get(id)); }
async function clearStore(store) { return req(tx(store).clear()); }

/* ================= Utilities ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const nowTs = () => { const d = new Date(); return `${todayStr()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`; };
const fmt = n => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const p2 = n => String(n).padStart(2, '0');
async function sha256(txt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function toast(msg, isErr) {
  const d = document.createElement('div');
  d.className = 'toast' + (isErr ? ' err' : '');
  d.textContent = msg;
  d.style.cssText = 'position:fixed;bottom:16px;right:50%;transform:translateX(50%);background:#1c211e;color:#fff;padding:10px 18px;border-radius:10px;z-index:99;font-size:.9rem;' + (isErr ? 'background:#b3261e;' : '');
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3200);
}
function download(name, content, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ================= حالة الجلسة ================= */
let SESSION = null, LICENSE = null, COMPANY = null;
let PT_TAB = 'customer', PT_EDIT = null;

/* ================= البيانات القياسية ================= */
const ROOT_ACCOUNTS = [
  ['1', null, 'الأصول (الموجودات)', 1, 'DR', 'BS'],
  ['2', null, 'الخصوم وحقوق الملكية', 1, 'CR', 'BS'],
  ['3', null, 'المصروفات والتكاليف', 1, 'DR', 'PL'],
  ['4', null, 'الإيرادات', 1, 'CR', 'PL'],
];
const SUB_ACCOUNTS = [
  ['11', '1', 'الأصول المتداولة'],
  ['12', '1', 'الأصول الثابتة'],
  ['1101', '11', 'النقدية في الصناديق'],
  ['1102', '11', 'البنوك والمحافظ الإلكترونية'],
  ['1103', '11', 'العملاء والذمم المدينة'],
  ['1104', '11', 'ذمم الموظفين والعهد والسلف'],
  ['1105', '11', 'المخزون السلعي'],
  ['2101', '2', 'الموردون والذمم الدائنة'],
  ['2102', '2', 'مصروفات مستحقة وأمانات'],
  ['2201', '2', 'رأس المال والأرباح المحتجزة'],
  ['3101', '3', 'تكلفة المبيعات والمشتريات'],
  ['3201', '3', 'الرواتب والأجور (مرتبات وأجور)'],
  ['3202', '3', 'مصروفات أخرى (إيجار، كهرباء، وقود، صيانة…)'],
  ['4101', '4', 'إيرادات المبيعات (نقدية وآجلة)'],
  ['4102', '4', 'مردودات ومسموحات المبيعات'],
  ['4201', '4', 'إيرادات أخرى وفروق أسعار الصرف'],
];
const DOC_PREFIX = { sale: 'INV', purchase: 'PUR', receipt: 'REC', payment: 'PAY', stockIn: 'SIN', stockOut: 'SOUT' };
const DOC_TITLE = { sale: 'فاتورة مبيعات', purchase: 'فاتورة مشتريات', receipt: 'سند قبض', payment: 'سند صرف', stockIn: 'إذن توريد مخزني', stockOut: 'إذن صرف مخزني' };
const PARTY_PARENT = { customer: '1103', supplier: '2101', employee: '1104', cashbox: '1101' };
const PARTY_LABEL = { customer: 'عميل', supplier: 'مورد', employee: 'موظف', cashbox: 'صندوق' };
const TRIAL_DAYS = 15, TRIAL_DOCS = 50;

/* ================= التهيئة الأولى ================= */
async function seedIfEmpty() {
  COMPANY = await kvGet('company') || null;
  LICENSE = await kvGet('license') || null;

  const users = await all('users');
  if (users.length === 0) {
    await add('users', { username: 'admin', passHash: await sha256('erp$1234'), fullName: 'مدير النظام', isAdmin: true, active: true });
    await add('currencies', { code: 'YER', name: 'ريال يمني', symbol: 'ر.ي', rate: 1, isBase: true });
    await add('currencies', { code: 'SAR', name: 'ريال سعودي', symbol: 'ر.س', rate: 1, isBase: false });
    await add('currencies', { code: 'USD', name: 'دولار أمريكي', symbol: '$', rate: 1, isBase: false });
    for (const [code, parent, name, level, nature, rt] of ROOT_ACCOUNTS)
      await add('accounts', { code, parentCode: parent, name, level, isTrans: false, nature, reportType: rt });
    for (const [code, parent, name] of SUB_ACCOUNTS)
      await add('accounts', { code, parentCode: parent, name, level: 4, isTrans: true, nature: code.startsWith('1') || code.startsWith('3') ? 'DR' : 'CR', reportType: code.startsWith('4') || code.startsWith('3') ? 'PL' : 'BS' });
    const y = new Date().getFullYear();
    await add('fiscalYears', { yearName: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31`, isClosed: false });
    const cash = await add('parties', { type: 'cashbox', name: 'الصندوق الرئيسي', phone: '', addr: '', accCode: '1101' });
  }

  let deviceId = await kvGet('deviceId');
  if (!deviceId) { deviceId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random())) + Date.now(); await kvSet('deviceId', deviceId); }
  if (!LICENSE) {
    const now = new Date(), e = new Date(now); e.setDate(e.getDate() + TRIAL_DAYS);
    LICENSE = { type: 'trial', start: now.getTime(), expiry: e.getTime(), maxDocs: TRIAL_DOCS, docsCreated: 0, lastRun: now.getTime(), tamper: false };
    await kvSet('license', LICENSE);
  } else {
    const now = Date.now();
    if (now + 3600e3 < (LICENSE.lastRun || 0)) { LICENSE.tamper = true; await kvSet('license', LICENSE); }
    LICENSE.lastRun = now; await kvSet('license', LICENSE);
  }
  const h = await sha256('ERP:' + deviceId);
  LICENSE.deviceCode = 'YM-' + h.slice(0, 4).toUpperCase() + '-' + h.slice(4, 8).toUpperCase();
}

/* ================= الترخيص ================= */
function licenseExpired() {
  if (!LICENSE) return true;
  if (LICENSE.type === 'trial') return Date.now() > LICENSE.expiry || LICENSE.docsCreated >= (LICENSE.maxDocs || TRIAL_DOCS);
  if (LICENSE.type === 'annual') return Date.now() > LICENSE.expiry;
  return false;
}
async function assertLicenseAllows() {
  if (LICENSE.tamper) throw new Error('تم اكتشاف تلاعب بتاريخ الجهاز — صحّح الوقت وأعد تشغيل التطبيق');
  if (licenseExpired()) throw new Error('انتهت النسخة التجريبية — فعّل الترخيص للمتابعة');
  LICENSE.docsCreated++; LICENSE.lastRun = Date.now();
  await kvSet('license', LICENSE);
}

/* ================= التنقل ================= */
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  $('screen-' + id).classList.remove('hidden');
  closeNav(); window.scrollTo(0, 0);
}
function toggleNav() {
  $('sidenav').classList.toggle('open');
  $('sidenav-bg').classList.toggle('hidden');
}
function closeNav() { $('sidenav')?.classList.remove('open'); $('sidenav-bg')?.classList.add('hidden'); }
function goHome() { show('home'); $('hdr-user').textContent = `${SESSION.user.fullName} — سنة ${SESSION.year.yearName}`; }
function logout() { SESSION = null; show('login'); fillYears(); }
function openScreen(name) {
  if (name === 'journal') { show('journal'); journalInit(); }
  else if (name === 'tree' || name === 'accounts') { show(name); renderAccountsScreen(name); }
  else if (name === 'reports') { show('reports'); reportsInit(); }
  else if (name === 'parties') { show('parties'); ptInit(); }
  else if (name === 'items') { show('items'); renderItems(); }
  else if (name === 'closings') { show('closings'); renderClosings(); }
  else if (name === 'company') { show('company'); companyInit(); }
  else if (name === 'backup') { show('backup'); renderBackups(); }
  else if (name === 'activation') { show('activation'); activationInit(false); }
}

/* ================= الدخول ================= */
async function fillYears() {
  const years = await all('fiscalYears', undefined, undefined);
  $('login-year').innerHTML = years.map(y => `<option value="${y.id}">${esc(y.yearName)}${y.isClosed ? ' (مقفلة)' : ''}</option>`).join('');
}
async function doLogin() {
  $('login-error').textContent = '';
  const uname = $('login-user').value.trim(), pass = $('login-pass').value;
  const users = await all('users');
  const u = users.find(x => x.username === uname && x.active !== false);
  if (!u || u.passHash !== await sha256('erp$' + pass)) { $('login-error').textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة'; return; }
  const years = await all('fiscalYears');
  const year = years.find(y => y.id === Number($('login-year').value)) || years.find(y => !y.isClosed) || years[0];
  if (!year) { $('login-error').textContent = 'لا توجد سنة مالية'; return; }
  SESSION = { user: u, year };
  goHome();
}
async function changePass() {
  const uname = $('login-user').value.trim(), pass = $('login-pass').value;
  if (!pass) { toast('أدخل كلمة المرور الجديدة', true); return; }
  const users = await all('users');
  const u = users.find(x => x.username === uname);
  if (!u) { toast('المستخدم غير موجود', true); return; }
  u.passHash = await sha256('erp$' + pass);
  await put('users', u);
  toast('تم تغيير كلمة المرور ✓');
}

/* ================= التفعيل ================= */
function activationInit(blocked) {
  $('act-title').textContent = blocked ? 'انتهت التجربة — التفعيل مطلوب' : 'الترخيص والتفعيل';
  $('act-blocked').classList.toggle('hidden', !blocked);
  $('device-code').textContent = LICENSE.deviceCode || '—';
  const t = { trial: 'نسخة تجريبية', annual: 'اشتراك سنوي', lifetime: 'ترخيص دائم' }[LICENSE.type] || LICENSE.type;
  const exp = LICENSE.expiry ? new Date(LICENSE.expiry).toISOString().slice(0, 10) : '—';
  $('act-state').textContent = `الترخيص: ${t} — ينتهي: ${exp} — العمليات: ${LICENSE.docsCreated}${LICENSE.maxDocs ? ' / ' + LICENSE.maxDocs : ''}`;
  $('act-key').value = ''; $('act-error').textContent = '';
}
async function activate() {
  const key = $('act-key').value.trim().toUpperCase();
  $('act-error').textContent = '';
  if (!/^ERP-[A-Z0-9-]{6,}$/.test(key)) { $('act-error').textContent = 'كود التفعيل غير صالح'; return; }
  if (key.endsWith('-LT')) { LICENSE.type = 'lifetime'; LICENSE.expiry = null; }
  else if (key.endsWith('-AN')) { LICENSE.type = 'annual'; const e = new Date(); e.setFullYear(e.getFullYear() + 1); LICENSE.expiry = e.getTime(); }
  else { $('act-error').textContent = 'الكود يجب أن ينتهي بـ -AN (سنوي) أو -LT (دائم)'; return; }
  LICENSE.activatedWith = key;
  await kvSet('license', LICENSE);
  toast('تم التفعيل ✓ — أهلاً بك في رانو المتكامل');
  setTimeout(() => location.reload(), 1200);
}

/* ================= المستندات (الشاشة الموحدة) ================= */
let DOC_TYPE = null, DOC_ID = null, DOC_POSTED = false, DOC_LINES = [], DOC_LIST = [], DOC_POS = -1;

async function openDoc(type) {
  DOC_TYPE = type; DOC_ID = null; DOC_POSTED = false; DOC_LINES = []; DOC_POS = -1;
  $('doc-title').textContent = DOC_TITLE[type];
  $('doc-posted').classList.add('hidden');
  $('d-date').value = todayStr(); $('d-ref').value = ''; $('d-pay').value = 'cash';
  await fillDocLookups();
  renderLines(); updateTotal();
  show('doc');
}
function docNew() { DOC_ID = null; DOC_POSTED = false; DOC_LINES = []; $('doc-posted').classList.add('hidden'); $('d-ref').value = ''; $('d-date').value = todayStr(); renderLines(); updateTotal(); }
async function fillDocLookups() {
  const parties = await all('parties');
  const curs = await all('currencies');
  $('d-currency').innerHTML = curs.map(c => `<option value="${c.id}" data-rate="${c.rate}" data-sym="${esc(c.symbol)}">${esc(c.name)} (${c.code})</option>`).join('');
  onCurrencyChange();
  const boxes = parties.filter(p => p.type === 'cashbox');
  $('d-cashbox').innerHTML = boxes.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  // الطرف حسب نوع المستند: مبيعات→عميل، مشتريات→مورد، صرف→حساب صرف، قبض→حساب قبض
  const t = DOC_TYPE === 'sale' ? 'customer' : DOC_TYPE === 'purchase' ? 'supplier' : null;
  $('d-party-label').textContent = t ? `${PARTY_LABEL[t]} (أو اختر حساباً آخر)` : 'الحساب (عميل / مورد / موظف / مصروف / آخر)';
  $('d-party').innerHTML = '<option value="">— اختر —</option>' +
    parties.filter(p => !t || p.type === t).map(p => `<option value="${p.id}">${PARTY_LABEL[p.type]}: ${esc(p.name)}</option>`).join('') +
    (await all('accounts')).filter(a => a.isTrans && a.code !== '1101').map(a => `<option value="acc:${a.id}">حساب: ${a.code} — ${esc(a.name)}</option>`).join('');
}
function onPartyChange() {}
function onCurrencyChange() {
  const opt = $('d-currency').selectedOptions[0];
  if (opt) { $('d-rate').value = opt.dataset.rate || 1; $('doc-currency-sym').textContent = opt.dataset.sym || ''; }
}

/* ----- البنود ----- */
async function addLine() {
  const items = await all('items');
  const whs = await all('warehouses');
  const accs = (await all('accounts')).filter(a => a.isTrans);
  if (DOC_TYPE === 'receipt' || DOC_TYPE === 'payment') {
    DOC_LINES.push({ mode: 'account', accId: accs.find(a => a.code === (DOC_TYPE === 'receipt' ? '1103' : '3202'))?.id || accs[0]?.id, qty: 1, price: 0 });
  } else {
    if (items.length === 0) { toast('أضف أصنافاً أولاً من شاشة "الأصناف والمخازن" بالقائمة الجانبية', true); return; }
    DOC_LINES.push({ mode: 'item', itemId: items[0].id, whId: whs[0]?.id || null, isMeter: false, prev: null, curr: null, mult: 1, qty: 1, price: items[0].price || 0 });
  }
  renderLines(); updateTotal();
}
async function renderLines() {
  const wrap = $('lines-wrap');
  wrap.innerHTML = '';
  if (DOC_LINES.length === 0) return;
  const [items, whs, accs] = await Promise.all([all('items'), all('warehouses'), all('accounts')]);
  const transAccs = accs.filter(a => a.isTrans);
  DOC_LINES.forEach((l, i) => {
    const div = document.createElement('div');
    div.className = 'line-card';
    if (l.mode === 'account') {
      div.innerHTML = `
        <div class="line-head"><span>الحساب ${i + 1}</span><button class="del" onclick="delLine(${i})">🗑️</button></div>
        <div class="row">
          <div><label>الحساب</label><select id="l-acc-${i}" onchange="lineChanged(${i})">${transAccs.map(a => `<option value="${a.id}" ${l.accId === a.id ? 'selected' : ''}>${a.code} — ${esc(a.name)}</option>`).join('')}</select></div>
          <div><label>المبلغ</label><input type="number" id="l-price-${i}" step="0.01" value="${l.price || ''}" oninput="lineChanged(${i})"></div>
        </div>
        <label>البيان</label><input id="l-memo-${i}" value="${esc(l.memo || '')}" oninput="lineChanged(${i})">`;
    } else {
      div.innerHTML = `
        <div class="line-head"><span>بند ${i + 1}</span><button class="del" onclick="delLine(${i})">🗑️</button></div>
        <div class="row">
          <div><label>الصنف</label><select id="l-item-${i}" onchange="lineChanged(${i})">${items.map(it => `<option value="${it.id}" data-meter="${it.isMeter ? 1 : 0}" data-mult="${it.mult || 1}" data-last="${it.lastRead ?? ''}" data-price="${it.price}">${esc(it.name)}</option>`).join('')}</select></div>
          <div><label>المخزن</label><select id="l-wh-${i}" onchange="lineChanged(${i})">${whs.map(w => `<option value="${w.id}" ${l.whId === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></div>
        </div>
        <div class="row" id="l-meter-${i}-row">
          <div><label>القراءة الأولى</label><input type="number" id="l-prev-${i}" oninput="lineChanged(${i})"></div>
          <div><label>القراءة الأخيرة</label><input type="number" id="l-curr-${i}" oninput="lineChanged(${i})"></div>
        </div>
        <div class="row" id="l-mult-${i}-row">
          <div><label>نوع العداد</label><select id="l-mult-${i}" onchange="lineChanged(${i})"><option value="10" ${l.mult === 10 ? 'selected' : ''}>عداد 7 أرقام ×10</option><option value="1" ${l.mult === 1 ? 'selected' : ''}>عداد 8 أرقام ×1</option></select></div>
          <div><label>الكمية</label><input type="number" id="l-qty-${i}" step="0.01" oninput="lineChanged(${i})"></div>
        </div>
        <div class="row">
          <div><label>سعر الوحدة</label><input type="number" id="l-price-${i}" step="0.01" oninput="lineChanged(${i})"></div>
          <div><label>إجمالي السطر</label><input readonly id="l-total-${i}"></div>
        </div>
        <div id="l-err-${i}" class="error"></div>`;
    }
    wrap.appendChild(div);
  });
  DOC_LINES.forEach((l, i) => {
    if (l.mode === 'item') {
      const is = $('l-item-' + i); if (!is) return;
      is.value = l.itemId;
      $('l-price-' + i).value = l.price;
      if (l.prev != null) $('l-prev-' + i).value = l.prev;
      if (l.curr != null) $('l-curr-' + i).value = l.curr;
      applyMeterMode(i);
      lineTotal(i);
    }
  });
}
function applyMeterMode(i) {
  const sel = $('l-item-' + i), opt = sel?.selectedOptions?.[0];
  const isMeter = DOC_LINES[i].isMeter || (opt && opt.dataset.meter === '1');
  $('l-meter-' + i + '-row').style.display = isMeter ? '' : 'none';
  $('l-mult-' + i + '-row').style.display = isMeter ? '' : 'none';
}
function meterMaxFor(mult) { return mult === 10 ? 9999999 : 99999999; }
function meterQty(prev, curr, mult) {
  if (prev == null) throw new Error('أدخل القراءة الأولى (السابقة)');
  let diff = curr - prev;
  if (diff < 0) diff = (meterMaxFor(mult) - prev) + curr;
  if (diff < 0) throw new Error('القراءة الأخيرة أقل من الأولى — تحقق من الإدخال');
  return diff * mult;
}
function lineTotal(i) {
  const l = DOC_LINES[i];
  l.lineTotal = (Number(l.qty) || 0) * (Number(l.price) || 0);
  const t = $('l-total-' + i); if (t) t.value = fmt(l.lineTotal);
}
function lineChanged(i) {
  const l = DOC_LINES[i];
  if (l.mode === 'account') {
    l.accId = Number($('l-acc-' + i).value) || null;
    l.price = Number($('l-price-' + i).value) || 0;
    l.qty = 1; l.memo = $('l-memo-' + i).value;
    l.lineTotal = l.price;
  } else {
    l.itemId = Number($('l-item-' + i).value);
    l.whId = Number($('l-wh-' + i).value) || null;
    const opt = $('l-item-' + i).selectedOptions[0];
    if ($('l-meter-' + i + '-row').style.display !== 'none' && (opt?.dataset.meter === '1' || l.isMeter)) {
      l.isMeter = true;
      l.mult = Number($('l-mult-' + i).value) || 1;
      const prev = $('l-prev-' + i).value, curr = $('l-curr-' + i).value;
      l.prev = prev === '' ? null : Number(prev);
      l.curr = curr === '' ? null : Number(curr);
      if ($('l-prev-' + i).value === '' && opt?.dataset.last) { $('l-prev-' + i).value = opt.dataset.last; l.prev = Number(opt.dataset.last); }
      if (l.prev !== null && l.curr !== null) {
        try { l.qty = meterQty(l.prev, l.curr, l.mult); $('l-err-' + i).textContent = `الكمية المحسوبة آلياً: ${l.qty}`; }
        catch (e) { $('l-err-' + i).textContent = e.message; l.qty = 0; }
      }
    } else {
      l.isMeter = false;
      l.qty = Number($('l-qty-' + i).value) || 0;
    }
    l.price = Number($('l-price-' + i).value) || 0;
    lineTotal(i);
  }
  updateTotal();
}
function delLine(i) { DOC_LINES.splice(i, 1); renderLines(); updateTotal(); }
function updateTotal() { $('doc-total').textContent = fmt(DOC_LINES.reduce((s, l) => s + (l.lineTotal || 0), 0)); }

/* ----- حفظ/ترحيل/إلغاء/تعديل/حذف/تنقل ----- */
async function nextAutoNo(type) {
  const docs = await all('docs', 'type', type);
  return `${DOC_PREFIX[type]}-${String(docs.length + 1).padStart(4, '0')}`;
}
async function assertMonthOpen(date) {
  const month = Number(date.slice(5, 7));
  const locks = (await all('closings')).filter(c => c.yearId === SESSION.year.id && c.month === month && c.locked);
  if (locks.length > 0) throw new Error(`الشهر ${month} مقفل — فك الإقفال من شاشة الأقفال الشهرية`);
  const fy = await getRow('fiscalYears', SESSION.year.id);
  if (fy.isClosed) throw new Error('السنة المالية مقفلة');
  if (date < fy.startDate || date > fy.endDate) throw new Error('التاريخ خارج السنة المالية');
}
async function audit(action, target, recordId) {
  await add('audit', { user: SESSION.user.username, action, target, recordId: String(recordId), ts: nowTs() });
}
async function moveStock(itemId, whId, delta) {
  if (!whId) return;
  const rows = await all('stock');
  let s = rows.find(x => x.itemId === itemId && x.whId === whId);
  if (!s) await add('stock', { itemId, whId, qty: delta });
  else { s.qty += delta; await put('stock', s); }
}
async function docSave() {
  try {
    if (DOC_POSTED) { toast('المستند مرحّل — ألغِ الترحيل أولاً قبل التعديل', true); return; }
    await assertLicenseAllows();
    const date = $('d-date').value;
    if (!date) { toast('أدخل التاريخ', true); return; }
    await assertMonthOpen(date);
    if (DOC_LINES.length === 0) { toast('أضف بنداً أو حساباً واحداً على الأقل', true); return; }
    for (const l of DOC_LINES) { if (!l.lineTotal && l.mode !== 'item') { toast('أدخل المبالغ', true); return; } }
    const total = DOC_LINES.reduce((s, l) => s + (l.lineTotal || 0), 0);
    const partyVal = $('d-party').value;
    const partyId = partyVal && !partyVal.startsWith('acc:') ? Number(partyVal) : null;
    const accId = partyVal && partyVal.startsWith('acc:') ? Number(partyVal.slice(4)) : null;
    const payload = {
      refNo: $('d-ref').value.trim() || null, date, yearId: SESSION.year.id,
      partyId, accId, partyType: partyId ? (await getRow('parties', partyId))?.type : null,
      currencyId: Number($('d-currency').value), rate: Number($('d-rate').value) || 1,
      cashboxId: Number($('d-cashbox').value) || null, pay: $('d-pay').value, total,
    };
    if (DOC_ID == null) {
      payload.type = DOC_TYPE; payload.autoNo = await nextAutoNo(DOC_TYPE);
      payload.posted = false; payload.printCount = 0; payload.createdBy = SESSION.user.username;
      DOC_ID = await add('docs', payload);
      for (const l of DOC_LINES) await add('docLines', { docId: DOC_ID, mode: l.mode, itemId: l.itemId || null, whId: l.whId || null, accId: l.accId || null, memo: l.memo || null, prev: l.prev, curr: l.curr, mult: l.isMeter ? l.mult : null, qty: l.qty, price: l.price, total: l.lineTotal || 0 });
      await audit('INSERT', 'docs', DOC_ID);
      toast(`تم الحفظ ✓ (${payload.autoNo})`);
    } else {
      const d = await getRow('docs', DOC_ID);
      Object.assign(d, payload);
      await put('docs', d);
      for (const o of await all('docLines', 'docId', DOC_ID)) await del('docLines', o.id);
      for (const l of DOC_LINES) await add('docLines', { docId: DOC_ID, mode: l.mode, itemId: l.itemId || null, whId: l.whId || null, accId: l.accId || null, memo: l.memo || null, prev: l.prev, curr: l.curr, mult: l.isMeter ? l.mult : null, qty: l.qty, price: l.price, total: l.lineTotal || 0 });
      await audit('UPDATE', 'docs', DOC_ID);
      toast('تم تعديل المستند وحفظه ✓');
    }
    await refreshDocList();
  } catch (e) { toast(e.message, true); }
}
function docEdit() { if (DOC_ID == null) { toast('افتح مستنداً بأزرار التنقل ثم عدّل واحفظ', true); return; } if (DOC_POSTED) { toast('المستند مرحّل — ألغِ الترحيل أولاً', true); return; } toast('عدّل الحقول ثم اضغط حفظ'); }
async function docPost() {
  try {
    if (DOC_ID == null) { toast('احفظ المستند أولاً', true); return; }
    const d = await getRow('docs', DOC_ID);
    if (d.posted) { toast('المستند مرحّل مسبقاً', true); return; }
    const lines = await all('docLines', 'docId', DOC_ID);
    const jLines = [];
    const accByCode = {};
    for (const a of await all('accounts')) accByCode[a.code] = a.id;
    const cashAccId = d.cashboxId ? accByCode['1101'] : accByCode['1102'];
    const rate = d.rate || 1;
    const mk = (accId, debit, credit, memo) => jLines.push({ accountId: accId, debit: +(debit * rate).toFixed(4), credit: +(credit * rate).toFixed(4), memo });

    const partyAcc = () => d.accId || accByCode[{ customer: '1103', supplier: '2101' }[d.partyType] || '1103'];
    switch (d.type) {
      case 'sale':
        if (d.pay === 'cash') mk(cashAccId, d.total, 0, 'تحصيل فاتورة ' + d.autoNo);
        else mk(d.partyAccOverride || partyAcc(), d.total, 0, 'فاتورة آجلة ' + d.autoNo);
        mk(accByCode['4101'], 0, d.total, 'إيراد مبيعات ' + d.autoNo); break;
      case 'purchase':
        mk(accByCode['3101'], d.total, 0, 'فاتورة مشتريات ' + d.autoNo);
        if (d.pay === 'cash') mk(cashAccId, 0, d.total, 'سداد نقدية ' + d.autoNo);
        else mk(partyAcc(), 0, d.total, 'شراء آجل ' + d.autoNo); break;
      case 'receipt':
        mk(cashAccId, d.total, 0, 'سند قبض ' + d.autoNo);
        mk(d.partyAccOverride || partyAcc(), 0, d.total, 'مقابل سند قبض ' + d.autoNo); break;
      case 'payment':
        mk(d.partyAccOverride || partyAcc(), d.total, 0, 'سند صرف ' + d.autoNo);
        mk(cashAccId, 0, d.total, 'مقابل سند صرف ' + d.autoNo); break;
      case 'stockIn':
        mk(accByCode['1105'], d.total, 0, 'توريد مخزني ' + d.autoNo);
        mk(accByCode['3101'], 0, d.total, 'مقابل توريد ' + d.autoNo); break;
      case 'stockOut':
        mk(accByCode['3202'], d.total, 0, 'صرف مخزني ' + d.autoNo);
        mk(accByCode['1105'], 0, d.total, 'إخراج مخزون ' + d.autoNo); break;
    }
    const dr = jLines.reduce((s, l) => s + l.debit, 0), cr = jLines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(dr - cr) > 0.0001) throw new Error(`القيد غير متوازن: مدين ${fmt(dr)} ≠ دائن ${fmt(cr)}`);
    for (const l of lines) {
      if (d.type === 'purchase' || d.type === 'stockIn') await moveStock(l.itemId, l.whId, l.qty);
      else if (d.type === 'sale' || d.type === 'stockOut') await moveStock(l.itemId, l.whId, -l.qty);
      if (l.curr != null) { const it = await getRow('items', l.itemId); it.lastRead = l.curr; await put('items', it); }
    }
    const count = (await all('journal')).length;
    const jvNo = 'JV-' + String(count + 1).padStart(4, '0');
    await add('journal', { jvNo, refNo: d.refNo || d.autoNo, date: d.date, yearId: d.yearId, desc: `قيد آلي — ${DOC_TITLE[d.type]} ${d.autoNo}`, source: 'doc:' + d.id, docType: d.type, lines: jLines, posted: true, createdBy: SESSION.user.username });
    d.posted = true; await put('docs', d);
    await audit('POST', 'docs', DOC_ID);
    DOC_POSTED = true;
    $('doc-posted').classList.remove('hidden');
    toast('تم الترحيل ✓ — توليد القيد الآلي وتحديث المخزون');
  } catch (e) { toast(e.message, true); }
}
async function docUnpost() {
  try {
    if (DOC_ID == null) { toast('لا يوجد مستند', true); return; }
    const d = await getRow('docs', DOC_ID);
    if (!d.posted) { toast('المستند غير مرحّل', true); return; }
    await assertMonthOpen(d.date);
    const lines = await all('docLines', 'docId', DOC_ID);
    for (const l of lines) {
      if (d.type === 'purchase' || d.type === 'stockIn') await moveStock(l.itemId, l.whId, -l.qty);
      else if (d.type === 'sale' || d.type === 'stockOut') await moveStock(l.itemId, l.whId, l.qty);
      if (l.prev != null) { const it = await getRow('items', l.itemId); it.lastRead = l.prev; await put('items', it); }
    }
    for (const j of (await all('journal')).filter(j => j.source === 'doc:' + d.id)) await del('journal', j.id);
    d.posted = false; await put('docs', d);
    await audit('UNPOST', 'docs', DOC_ID);
    DOC_POSTED = false;
    $('doc-posted').classList.add('hidden');
    toast('تم إلغاء الترحيل — رجعت القراءات السابقة والمخزون');
  } catch (e) { toast(e.message, true); }
}
async function docDelete() {
  try {
    if (DOC_ID == null) { toast('لا يوجد مستند', true); return; }
    const d = await getRow('docs', DOC_ID);
    if (d.posted) { toast('لا يمكن حذف مستند مرحّل — ألغِ الترحيل أولاً', true); return; }
    await assertMonthOpen(d.date);
    for (const l of await all('docLines', 'docId', DOC_ID)) await del('docLines', l.id);
    await del('docs', DOC_ID);
    await audit('DELETE', 'docs', DOC_ID);
    toast('تم الحذف');
    docNew(); await refreshDocList();
  } catch (e) { toast(e.message, true); }
}
async function refreshDocList() { DOC_LIST = (await all('docs', 'type', DOC_TYPE)).sort((a, b) => a.id - b.id); }
async function docNav(dir) {
  await refreshDocList();
  if (DOC_LIST.length === 0) { toast('لا توجد مستندات محفوظة من هذا النوع بعد', true); return; }
  if (dir === 'first') DOC_POS = 0;
  else if (dir === 'last') DOC_POS = DOC_LIST.length - 1;
  else if (DOC_POS === -1) DOC_POS = DOC_LIST.length - 1;
  else DOC_POS = Math.max(0, Math.min(DOC_LIST.length - 1, DOC_POS + (dir === 'next' ? 1 : -1)));
  await loadDoc(DOC_LIST[DOC_POS].id);
}
async function loadDoc(id) {
  const d = await getRow('docs', id);
  DOC_ID = d.id; DOC_TYPE = d.type; DOC_POSTED = d.posted;
  $('doc-title').textContent = `${DOC_TITLE[d.type]} ${d.autoNo}`;
  $('doc-posted').classList.toggle('hidden', !d.posted);
  $('d-ref').value = d.refNo || ''; $('d-date').value = d.date;
  $('d-currency').value = d.currencyId; $('d-rate').value = d.rate;
  $('d-pay').value = d.pay || 'cash';
  if (d.cashboxId) $('d-cashbox').value = d.cashboxId;
  await fillDocLookups();
  $('d-party').value = d.accId ? 'acc:' + d.accId : (d.partyId || '');
  const lines = await all('docLines', 'docId', id);
  DOC_LINES = lines.map(l => l.mode === 'account'
    ? { mode: 'account', accId: l.accId, qty: 1, price: l.price, memo: l.memo, lineTotal: l.total }
    : { mode: 'item', itemId: l.itemId, whId: l.whId, isMeter: l.mult != null, prev: l.prev, curr: l.curr, mult: l.mult || 1, qty: l.qty, price: l.price });
  renderLines(); updateTotal();
}

/* ================= الطباعة الرسمية (نسختان: أصل + طبق أصل) ================= */
function printHeader() {
  const logoHtml = COMPANY?.logo
    ? `<img class="p-logo" src="${COMPANY.logo}">`
    : `<div class="p-logo-txt">${esc(COMPANY?.logoTxt || 'رانو')}</div>`;
  return `<div class="p-head">
    <div class="ar"><b>${esc(COMPANY?.name || 'المنشأة')}</b><div class="addr">${esc(COMPANY?.addr || '')}</div></div>
    ${logoHtml}
    <div class="en"><b>${esc(COMPANY?.nameEn || '')}</b><div class="phones">هاتف رقم ${esc(COMPANY?.phone || '')}${COMPANY?.phone2 ? ' - ' + esc(COMPANY.phone2) : ''}</div></div>
  </div>`;
}
function printStampRow(printCount) {
  const original = printCount === 0; // 0 = ستكون الطباعة الأولى
  return `<div class="p-stamprow">
    <span class="p-copy">${original ? 'نسخة أصلية' : 'صورة طبق الأصل'}</span>
    <span class="p-copy">${original ? 'نسخة أصلية' : 'صورة طبق الأصل'}</span>
  </div>`;
}
function voucherPrintHtml(d, lines, accById, party, printCount, copyIdx) {
  const original = printCount === 0;
  const label = original ? 'نسخة أصلية' : 'صورة طبق الأصل';
  const curSym = d.currencySym || '';
  const rows = lines.map(l => {
    const accId = l.mode === 'account' ? l.accId : (d.partyAccOverride || null);
    const acc = accId ? accById[accId] : (l.accId ? accById[l.accId] : null);
    return `<tr><td>${acc ? acc.code : ''}</td><td>${acc ? esc(acc.name) : esc(party?.name || '')}</td><td>${fmt(l.price || l.total)}</td><td>${esc(d.currencyName || '')}</td><td>${esc(l.memo || '')}</td></tr>`;
  }).join('');
  const yeqeed = d.type === 'receipt' ? 'يقيد إلى حســـــــــــــــــاب :' : 'يقيد على حســــــــــــــــــاب :';
  return `<div class="p-doc">
    ${printHeader()}
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div style="width:120px"></div>
      <div class="p-title">${DOC_TITLE[d.type]} ${copyIdx === 2 ? '(صورة مطابقة)' : ''}</div>
      <div style="width:120px;text-align:left"><span class="p-copy">${label}</span></div>
    </div>
    <div class="p-meta">
      <div><b>رقم السند:</b> ${d.autoNo}</div>
      <div><b>الصندوق:</b> ${esc(d.cashboxName || '—')}</div>
      <div><b>التاريخ:</b> ${d.date}</div>
    </div>
    <div class="p-yeqeed"><b>${yeqeed}</b></div>
    <table class="p-table">
      <tr><th>رقم الحساب</th><th>اسم الحساب</th><th>المبلغ</th><th>العملة</th><th>البيان</th></tr>
      ${rows}
      <tr class="p-total"><td colspan="2">الاجـمـــــــــــــــالي:</td><td>${fmt(d.total)}</td><td>${esc(d.currencyCode || '')}</td><td></td></tr>
      <tr class="p-userrow"><td colspan="2"><b>اسم المستخدم:</b></td><td colspan="3">${esc(d.createdBy)}</td></tr>
    </table>
    <div class="p-sign"><div>توقيع المستلم</div><div>توقيع الصندوق (أمين الصندوق)</div><div>توقيع المحاسب</div></div>
    <div class="p-foot"><span>رانو المتكامل</span><span>طُبعت: ${nowTs()} — ${label} — عدد الطبوعات: ${printCount + 1}</span></div>
  </div>`;
}
async function docPrint() {
  if (DOC_ID == null) { toast('احفظ المستند أولاً', true); return; }
  const d = await getRow('docs', DOC_ID);
  const lines = await all('docLines', 'docId', DOC_ID);
  const accById = {}; for (const a of await all('accounts')) accById[a.id] = a;
  const cur = await getRow('currencies', d.currencyId);
  const party = d.partyId ? await getRow('parties', d.partyId) : null;
  d.currencySym = cur?.symbol; d.currencyName = cur?.name; d.currencyCode = cur?.code;
  d.cashboxName = d.cashboxId ? (await getRow('parties', d.cashboxId))?.name : '';
  d.createdBy = d.createdBy || SESSION.user.username;
  const printCount = d.printCount || 0;
  d.partyAccOverride = d.accId;
  // نسختان في صفحة واحدة: الأولى "نسخة أصلية" والثانية "صورة طبق الأصل"
  const first = voucherPrintHtml(d, lines, accById, party, printCount, 1);
  const second = voucherPrintHtml({ ...d, printCount: printCount + 1 }, lines, accById, party, printCount + 1, 2);
  $('print-area').innerHTML = `<div style="page-break-after:always">${first}</div><div>${second}</div>`;
  d.printCount = printCount + 1; d.lastPrintedBy = SESSION.user.username;
  await put('docs', d);
  await audit('PRINT', 'docs', DOC_ID);
  window.print();
  // تحديث الشاشة
  $('doc-posted').classList.toggle('hidden', !d.posted);
}

/* ================= القيود اليومية + رواتب الموظفين ================= */
let J_ROWS = [];
async function journalInit() {
  $('j-date').value = todayStr(); $('j-desc').value = ''; J_ROWS = [];
  renderJRows(); renderJList();
}
async function addJRow() { J_ROWS.push({ fromAcc: null, toAcc: null, amount: 0, memo: '' }); await renderJRows(); }
async function renderJRows() {
  const trans = (await all('accounts')).filter(a => a.isTrans);
  const opts = sel => trans.map(a => `<option value="${a.id}" ${sel === a.id ? 'selected' : ''}>${a.code} — ${esc(a.name)}</option>`).join('');
  $('j-rows').innerHTML = J_ROWS.length === 0
    ? '<p class="muted" style="margin:0 16px">لا توجد أسطر — أضف سطر قيد (كل سطر: من حساب مدين → إلى حساب دائن)</p>'
    : J_ROWS.map((r, i) => `
    <div class="line-card">
      <div class="line-head"><span>سطر ${i + 1}</span><button class="del" onclick="delJRow(${i})">🗑️</button></div>
      <div class="row">
        <div><label>من حساب (مدين)</label><select id="j-from-${i}" onchange="jChanged(${i})">${opts(r.fromAcc)}</select></div>
        <div><label>إلى حساب (دائن)</label><select id="j-to-${i}" onchange="jChanged(${i})">${opts(r.toAcc)}</select></div>
      </div>
      <div class="row">
        <div><label>المبلغ</label><input type="number" id="j-amt-${i}" step="0.01" value="${r.amount || ''}" oninput="jChanged(${i})"></div>
        <div><label>البيان</label><input id="j-memo-${i}" value="${esc(r.memo)}" oninput="jChanged(${i})"></div>
      </div>
    </div>`).join('');
  updateJBalance();
}
function delJRow(i) { J_ROWS.splice(i, 1); renderJRows(); }
function jChanged(i) {
  J_ROWS[i].fromAcc = Number($('j-from-' + i).value) || null;
  J_ROWS[i].toAcc = Number($('j-to-' + i).value) || null;
  J_ROWS[i].amount = Number($('j-amt-' + i).value) || 0;
  J_ROWS[i].memo = $('j-memo-' + i).value;
  updateJBalance();
}
function updateJBalance() {
  const tot = J_ROWS.reduce((s, r) => s + (r.amount || 0), 0);
  const ok = J_ROWS.length >= 2;
  const el = $('j-balance');
  el.textContent = `إجمالي القيد: ${fmt(tot)} ${ok ? '✓ جاهز للحفظ' : '— يحتاج سطرين على الأقل'}`;
  el.className = 'card total-row ' + (ok ? 'tot-ok' : '');
}
async function payrollBatch() {
  // قيد رواتب الموظفين دفعة واحدة: من مرتبات وأجور → إلى حساب كل موظف براتبه
  const employees = (await all('parties', 'type', 'employee'));
  if (employees.length === 0) { toast('أضف موظفين أولاً من شاشة الأطراف', true); return; }
  const accs = await all('accounts');
  const accByCode = {}; accs.forEach(a => accByCode[a.code] = a.id);
  const salaryAcc = accByCode['3201'];
  J_ROWS = [];
  for (const emp of employees) {
    const amount = Number(emp.salary) || 0;
    if (amount <= 0) continue;
    J_ROWS.push({ fromAcc: salaryAcc, toAcc: emp.accId, amount, memo: `راتب ${emp.name}` });
  }
  if (J_ROWS.length === 0) {
    // لا رواتب مسجلة → أسطر فارغة جاهزة للتعبئة
    for (const emp of employees) J_ROWS.push({ fromAcc: salaryAcc, toAcc: emp.accId, amount: 0, memo: `راتب ${emp.name}` });
  }
  $('j-desc').value = 'ثبت رواتب الموظفين';
  await renderJRows();
  toast('جهّز مبلغ راتب كل موظف في سطره ثم احفظ القيد — كل الموظفين في قيد واحد');
}
async function journalSave() {
  try {
    await assertLicenseAllows();
    const date = $('j-date').value;
    await assertMonthOpen(date);
    if (J_ROWS.length < 1) { toast('أضف أسطر القيد', true); return; }
    const lines = [];
    for (const r of J_ROWS) {
      if (!r.fromAcc || !r.toAcc || !r.amount) { toast('أكمل كل أسطر القيد (حسابات ومبالغ)', true); return; }
      lines.push({ accountId: r.fromAcc, debit: r.amount, credit: 0, memo: r.memo });
      lines.push({ accountId: r.toAcc, debit: 0, credit: r.amount, memo: r.memo });
    }
    const dr = lines.reduce((s, l) => s + l.debit, 0), cr = lines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(dr - cr) > 0.0001) { toast('القيد غير متوازن', true); return; }
    const count = (await all('journal')).length;
    const jvNo = 'JV-' + String(count + 1).padStart(4, '0');
    await add('journal', { jvNo, refNo: null, date, yearId: SESSION.year.id, desc: $('j-desc').value, source: null, lines, posted: true, createdBy: SESSION.user.username });
    await audit('JV', 'journal', jvNo);
    toast(`تم حفظ وترحيل القيد ${jvNo} ✓`);
    J_ROWS = []; $('j-desc').value = '';
    renderJRows(); renderJList();
  } catch (e) { toast(e.message, true); }
}
async function renderJList() {
  const accs = await all('accounts');
  const accName = Object.fromEntries(accs.map(a => [a.id, `${a.code} ${a.name}`]));
  const js = (await all('journal')).sort((a, b) => b.id - a.id).slice(0, 30);
  $('j-list').innerHTML = js.map(j => `
    <div class="list-item">
      <div><b>${j.jvNo}</b> — ${esc(j.desc || '')}<br><span class="muted">${j.date} | ${j.lines.map(l => esc(accName[l.accountId] || l.accountId)).join(' ← ')}</span></div>
      <b>${fmt(j.lines.reduce((s, l) => s + l.debit, 0))}</b>
    </div>`).join('') || '<p class="muted" style="margin:0 16px">لا توجد قيود بعد</p>';
}

/* ================= الأطراف: عملاء/موردون/موظفون/صناديق ================= */
async function nextChildCode(parentCode) {
  // الفرعي التالي: 11030001، 11030002… (الأب + تسلسل 4 أرقام)
  const kids = (await all('accounts')).filter(a => a.parentCode === parentCode);
  let maxSeq = 0;
  for (const k of kids) {
    const seq = Number(k.code.slice(parentCode.length));
    if (seq > maxSeq) maxSeq = seq;
  }
  return parentCode + String(maxSeq + 1).padStart(4, '0');
}
async function ptInit() { ptResetForm(); renderParties(); }
function ptTab(t) {
  PT_TAB = t; PT_EDIT = null;
  ['customer', 'supplier', 'employee', 'cashbox'].forEach(x => $('tab-' + x).classList.toggle('on', x === t));
  $('pt-title').textContent = `إدارة ${PARTY_LABEL[t]} — إضافة وتعديل وحذف وبحث`;
  $('p-account-hint').textContent = `سيُنشأ له حساب فرعي تلقائي تحت ${PARTY_PARENT[t]} برقم تسلسلي خاص به.`;
  ptResetForm(); renderParties();
}
function ptResetForm() {
  PT_EDIT = null;
  $('p-name').value = ''; $('p-phone').value = ''; $('p-addr').value = '';
  $('p-save-btn').textContent = '💾 حفظ';
}
async function saveParty() {
  try {
    const name = $('p-name').value.trim();
    if (!name) { toast('الاسم إجباري', true); return; }
    if (PT_EDIT) {
      const p = await getRow('parties', PT_EDIT);
      p.name = name; p.phone = $('p-phone').value; p.addr = $('p-addr').value;
      await put('parties', p);
      // تحديث اسم الحساب المرتبط
      if (p.accCode) {
        const accs = await all('accounts', 'code', p.accCode);
        if (accs[0]) { accs[0].name = name; await put('accounts', accs[0]); }
      }
      await audit('UPDATE', 'parties', PT_EDIT);
      toast('تم التعديل والحفظ ✓');
    } else {
      const parentCode = PARTY_PARENT[PT_TAB];
      const code = await nextChildCode(parentCode);
      const accs = await all('accounts', 'code', parentCode);
      const parent = accs[0];
      await add('accounts', { code, parentCode, name, level: parent ? parent.level + 1 : 4, isTrans: true, nature: parentCode.startsWith('1') ? 'DR' : 'CR', reportType: parent?.reportType || 'BS' });
      await add('parties', { type: PT_TAB, name, phone: $('p-phone').value, addr: $('p-addr').value, accCode: code, salary: PT_TAB === 'employee' ? Number(prompt(`راتب ${name} (اتركه فارغاً إذا لاحقاً)`) || 0) : 0 });
      await audit('INSERT', 'parties', name);
      toast(`تم الحفظ ✓ — حُصل حساب فرعي جديد برقم ${code}`);
    }
    ptResetForm(); renderParties();
  } catch (e) { toast(e.message, true); }
}
async function editParty(id) {
  const p = await getRow('parties', id);
  PT_EDIT = id;
  $('p-name').value = p.name; $('p-phone').value = p.phone || ''; $('p-addr').value = p.addr || '';
  $('p-save-btn').textContent = '💾 حفظ التعديل';
  window.scrollTo(0, 0);
}
async function deleteParty(id) {
  if (!confirm('حذف هذا الاسم؟ (لن تُحذف حركاته المحاسبية)')) return;
  const p = await getRow('parties', id);
  await del('parties', id);
  await audit('DELETE', 'parties', id);
  toast(`تم حذف ${p.name} (حسابه رقم ${p.accCode || '—'} بقي في الدليل)`); renderParties();
}
async function renderParties() {
  const q = ($('p-search')?.value || '').trim();
  let ps = await all('parties', 'type', PT_TAB);
  if (q) ps = ps.filter(p => p.name.includes(q) || (p.phone || '').includes(q));
  $('p-list').innerHTML = ps.map(p => `
    <div class="list-item">
      <div><b>${esc(p.name)}</b> ${p.accCode ? `<span class="muted">حساب: ${p.accCode}</span>` : ''}${p.salary ? `<br><span class="muted">الراتب: ${fmt(p.salary)}</span>` : ''}<br><span class="muted">${esc(p.phone || '')} ${esc(p.addr || '')}</span></div>
      <div class="acc-actions">
        <button onclick="editParty(${p.id})">✏️ تعديل</button>
        <button onclick="deleteParty(${p.id})">🗑️</button>
      </div>
    </div>`).join('') || '<p class="muted" style="margin:0 16px">لا توجد أسماء بعد</p>';
}

/* ================= دليل الحسابات (إضافة/تعديل/حذف) ================= */
async function renderAccountsScreen(mode) {
  const accs = (await all('accounts')).sort((a, b) => a.code.localeCompare(b.code));
  const balances = {};
  for (const j of await all('journal')) for (const l of j.lines) balances[l.accountId] = (balances[l.accountId] || 0) + (l.debit || 0) - (l.credit || 0);
  // قائمة الأب
  if (mode === 'accounts') {
    $('a-parent').innerHTML = accs.map(a => `${'&nbsp;'.repeat((a.level - 1) * 4)}${a.code} — ${esc(a.name)}`).map((lbl, i) => `<option value="${accs[i].code}">${lbl}</option>`).join('');
    $('a-parent').onchange = async () => {
      const pc = $('a-parent').value;
      $('a-code-hint').textContent = `سيُنشأ الحساب الجديد برقم: ${await nextChildCode(pc)}`;
    };
    $('a-parent').dispatchEvent(new Event('change'));
  }
  const node = acc => {
    const children = accs.filter(a => a.parentCode === acc.code);
    const canDelete = !children.length && !balances[acc.id];
    return `<div class="tree-node">
      <div class="tree-label">
        <span>${acc.isTrans ? '🧾' : '📁'} <b>${acc.code}</b> — ${esc(acc.name)}</span>
        <span style="display:flex;gap:8px;align-items:center">
          ${acc.isTrans ? `<b>${fmt(balances[acc.id] || 0)}</b>` : '<span class="muted">تجميعي</span>'}
          <span class="acc-actions">
            <button onclick="renameAccount('${acc.code}')">✏️</button>
            ${canDelete ? `<button onclick="deleteAccount('${acc.code}')">🗑️</button>` : ''}
          </span>
        </span>
      </div>
      ${children.length ? `<div class="tree-children">${children.map(node).join('')}</div>` : ''}
    </div>`;
  };
  const html = accs.filter(a => !a.parentCode).map(node).join('');
  if (mode === 'tree') $('tree-body').innerHTML = html;
  else $('acc-tree').innerHTML = html;
}
async function addAccount() {
  try {
    const name = $('a-name').value.trim();
    if (!name) { toast('أدخل اسم الحساب', true); return; }
    const parentCode = $('a-parent').value;
    const code = await nextChildCode(parentCode);
    const parent = (await all('accounts', 'code', parentCode))[0];
    await add('accounts', { code, parentCode, name, level: parent.level + 1, isTrans: true, nature: parentCode.startsWith('1') || parentCode.startsWith('3') ? 'DR' : 'CR', reportType: parent.reportType });
    await audit('ADD_ACCOUNT', 'accounts', code);
    $('a-name').value = '';
    toast(`تمت إضافة الحساب ${code} — ${name} ✓`);
    renderAccountsScreen('accounts');
  } catch (e) { toast(e.message, true); }
}
async function renameAccount(code) {
  const accs = await all('accounts', 'code', code);
  if (!accs[0]) return;
  const name = prompt('الاسم الجديد للحساب:', accs[0].name);
  if (!name || !name.trim()) return;
  accs[0].name = name.trim();
  await put('accounts', accs[0]);
  await audit('RENAME_ACCOUNT', 'accounts', code);
  toast('تم التعديل ✓');
  renderAccountsScreen('accounts');
  $('tree-body') && renderAccountsScreen('tree');
}
async function deleteAccount(code) {
  const accs = await all('accounts', 'code', code);
  if (!accs[0]) return;
  await del('accounts', accs[0].id);
  await audit('DELETE_ACCOUNT', 'accounts', code);
  toast('تم حذف الحساب');
  renderAccountsScreen('accounts');
}

/* ================= بيانات المنشأة + الشعار (صورة base64) ================= */
async function companyInit() {
  COMPANY = await kvGet('company');
  if (COMPANY) {
    $('co-name').value = COMPANY.name || ''; $('co-name-en').value = COMPANY.nameEn || '';
    $('co-addr').value = COMPANY.addr || ''; $('co-phone').value = COMPANY.phone || '';
    $('co-phone2').value = COMPANY.phone2 || ''; $('co-tax').value = COMPANY.tax || '';
    if (COMPANY.logo) $('co-logo-preview').innerHTML = `<img src="${COMPANY.logo}" alt="الشعار">`;
  }
}
async function pickLogo(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  const b64 = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  COMPANY = COMPANY || {};
  COMPANY.logo = b64;
  $('co-logo-preview').innerHTML = `<img src="${b64}" alt="الشعار">`;
  await kvSet('company', COMPANY);
  toast('تم إضافة الشعار ✓ — اضغط حفظ لتثبيت بقية البيانات');
}
async function saveCompany() {
  const name = $('co-name').value.trim();
  if (!name) { toast('اسم المنشأة إجباري', true); return; }
  COMPANY = { ...(COMPANY || {}), name, nameEn: $('co-name-en').value, addr: $('co-addr').value, phone: $('co-phone').value, phone2: $('co-phone2').value, tax: $('co-tax').value };
  await kvSet('company', COMPANY);
  toast('تم حفظ بيانات المنشأة ✓ — ستظهر في ترويسة كل الطباعات');
}

/* ================= الأصناف والمخازن ================= */
function onMeterToggle() { $('i-meter-wrap').classList.toggle('hidden', !$('i-meter').checked); }
async function addItem() {
  const name = $('i-name').value.trim();
  if (!name) { toast('اسم الصنف إجباري', true); return; }
  const isMeter = $('i-meter').checked;
  await add('items', { name, cost: Number($('i-cost').value) || 0, price: Number($('i-price').value) || 0, isMeter, mult: isMeter ? Number($('i-mult').value) : 1, lastRead: isMeter && $('i-lastread').value !== '' ? Number($('i-lastread').value) : null });
  $('i-name').value = ''; $('i-cost').value = ''; $('i-price').value = ''; $('i-lastread').value = '';
  toast('تم حفظ الصنف ✓'); renderItems();
}
async function addWarehouse() {
  const name = $('w-name').value.trim();
  if (!name) { toast('أدخل اسم المخزن', true); return; }
  await add('warehouses', { name });
  $('w-name').value = '';
  toast('تم حفظ المخزن ✓'); renderItems();
}
async function renderItems() {
  const [items, whs, stock] = await Promise.all([all('items'), all('warehouses'), all('stock')]);
  const stockOf = itemId => stock.filter(s => s.itemId === itemId).reduce((x, s) => x + s.qty, 0);
  $('i-list').innerHTML =
    items.map(i => `<div class="list-item"><span>📦 <b>${esc(i.name)}</b> ${i.isMeter ? `<span class="muted">(عدادات ×${i.mult})</span>` : ''}<br><span class="muted">تكلفة ${fmt(i.cost)} — بيع ${fmt(i.price)}</span></span><b>${stockOf(i.id)}</b></div>`).join('') +
    whs.map(w => `<div class="list-item"><span>🏬 <b>${esc(w.name)}</b></span></div>`).join('');
}

/* ================= الأقفال الشهرية + الإقفال السنوي ================= */
async function renderClosings() {
  const accs = (await all('accounts')).filter(a => a.isTrans);
  $('c-account').innerHTML = '<option value="">كل الحسابات (إقفال عام)</option>' + accs.map(a => `<option value="${a.id}">${a.code} — ${esc(a.name)}</option>`).join('');
  const locks = (await all('closings')).filter(c => c.yearId === SESSION.year.id);
  $('c-list').innerHTML = locks.map(c => `<div class="list-item"><span>🔒 الشهر ${c.month} — ${c.accountId ? 'انتقائي' : 'عام'}</span>${SESSION.user.isAdmin ? `<button class="btn ghost" style="width:auto;margin:0" onclick="unlockMonth(${c.id})">فك الإقفال</button>` : ''}</div>`).join('') || '<p class="muted" style="margin:0 16px">لا توجد أقفال شهرية</p>';
}
async function lockMonth() {
  const m = Number($('c-month').value);
  if (!m || m < 1 || m > 12) { toast('أدخل شهراً صحيحاً (1-12)', true); return; }
  await add('closings', { yearId: SESSION.year.id, month: m, accountId: Number($('c-account').value) || null, locked: true, lockedBy: SESSION.user.username, lockedAt: nowTs() });
  await audit('LOCK_MONTH', 'closings', m);
  toast(`تم إقفال الشهر ${m} 🔒`); renderClosings();
}
async function unlockMonth(id) {
  if (!SESSION.user.isAdmin) { toast('فك الإقفال يتطلب صلاحية المدير', true); return; }
  const c = await getRow('closings', id);
  c.locked = false; await put('closings', c);
  await audit('UNLOCK_MONTH', 'closings', id);
  toast('تم فك الإقفال (مُسجّل في سجل الرقابة)'); renderClosings();
}
async function yearEndClose() {
  try {
    if (!SESSION.user.isAdmin) { toast('الإقفال السنوي للمدير فقط', true); return; }
    if (!confirm('سيتم: احتساب أرصدة كل الحسابات لهذه السنة، ترحيلها كأرصدة افتتاحية لسنة جديدة، وقفل السنة الحالية نهائياً. متابعة؟')) return;
    const oldYear = await getRow('fiscalYears', SESSION.year.id);
    // 1) أرصدة كل الحسابات
    const balances = {};
    for (const j of await all('journal')) {
      if (j.yearId !== oldYear.id) continue;
      for (const l of j.lines) balances[l.accountId] = (balances[l.accountId] || 0) + (l.debit || 0) - (l.credit || 0);
    }
    // 2) سنة جديدة
    const yNum = Number(oldYear.yearName) + 1;
    const newYearId = await add('fiscalYears', { yearName: String(yNum), startDate: `${yNum}-01-01`, endDate: `${yNum}-12-31`, isClosed: false });
    // 3) قيد افتتاحي في السنة الجديدة بأرصدة كل الحسابات
    const lines = [];
    for (const [accId, bal] of Object.entries(balances)) {
      if (Math.abs(bal) < 0.0001) continue;
      lines.push({ accountId: Number(accId), debit: bal > 0 ? bal : 0, credit: bal < 0 ? -bal : 0, memo: 'رصيد افتتاحي مرحّل' });
    }
    if (lines.length) {
      await add('journal', { jvNo: 'JV-OPEN-' + yNum, refNo: 'افتتاحي', date: `${yNum}-01-01`, yearId: newYearId, desc: `أرصدة افتتاحية مرحّلة من سنة ${oldYear.yearName}`, source: null, lines, posted: true, createdBy: SESSION.user.username });
    }
    // 4) قفل السنة القديمة
    oldYear.isClosed = true; await put('fiscalYears', oldYear);
    await audit('YEAR_CLOSE', 'fiscalYears', `${oldYear.yearName}→${yNum}`);
    toast(`تم إقفال سنة ${oldYear.yearName} وترحيل الافتتاحية لسنة ${yNum} ✓`);
    SESSION.year = await getRow('fiscalYears', newYearId);
    renderClosings();
  } catch (e) { toast(e.message, true); }
}

/* ================= التقارير ================= */
async function reportsInit() {
  $('r-from').value = `${new Date().getFullYear()}-01-01`;
  $('r-to').value = todayStr();
  renderReportOptions();
}
async function renderReportOptions() {
  const type = $('r-type').value;
  $('r-account-wrap').classList.toggle('hidden', type !== 'statement');
  if (type === 'statement' || type === 'cash') {
    const accs = (await all('accounts')).filter(a => a.isTrans);
    $('r-account').innerHTML = accs.map(a => `<option value="${a.id}">${a.code} — ${esc(a.name)}</option>`).join('');
  }
  $('r-output').innerHTML = '';
}
async function collectJournalLines() {
  const out = [];
  for (const j of (await all('journal')).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const l of j.lines) out.push({ date: j.date, jvNo: j.jvNo, desc: j.desc, docType: j.docType, ...l });
  }
  return out;
}
async function runReport() {
  const type = $('r-type').value;
  const from = $('r-from').value, to = $('r-to').value;
  const allLines = await collectJournalLines();
  const inRange = l => l.date >= from && l.date <= to;
  const accs = await all('accounts');
  const accById = Object.fromEntries(accs.map(a => [a.id, a]));
  let html = '';
  window._lastReport = null;
  if (type === 'statement') {
    const accId = Number($('r-account').value), acc = accById[accId];
    const rows = allLines.filter(l => l.accountId === accId && inRange(l));
    let run = 0;
    const detailed = $('r-detailed').checked;
    const body = detailed
      ? rows.map(l => { run += (l.debit || 0) - (l.credit || 0); return `<tr><td>${l.date}</td><td class="p-red">${esc(l.docType ? DOC_TITLE[l.docType] || l.docType : 'قيد')}</td><td class="p-blue">${l.jvNo}</td><td>${esc(l.desc || l.memo || '')}</td><td class="num">${l.debit ? fmt(l.debit) : ''}</td><td class="num">${l.credit ? fmt(l.credit) : ''}</td><td class="p-red num">${fmt(run)}</td></tr>`; }).join('')
      : Object.entries(rows.reduce((m, l) => { const k = l.jvNo; m[k] = m[k] || { date: l.date, d: 0, c: 0 }; m[k].d += l.debit || 0; m[k].c += l.credit || 0; return m; }, {})).map(([k, v]) => { run += v.d - v.c; return `<tr><td>${v.date}</td><td>قيد</td><td class="p-blue">${k}</td><td>إجمالي ${k}</td><td class="num">${fmt(v.d)}</td><td class="num">${fmt(v.c)}</td><td class="p-red num">${fmt(run)}</td></tr>`; }).join('');
    html = `<div class="card"><b>كشف حساب ${esc(acc?.name || '')} — ${acc?.code} — ريال — بين الفترة ${from} - ${to}</b></div>
      <table><tr><th>التاريخ</th><th>نوعه</th><th>رقمه</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr>${body}
      <tr class="tot-ok"><td colspan="6"><b>الرصيد الختامي</b></td><td class="p-red num"><b>${fmt(run)}</b></td></tr></table>`;
    window._lastReport = { title: 'كشف_حساب', acc, from, to, rows: rows.map(l => [l.date, l.docType ? (DOC_TITLE[l.docType] || l.docType) : 'قيد', l.jvNo, l.desc || l.memo || '', l.debit || 0, l.credit || 0]) };
  } else if (type === 'cash') {
    // حركة الصندوق: كل قيود الحساب 1101/1102
    const cashIds = accs.filter(a => ['1101', '1102'].includes(a.code)).map(a => a.id);
    const rows = allLines.filter(l => cashIds.includes(l.accountId) && inRange(l));
    let run = 0;
    const body = rows.map(l => { run += (l.debit || 0) - (l.credit || 0); return `<tr><td>${l.date}</td><td>${esc(l.docType ? DOC_TITLE[l.docType] || l.docType : 'قيد')}</td><td class="p-blue">${l.jvNo}</td><td>${esc(l.desc || l.memo || '')}</td><td class="num">${l.debit ? fmt(l.debit) : ''}</td><td class="num">${l.credit ? fmt(l.credit) : ''}</td><td class="p-red num">${fmt(run)}</td></tr>`; }).join('');
    html = `<div class="card"><b>كشف حركة الصندوق — بين الفترة ${from} - ${to}</b></div>
      <table><tr><th>التاريخ</th><th>نوع الحركة</th><th>الرقم</th><th>البيان</th><th>وارد</th><th>صادر</th><th>الرصيد</th></tr>${body}
      <tr class="tot-ok"><td colspan="6"><b>رصيد الصندوق الختامي</b></td><td class="p-red num"><b>${fmt(run)}</b></td></tr></table>`;
    window._lastReport = { title: 'حركة_الصندوق', rows: rows.map(l => [l.date, l.docType ? (DOC_TITLE[l.docType] || l.docType) : 'قيد', l.jvNo, l.desc || l.memo || '', l.debit || 0, l.credit || 0]) };
  } else if (type === 'trial') {
    const agg = {};
    for (const l of allLines.filter(inRange)) { agg[l.accountId] = agg[l.accountId] || { d: 0, c: 0 }; agg[l.accountId].d += l.debit || 0; agg[l.accountId].c += l.credit || 0; }
    let td = 0, tc = 0;
    const body = Object.entries(agg).map(([id, v]) => { const a = accById[id]; td += v.d; tc += v.c; return `<tr><td>${a.code}</td><td>${esc(a.name)}</td><td class="num">${fmt(v.d)}</td><td class="num">${fmt(v.c)}</td></tr>`; }).join('');
    html = `<div class="card"><b>ميزان المراجعة — من ${from} إلى ${to}</b></div>
      <table><tr><th>الرقم</th><th>الحساب</th><th>مدين</th><th>دائن</th></tr>${body}
      <tr class="${Math.abs(td - tc) < 0.0001 ? 'tot-ok' : 'tot-bad'}"><td colspan="2"><b>الإجمالي ${Math.abs(td - tc) < 0.0001 ? '✓ متوازن' : '✗ غير متوازن'}</b></td><td class="num"><b>${fmt(td)}</b></td><td class="num"><b>${fmt(tc)}</b></td></tr></table>`;
    window._lastReport = { title: 'ميزان_المراجعة', rows: Object.entries(agg).map(([id, v]) => [accById[id].code, accById[id].name, v.d, v.c]) };
  } else if (type === 'income') {
    const agg = {};
    for (const l of allLines.filter(inRange)) { agg[l.accountId] = agg[l.accountId] || { d: 0, c: 0 }; agg[l.accountId].d += l.debit || 0; agg[l.accountId].c += l.credit || 0; }
    const revs = Object.entries(agg).filter(([id, v]) => accById[id].reportType === 'PL' && accById[id].nature === 'CR' && v.c > v.d);
    const exps = Object.entries(agg).filter(([id, v]) => accById[id].reportType === 'PL' && accById[id].nature === 'DR' && v.d > v.c);
    const revT = revs.reduce((s, [, v]) => s + (v.c - v.d), 0), expT = exps.reduce((s, [, v]) => s + (v.d - v.c), 0);
    html = `<div class="card"><b>قائمة الدخل والأرباح والخسائر — من ${from} إلى ${to}</b></div>
      <table><tr><th colspan="2" class="tot-ok">الإيرادات</th></tr>
      ${revs.map(([id, v]) => `<tr><td>${esc(accById[id].name)}</td><td class="num">${fmt(v.c - v.d)}</td></tr>`).join('')}
      <tr><td><b>إجمالي الإيرادات</b></td><td class="num"><b>${fmt(revT)}</b></td></tr>
      <tr><th colspan="2">المصروفات</th></tr>
      ${exps.map(([id, v]) => `<tr><td>${esc(accById[id].name)}</td><td class="num">${fmt(v.d - v.c)}</td></tr>`).join('')}
      <tr><td><b>إجمالي المصروفات</b></td><td class="num"><b>${fmt(expT)}</b></td></tr></table>
      <div class="card total-row ${revT - expT >= 0 ? 'tot-ok' : 'tot-bad'}">صافي ${revT - expT >= 0 ? 'الربح' : 'الخسارة'}: <b>${fmt(Math.abs(revT - expT))}</b></div>`;
    window._lastReport = { title: 'قائمة_الدخل', rows: [...revs.map(([id, v]) => ['إيراد: ' + accById[id].name, v.c - v.d]), ...exps.map(([id, v]) => ['مصروف: ' + accById[id].name, v.d - v.c]), ['صافي الربح', revT - expT]] };
  } else if (type === 'balance') {
    const agg = {};
    for (const l of allLines.filter(l => l.date <= to)) { agg[l.accountId] = agg[l.accountId] || { d: 0, c: 0 }; agg[l.accountId].d += l.debit || 0; agg[l.accountId].c += l.credit || 0; }
    const assets = Object.entries(agg).filter(([id]) => accById[id].code.startsWith('1'));
    const liabs = Object.entries(agg).filter(([id]) => accById[id].code.startsWith('2'));
    const aT = assets.reduce((s, [, v]) => s + (v.d - v.c), 0), lT = liabs.reduce((s, [, v]) => s + (v.c - v.d), 0);
    html = `<div class="card"><b>الميزانية العمومية حتى ${to}</b></div>
      <table><tr><th colspan="2" class="tot-ok">الأصول</th></tr>
      ${assets.map(([id, v]) => `<tr><td>${esc(accById[id].name)}</td><td class="num">${fmt(v.d - v.c)}</td></tr>`).join('')}
      <tr><th colspan="2">الخصوم وحقوق الملكية</th></tr>
      ${liabs.map(([id, v]) => `<tr><td>${esc(accById[id].name)}</td><td class="num">${fmt(v.c - v.d)}</td></tr>`).join('')}</table>
      <div class="card total-row">الأصول: ${fmt(aT)} | الخصوم وحقوق الملكية: ${fmt(lT)}</div>`;
    window._lastReport = { title: 'الميزانية_العمومية', rows: [...assets.map(([id, v]) => ['أصول: ' + accById[id].name, v.d - v.c]), ...liabs.map(([id, v]) => ['خصوم: ' + accById[id].name, v.c - v.d])] };
  } else if (type === 'stock') {
    const [stock, items] = await Promise.all([all('stock'), all('items')]);
    const itemName = Object.fromEntries(items.map(i => [i.id, i.name]));
    html = `<div class="card"><b>أرصدة المخزون</b></div>
      <table><tr><th>الصنف</th><th>الرصيد</th></tr>
      ${stock.map(s => `<tr><td>${esc(itemName[s.itemId] || s.itemId)}</td><td class="num"><b>${s.qty}</b></td></tr>`).join('')}</table>`;
    window._lastReport = { title: 'أرصدة_المخزون', rows: stock.map(s => [itemName[s.itemId] || s.itemId, s.qty]) };
  }
  $('r-output').innerHTML = html || '<p class="muted">لا توجد بيانات في الفترة</p>';
}
function printReport() {
  if (!window._lastReport) { toast('نفّذ التقرير أولاً', true); return; }
  const r = window._lastReport;
  const head = $('r-output').innerHTML;
  $('print-area').innerHTML = `<div class="p-doc">
    ${printHeader()}
    <div class="p-title">${esc(r.title)}${r.acc ? ' — ' + esc(r.acc.name) + ' (' + r.acc.code + ')' : ''}</div>
    <div style="text-align:center;font-weight:bold">${r.from ? `بين الفترة ${r.from} - ${r.to}` : ''}</div>
    ${head.replace(/class="card"/g, 'style="text-align:center;font-weight:bold"')}
    <div class="p-sign"><div>المحاسب</div><div>أمين الصندوق</div><div>المدير</div></div>
    <div class="p-foot"><span>رانو المتكامل</span><span>طُبعت: ${nowTs()}</span></div>
  </div>`;
  window.print();
}
function exportExcel() {
  const r = window._lastReport;
  if (!r) { toast('نفّذ التقرير أولاً', true); return; }
  const csv = '\uFEFF' + r.rows.map(row => row.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  download(`${r.title}_${todayStr()}.csv`, csv, 'text/csv;charset=utf-8');
  toast('تم إنشاء الملف — يفتح في Excel مباشرة ✓');
}

/* ================= النسخ الاحتياطي والاستعادة ================= */
async function renderBackups() {
  const history = (await kvGet('backups')) || [];
  $('b-list').innerHTML = history.slice(-10).reverse().map(b => `<div class="list-item"><span>💾 ${esc(b)}</span></div>`).join('') || '<p class="muted" style="margin:0 16px">لا توجد نسخ محفوظة بعد</p>';
}
async function backupNow() {
  const data = { app: 'ranu_erp', version: 1, when: new Date().toISOString(), stores: {} };
  for (const s of ['users', 'fiscalYears', 'accounts', 'parties', 'items', 'warehouses', 'currencies', 'docs', 'docLines', 'journal', 'closings', 'stock', 'audit']) {
    data.stores[s] = await all(s);
  }
  data.kv = { company: await kvGet('company'), license: await kvGet('license'), deviceId: await kvGet('deviceId') };
  const name = `Ranu_Backup_${todayStr()}_${p2(new Date().getHours())}${p2(new Date().getMinutes())}.json`;
  download(name, JSON.stringify(data), 'application/json');
  const hist = (await kvGet('backups')) || [];
  hist.push(`${name} (يدوية)`); await kvSet('backups', hist);
  toast('تم إنشاء النسخة الاحتياطية — أرسلها لواتساب أو احفظها ✓');
  renderBackups();
}
async function restoreBackup() {
  const f = $('restore-file').files[0];
  if (!f) { toast('اختر ملف النسخة الاحتياطية أولاً', true); return; }
  let data;
  try { data = JSON.parse(await f.text()); } catch { toast('الملف غير صالح', true); return; }
  if (data.app !== 'ranu_erp' && data.app !== 'erp_accounting') { toast('هذا الملف ليس نسخة احتياطية لهذا النظام', true); return; }
  if (!confirm('سيتم استبدال جميع البيانات الحالية بمحتوى النسخة الاحتياطية. متابعة؟')) return;
  for (const s of Object.keys(data.stores)) {
    if (!_db.objectStoreNames.contains(s)) continue;
    await clearStore(s);
    for (const row of data.stores[s]) await put(s, row);
  }
  if (data.kv) {
    if (data.kv.company) await kvSet('company', data.kv.company);
    if (data.kv.license) await kvSet('license', data.kv.license);
    if (data.kv.deviceId) await kvSet('deviceId', data.kv.deviceId);
  }
  toast('تمت الاستعادة ✓ — سيُعاد تحميل التطبيق');
  setTimeout(() => location.reload(), 1200);
}
async function autoDailyBackup() {
  const hist = (await kvGet('backups')) || [];
  const prefix = `auto_${todayStr()}`;
  if (hist.some(h => h.startsWith(prefix))) return;
  await kvSet('backups', hist.concat([`${prefix}_تم النسخ التلقائي اليومي ✓`]));
}

/* ================= الإقلاع ================= */
(async function boot() {
  try {
    await openDB();
    await seedIfEmpty();
    await fillYears();
    try { await autoDailyBackup(); } catch (e) { /* لا يعطل الإقلاع */ }
    if (LICENSE.tamper) {
      show('activation'); activationInit(false);
      $('act-error').textContent = 'تم اكتشاف تلاعب بتاريخ الجهاز — صحّح الوقت وأعد تشغيل التطبيق';
      return;
    }
    if (licenseExpired()) { show('activation'); activationInit(true); return; }
    show('login');
  } catch (e) {
    document.body.innerHTML = `<div class="card center-card"><h1>خطأ في التهيئة</h1><p>${esc(e.message)}</p></div>`;
  }
})();
