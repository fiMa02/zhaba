// Статичні сторінки для пошуковиків: сайт — односторінковий (#/p/<id>), а адреси з # Google не індексує.
// Тут для кожного товару АТБ будується сторінка site/p/<id>/ — це сам сайт (index.html з тими самими скриптами), у якому
// замість порожнього <main id="app"> уже є текст про товар (назва, ціна в Києві й по містах, історія, перевірка акції):
// його бачать пошуковики, а людина — поки вантажиться сайт; далі boot.js міняє адресу на /#/p/<id> (без переходу),
// і сайт показує повноцінну сторінку товару. Плюс каталог розділів site/catalog/ і sitemap.xml.
// Товари Сільпо — так само, але лише з одного міста (Київ).
// Товари, що тимчасово зникли з продажу, теж мають сторінку — «Зараз немає в продажу» (goneProduct), щоб Google не отримував 404.
// Запускається під час публікації (.github/workflows/deploy.yml) з даних у site/data; у git результат не зберігається.
//
//   node .github/seo/build.mjs   — локально, щоб переглянути (npm run serve → /p/<id>/)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site');
// Дані — з site/data; коли їх у репозиторії немає (переїхали в Cloudflare R2), deploy.yml задає SEO_DATA_URL —
// тоді потрібні файли завантажуються звідти в тимчасову теку (у публікацію сайту вони не потрапляють).
const REMOTE = process.env.SEO_DATA_URL?.replace(/\/+$/, '');
const DATA = REMOTE ? path.join(os.tmpdir(), 'zhaba-seo-data') : path.join(SITE, 'data');
const ORIGIN = 'https://zhaba.in.ua';
const HOME = 'kyiv'; // місто «за замовчуванням» для ціни й історії на сторінці
const read = (f, def) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
  } catch {
    return def;
  }
};
const shard = (id) => String(id % 100).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const grn = (v) => `${v.toFixed(2).replace('.', ',')} грн`;
const MONTHS = 'січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня'.split(' ');
const fmtDate = (d) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const TR = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia' };
const slugify = (s) =>
  [...s.toLowerCase().replace(/['’ʼ]/g, '')]
    .map((c) => TR[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function fetchMissing(files) {
  if (!REMOTE) return;
  const todo = files.filter((f) => !fs.existsSync(path.join(DATA, f)));
  let i = 0;
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (i < todo.length) {
        const f = todo[i++];
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const r = await fetch(`${REMOTE}/${f}`);
            if (r.status === 404) break; // немає файлу — read() поверне значення за замовчуванням
            if (!r.ok) throw new Error(`${f}: ${r.status}`);
            fs.mkdirSync(path.dirname(path.join(DATA, f)), { recursive: true });
            fs.writeFileSync(path.join(DATA, f), Buffer.from(await r.arrayBuffer()));
            break;
          } catch (err) {
            if (attempt === 3) throw err;
            await new Promise((res) => setTimeout(res, 1000 * attempt));
          }
        }
      }
    }),
  );
}
await fetchMissing(['catalog.json', 'cities.json', ...Array.from({ length: 100 }, (_, i) => `compare/${shard(i)}.json`)]);

const catalog = read('catalog.json', {});
const cities = read('cities.json', []);
const cityName = Object.fromEntries(cities.map((c) => [c.slug, c.name]));
const order = cities.map((c) => c.slug);
const updated = cities.map((c) => c.updated).filter(Boolean).sort().at(-1) || new Date().toISOString().slice(0, 10);

const compare = {};
for (let i = 0; i < 100; i++) Object.assign(compare, read(`compare/${shard(i)}.json`, {}));
// Історія цін — лише міст, які покажуть сторінки (та сама «домашня» логіка, що й нижче).
if (REMOTE) {
  const need = new Set();
  for (const [id, all] of Object.entries(compare)) {
    if (!catalog[id]) continue;
    const home = all[HOME] ? HOME : Object.keys(all).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
    need.add(`cities/${home}/history/${shard(+id)}.json`);
  }
  await fetchMissing([...need]);
}
const histCache = new Map();
const history = (city, id) => {
  const key = `${city}/${shard(id)}`;
  if (!histCache.has(key)) histCache.set(key, read(`cities/${city}/history/${shard(id)}.json`, {}));
  return histCache.get(key)[id] || [];
};

// Магазин часом день-два тримає акційну ціну без «було» (або знижує на день без позначки акції) — така коротка ціна
// не звичайна. Скільки днів поспіль трималась ціна запису j (сусідні записи з тією ж ціною без акції — разом).
const SHORT_DAYS = 3;
function heldDays(hist, j) {
  const same = (k) => hist[k] && hist[k][1] === hist[j][1] && hist[k][2] == null;
  let a = j;
  let b = j;
  while (same(a - 1)) a--;
  while (same(b + 1)) b++;
  return b + 1 < hist.length ? (Date.parse(hist[b + 1][0]) - Date.parse(hist[a][0])) / 86400000 : Infinity;
}
// Індекс запису, з якого почалась поточна акція (разом із першими днями за тією ж ціною ще без «було»).
function saleStart(hist) {
  let s = hist.length - 1;
  while (s > 0 && (hist[s - 1][2] != null || hist[s - 1][1] == null)) s--;
  const price = hist[s]?.[1];
  if (s > 0 && hist[s - 1][1] === price && heldDays(hist, s - 1) <= SHORT_DAYS) while (s > 0 && hist[s - 1][1] === price && hist[s - 1][2] == null) s--;
  return s;
}
// Перевірка акції — ті самі правила, що saleVerdict у site/app.js (і minBeforeSale у збирачі): звичайна (base) і найнижча
// (min) ціни за 30 днів до початку поточної акції; знижка «чесна», якщо вона — щонайменше 3/4 обіцяної.
function saleCheck(hist, price, oldPrice) {
  const s = saleStart(hist);
  const from = Date.parse(hist[s]?.[0]) - 30 * 86400000;
  let min = null;
  let base = null;
  let minAt = null;
  let regular = null;
  for (let j = 0; j < s; j++) {
    const [date, v, old] = hist[j];
    if (v == null) continue;
    if (old == null) regular = v;
    if (Date.parse(hist[j + 1][0]) <= from) continue;
    if (min == null || v <= min) [min, minAt] = [v, date];
    if (old == null && heldDays(hist, j) > SHORT_DAYS && (base == null || v < base)) base = v;
  }
  base ??= regular ?? min;
  if (base == null) return null;
  const off = (ref) => Math.round((1 - price / ref) * 100);
  const fair = (v) => v > 0 && v >= off(oldPrice) * 0.75;
  const kind = !fair(off(base)) ? 'bad' : min != null && !fair(off(min)) ? 'usual' : 'ok';
  return { kind, base, min, minAt, real: off(base) };
}

