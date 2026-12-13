// Статичні сторінки для пошуковиків: сайт — односторінковий (#/p/<id>), а адреси з # Google не індексує.
// Тут для кожного товару АТБ будується сторінка site/p/<id>/ — це сам сайт (index.html з тими самими скриптами), у якому
// замість порожнього <main id="app"> уже є текст про товар (назва, ціна в Києві й по містах, історія, перевірка акції):
// його бачать пошуковики, а людина — поки вантажиться сайт; далі boot.js міняє адресу на /#/p/<id> (без переходу),
// і сайт показує повноцінну сторінку товару. Плюс каталог розділів site/catalog/ і sitemap.xml.
// Запускається під час публікації (.github/workflows/deploy.yml) з даних у site/data; у git результат не зберігається.
//
//   node .github/seo/build.mjs   — локально, щоб переглянути (npm run serve → /p/<id>/)
import crypto from 'node:crypto';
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

// Перевірка акції (спрощено, як «⚠ Завищені акції» на сайті): ціна перед поточною акцією нижча за «ціну до знижки».
function saleCheck(hist, price, oldPrice) {
  let i = hist.length - 1;
  while (i >= 0 && hist[i][2] != null) i--;
  for (; i >= 0; i--) if (hist[i][1] != null) break;
  if (i < 0) return null;
  const ref = hist[i][1];
  if (ref < oldPrice - 0.01) return { fake: true, ref, real: Math.round((1 - price / ref) * 100) };
  return { fake: false, ref };
}

