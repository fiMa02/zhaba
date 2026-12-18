// Те, що має виконатися до першого малювання сторінки. Окремим файлом, а не вбудованим <script>, — щоб політика безпеки
// (Content-Security-Policy в index.html) могла заборонити будь-які вбудовані скрипти.

// Сторінка товару для пошуковиків (/p/<id>/, будує .github/seo/build.mjs) — це той самий сайт із готовим текстом про товар.
// Міняємо адресу на сайтову /#/p/<id> без переходу (history.replaceState, не переадресація — для Google сторінка лишається
// сама собою), і app.js показує повноцінну сторінку товару. Так само відкриваються посилання «Поділитися» (/p/<id>/?go).
// Каталог (/catalog/, /catalog/<розділ>/) — так само: адреса /#/all, а розділ app.js бере з data-group у тексті сторінки.
// Статистика (/stats/…) — адреса /#/stats, новорічний кошик (/novorichnyi-koshyk/…) — /#/list (він у списку покупок);
// місто app.js бере з data-city.
(function () {
  var m = location.pathname.match(/^\/p\/(\d+)\/?$/);
  if (m) history.replaceState(null, '', '/#/p/' + m[1]);
  else if (/^\/catalog(\/[\w-]+)?\/?$/.test(location.pathname)) history.replaceState(null, '', '/#/all');
  else if (/^\/stats(\/[\w-]+)?\/?$/.test(location.pathname)) history.replaceState(null, '', '/#/stats');
  else if (/^\/novorichnyi-koshyk(\/[\w-]+)?\/?$/.test(location.pathname)) history.replaceState(null, '', '/#/list');
})();

// Фіксований масштаб: iOS Safari ігнорує user-scalable=no, тож щипок гасимо вручну.
['gesturestart', 'gesturechange'].forEach(function (t) {
  document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
});

// Переїзд зі старої адреси (fima02.github.io/pricetrail) і з http на https: передають збережене в браузері
// (обране, список покупок, місто, налаштування) у #move=… — переносимо, не перезаписуючи вже наявного тут.
// Посилання з #move= може зробити будь-хто, тож беремо лише відомі ключі з даними користувача й лише рядки розумного
// розміру. Панель розробника (dev), ключ GoatCounter (gcKey) і вибір дизайну (ui) так не переносяться.
(function () {
  if (location.hash.indexOf('#move=') !== 0) return;
  var ALLOWED = ['favs', 'cart', 'city', 'chain', 'theme', 'per', 'pairs', 'tileVs', 'vsOpen', 'fpanel', 'welcomed', 'tsRecent', 'beta', 'noStats', 'stDay'];
  var to = '';
  try {
    var bin = atob(location.hash.slice(6).replace(/-/g, '+').replace(/_/g, '/'));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var d = JSON.parse(new TextDecoder().decode(bytes));
    var s = d && typeof d.s === 'object' ? d.s : {};
    for (var k in s) {
      if (ALLOWED.indexOf(k) < 0 || typeof s[k] !== 'string' || s[k].length > 100000) continue;
      if (localStorage.getItem(k) == null) localStorage.setItem(k, s[k]);
    }
    // Куди повернутись — лише маршрут сайту (#/…), не довільний текст.
    if (typeof d.h === 'string' && /^#\/[^\s]*$/.test(d.h) && d.h.length < 500) to = d.h;
  } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search + to);
})();

// http → https разом зі збереженим: для браузера це різні сайти. Поки GitHub не видав сертифікат домену,
// https не відповідає — лишаємось на http; коли запрацює — переходимо й переносимо дані (як вище, через #move=).
(function () {
  if (location.protocol !== 'http:' || location.hostname !== 'zhaba.in.ua' || !window.fetch) return;
  fetch('https://zhaba.in.ua/manifest.webmanifest', { mode: 'no-cors', cache: 'no-store' }).then(function () {
    var s = {};
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i), v = localStorage.getItem(k); if (v != null && v.length < 100000) s[k] = v; } } catch (e) {}
    var to = 'https://zhaba.in.ua' + location.pathname + location.search;
    if (Object.keys(s).length) {
      var bytes = new TextEncoder().encode(JSON.stringify({ s: s, h: location.hash }));
      var bin = '';
      for (var j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
      to += '#move=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } else to += location.hash;
    location.replace(to);
  }).catch(function () {});
})();

// Тема: 'light' / 'dark' — вибір користувача, інакше як у системі. Ставимо до першого малювання.
(function () {
  var dark = matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = function () {
    var t = null;
    try { t = localStorage.getItem('theme'); } catch (e) {}
    var on = t === 'dark' || (t !== 'light' && dark.matches);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = on ? '#122e1b' : '#d3f0d9';
  };
  applyTheme();
  dark.addEventListener('change', applyTheme);
})();

// Новорічне оформлення (ny.css, ny.js) — з 15 грудня до 14 січня. Вимикач для всіх — файл ny.json у сховищі даних
// ({"on": false} — вимкнено), його перемикає пульт; ny.js перевіряє файл при кожному відкритті. Щоб не блимало,
// останню відповідь пам'ятаємо (nyOff) і, якщо оформлення було вимкнене, до перевірки його не показуємо.
// На локальному перегляді: ?ny=1 — увімкнути незалежно від дати й файлу, ?ny=0 — вимкнути, ?ny=auto — як на сайті.
(function () {
  var h = document.documentElement, force = null, off = false;
  try {
    if (['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0) {
      var q = new URLSearchParams(location.search).get('ny');
      if (q === 'auto') localStorage.removeItem('ny');
      else if (q === '0' || q === '1') localStorage.setItem('ny', q);
      force = localStorage.getItem('ny');
    }
    off = localStorage.getItem('nyOff') === '1';
  } catch (e) {}
  if (force === '0') return;
  var d = new Date(), m = d.getMonth(), day = d.getDate();
  if (force !== '1' && !((m === 11 && day >= 15) || (m === 0 && day <= 14))) return;
  if (force === '1') h.dataset.nyForce = '1';
  if (force === '1' || !off) h.dataset.ny = '1';
  document.write('<link rel="stylesheet" href="ny.css?v=161"><script src="ny.js?v=161" defer></' + 'script>');
})();

// Дизайн «Цінник» — основний. Старий (звичайний) лишився резервом і вмикається лише на локальному перегляді
// (localhost): ?ui=classic — увімкнути (запам'ятовується), ?ui=tsinnyk — повернути «Цінник».
(function () {
  var u = 'tsinnyk';
  if (['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0) {
    var q = new URLSearchParams(location.search).get('ui');
    try {
      if (q === 'classic' || q === '0') localStorage.setItem('ui', 'classic');
      else if (q != null) localStorage.removeItem('ui');
      if (localStorage.getItem('ui') === 'classic') u = 'classic';
    } catch (e) {}
  }
  if (u !== 'tsinnyk') return;
  var h = document.documentElement;
  h.dataset.ui = u;
  // Тема — та сама, що й на звичайному сайті (світла / темна / як у системі); міняємо лише колір смужки браузера.
  var base = window.applyTheme;
  window.applyTheme = function () {
    base();
    document.querySelector('meta[name=theme-color]').content = h.dataset.theme === 'dark' ? '#181915' : '#F6F2EA';
  };
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  document.write('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=Golos+Text:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&display=swap">' +
    '<link rel="stylesheet" href="skin-tsinnyk.css?v=161">');
})();