// Висновок про акцію (check — з saleCheck) і рядок «Ціну відстежуємо з…» — спільні для сторінок АТБ і Сільпо.
function verdictBox(price, old, check) {
  if (!old) return '';
  const off = Math.round((1 - price / old) * 100);
  if (!check) return `<p class="seo-box">Акція: −${off}% від ${grn(old)}. Історії до акції ще замало, щоб її перевірити.</p>`;
  if (check.kind === 'bad')
    return `<p class="seo-box seo-box--warn"><b>⚠ Завищено.</b> Обіцяють −${off}%, але за 30 днів до акції звичайна ціна була від ${grn(check.base)}: ${check.real > 0 ? `насправді знижка −${check.real}%` : 'насправді не дешевше'}.</p>`;
  if (check.kind === 'usual')
    return `<p class="seo-box"><b>🔁 Звично.</b> Знижка від звичайної ціни справжня (−${check.real}%), але з ${fmtDate(check.minAt)} товар уже коштував ${grn(check.min)}. Можна не поспішати.</p>`;
  return `<p class="seo-box seo-box--good"><b>✓ Чесно.</b> Знижка −${check.real}% справжня${check.min != null ? `: за 30 днів до акції дешевше за ${grn(check.min)} не було` : ''}.</p>`;
}
function historyFact(hist) {
  const seen = hist.filter((h) => h[1] != null).map((h) => h[1]);
  if (!seen.length) return '';
  const changes = hist.filter((h, k) => k && h[1] != null && h[1] !== hist[k - 1][1]).length;
  const lo = Math.min(...seen);
  const hi = Math.max(...seen);
  return `<li>Ціну відстежуємо з <b>${fmtDate(hist[0][0])}</b>: ${lo === hi ? '' : `найнижча — <b>${grn(lo)}</b>, найвища — <b>${grn(hi)}</b>, `}${changes ? `змінювалась <b>${changes}</b> раз${changes % 10 >= 2 && changes % 10 <= 4 && (changes % 100 < 12 || changes % 100 > 14) ? 'и' : changes % 10 === 1 && changes % 100 !== 11 ? '' : 'ів'}` : 'ціна не змінювалась'}.</li>`;
}
const AGE_NOTE = `<p class="age-note">18+ · Надмірне вживання алкоголю шкідливе для вашого здоров'я. Продаж алкогольних напоїв особам до 18 років заборонено.</p>`;

// Маленький графік ціни (SVG, без скриптів): ступінчаста лінія за весь відстежений період.
function sparkline(hist, until = updated) {
  const pts = hist.filter((h) => h[1] != null).map((h) => [Date.parse(h[0]), h[1]]);
  if (pts.length < 2 || pts.every((p) => p[1] === pts[0][1])) return ''; // рівна лінія нічого не каже
  const end = Math.max(Date.parse(until), pts.at(-1)[0]);
  pts.push([end, pts.at(-1)[1]]);
  const t0 = pts[0][0];
  const span = Math.max(end - t0, 1);
  const vs = pts.map((p) => p[1]);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const W = 600;
  const H = 120;
  const x = (t) => ((t - t0) / span) * W;
  const y = (v) => (hi === lo ? H / 2 : 8 + (1 - (v - lo) / (hi - lo)) * (H - 16));
  let d = `M${x(pts[0][0]).toFixed(1)} ${y(pts[0][1]).toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) d += `H${x(pts[k][0]).toFixed(1)}V${y(pts[k][1]).toFixed(1)}`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Графік ціни"><path d="${d}"/></svg>`;
}

