// Новорічне оформлення (завантажує boot.js з 15 грудня до 14 січня; вимикач для всіх — ny.json у сховищі даних):
//   візерунок зі сніжинок у шапці сайту (ny.css), сніг на тлі сторінки — позаду вмісту й не на шапці,
//   гірлянда під шапкою, на головній — смужка «До Нового року …», жаба в шапці Діда Мороза.
(function () {
  var h = document.documentElement;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Шапка Діда Мороза на жабі (додаємо в її SVG; app.js може перемалювати логотип — тоді додаємо знову) ----------
  var HAT = '<g class="ny-hat"><path d="M32 5C37-9 49-17 60-13l-3 17Z" fill="#D63A2F"/><path d="M44-9c5-3 11-4 16-4" stroke="#B02A22" stroke-width="2" fill="none" stroke-linecap="round"/>' +
    '<circle cx="60" cy="-13" r="4.6" fill="#fff"/><rect x="30" y="1" width="30" height="7.5" rx="3.75" fill="#fff"/></g>';
  function hats() {
    document.querySelectorAll('svg.ts-frog').forEach(function (s) {
      if (!s.querySelector('.ny-hat')) s.insertAdjacentHTML('beforeend', HAT);
    });
  }

  // ---------- Сніг на тлі: полотно позаду всього вмісту (z-index: -1), шапка сайту його закриває ----------
  var stopped = false;
  function snow(max) {
    if (reduce) return;
    var c = document.createElement('canvas');
    c.className = 'ny-snow';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    var x = c.getContext('2d'), W = 0, H = 0, fl = [], last = 0, sy = scrollY, dy = 0;
    // Прокрутка зсуває сніг разом зі сторінкою, як у просторі: ближчі (більші) сніжинки — швидше, дальні — повільніше.
    addEventListener('scroll', function () { dy += scrollY - sy; sy = scrollY; }, { passive: true });
    function mk(anywhere) {
      var r = Math.random() * 2.2 + 0.8;
      return { x: Math.random() * W, y: anywhere ? Math.random() * H : -6, r: r, s: r * 0.22 + 0.25, a: Math.random() * 6.3, w: Math.random() * 0.02 + 0.006, o: Math.random() * 0.45 + 0.4 };
    }
    function size() {
      var d = Math.min(devicePixelRatio || 1, 2);
      W = innerWidth; H = innerHeight;
      c.width = W * d; c.height = H * d;
      x.setTransform(d, 0, 0, d, 0, 0);
      var n = Math.min(max, Math.round(W * H / 15000));
      while (fl.length < n) fl.push(mk(true));
      fl.length = n;
    }
    function tick(t) {
      var k = last ? Math.min((t - last) / 16.7, 3) : 1;
      last = t;
      x.clearRect(0, 0, W, H);
      // У світлій темі білий сніг на кремовому тлі не видно — там сніжинки сіро-блакитні.
      var rgb = h.dataset.theme === 'dark' ? '255,255,255' : '120,150,190';
      var sd = dy;
      dy = 0;
      for (var i = 0; i < fl.length; i++) {
        var f = fl[i];
        f.a += f.w * k;
        f.y += f.s * k - sd * (0.15 + f.r * 0.2);
        f.x += Math.sin(f.a) * 0.35 * k;
        // Вийшла за край — повертається з протилежного (і згори, і знизу: прокрутка буває в обидва боки).
        if (f.y > H + 6) { f.y -= H + 12; f.x = Math.random() * W; }
        else if (f.y < -6) { f.y += H + 12; f.x = Math.random() * W; }
        x.beginPath();
        x.fillStyle = 'rgba(' + rgb + ',' + f.o + ')';
        x.arc(f.x, f.y, f.r, 0, 6.283);
        x.fill();
      }
      if (!stopped) requestAnimationFrame(tick);
      else c.remove();
    }
    size();
    addEventListener('resize', size);
    requestAnimationFrame(tick);
  }

  // ---------- Гірлянда під шапкою ----------
  function garland() {
    var top = document.querySelector('header.top');
    if (!top) return;
    var g = document.createElement('div');
    g.className = 'ny-garland';
    g.setAttribute('aria-hidden', 'true');
    top.appendChild(g);
    var COLORS = ['#E5483B', '#F2C14E', '#3FA34D', '#4A90E2'];
    function draw() {
      var W = top.clientWidth, span = W < 600 ? 90 : 130, n = Math.max(2, Math.round(W / span)), step = W / n, sag = 12;
      var wire = '', bulbs = '', b = 0;
      for (var i = 0; i < n; i++) {
        var x0 = i * step, x1 = x0 + step, cx = x0 + step / 2;
        wire += 'M' + x0 + ' 2Q' + cx + ' ' + (2 + sag * 2) + ' ' + x1 + ' 2';
        // Лампочки на провисаючому дроті (точки тієї самої квадратичної кривої).
        for (var j = 1; j <= 3; j++) {
          var t = j / 4, bx = x0 + step * t, by = 2 + 4 * sag * t * (1 - t);
          var col = COLORS[b % COLORS.length];
          bulbs += '<g class="ny-b" style="--c:' + col + ';--d:' + ((b * 0.37) % 2.4).toFixed(2) + 's" transform="translate(' + bx.toFixed(1) + ' ' + by.toFixed(1) + ') rotate(' + ((t - 0.5) * -40).toFixed(0) + ')">' +
            '<rect x="-2.2" y="0" width="4.4" height="4" rx="1" fill="#5b5f55"/><ellipse cx="0" cy="9" rx="3.6" ry="5.4" fill="' + col + '"/></g>';
          b++;
        }
      }
      g.innerHTML = '<svg width="' + W + '" height="34" viewBox="0 0 ' + W + ' 34"><path d="' + wire + '" fill="none" stroke="#3d4a3f" stroke-width="1.4"/>' + bulbs + '</svg>';
    }
    draw();
    addEventListener('resize', draw);
  }

  // ---------- Відлік до Нового року (смужка на головній) ----------
  function countdown() {
    var app = document.getElementById('app');
    if (!app) return;
    var el = document.createElement('div');
    el.className = 'wrap ny-count';
    app.parentNode.insertBefore(el, app);
    function plural(n, a, b, c) { var m = n % 10, d = n % 100; return m === 1 && d !== 11 ? a : m >= 2 && m <= 4 && (d < 10 || d >= 20) ? b : c; }
    function upd() {
      var now = new Date(), y = now.getMonth() === 0 && now.getDate() <= 14 ? now.getFullYear() : now.getFullYear() + 1;
      var ms = new Date(y, 0, 1) - now;
      var main;
      if (ms <= 0) main = '<b>З Новим ' + y + ' роком!</b> <span>Хай ціни не душать, а знижки будуть чесні 🐸</span>';
      else {
        var d = Math.floor(ms / 864e5), hh = Math.floor(ms / 36e5) % 24, mm = Math.floor(ms / 6e4) % 60;
        main = '<span>До Нового року</span> <b class="ny-count__n">' + d + '</b> ' + plural(d, 'день', 'дні', 'днів') +
          ' <b class="ny-count__n">' + hh + '</b> год <b class="ny-count__n">' + mm + '</b> хв' +
          '<span class="ny-count__wish">Встигніть купити товари до новорічного столу 🐸 <a href="#/list" data-ny-go>Новорічний кошик →</a></span>';
      }
      el.innerHTML = '<div class="ny-count__in"><span class="ny-count__tree" aria-hidden="true">🎄</span><span class="ny-count__txt">' + main + '</span></div>';
    }
    upd();
    timer = setInterval(upd, 20000);
  }

  var started = false, timer = 0;
  function start() {
    if (started) return;
    stopped = false;
    started = true;
    h.dataset.ny = '1';
    hats();
    new MutationObserver(function () { if (started) hats(); }).observe(document.body, { childList: true, subtree: true });
    snow(110);
    garland();
    countdown();
  }
  // Вимикач спрацював, поки сторінка відкрита, — прибираємо все, що додали.
  function stop() {
    delete h.dataset.ny;
    if (!started) return;
    started = false;
    stopped = true;
    clearInterval(timer);
    document.querySelectorAll('.ny-hat, .ny-garland, .ny-count').forEach(function (e) { e.remove(); });
  }

  // Вимикач для всіх: ny.json у сховищі даних (на локальному перегляді — site/data/ny.json). Немає файлу чи мережі — лишаємо як є.
  var LOCAL = ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0;
  function check() {
    if (h.dataset.nyForce) return;
    fetch((LOCAL ? 'data/' : 'https://data.zhaba.in.ua/') + 'ny.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        var on = j.on !== false;
        try { localStorage.setItem('nyOff', on ? '' : '1'); } catch (e) {}
        if (on) start(); else stop();
      })
      .catch(function () {});
  }

  function init() {
    if (h.dataset.ny) start();
    check();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