// Маленький графік ціни (SVG, без скриптів): ступінчаста лінія за весь відстежений період.
function sparkline(hist) {
  const pts = hist.filter((h) => h[1] != null).map((h) => [Date.parse(h[0]), h[1]]);
  if (pts.length < 2 || pts.every((p) => p[1] === pts[0][1])) return ''; // рівна лінія нічого не каже
  const end = Date.parse(updated);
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

// Єдиний скрипт сторінки. Політика безпеки (CSP) дозволяє лише його — за хешем вмісту, тож хеш рахуємо з цього ж тексту.
// Стоїть у <head>, щоб перехід у сайт (нижче) стався до показу сторінки.
const STATS_JS = `
// Посилання з кнопки «Поділитися» (/p/<id>/?go) — одразу на сторінку товару в самому сайті. Месенджери беруть прев'ю
// з цієї сторінки без скриптів, а пошуковики заходять без ?go (адреси з sitemap.xml, canonical) — для них сторінка лишається.
(function(){var m=location.pathname.match(/^\\/p\\/(\\d+)\\/?$/);if(m&&/[?&]go(=|&|$)/.test(location.search)){location.replace('/#/p/'+m[1]);window.__go=1}})();
// Анонімний перегляд сторінки (GoatCounter) — як на основному сайті, з тими самими винятками.
(function(){if(window.__go)return;try{if(localStorage.getItem('noStats')==='1'||localStorage.getItem('dev')==='1'||navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true||location.hostname!=='zhaba.in.ua')return}catch(e){}
var r=document.referrer.indexOf(location.origin)===0?'':document.referrer;
new Image().src='https://fima02.goatcounter.com/count?'+new URLSearchParams({p:location.pathname,t:document.title.slice(0,120),r:r,s:screen.width,rnd:Math.random().toString(36).slice(2)})})();
// Сторінки алкоголю: спершу запит віку (те саме запам'ятоване підтвердження, що й на сайті).
document.addEventListener('DOMContentLoaded',function(){var g=document.getElementById('age');if(!g)return;var ok=false;try{ok=localStorage.getItem('age18')==='1'}catch(e){}if(ok)return;g.hidden=false;document.body.classList.add('age-lock');g.querySelector('button').onclick=function(){try{localStorage.setItem('age18','1')}catch(e){}g.hidden=true;document.body.classList.remove('age-lock')}});
`;
const CSP = [
  "default-src 'self'",
  `script-src 'sha256-${crypto.createHash('sha256').update(STATS_JS).digest('base64')}'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const AGE_GATE = `<div class="age" id="age" hidden><div class="age__box"><b class="age__mark">18+</b><h2>Вам уже є 18 років?</h2><p>Тут ціни на алкоголь — їх показуємо лише повнолітнім.</p><p><button type="button" class="btn">Так, мені вже є 18</button> <a class="btn btn--ghost" href="/">Ні</a></p></div></div>`;
// Сторінка товару = index.html сайту: <base href="/"> (усі відносні адреси — від кореня), свої заголовок, опис, canonical
// і картинка для прев'ю, а в <main id="app"> — готовий текст. Скрипти — ті самі, що на головній (політика безпеки та сама).
const INDEX = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
function appPage({ title, desc, canon, body, og }) {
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
  sub(/(<meta property="og:image" content=")[^"]*/, `$1${esc(og)}`);
  sub(/\s*<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>/, '');
  sub(/(<meta name="twitter:card" content=")[^"]*/, '$1summary');
  sub(/(<link rel="canonical" href=")[^"]*/, `$1${ORIGIN}${canon}`);
  sub(/<main class="wrap" id="app"><\/main>/, `<main class="wrap" id="app">${body}</main>`);
  return h;
}

const page = ({ title, desc, canon, body, og, adult }) => `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${canon}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Жаба — трекер супермаркетів">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${canon}">
<meta property="og:image" content="${esc(og || `${ORIGIN}/og.png`)}">
<meta name="twitter:card" content="${og ? 'summary' : 'summary_large_image'}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/seo.css">
<script>${STATS_JS}</script>
</head>
<body>
<header class="top"><a class="logo" href="/"><img src="/icon.svg" alt="" width="32" height="32"><span><b>Жаба</b><small>історія цін у супермаркетах</small></span></a></header>
<main>
${body}
</main>
${adult ? AGE_GATE : ''}
<footer><p>Ціни зібрано з сайту АТБ для одного магазину в кожному місті; в інших магазинах можуть відрізнятися. Оновлено ${fmtDate(updated)}.</p>
<p><a href="/">Головна</a> · <a href="/catalog/">Усі товари</a> · <a href="/#/privacy">Конфіденційність</a></p></footer>
</body>
</html>
`;

function writePage(rel, html) {
  const dir = path.join(SITE, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

for (const d of ['p', 'catalog']) fs.rmSync(path.join(SITE, d), { recursive: true, force: true });

const urls = [`${ORIGIN}/`, `${ORIGIN}/catalog/`];
const groups = new Map(); // розділ → [{ id, name, price }]
let n = 0;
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
  const seen = hist.filter((h) => h[1] != null).map((h) => h[1]);
  const changes = hist.filter((h, k) => k && h[1] != null && h[1] !== hist[k - 1][1]).length;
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
  if (seen.length) facts.push(`<li>Ціну відстежуємо з <b>${fmtDate(hist[0][0])}</b>: ${Math.min(...seen) === Math.max(...seen) ? '' : `найнижча — <b>${grn(Math.min(...seen))}</b>, найвища — <b>${grn(Math.max(...seen))}</b>, `}${changes ? `змінювалась <b>${changes}</b> раз${changes % 10 >= 2 && changes % 10 <= 4 && (changes % 100 < 12 || changes % 100 > 14) ? 'и' : changes % 10 === 1 && changes % 100 !== 11 ? '' : 'ів'}` : 'ціна не змінювалась'}.</li>`);
  if (prices.length > 1) facts.push(`<li>У ${prices.length} містах: найдешевше — <b>${grn(lo.price)}</b> (${esc(cityName[lo.slug])}), найдорожче — <b>${grn(hi.price)}</b> (${esc(cityName[hi.slug])}).</li>`);
  const verdict = !home.old
    ? ''
    : !check
      ? `<p class="box">Акція: −${Math.round((1 - home.price / home.old) * 100)}% від ${grn(home.old)}. Історії до акції ще замало, щоб її перевірити.</p>`
      : check.fake
        ? `<p class="box box--warn"><b>⚠ Ціну до знижки завищено.</b> Перед акцією товар коштував ${grn(check.ref)}, а не ${grn(home.old)}: реальна знижка — ${check.real > 0 ? `${check.real}%` : 'відсутня'}, а не ${Math.round((1 - home.price / home.old) * 100)}%.</p>`
        : `<p class="box box--good"><b>✓ Чесна знижка.</b> Перед акцією товар коштував ${grn(check.ref)} — знижка −${Math.round((1 - home.price / home.old) * 100)}% справжня.</p>`;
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
${verdict.replace(/class="box( box--(\w+))?"/, (m, _, k) => `class="seo-box${k ? ` seo-box--${k}` : ''}"`)}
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
  n++;
}

const sorted = [...groups].sort((a, b) => a[0].localeCompare(b[0], 'uk'));
writePage(
  'catalog',
  page({
    title: 'Усі товари АТБ — ціни та історія цін | Жаба',
    desc: `Каталог ${n} товарів АТБ з історією цін у ${cities.length} містах: розділи, поточні ціни, перевірка акцій.`,
    canon: '/catalog/',
    body: `<h1>Усі товари АТБ</h1><p>${n} товарів з історією цін у ${cities.length} містах. Оберіть розділ:</p>
<ul class="groups">${sorted.map(([g, list]) => `<li><a href="/catalog/${slugify(g)}/">${esc(g)}</a> <small>${list.length}</small></li>`).join('')}</ul>`,
  }),
);
for (const [g, list] of sorted) {
  list.sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  writePage(
    `catalog/${slugify(g)}`,
    page({
      title: `${g} — ціни в АТБ та історія цін | Жаба`,
      desc: `${g}: ${list.length} товарів АТБ з поточними цінами (Київ) і графіком зміни ціни. Перевірте, чи справжня знижка.`,
      canon: `/catalog/${slugify(g)}/`,
      adult: g === 'Алкоголь',
      body: `<nav class="crumbs"><a href="/catalog/">Усі товари</a></nav><h1>${esc(g)}</h1>
<ul class="list">${list.map((p) => `<li><a href="/p/${p.id}/">${esc(p.name)}</a><b class="${p.old ? 'sale' : ''}">${grn(p.price)}</b></li>`).join('')}</ul>`,
    }),
  );
  urls.push(`${ORIGIN}/catalog/${slugify(g)}/`);
}

fs.writeFileSync(
  path.join(SITE, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc><lastmod>${updated}</lastmod></url>`).join('\n')}\n</urlset>\n`,
);
console.log(`SEO: сторінок товарів ${n}, розділів ${groups.size}, у sitemap ${urls.length} адрес`);