// Сторінка товару = index.html сайту: <base href="/"> (усі відносні адреси — від кореня), свої заголовок, опис, canonical
// і картинка для прев'ю, а в <main id="app"> — готовий текст. Скрипти — ті самі, що на головній (політика безпеки та сама).
const INDEX = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
function appPage({ title, desc, canon, body, og }) {
  // og — картинка товару (квадратна, прев'ю «summary»); без неї лишається загальна og-2.png сайту.
  let h = INDEX;
  const sub = (re, to) => {
    if (!re.test(h)) throw new Error(`index.html: не знайдено ${re}`);
    h = h.replace(re, to);
  };
  sub(/<meta charset="utf-8">/, '<meta charset="utf-8">\n  <base href="/">');
  sub(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  sub(/(<meta name="description" content=")[^"]*/, `$1${esc(desc)}`);
  sub(/(<meta property="og:title" content=")[^"]*/, `$1${esc(title)}`);
  sub(/(<meta property="og:description" content=")[^"]*/, `$1${esc(desc)}`);
  sub(/(<meta property="og:url" content=")[^"]*/, `$1${ORIGIN}${canon}`);
  if (og) {
    sub(/(<meta property="og:image" content=")[^"]*/, `$1${esc(og)}`);
    sub(/\s*<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>/, '');
    sub(/(<meta name="twitter:card" content=")[^"]*/, '$1summary');
  }
  sub(/(<link rel="canonical" href=")[^"]*/, `$1${ORIGIN}${canon}`);
  sub(/<main class="wrap" id="app"><\/main>/, `<main class="wrap" id="app">${body}</main>`);
  return h;
}

function writePage(rel, html) {
  const dir = path.join(SITE, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

for (const d of ['p', 'catalog']) fs.rmSync(path.join(SITE, d), { recursive: true, force: true });

const urls = [`${ORIGIN}/`, `${ORIGIN}/catalog/`];
const groups = new Map(); // розділ → [{ id, name, price }]
let n = 0;
const built = new Set(); // товари, для яких є сторінка /p/<id>/
for (const [idStr, c] of Object.entries(catalog)) {
  const id = +idStr;
  // Тютюн — без окремих сторінок (закон забороняє рекламу й стимулювання продажу); на сайті він є після підтвердження віку.
  if (c.group === 'Тютюнові вироби') continue;
  const all = compare[id];
  if (!all) continue; // товару зараз немає в жодному місті
  const prices = Object.entries(all)
    .map(([slug, v]) => ({ slug, price: Array.isArray(v) ? v[0] : v, old: Array.isArray(v) ? v[1] : null }))
    .sort((a, b) => a.price - b.price || order.indexOf(a.slug) - order.indexOf(b.slug));
  const home = prices.find((p) => p.slug === HOME) || prices.slice().sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug))[0];
  const hist = history(home.slug, id);
  const check = home.old ? saleCheck(hist, home.price, home.old) : null;
  const where = home.slug === HOME ? 'у Києві' : `у місті ${cityName[home.slug]}`;
  const lo = prices[0];
  const hi = prices.at(-1);
  const g = c.group || 'Інше';
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push({ id, name: c.name, price: home.price, old: home.old });

  const title = `${c.name} — ціна в АТБ та історія цін`;
  const desc =
    `${c.name}: ${grn(home.price)} ${where}${home.old ? ` (акція, до знижки ${grn(home.old)})` : ''}. ` +
    (prices.length > 1 ? `У ${prices.length} містах — від ${grn(lo.price)} до ${grn(hi.price)}. ` : '') +
    'Графік зміни ціни й перевірка, чи справжня знижка.';
  const facts = [];
  if (hist.length) facts.push(historyFact(hist));
  if (prices.length > 1) facts.push(`<li>У ${prices.length} містах: найдешевше — <b>${grn(lo.price)}</b> (${esc(cityName[lo.slug])}), найдорожче — <b>${grn(hi.price)}</b> (${esc(cityName[hi.slug])}).</li>`);
  const rows = prices
    .slice(0, 12)
    .map((p) => `<li><a href="/#/p/${id}/${p.slug}">${esc(cityName[p.slug] || p.slug)}</a><b>${grn(p.price)}</b></li>`)
    .join('');
  // Класи — з префіксом seo-, щоб не змішатися зі стилями самого сайту (style.css: .seo-…).
  const body = `<div class="seo"${c.group === 'Алкоголь' ? ' data-adult' : ''}>
<nav class="seo-crumbs"><a href="/catalog/">Усі товари</a> › <a href="/catalog/${slugify(g)}/">${esc(g)}</a></nav>
<article class="seo-product">
<img class="seo-product__img" src="${esc(c.img)}" alt="${esc(c.name)}" width="200" height="200">
<div>
<h1>${esc(c.name)}</h1>
<p class="seo-meta">${[c.brand, c.category].filter(Boolean).map(esc).join(' · ')}</p>
<p class="seo-price"><span class="${home.old ? 'seo-sale' : ''}">${grn(home.price)}</span>${home.old ? ` <s>${grn(home.old)}</s>` : ''} <small>за ${esc(c.unit)} ${where}</small></p>
${verdictBox(home.price, home.old, check)}
${c.group === 'Алкоголь' ? `<p class="age-note">18+ · Надмірне вживання алкоголю шкідливе для вашого здоров'я. Продаж алкогольних напоїв особам до 18 років заборонено.</p>` : ''}
<a class="btn btn--primary" href="/#/p/${id}">Відкрити графік і стежити за ціною</a>
</div>
</article>
${sparkline(hist) ? `<section class="seo-sec"><h2>Як змінювалась ціна ${where}</h2>${sparkline(hist).replace('class="spark"', 'class="seo-spark"')}</section>` : ''}
${facts.length ? `<ul class="seo-facts">${facts.join('')}</ul>` : ''}
${prices.length > 1 ? `<section class="seo-sec"><h2>Де найдешевше</h2><ol class="seo-cities">${rows}</ol>${prices.length > 12 ? `<p class="note">Ще ${prices.length - 12} міст — <a href="/#/p/${id}">на мапі на сторінці товару</a>.</p>` : ''}</section>` : ''}
</div>`;
  writePage(`p/${id}`, appPage({ title, desc, canon: `/p/${id}/`, body, og: c.img }));
  urls.push(`${ORIGIN}/p/${id}/`);
  built.add(id);
  n++;
}

// ---------- Товари, яких зараз немає в продажу ----------
// Без сторінки Google отримує 404 і викидає товар з індексу, а товари часто повертаються. Тому сторінка лишається: остання
// ціна, графік і напис «Зараз немає в продажу». У каталозі розділів таких товарів немає — лише в sitemap.xml.
const GONE_DAYS = 180; // довше не було в продажу — сторінку прибираємо остаточно
const isOld = (d) => Date.parse(updated) - Date.parse(d) > GONE_DAYS * 864e5;
let nGone = 0;
// shop — «АТБ» / «Сільпо»; where — «у жодному місті…» / «у Києві»; out — з якого дня немає (якщо відомо); from — де була остання ціна.
function goneProduct({ id, c, img, shop, where, lastWhere, out, price, hist, crumbs, until }) {
  const spark = sparkline(hist, until);
  const facts = historyFact(hist);
  const adult = c.group === 'Алкоголь';
  const body = `<div class="seo"${adult ? ' data-adult' : ''} data-gone="${id}">
<nav class="seo-crumbs">${crumbs}</nav>
<article class="seo-product">
${img ? `<img class="seo-product__img" src="${esc(img)}" alt="${esc(c.name)}" width="200" height="200">` : '<span></span>'}
<div>
<h1>${esc(c.name)}</h1>
<p class="seo-meta">${[shop, c.brand === 'Без ТМ' ? '' : c.brand, c.category].filter(Boolean).map(esc).join(' · ')}</p>
<p class="seo-box"><b>Зараз немає в продажу</b> ${where}${out ? ` — з ${fmtDate(out)}` : ''}. Товар може повернутися: ціни перевіряємо щодня.</p>
<p class="seo-price">${grn(price)} <small>за ${esc(c.unit)} — остання ціна ${lastWhere}</small></p>
${adult ? AGE_NOTE : ''}
<a class="btn btn--primary" href="/#/p/${id}">Відкрити історію ціни</a>
</div>
</article>
${spark ? `<section class="seo-sec"><h2>Як змінювалась ціна ${lastWhere}</h2>${spark.replace('class="spark"', 'class="seo-spark"')}</section>` : ''}
${facts ? `<ul class="seo-facts">${facts}</ul>` : ''}
</div>`;
  const title = `${c.name} — історія цін ${shop === 'АТБ' ? 'в АТБ' : 'в Сільпо'}`;
  const desc = `${c.name}: зараз немає в продажу ${where}. Остання ціна — ${grn(price)} ${lastWhere}. Графік зміни ціни; коли товар повернеться, тут з'явиться нова ціна.`;
  writePage(`p/${id}`, appPage({ title, desc, canon: `/p/${id}/`, body, og: img }));
  urls.push(`${ORIGIN}/p/${id}/`);
  built.add(id);
  nGone++;
}
{
  // Товари, що лишилися в каталозі Києва з позначкою out, і ті, що є лише в інших містах (extra.json: from — місто, звідки ціна).
  await fetchMissing([`cities/${HOME}/products.json`, `cities/${HOME}/extra.json`]);
  const gone = [...read(`cities/${HOME}/products.json`, []).filter((p) => p.out), ...read(`cities/${HOME}/extra.json`, [])]
    .filter((p) => p.price != null && catalog[p.id] && !compare[p.id] && !built.has(p.id) && catalog[p.id].group !== 'Тютюнові вироби')
    .map((p) => ({ id: p.id, price: p.price, city: p.from || HOME }));
  await fetchMissing([...new Set(gone.map((p) => `cities/${p.city}/history/${shard(p.id)}.json`))]);
  for (const { id, price, city } of gone) {
    const hist = history(city, id);
    // З якого дня немає: початок останнього відрізка «немає в наявності» ([дата, ціна | null, стара ціна, 1]).
    let i = hist.length;
    while (i > 0 && (hist[i - 1][1] == null || hist[i - 1][3])) i--;
    const out = hist[i]?.[0];
    if (!out || isOld(out)) continue;
    const c = catalog[id];
    const g = c.group || 'Інше';
    goneProduct({
      id, c, img: /^https?:/.test(c.img || '') ? c.img : '', shop: 'АТБ', price, hist, out, until: out,
      where: 'в магазинах АТБ у містах, де ми стежимо за цінами',
      lastWhere: city === HOME ? 'у Києві' : `у місті ${cityName[city]}`,
      crumbs: `<a href="/catalog/">Усі товари</a> › ${groups.has(g) ? `<a href="/catalog/${slugify(g)}/">${esc(g)}</a>` : esc(g)}`,
    });
  }
}
const goneAtb = nGone;

const sorted = [...groups].sort((a, b) => a[0].localeCompare(b[0], 'uk'));
// Каталог і розділи — теж сам сайт (як сторінки товарів): boot.js міняє адресу на /#/all, а app.js бере розділ
// з data-group і показує «Усі товари» з фільтром за цим розділом. Між назвою й ціною — пробіл, щоб у фрагменті
// пошуку Google вони не злипалися.
writePage(
  'catalog',
  appPage({
    title: 'Усі товари АТБ — ціни та історія цін | Жаба',
    desc: `Каталог ${n} товарів АТБ з історією цін у ${cities.length} містах: розділи, поточні ціни, перевірка акцій.`,
    canon: '/catalog/',
    body: `<div class="seo" data-group=""><h1>Усі товари АТБ</h1><p>${n} товарів з історією цін у ${cities.length} містах. Оберіть розділ:</p>
<ul class="seo-cities">${sorted.map(([g, list]) => `<li><a href="/catalog/${slugify(g)}/">${esc(g)}</a> <small>${list.length}</small></li>`).join('')}</ul><p><a href="/catalog/silpo/">Усі товари Сільпо</a></p></div>`,
  }),
);
for (const [g, list] of sorted) {
  list.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  writePage(
    `catalog/${slugify(g)}`,
    appPage({
      title: `${g} — ціни в АТБ та історія цін | Жаба`,
      desc: `${g}: ${list.length} товарів АТБ з поточними цінами (Київ) і графіком зміни ціни. Перевірте, чи справжня знижка.`,
      canon: `/catalog/${slugify(g)}/`,
      body: `<div class="seo" data-group="${esc(g)}"${g === 'Алкоголь' ? ' data-adult' : ''}><nav class="seo-crumbs"><a href="/catalog/">Усі товари</a></nav><h1>${esc(g)}</h1>
<ul class="seo-cities">${list.map((p) => `<li><a href="/p/${p.id}/">${esc(p.name)}</a> — <b class="${p.old ? 'seo-sale' : ''}">${grn(p.price)}</b></li>`).join('')}</ul></div>`,
    }),
  );
  urls.push(`${ORIGIN}/catalog/${slugify(g)}/`);
}

// ---------- Сільпо: сторінки товарів /p/<id>/ і каталог /catalog/silpo/, /catalog/silpo-<розділ>/ ----------
// Лише одне місто (SILPO_CITY): у різних містах магазини Сільпо мають різний набір товарів, а всіх їх разом понад 40 тис. —
// стільки сторінок не вмістилося б у публікацію. Ціна й історія — цього міста, порівняння міст — уже на самому сайті.
// Адреса розділу — з дефісом, а не вкладена: boot.js впізнає /catalog/<один рівень>/.
const SILPO_CITY = 'kyiv';
const SILPO_DIR = `chains/silpo/${SILPO_CITY}`;
const SILPO_IMG = 'https://images.silpo.ua/v2/products/300x300/webp/'; // як PREFIX.img.silpo в app.js
await fetchMissing(['chains/silpo/catalog.json', `${SILPO_DIR}/products.json`, ...Array.from({ length: 100 }, (_, i) => `${SILPO_DIR}/history/${shard(i)}.json`)]);
const silpoCatalog = read('chains/silpo/catalog.json', {});
const silpoHist = {};
for (let i = 0; i < 100; i++) Object.assign(silpoHist, read(`${SILPO_DIR}/history/${shard(i)}.json`, {}));
const SILPO_COND = { online: 'лише для замовлень онлайн', app: 'лише в застосунку «Сільпо»' };
const silpoGroups = new Map();
const silpoWhere = SILPO_CITY === 'kyiv' ? 'у Києві' : `у місті ${cityName[SILPO_CITY]}`;
let nSilpo = 0;
for (const p of read(`${SILPO_DIR}/products.json`, [])) {
  const c = silpoCatalog[p.id];
  if (!c || p.out || p.price == null || c.group === 'Тютюнові вироби') continue;
  const { id, price } = p;
  const old = p.oldPrice > price ? p.oldPrice : null;
  const hist = silpoHist[id] || [];
  const g = c.group || 'Інше';
  if (!silpoGroups.has(g)) silpoGroups.set(g, []);
  silpoGroups.get(g).push({ id, name: c.name, price, old });
  const img = c.img ? (/^https?:/.test(c.img) ? c.img : SILPO_IMG + c.img) : '';
  const cond = old && SILPO_COND[p.cond];
  const spark = sparkline(hist);
  const facts = historyFact(hist);
  const body = `<div class="seo"${c.group === 'Алкоголь' ? ' data-adult' : ''}>
<nav class="seo-crumbs"><a href="/catalog/silpo/">Усі товари Сільпо</a> › <a href="/catalog/silpo-${slugify(g)}/">${esc(g)}</a></nav>
<article class="seo-product">
${img ? `<img class="seo-product__img" src="${esc(img)}" alt="${esc(c.name)}" width="200" height="200">` : '<span></span>'}
<div>
<h1>${esc(c.name)}</h1>
<p class="seo-meta">${['Сільпо', c.brand === 'Без ТМ' ? '' : c.brand, c.category].filter(Boolean).map(esc).join(' · ')}</p>
<p class="seo-price"><span class="${old ? 'seo-sale' : ''}">${grn(price)}</span>${old ? ` <s>${grn(old)}</s>` : ''} <small>за ${esc(c.unit)} ${silpoWhere}</small></p>
${cond ? `<p class="seo-box">Ціна акції діє ${cond}; у магазині ціна звичайна.</p>` : ''}
${p.multi ? `<p class="seo-box">Від ${p.multi[0]} ${esc(c.unit)} — по <b>${grn(p.multi[1])}</b>.</p>` : ''}
${verdictBox(price, old, old ? saleCheck(hist, price, old) : null)}
${c.group === 'Алкоголь' ? AGE_NOTE : ''}
<a class="btn btn--primary" href="/#/p/${id}">Відкрити графік і стежити за ціною</a>
</div>
</article>
${spark ? `<section class="seo-sec"><h2>Як змінювалась ціна ${silpoWhere}</h2>${spark.replace('class="spark"', 'class="seo-spark"')}</section>` : ''}
${facts ? `<ul class="seo-facts">${facts}</ul>` : ''}
</div>`;
  writePage(
    `p/${id}`,
    appPage({
      title: `${c.name} — ціна в Сільпо та історія цін`,
      desc: `${c.name}: ${grn(price)} у Сільпо ${silpoWhere.replace(/^у /, 'в ')}${old ? ` (акція${cond ? ` ${cond}` : ''}, до знижки ${grn(old)})` : ''}. Графік зміни ціни й перевірка, чи справжня знижка.`,
      canon: `/p/${id}/`,
      body,
      og: img,
    }),
  );
  urls.push(`${ORIGIN}/p/${id}/`);
  built.add(id);
  nSilpo++;
}
// Сільпо: у Києві товару зараз немає, але історія ціни лишилася. Дня зникнення збір не записує — дату не показуємо.
for (const [idStr, hist] of Object.entries(silpoHist)) {
  const id = +idStr;
  const c = silpoCatalog[id];
  const last = hist.filter((h) => h[1] != null).at(-1);
  if (!nSilpo || !c || !last || built.has(id) || c.group === 'Тютюнові вироби' || isOld(last[0])) continue;
  const g = c.group || 'Інше';
  goneProduct({
    id, c, img: c.img ? (/^https?:/.test(c.img) ? c.img : SILPO_IMG + c.img) : '', shop: 'Сільпо', price: last[1], hist, until: last[0],
    where: `в Сільпо ${silpoWhere}`,
    lastWhere: silpoWhere,
    crumbs: `<a href="/catalog/silpo/">Усі товари Сільпо</a> › ${silpoGroups.has(g) ? `<a href="/catalog/silpo-${slugify(g)}/">${esc(g)}</a>` : esc(g)}`,
  });
}
if (nSilpo) {
  const list = [...silpoGroups].sort((a, b) => a[0].localeCompare(b[0], 'uk'));
  writePage(
    'catalog/silpo',
    appPage({
      title: 'Усі товари Сільпо — ціни та історія цін | Жаба',
      desc: `Каталог ${nSilpo} товарів Сільпо ${silpoWhere} з історією цін: розділи, поточні ціни, перевірка акцій.`,
      canon: '/catalog/silpo/',
      body: `<div class="seo" data-group="" data-chain="silpo"><nav class="seo-crumbs"><a href="/catalog/">Усі товари АТБ</a></nav><h1>Усі товари Сільпо</h1><p>${nSilpo} товарів з історією цін ${silpoWhere}. Оберіть розділ:</p>
<ul class="seo-cities">${list.map(([g, l]) => `<li><a href="/catalog/silpo-${slugify(g)}/">${esc(g)}</a> <small>${l.length}</small></li>`).join('')}</ul></div>`,
    }),
  );
  urls.push(`${ORIGIN}/catalog/silpo/`);
  for (const [g, l] of list) {
    l.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    const dir = `catalog/silpo-${slugify(g)}`;
    writePage(
      dir,
      appPage({
        title: `${g} — ціни в Сільпо та історія цін | Жаба`,
        desc: `${g}: ${l.length} товарів Сільпо з поточними цінами ${silpoWhere} і графіком зміни ціни. Перевірте, чи справжня знижка.`,
        canon: `/${dir}/`,
        body: `<div class="seo" data-group="${esc(g)}" data-chain="silpo"${g === 'Алкоголь' ? ' data-adult' : ''}><nav class="seo-crumbs"><a href="/catalog/silpo/">Усі товари Сільпо</a></nav><h1>${esc(g)} — Сільпо</h1>
<ul class="seo-cities">${l.map((p) => `<li><a href="/p/${p.id}/">${esc(p.name)}</a> — <b class="${p.old ? 'seo-sale' : ''}">${grn(p.price)}</b></li>`).join('')}</ul></div>`,
      }),
    );
    urls.push(`${ORIGIN}/${dir}/`);
  }
}

// ---------- Статистика й новорічний кошик (data/stats/<місто>.json: АТБ, а де є — і Сільпо, як на основному сайті) ----------
// /stats/ і /stats/<місто>/ — «Що дорожчає найшвидше» + підсумок новорічного кошика; /novorichnyi-koshyk/ і
// /novorichnyi-koshyk/<місто>/ — сам кошик (страви, що купити, скільки коштує). Це теж сам сайт: boot.js міняє адресу
// на /#/stats (кошик — на /#/list: на сайті він у списку покупок), місто app.js бере з data-city (якщо людина ще не вибрала свого), а data-scroll="ny" — прокрутити до кошика.
await fetchMissing(cities.map((c) => `stats/${c.slug}.json`));
const pct = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d).replace('.', ',')}%`;
const grnR = (v) => `${Math.round(v).toLocaleString('uk')} грн`;
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const pLink = (id, text) => (built.has(id) ? `<a href="/p/${id}/">${text}</a>` : text);
const inCity = (slug) => (slug === 'kyiv' ? 'у Києві' : `у місті ${cityName[slug]}`);
// Новорічний кошик АТБ у місті — та сама арифметика, що в app.js (renderNewYear): вагові — за потрібну вагу,
// штучні — цілими упаковками (недобір до 15% упаковки не докуповуємо).
// tier — варіант кошика (scraper/stats.js): cheap — найдешевші товари, mid — типові (посередині за ціною), top — дорогі.
// chain — мережа (atb або silpo; Сільпо — лише в містах, де він є, — тоді його кошик є в stats).
function nyBasket(st, tier, chain = 'atb') {
  const b = st?.basket;
  const atb = b?.chains?.[chain];
  const ch = tier === 'cheap' ? atb : atb?.[tier] || atb;
  if (!ch) return null;
  const defs = b.items;
  const rows = defs.map((d, k) => {
    const x = ch.items[k];
    if (!x || x[6] || !x[1]) return { def: d, miss: true };
    const weighed = x[8] != null ? x[8] === 1 : x[4] === 1 && d[2] === 'кг';
    const packs = weighed ? 0 : Math.max(1, Math.ceil(d[3] / x[4] - 0.15));
    return { def: d, id: x[1], name: x[2], packs, weighed, size: x[4], price: x[3], tag: x[7], unitPrice: x[5], cost: weighed ? x[5] * d[3] : packs * x[3] };
  });
  const have = rows.filter((r) => !r.miss);
  if (have.length < defs.length / 2) return null;
  const byKey = new Map(rows.map((r) => [r.def[0], r]));
  const dishes = (b.dishes || []).map(([name, parts]) => [
    name,
    parts.reduce((a, [key, q]) => {
      const r = byKey.get(key);
      return a + (r && !r.miss ? r.unitPrice * q : 0);
    }, 0),
    parts.map(([key]) => byKey.get(key)).filter((r) => r?.miss).map((r) => r.def[1]),
    parts.map(([key, q]) => [byKey.get(key), q]).filter(([r]) => r),
  ]);
  const hist = (b.dates || []).map((dt, i) => [dt, ch.total?.[i]]).filter((h) => h[1] != null);
  return { rows, have, dishes, total: have.reduce((a, r) => a + r.cost, 0), hist, date: st.date };
}
// Докладно сторінка показує середній варіант; tiers — усі три (для порівняння).
function nyAll(st, chain = 'atb') {
  const mid = nyBasket(st, 'mid', chain);
  if (mid) mid.tiers = { cheap: nyBasket(st, 'cheap', chain), mid, top: nyBasket(st, 'top', chain) };
  if (mid && chain === 'atb') mid.silpo = nyAll(st, 'silpo');
  return mid;
}
const TIER_NAMES = [['cheap', 'Найдешевший'], ['mid', 'Середній'], ['top', 'Найдорожчий']];
const num = (v) => String(+v.toFixed(2)).replace('.', ',');
// Як порахована позиція (як nyCalc в app.js): вагові — «1,9 кг × 9,99 грн/кг», штучні — упаковки.
const nyCalc = (r) =>
  r.weighed
    ? `${num(r.def[3])} ${r.def[2]} × ${grn(r.unitPrice)}/${r.def[2]}`
    : `треба ${num(r.def[3])} ${r.def[2]}: ${r.packs} уп. по ${num(r.size)} ${r.def[2]} × ${grn(r.price)}`;
// Три варіанти поруч: сума кожного й таблиця «позиція — товар і ціна в кожному варіанті».
function nyTiers(ny) {
  const t = ny.tiers;
  const list = TIER_NAMES.filter(([k]) => t[k]);
  if (list.length < 2) return '';
  const cell = (r) => (!r || r.miss ? '<td>—</td>' : `<td><b>${grn(r.cost)}</b><br><small>${r.packs > 1 ? `${r.packs} × ` : ''}${pLink(r.id, esc(r.name))}</small></td>`);
  return `<section class="seo-sec"><h2>Три варіанти кошика</h2><ul class="seo-cities">${list.map(([k, n]) => `<li><span>${n}</span><b>${grnR(t[k].total)}</b></li>`).join('')}</ul>
<div class="seo-scroll"><table class="seo-table"><thead><tr><th>Позиція</th>${list.map(([, n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${ny.rows
    .map((r, k) => `<tr><th>${esc(r.def[1])} <small>${num(r.def[3])} ${r.def[2]}</small></th>${list.map(([key]) => cell(t[key].rows[k])).join('')}</tr>`)
    .join('')}</tbody></table></div></section>
<h2>Середній варіант докладно</h2>`;
}
// АТБ чи Сільпо: суми трьох варіантів обох мереж, покупка «кожна позиція там, де дешевше» і таблиця позицій
// середнього варіанта (як «Дві мережі» в кошику на сайті). Посилання на товар Сільпо — лише якщо для нього є сторінка (Київ).
function nySilpo(ny, where) {
  const s = ny.silpo;
  if (!s) return '';
  const both = ny.rows.reduce((a, r, k) => {
    const v = [r, s.rows[k]].filter((y) => y && !y.miss).map((y) => y.cost);
    return a + (v.length ? Math.min(...v) : 0);
  }, 0);
  const cheaper = ny.rows.filter((r, k) => !r.miss && !s.rows[k].miss && s.rows[k].cost < r.cost).length;
  const cell = (r) => (!r || r.miss ? '<td>—</td>' : `<td><b>${grn(r.cost)}</b><br><small>${r.packs > 1 ? `${r.packs} × ` : ''}${pLink(r.id, esc(r.name))}</small></td>`);
  return `<section class="seo-sec"><h2>АТБ чи Сільпо: де дешевше ${where}</h2>
<ul class="seo-cities">${TIER_NAMES.filter(([k]) => ny.tiers[k] && s.tiers[k])
    .map(([k, n]) => `<li><span>${n} варіант</span><span>АТБ <b>${grnR(ny.tiers[k].total)}</b> · Сільпо <b>${grnR(s.tiers[k].total)}</b></span></li>`)
    .join('')}</ul>
<p>Середній варіант, якщо кожну позицію купувати там, де вона дешевша: <b>${grnR(both)}</b>${cheaper ? ` (у Сільпо дешевше ${cheaper} ${plural(cheaper, 'позиція', 'позиції', 'позицій')})` : ' — у Сільпо жодна позиція не дешевша, тож усе вигідніше брати в АТБ'}.</p>
<div class="seo-scroll"><table class="seo-table"><thead><tr><th>Позиція (середній варіант)</th><th>АТБ</th><th>Сільпо</th></tr></thead><tbody>${ny.rows
    .map((r, k) => `<tr><th>${esc(r.def[1])} <small>${num(r.def[3])} ${r.def[2]}</small></th>${cell(r)}${cell(s.rows[k])}</tr>`)
    .join('')}</tbody></table></div></section>`;
}
const nyYear = (d) => (+d.slice(5, 7) >= 7 ? +d.slice(0, 4) + 1 : +d.slice(0, 4));
const stats = cities.map((c) => ({ c, st: read(`stats/${c.slug}.json`, null) })).filter((x) => x.st);
const baskets = stats.map(({ c, st }) => ({ c, ny: nyAll(st) })).filter((x) => x.ny);
for (const d of ['stats', 'novorichnyi-koshyk']) fs.rmSync(path.join(SITE, d), { recursive: true, force: true });

function nyBody(c, ny) {
  const year = nyYear(ny.date);
  const where = inCity(c.slug);
  // Історія вартості (scraper/stats.js) рахує й позиції, яких зараз немає (за оцінкою), тож з неї — лише відсоток зміни.
  const first = ny.hist.find((h) => h[1] > 0);
  const last = ny.hist.at(-1);
  const ch = first && last && first[0] < last[0] ? ((last[1] - first[1]) / first[1]) * 100 : 0;
  const trend = Math.abs(ch) >= 0.5 ? ` З ${fmtDate(first[0])} кошик ${ch > 0 ? 'подорожчав' : 'подешевшав'} на ${pct(Math.abs(ch)).slice(1)}.` : '';
  const items = ny.rows
    .map((r) =>
      r.miss
        ? `<li><span>${esc(r.def[1])}</span><span class="note">немає в АТБ міста</span></li>`
        : `<li><span>${esc(r.def[1])}: ${pLink(r.id, `${r.packs > 1 ? `${r.packs} × ` : ''}${esc(r.name)}`)}${r.tag === 'card' ? ' <small>з карткою</small>' : ''}<br><small>${nyCalc(r)}</small></span><b>${grn(r.cost)}</b></li>`,
    )
    .join('');
  const miss = ny.rows.filter((r) => r.miss).map((r) => r.def[1]);
  const spark = sparkline(ny.hist.map(([dt, v]) => [dt, v]));
  return `<div class="seo" data-city="${c.slug}" data-scroll="ny">
<nav class="seo-crumbs"><a href="/novorichnyi-koshyk/">Новорічний кошик</a> › <a href="/stats/${c.slug}/">Статистика ${esc(c.name)}</a></nav>
<h1>Новорічний кошик ${year} ${where}</h1>
<p class="seo-price">${grnR(ny.total)} <small>продукти на новорічний стіл для 4 людей в АТБ ${where} — середній варіант</small></p>
<p>Для основних страв новорічного столу — три варіанти: з найдешевших товарів АТБ ${where}${ny.silpo ? ' (нижче — те саме в Сільпо й порівняння)' : ''}, з типових (посередині за ціною серед відповідних товарів) і з дорогих (дорожчих за більшість; у ньому й справжня червона ікра, в інших — імітована). Ціни з акціями й з карткою АТБ.${trend} Ціни за ${fmtDate(ny.date)}.</p>
${nyTiers(ny)}
${spark ? `<section class="seo-sec"><h2>Як змінювалась вартість кошика</h2>${spark.replace('class="spark"', 'class="seo-spark"')}</section>` : ''}
${ny.dishes.length ? `<section class="seo-sec"><h2>Скільки коштують страви</h2><ul class="seo-cities">${ny.dishes.map(([n, v, miss]) => `<li><span>${esc(n)}${miss.length ? ` <small>без: ${esc(miss.join(', ').toLowerCase())}</small>` : ''}</span><b>${grnR(v)}</b></li>`).join('')}</ul></section>
${ny.dishes.map(([n, v, , parts]) => `<section class="seo-sec"><h3>${esc(n)} — ${grnR(v)}</h3><ul class="seo-cities">${parts
        .map(([r, q]) => `<li><span>${esc(r.def[1])} — ${num(q)} ${r.def[2]}${r.miss ? '' : ` <small>× ${grn(r.unitPrice)}/${r.def[2]}</small>`}</span><b>${r.miss ? 'немає в АТБ' : grn(r.unitPrice * q)}</b></li>`)
        .join('')}</ul></section>`).join('')}` : ''}
${nySilpo(ny, where)}
<section class="seo-sec"><h2>Що купити в АТБ</h2><ul class="seo-cities">${items}</ul>${miss.length ? `<p class="note">Немає в АТБ міста: ${esc(miss.join(', '))} — у суму не входить.</p>` : ''}</section>
<p class="note">Штучні товари рахуємо цілими упаковками, вагові — за потрібну вагу; страви — за ціною лише тієї частини, що йде в страву.</p>
${ny.have.some((r) => catalog[r.id]?.group === 'Алкоголь') ? `<p class="age-note">18+ · Надмірне вживання алкоголю шкідливе для вашого здоров'я. Продаж алкогольних напоїв особам до 18 років заборонено.</p>` : ''}
<a class="btn btn--primary" href="/#/list">Відкрити кошик і додати в список покупок</a>
</div>`;
}

// Сільпо (де є): та сама картина «що дорожчає», коротше.
function silpoRising(r, where) {
  if (!r) return '';
  return `<section class="seo-sec"><h2>Сільпо ${where}: що дорожчає</h2>
<p>За ${r.days} ${plural(r.days, 'день', 'дні', 'днів')} звичайні ціни Сільпо змінилися в середньому на <b>${pct(r.avg)}</b>: подорожчало ${r.up.toLocaleString('uk')} ${plural(r.up, 'товар', 'товари', 'товарів')}, подешевшало ${r.down.toLocaleString('uk')}.</p>
<ul class="seo-cities">${r.cats
    .slice(0, 10)
    .map(([n, v, k]) => `<li><span>${esc(n)} <small>${k} ${plural(k, 'товар', 'товари', 'товарів')}</small></span><b>${pct(v)}</b></li>`)
    .join('')}</ul>
${r.top?.length ? `<h3>Товари Сільпо, що найбільше подорожчали</h3><ul class="seo-cities">${r.top
    .slice(0, 10)
    .map(([id, n, a, b, v]) => `<li><span>${pLink(id, esc(n))}</span><span>${grn(a)} → <b>${grn(b)}</b> (${pct(v, 0)})</span></li>`)
    .join('')}</ul>` : ''}</section>`;
}
const chainsName = (st) => (st.rising?.silpo || st.basket?.chains?.silpo ? 'АТБ і Сільпо' : 'АТБ');

function statsBody(c, st, ny) {
  const r = st.rising?.atb;
  const where = inCity(c.slug);
  const rising = r
    ? `<p>За ${r.days} ${plural(r.days, 'день', 'дні', 'днів')} (з ${fmtDate(r.from)}) звичайні ціни АТБ ${where} змінилися в середньому на <b>${pct(r.avg)}</b>: подорожчало ${r.up.toLocaleString('uk')} ${plural(r.up, 'товар', 'товари', 'товарів')}, подешевшало ${r.down.toLocaleString('uk')}.</p>
<section class="seo-sec"><h2>Категорії, що дорожчають найшвидше</h2><ul class="seo-cities">${r.cats
        .slice(0, 10)
        .map(([n, v, k]) => `<li><span>${esc(n)} <small>${k} ${plural(k, 'товар', 'товари', 'товарів')}</small></span><b>${pct(v)}</b></li>`)
        .join('')}</ul></section>
${r.top?.length ? `<section class="seo-sec"><h2>Товари, що найбільше подорожчали</h2><ul class="seo-cities">${r.top
        .filter(([id]) => catalog[id]?.group !== 'Тютюнові вироби')
        .map(([id, n, a, b, v]) => `<li>${pLink(id, esc(n))}<span>${grn(a)} → <b>${grn(b)}</b> (${pct(v, 0)})</span></li>`)
        .join('')}</ul></section>` : ''}
<p class="note">Звичайна ціна — без акцій: порівнюємо останню ціну не на акції сьогодні й ${fmtDate(r.from)}. Категорія — середнє її товарів (від 8).</p>`
    : '<p>Історія цін у цьому місті ще коротка — порахуємо, щойно набереться тиждень.</p>';
  return `<div class="seo" data-city="${c.slug}">
<nav class="seo-crumbs"><a href="/stats/">Статистика цін</a></nav>
<h1>Статистика цін ${chainsName(st)} ${where}: що дорожчає найшвидше</h1>
${rising}
${silpoRising(st.rising?.silpo, where)}
${ny ? `<section class="seo-sec"><h2>Новорічний кошик ${nyYear(ny.date)}</h2><p>Продукти на новорічний стіл для 4 людей в АТБ ${where} — <b>${grnR(ny.total)}</b>${ny.silpo ? `, у Сільпо — <b>${grnR(ny.silpo.total)}</b> (середній варіант)` : ''}. <a href="/novorichnyi-koshyk/${c.slug}/">Страви й що купити →</a></p></section>` : ''}
<a class="btn btn--primary" href="/#/stats">Відкрити статистику на сайті</a>
</div>`;
}

const cityLinks = (base, list, val) => `<ul class="seo-cities">${list.map((x) => `<li><a href="/${base}/${x.c.slug}/">${esc(x.c.name)}</a>${val ? `<b>${val(x)}</b>` : ''}</li>`).join('')}</ul>`;
const kyivStats = stats.find((x) => x.c.slug === HOME);
const kyivNy = baskets.find((x) => x.c.slug === HOME);
const alpha = (list) => [...list].sort((a, b) => a.c.name.localeCompare(b.c.name, 'uk'));
for (const { c, st } of stats) {
  const ny = baskets.find((x) => x.c === c)?.ny;
  const r = st.rising?.atb;
  writePage(
    `stats/${c.slug}`,
    appPage({
      title: `Що дорожчає в ${chainsName(st)} ${inCity(c.slug)} — статистика цін | Жаба`,
      desc: `${r ? `Звичайні ціни АТБ ${inCity(c.slug)} за ${r.days} днів: ${pct(r.avg)} у середньому, подорожчало ${r.up} товарів. ` : ''}${st.rising?.silpo ? `Сільпо: ${pct(st.rising.silpo.avg)}. ` : ''}Категорії й товари, що дорожчають найшвидше${ny ? `, новорічний кошик — ${grnR(ny.total)}` : ''}.`,
      canon: `/stats/${c.slug}/`,
      body: statsBody(c, st, ny),
    }),
  );
  urls.push(`${ORIGIN}/stats/${c.slug}/`);
}
if (kyivStats) {
  // /stats/ — Київ і перелік міст (canonical — на себе: це окрема сторінка зі списком міст).
  const body = statsBody(kyivStats.c, kyivStats.st, kyivNy?.ny).replace(
    /<\/div>$/,
    `<section class="seo-sec"><h2>Статистика цін в інших містах</h2>${cityLinks('stats', alpha(stats))}</section></div>`,
  );
  writePage('stats', appPage({ title: 'Статистика цін АТБ і Сільпо: що дорожчає найшвидше | Жаба', desc: `Як змінюються звичайні ціни АТБ у ${stats.length} містах і Сільпо там, де він є: категорії й товари, що дорожчають найшвидше, новорічний кошик.`, canon: '/stats/', body }));
  urls.push(`${ORIGIN}/stats/`);
}
for (const { c, ny } of baskets) {
  const year = nyYear(ny.date);
  writePage(
    `novorichnyi-koshyk/${c.slug}`,
    appPage({
      title: `Новорічний кошик ${year} ${inCity(c.slug)} — ціна в ${ny.silpo ? 'АТБ і Сільпо' : 'АТБ'} | Жаба`,
      desc: `Продукти на новорічний стіл для 4 людей в АТБ ${inCity(c.slug)} — ${grnR(ny.total)}${ny.silpo ? `, у Сільпо — ${grnR(ny.silpo.total)}` : ''}: Олів'є, шуба, крабовий салат, курка з картоплею. Скільки коштує кожна страва і що купити.`,
      canon: `/novorichnyi-koshyk/${c.slug}/`,
      body: nyBody(c, ny),
    }),
  );
  urls.push(`${ORIGIN}/novorichnyi-koshyk/${c.slug}/`);
}
if (kyivNy) {
  const year = nyYear(kyivNy.ny.date);
  const body = nyBody(kyivNy.c, kyivNy.ny).replace(
    /<\/div>$/,
    `<section class="seo-sec"><h2>Новорічний кошик в інших містах</h2>${cityLinks('novorichnyi-koshyk', alpha(baskets), (x) => {
      const n = x.ny.rows.length - x.ny.have.length;
      return `${grnR(x.ny.total)}${n ? ` <small>без ${n} ${plural(n, 'позиції', 'позицій', 'позицій')}</small>` : ''}${x.ny.silpo ? ` <small>· Сільпо ${grnR(x.ny.silpo.total)}</small>` : ''}`;
    })}<p class="note">Позиції, яких немає в АТБ міста, у суму не входять — тому суми різних міст не завжди можна порівнювати напряму.</p></section></div>`,
  );
  writePage(
    'novorichnyi-koshyk',
    appPage({
      title: `Новорічний кошик ${year}: скільки коштує новорічний стіл в АТБ і Сільпо | Жаба`,
      desc: `Вартість продуктів на новорічний стіл ${year} в АТБ у ${baskets.length} містах і в Сільпо: у Києві — ${grnR(kyivNy.ny.total)} в АТБ${kyivNy.ny.silpo ? `, ${grnR(kyivNy.ny.silpo.total)} у Сільпо` : ''}. Страви, що купити й як змінювалась ціна.`,
      canon: '/novorichnyi-koshyk/',
      body,
    }),
  );
  urls.push(`${ORIGIN}/novorichnyi-koshyk/`);
}

fs.writeFileSync(
  path.join(SITE, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc><lastmod>${updated}</lastmod></url>`).join('\n')}\n</urlset>\n`,
);
console.log(`SEO: сторінок товарів АТБ ${n}, Сільпо ${nSilpo}, зараз немає в продажу: АТБ ${goneAtb}, Сільпо ${nGone - goneAtb}, розділів ${groups.size}, у sitemap ${urls.length} адрес`);
