/* خرائط المجد — طبقة الملاحة على MapLibre GL: بحث، مسار، تحويلات بصوت، 3D، أقمار صناعية. */
(function () {
  if (typeof window === 'undefined' || !window.maplibregl) return;
  var ML = window.maplibregl;
  var app = null, map = null, ready = false;

  var N = {
    dest: null, route: null, steps: [], stepIdx: -1, active: false,
    line: false, destMarker: null, turnMarker: null, satOn: false,
    lastPos: null, offCount: 0, lastReroute: 0, spoke: {}, reqSeq: 0,
    searchTimer: null, lastSearchAt: 0, results: [], lastPose: 0, heading: null
  };

  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html != null) d.innerHTML = html;
    return d;
  }
  function fmtDist(m) {
    if (m == null || isNaN(m)) return '';
    if (m >= 1000) return (Math.round(m / 100) / 10).toFixed(1).replace('.0', '') + ' كم';
    return Math.round(m / 10) * 10 + ' م';
  }
  function fmtDur(s) {
    if (s == null) return '';
    var m = Math.round(s / 60);
    if (m < 60) return m + ' دقيقة';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' ساعة' + (r ? ' و' + r + ' دقيقة' : '');
  }
  function ar(n) { return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }

  function hav(lat1, lon1, lat2, lon2) {
    var R = 6371000, r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function offsetPoint(lat, lon, brgDeg, distM) {
    var R = 6378137, br = brgDeg * Math.PI / 180, la = lat * Math.PI / 180, lo = lon * Math.PI / 180;
    var la2 = Math.asin(Math.sin(la) * Math.cos(distM / R) + Math.cos(la) * Math.sin(distM / R) * Math.cos(br));
    var lo2 = lo + Math.atan2(Math.sin(br) * Math.sin(distM / R) * Math.cos(la), Math.cos(distM / R) - Math.sin(la) * Math.sin(la2));
    return [lo2 * 180 / Math.PI, la2 * 180 / Math.PI];
  }
  function distToSegment(p, a, b) {
    var toR = Math.PI / 180;
    var lat0 = (a[1] + b[1]) / 2 * toR;
    var kx = Math.cos(lat0) * 111320, ky = 110540;
    var ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky;
    var bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
    var dx = bx - ax, dy = by - ay;
    var t = (dx * dx + dy * dy) === 0 ? 0 : -(ax * dx + ay * dy) / (dx * dx + dy * dy);
    t = Math.max(0, Math.min(1, t));
    var cx = ax + t * dx, cy = ay + t * dy;
    return Math.sqrt(cx * cx + cy * cy);
  }
  function distToRoute(lat, lon) {
    if (!N.route) return Infinity;
    var c = N.route.coords, best = Infinity;
    for (var i = 0; i < c.length - 1; i++) {
      var d = distToSegment([lon, lat], c[i], c[i + 1]);
      if (d < best) best = d;
    }
    return best;
  }

  var TURN = {
    'left': 'يسار', 'right': 'يمين', 'slight left': 'يسار شوية', 'slight right': 'يمين شوية',
    'sharp left': 'يسار جامد', 'sharp right': 'يمين جامد', 'straight': 'على طول', 'uturn': 'ارجع من نفس الطريق'
  };
  function stepText(step) {
    if (!step) return '';
    var m = step.maneuver || {}, type = m.type || '', mod = m.modifier || '';
    var road = step.name ? ' في ' + step.name : '';
    if (type === 'depart') return 'اتحرك' + (road || ' من مكانك');
    if (type === 'arrive') return 'وصلت للعنوان';
    if (type === 'roundabout' || type === 'rotary') return 'خد ' + (m.exit ? ('المخرج ' + ar(m.exit)) : '') + ' من الدوران' + road;
    if (type === 'merge') return 'ادخل' + road;
    if (type === 'fork') return 'خد ' + (TURN[mod] || 'الطريق') + road;
    if (type === 'end of road') return 'في آخر الطريق خد ' + (TURN[mod] || '') + road;
    if (type === 'on ramp') return 'اطلع على الطريق' + road;
    if (type === 'off ramp') return 'انزل من الطريق' + road;
    if (type === 'new name' || type === 'continue') return 'كمّل' + road;
    if (type === 'turn') return 'خد ' + (TURN[mod] || '') + road;
    return (TURN[mod] ? ('خد ' + TURN[mod]) : 'كمّل') + road;
  }
  function speak(txt) {
    try {
      if (!window.speechSynthesis || !txt) return;
      var u = new SpeechSynthesisUtterance(txt);
      u.lang = 'ar-EG'; u.rate = 1; u.pitch = 1;
      var vs = speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++) { if ((vs[i].lang || '').indexOf('ar') === 0) { u.voice = vs[i]; break; } }
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) {}
  }

  /* ================= البحث ================= */
  var box, input, list, results = [];
  function buildSearch() {
    box = el('div', 'navsearch');
    box.innerHTML = '<div class="nswrap"><span class="nsi">🔍</span>' +
      '<input id="navQ" type="search" placeholder="دوّر على مكان أو شارع في مصر" autocomplete="off">' +
      '<button id="navClr" class="nclr" aria-label="مسح">×</button></div>' +
      '<div id="navRes" class="navres"></div>';
    document.body.appendChild(box);
    input = box.querySelector('#navQ');
    list = box.querySelector('#navRes');
    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(N.searchTimer);
      if (q.length < 3) { list.innerHTML = ''; list.classList.remove('show'); return; }
      N.searchTimer = setTimeout(function () { doSearch(q); }, 550);
    });
    box.querySelector('#navClr').onclick = function () {
      input.value = ''; list.innerHTML = ''; list.classList.remove('show'); input.focus();
    };
  }
  function doSearch(q) {
    var now = Date.now();
    if (now - N.lastSearchAt < 1000) return;
    N.lastSearchAt = now;
    var seq = ++N.reqSeq;
    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=eg&accept-language=ar&q=' + encodeURIComponent(q);
    fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        if (seq !== N.reqSeq) return;
        if (!Array.isArray(rows) || !rows.length) return photon(q, seq);
        showResults(rows.map(function (r) {
          return { name: (r.name || r.display_name || '').split(',')[0], full: r.display_name, lat: +r.lat, lon: +r.lon };
        }));
      }).catch(function () { photon(q, seq); });
  }
  function photon(q, seq) {
    fetch('https://photon.komoot.io/api/?limit=6&lang=ar&lat=30.79&lon=31.0&q=' + encodeURIComponent(q))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (seq !== N.reqSeq || !d || !d.features) return;
        showResults(d.features.filter(function (f) {
          var p = f.properties || {}; return (p.countrycode || 'EG') === 'EG';
        }).map(function (f) {
          var p = f.properties || {}, c = f.geometry.coordinates;
          return { name: p.name || p.street || 'مكان', full: [p.city, p.state, p.country].filter(Boolean).join('، '), lat: c[1], lon: c[0] };
        }));
      }).catch(function () {});
  }
  function showResults(rows) {
    results = rows || [];
    if (!results.length) { list.innerHTML = '<div class="nempty">مفيش نتيجة — جرّب اسم تاني</div>'; list.classList.add('show'); return; }
    list.innerHTML = '';
    results.forEach(function (r) {
      var b = el('button', 'nres');
      b.innerHTML = '<b>' + r.name + '</b><small>' + (r.full || '') + '</small>';
      b.onclick = function () { goTo(r); };
      list.appendChild(b);
    });
    list.classList.add('show');
  }
  function hideResults() { list.classList.remove('show'); }

  /* ================= المسار ================= */
  function osrm(from, to) {
    var u = 'https://router.project-osrm.org/route/v1/driving/' +
      from.lon + ',' + from.lat + ';' + to.lon + ',' + to.lat + '?overview=full&geometries=geojson&steps=true&alternatives=false';
    return fetch(u).then(function (r) { return r.ok ? r.json() : null; });
  }
  function goTo(r) {
    N.dest = r; input.value = r.name; hideResults();
    if (!navigator.onLine) {
      var cached = loadCachedRoute(r);
      if (cached) { applyRoute(cached, true); return; }
      banner('محتاج نت أول مرة تحسب المسار'); return;
    }
    banner('بحسب المسار…');
    osrm(currentPos(), r).then(function (d) {
      if (!d || !d.routes || !d.routes.length) { banner('مش لاقي طريق لهناك'); return; }
      var route = d.routes[0];
      var out = {
        coords: route.geometry.coordinates, distance: route.distance, duration: route.duration,
        steps: (route.legs && route.legs[0] && route.legs[0].steps) || [], dest: r, at: Date.now()
      };
      saveCachedRoute(r, out); applyRoute(out, false);
    }).catch(function () { banner('النت قطع — جرّب تاني'); });
  }
  function cacheKey(r) { return 'mjd-route:' + (r.lat.toFixed(4) + ',' + r.lon.toFixed(4)); }
  function saveCachedRoute(r, out) { try { localStorage.setItem(cacheKey(r), JSON.stringify(out)); } catch (e) {} }
  function loadCachedRoute(r) { try { var s = localStorage.getItem(cacheKey(r)); return s ? JSON.parse(s) : null; } catch (e) { return null; } }

  function applyRoute(out, offline) {
    N.route = out; N.steps = out.steps || []; N.stepIdx = -1; N.spoke = {};
    drawRoute(out);
    N.active = true;
    showCard(out, offline);
    var radars = countOnRoute(out, ['speed_fixed', 'speed_avg', 'signal', 'junction']);
    var jams = countOnRoute(out, ['traffic', 'accident', 'mobile']);
    banner('على الطريق ده ' + ar(radars) + ' رادار' + (jams ? (' و' + ar(jams) + ' بلاغ زحمة') : '') + ' — خد بالك');
    speak('المسافة ' + fmtDur(out.duration) + '، وفي ' + ar(radars) + ' رادار على الطريق');
    setTimeout(hideBanner, 6000);
  }

  function drawRoute(out) {
    if (!map) return;
    var gj = { type: 'Feature', geometry: { type: 'LineString', coordinates: out.coords }, properties: {} };
    if (map.getSource('mjd-route')) {
      map.getSource('mjd-route').setData(gj);
    } else {
      map.addSource('mjd-route', { type: 'geojson', data: gj });
      map.addLayer({ id: 'mjd-route-casing', type: 'line', source: 'mjd-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#241503', 'line-width': 12, 'line-opacity': 0.9 } });
      map.addLayer({ id: 'mjd-route', type: 'line', source: 'mjd-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffd79a', 'line-width': 6, 'line-opacity': 1 } });
    }
    if (N.destMarker) { try { N.destMarker.remove(); } catch (e) {} }
    var dEl = el('div', 'destmk', '<div class="destpin">📍</div>');
    N.destMarker = new ML.Marker({ element: dEl, anchor: 'bottom' }).setLngLat([out.dest.lon, out.dest.lat]).addTo(map);
    var lons = out.coords.map(function (c) { return c[0]; }), lats = out.coords.map(function (c) { return c[1]; });
    map.fitBounds([[Math.min.apply(null, lons), Math.min.apply(null, lats)],
                   [Math.max.apply(null, lons), Math.max.apply(null, lats)]],
                  { padding: { top: 140, bottom: 380, left: 40, right: 40 }, duration: 900 });
  }

  function countOnRoute(out, types) {
    var pts = app && app.points ? app.points() : null;
    if (!pts || !pts.forEach) return 0;
    var n = 0;
    pts.forEach(function (p) {
      if (types.indexOf(p.type) < 0) return;
      if (distToRoute(p.lat, p.lon) <= 60) n++;
    });
    return n;
  }

  /* ================= كارت المسار ================= */
  var card;
  function showCard(out, offline) {
    if (!card) { card = el('div', 'navcard'); document.body.appendChild(card); }
    var steps = (out.steps || []).slice(0, 40);
    var rows = steps.map(function (s, i) {
      return '<div class="nstep"><span>' + ar(i + 1) + '</span><div><b>' + stepText(s) + '</b><small>' +
        (s.distance != null ? fmtDist(s.distance) : '') + '</small></div></div>';
    }).join('');
    card.innerHTML =
      '<div class="nch"><div><b>' + (out.dest.name || 'المسار') + '</b><small>' +
        (offline ? 'مسار محفوظ (بدون نت)' : 'المسار جاهز') + '</small></div>' +
        '<button class="nx" id="navClose">×</button></div>' +
      '<div class="ncs">' +
        '<div><b>' + fmtDist(out.distance) + '</b><small>المسافة</small></div>' +
        '<div><b>' + fmtDur(out.duration) + '</b><small>الوقت</small></div>' +
        '<div><b>' + ar(countOnRoute(out, ['speed_fixed', 'speed_avg', 'signal', 'junction'])) + '</b><small>رادار على الطريق</small></div>' +
        '<div><b>' + ar(countOnRoute(out, ['traffic', 'accident', 'mobile'])) + '</b><small>بلاغ زحمة</small></div>' +
      '</div>' +
      '<button class="ngo" id="navGo">ابدأ الملاحة</button>' +
      '<div class="nsteps">' + rows + '</div>';
    card.classList.add('show');
    card.querySelector('#navClose').onclick = clearRoute;
    card.querySelector('#navGo').onclick = function () { card.classList.remove('show'); startNav(); };
  }
  function hideCard() { if (card) card.classList.remove('show'); }

  function startNav() {
    N.active = true; N.stepIdx = -1; N.spoke = {};
    document.body.classList.add('navmode');
    var p = currentPos();
    var hd0 = N.heading || 0;
    map.easeTo({ center: offsetPoint(p.lat, p.lon, hd0, 170), zoom: 17, pitch: 60, bearing: hd0, duration: 900, padding: { top: 0, bottom: 170, left: 0, right: 0 } });
    showNext('ابدأ السواقة', '');
    banner('ابدأ السواقة — هقولّك التحويلات');
    setTimeout(hideBanner, 3000);
  }


  var hud;
  function updateHud(remainM, remainS) {
    if (!hud) { hud = el('div', 'navhud'); document.body.appendChild(hud); }
    hud.innerHTML = '<b>' + fmtDist(remainM) + '</b><small>باقي</small>' +
      '<i></i><b>' + fmtDur(remainS) + '</b><small>الوصول</small>';
    hud.classList.add('show');
  }
  function hideHud() { if (hud) hud.classList.remove('show'); }
  var next, bn, turnMark;
  function showNext(main, sub) {
    if (!next) { next = el('div', 'navnext'); document.body.appendChild(next); }
    next.innerHTML = '<div class="nni">↱</div><div><b>' + main + '</b><small>' + (sub || '') + '</small></div>';
    next.classList.add('show');
  }
  function hideNext() { if (next) next.classList.remove('show'); }
  function banner(txt) {
    if (!bn) { bn = el('div', 'navbanner'); document.body.appendChild(bn); }
    bn.textContent = txt; bn.classList.add('show');
  }
  function hideBanner() { if (bn) bn.classList.remove('show'); }

  var TURN_ANGLE = { 'left': -90, 'slight left': -45, 'sharp left': -135, 'right': 90, 'slight right': 45,
    'sharp right': 135, 'straight': 0, 'uturn': 180 };
  function markTurn(lat, lon, modifier, mtype) {
    try {
      if (!turnMark) {
        var e = el('div', 'turnmk', '<div class="turnarrow"><span>➜</span></div>');
        turnMark = new ML.Marker({ element: e, anchor: 'center' }).setLngLat([lon, lat]).addTo(map);
      } else turnMark.setLngLat([lon, lat]);
      var span = turnMark.getElement().querySelector('span');
      var ang = TURN_ANGLE[modifier];
      if (mtype === 'roundabout' || mtype === 'rotary') ang = 90;
      if (ang == null) ang = 0;
      if (span) span.style.transform = 'rotate(' + ang + 'deg)';
    } catch (e) {}
  }

  function clearRoute() {
    N.active = false; N.route = null; N.steps = []; N.dest = null;
    try {
      if (map.getLayer('mjd-route')) map.removeLayer('mjd-route');
      if (map.getLayer('mjd-route-casing')) map.removeLayer('mjd-route-casing');
      if (map.getSource('mjd-route')) map.removeSource('mjd-route');
    } catch (e) {}
    if (N.destMarker) { try { N.destMarker.remove(); } catch (e) {} N.destMarker = null; }
    if (turnMark) { try { turnMark.remove(); } catch (e) {} turnMark = null; }
    map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    hideCard(); hideNext(); hideHud(); document.body.classList.remove('navmode'); hideBanner();
  }

  /* ================= الموقع ================= */
  function currentPos() {
    var p = N.lastPos || (app && app.S && app.S.pos);
    if (p) return { lat: p.lat, lon: p.lon };
    return { lat: 30.788, lon: 31.001 };
  }

  function onPos(lat, lon, speed, heading) {
    N.lastPos = { lat: lat, lon: lon, speed: speed || 0 };
    if (heading != null) N.heading = heading;
    if (!N.active || !N.route) return;
    var d = distToRoute(lat, lon);
    if (d > 70) {
      N.offCount++;
      if (N.offCount > 4 && Date.now() - N.lastReroute > 15000) {
        N.lastReroute = Date.now(); N.offCount = 0; reroute(lat, lon);
      }
    } else N.offCount = 0;
    drivePose(lat, lon);
    advanceStep(lat, lon);
  }

  function drivePose(lat, lon) {
    var now = Date.now();
    if (now - N.lastPose < 1000) return;
    N.lastPose = now;
    var hd = (N.heading != null) ? N.heading : (map.getBearing() || 0);
    var ctr = offsetPoint(lat, lon, hd, 170);
    map.easeTo({ center: ctr, zoom: 17, pitch: 60, bearing: hd, duration: 1000, padding: { top: 0, bottom: 170, left: 0, right: 0 } });
  }

  function reroute(lat, lon) {
    banner('خرجت عن الطريق — بحسب مسار جديد'); speak('بحسب مسار جديد');
    osrm({ lat: lat, lon: lon }, N.dest).then(function (d) {
      if (!d || !d.routes || !d.routes.length) return;
      var route = d.routes[0];
      var out = {
        coords: route.geometry.coordinates, distance: route.distance, duration: route.duration,
        steps: (route.legs && route.legs[0] && route.legs[0].steps) || [], dest: N.dest, at: Date.now()
      };
      N.route = out; N.steps = out.steps; N.stepIdx = -1; N.spoke = {};
      drawRoute(out); saveCachedRoute(N.dest, out);
      banner('المسار اتعدّل'); setTimeout(hideBanner, 3000);
    }).catch(function () {});
  }

  function advanceStep(lat, lon) {
    window.__navdbg = (window.__navdbg || 0) + 1;
    var steps = N.steps;
    if (!steps || !steps.length) return;
    var idx = 0, best = Infinity;
    for (var i = 0; i < steps.length; i++) {
      var m = steps[i].maneuver; if (!m || !m.location) continue;
      var dd = hav(lat, lon, m.location[1], m.location[0]);
      if (dd < best) { best = dd; idx = i; }
    }
    var cur = steps[idx];
    if (idx !== N.stepIdx) {
      N.stepIdx = idx;
      var txt = stepText(cur);
      if (cur.maneuver && cur.maneuver.type !== 'depart') { banner(txt); speak(txt); }
    }
    var remM = 0, remS = 0;
    for (var k = idx; k < steps.length; k++) { remM += (steps[k].distance || 0); remS += (steps[k].duration || 0); }
    if (remM > 0) updateHud(remM, remS);
    if (cur && cur.maneuver && cur.maneuver.location) {
      var dn = hav(lat, lon, cur.maneuver.location[1], cur.maneuver.location[0]);
      showNext(stepText(cur), dn < 20 ? 'دلوقتي' : ('بعد ' + fmtDist(dn)));
      if (cur.maneuver.type !== 'depart' && cur.maneuver.type !== 'arrive') markTurn(cur.maneuver.location[1], cur.maneuver.location[0], cur.maneuver.modifier, cur.maneuver.type);
    }
    var m2 = cur && cur.maneuver;
    if (m2 && m2.location && cur.maneuver.type !== 'arrive') {
      var d2 = hav(lat, lon, m2.location[1], m2.location[0]);
      var k1 = idx + ':250', k2 = idx + ':60';
      if (d2 <= 260 && d2 > 70 && !N.spoke[k1]) { N.spoke[k1] = 1; speak('بعد ' + fmtDist(d2) + ' ' + stepText(cur)); }
      if (d2 <= 70 && !N.spoke[k2]) { N.spoke[k2] = 1; speak(stepText(cur)); }
    }
    var last = steps[steps.length - 1];
    if (last && last.maneuver && last.maneuver.type === 'arrive' && last.maneuver.location) {
      var dz = hav(lat, lon, last.maneuver.location[1], last.maneuver.location[0]);
      if (dz < 40 && !N.spoke['arrived']) { N.spoke['arrived'] = 1; speak('وصلت للعنوان'); banner('وصلت 🎉'); }
    }
  }

  /* ================= أدوات الخريطة ================= */
  function buildControls() {
    var c = el('div', 'navctl');
    c.innerHTML = '<button id="navZoomIn" aria-label="تكبير">+</button>' +
      '<button id="navZoomOut" aria-label="تصغير">−</button>' +
      '<button id="navSat" class="wide">أقمار صناعية</button>' +
      '<button id="nav3d" class="wide on">3D</button>' +
      '<button id="navMe" class="wide">موقعي</button>';
    document.body.appendChild(c);
    c.querySelector('#navZoomIn').onclick = function () { map.zoomIn(); };
    c.querySelector('#navZoomOut').onclick = function () { map.zoomOut(); };
    c.querySelector('#navSat').onclick = toggleSat;
    c.querySelector('#nav3d').onclick = toggle3d;
    c.querySelector('#navMe').onclick = function () {
      var p = currentPos(); map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 16), duration: 600 });
    };
  }
  /* في وضع الأقمار الصناعية نخفي المباني المجسّمة والمسطحة — الصورة تبان نضيفة */
  var HIDE_IN_SAT = ['mjd-3d', 'building', 'building-top', 'building-outline'];
  var BASE_VIS = {};
  function applySatLayers() {
    HIDE_IN_SAT.forEach(function (id) {
      if (!map.getLayer(id)) return;
      var vis;
      if (N.satOn) vis = 'none';
      else if (id === 'mjd-3d') vis = document.body.classList.contains('no3d') ? 'none' : 'visible';
      else vis = 'visible';
      try { map.setLayoutProperty(id, 'visibility', vis); } catch (e) {}
    });
    /* كمان بنخفي كل طبقات الخريطة الأساسية (طرق، أراضي، ميه) في وضع الأقمار —
       تفضل الصورة لوحدها والأسماء بس، زي جوجل */
    try {
      var layers = map.getStyle().layers || [];
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L || !L.id) continue;
        if (L.id.indexOf('mjd-') === 0) continue;
        if (HIDE_IN_SAT.indexOf(L.id) >= 0) continue;
        if (!(L.id in BASE_VIS)) BASE_VIS[L.id] = (L.layout && L.layout.visibility) || 'visible';
        if (L.type === 'symbol') continue;
        try { map.setLayoutProperty(L.id, 'visibility', N.satOn ? 'none' : BASE_VIS[L.id]); } catch (e) {}
      }
    } catch (e) {}
  }
  function toggleSat() {
    try {
      if (!map.getSource('mjd-sat')) {
        map.addSource('mjd-sat', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19, attribution: 'Esri World Imagery' });
        map.addLayer({ id: 'mjd-sat', type: 'raster', source: 'mjd-sat',
          paint: { 'raster-opacity': 1, 'raster-saturation': -0.12, 'raster-contrast': 0.05, 'raster-brightness-max': 0.92 } },
          firstSymbolLayer());
      }
      N.satOn = !N.satOn;
      map.setLayoutProperty('mjd-sat', 'visibility', N.satOn ? 'visible' : 'none');
      applySatLayers();
      var b = document.getElementById('navSat'); if (b) b.classList.toggle('on', N.satOn);
      var d = document.getElementById('nav3d'); if (d) d.classList.toggle('off', N.satOn);
      if (N.satOn) banner('أقمار صناعية — المباني المجسّمة بتختفي عشان الصورة تبان نضيفة');
      setTimeout(hideBanner, 3500);
    } catch (e) { console.warn('sat', e); }
  }
  function toggle3d() {
    if (N.satOn) { banner('المباني المجسّمة بتشتغل على الخريطة العادية بس — اقفل الأقمار الصناعية الأول'); setTimeout(hideBanner, 3500); return; }
    var on = !document.body.classList.contains('no3d');
    document.body.classList.toggle('no3d', on);
    try {
      if (map.getLayer('mjd-3d')) map.setLayoutProperty('mjd-3d', 'visibility', on ? 'none' : 'visible');
    } catch (e) {}
    var b = document.getElementById('nav3d'); if (b) b.classList.toggle('on', !on);
  }
  function firstSymbolLayer() {
    var layers = map.getStyle().layers || [];
    for (var i = 0; i < layers.length; i++) { if (layers[i].type === 'symbol') return layers[i].id; }
    return undefined;
  }

  /* ================= ستايل ================= */
  function style() {
    var css = ''
      + '.navsearch{position:fixed;top:calc(env(safe-area-inset-top) + 52px);right:8px;left:8px;z-index:700}'
      + '.nswrap{display:flex;align-items:center;gap:8px;background:rgba(21,26,33,.97);border:1px solid #2a333f;border-radius:14px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.45)}'
      + '.nswrap input{flex:1;background:transparent;border:0;outline:0;color:#eef2f7;font:15px inherit}'
      + '.nsi{opacity:.7}.nclr{background:transparent;border:0;color:#98a3b3;font-size:20px;line-height:1}'
      + '.navres{display:none;margin-top:6px;background:rgba(21,26,33,.99);border:1px solid #2a333f;border-radius:14px;overflow:hidden;max-height:52vh;overflow-y:auto}'
      + '.navres.show{display:block}'
      + '.nres{display:block;width:100%;text-align:right;background:transparent;border:0;border-bottom:1px solid #212a34;padding:10px 12px;color:#eef2f7;font:inherit}'
      + '.nres b{display:block;font-size:14px}.nres small{color:#98a3b3;font-size:11px}'
      + '.nempty{padding:12px;color:#98a3b3;font-size:13px;text-align:center}'
      + '.navbanner{position:fixed;top:calc(env(safe-area-inset-top) + 108px);right:8px;left:8px;z-index:690;background:rgba(192,138,74,.96);color:#14181e;font-weight:800;font-size:15px;padding:10px 14px;border-radius:12px;text-align:center;opacity:0;transform:translateY(-8px);transition:.25s;pointer-events:none}'
      + '.navbanner.show{opacity:1;transform:none}'
      + '.navnext{position:fixed;top:calc(env(safe-area-inset-top) + 108px);right:8px;left:8px;z-index:695;display:none;align-items:center;gap:10px;background:rgba(21,26,33,.98);border:1px solid #3a4654;border-radius:14px;padding:10px 12px;box-shadow:0 6px 22px rgba(0,0,0,.5)}'
      + '.navnext.show{display:flex}'
      + '.navnext .nni{width:34px;height:34px;border-radius:10px;background:#c08a4a;color:#14181e;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800}'
      + '.navnext b{display:block;font-size:14.5px;color:#fff}.navnext small{color:#e8c07a;font-size:12px}'
      + '.navcard{position:fixed;right:8px;left:8px;bottom:calc(env(safe-area-inset-bottom) + 10px);z-index:700;background:rgba(21,26,33,.98);border:1px solid #2a333f;border-radius:18px;padding:12px;box-shadow:0 -8px 40px rgba(0,0,0,.6);transform:translateY(130%);transition:.3s;max-height:64vh;display:flex;flex-direction:column}'
      + '.navcard.show{transform:none}'
      + '.nch{display:flex;align-items:flex-start;gap:8px}.nch b{font-size:15px;color:#ffd79a}.nch small{display:block;color:#98a3b3;font-size:11px}'
      + '.nx{margin-inline-start:auto;background:transparent;border:0;color:#98a3b3;font-size:22px;line-height:1}'
      + '.ncs{display:flex;gap:8px;margin:10px 0}.ncs>div{flex:1;background:#1b222b;border-radius:12px;padding:8px;text-align:center}'
      + '.ncs b{display:block;color:#e8c07a;font-size:15px}.ncs small{color:#98a3b3;font-size:10px}'
      + '.ngo{width:100%;padding:12px;border:0;border-radius:12px;background:linear-gradient(90deg,#8a5c2c,#c08a4a);color:#fff;font:800 15px inherit}'
      + '.nsteps{margin-top:10px;overflow-y:auto;max-height:30vh}'
      + '.nstep{display:flex;gap:8px;padding:7px 2px;border-bottom:1px solid #212a34;font-size:13px}'
      + '.nstep span{color:#8a5c2c;font-weight:800;min-width:18px}.nstep b{display:block;font-weight:600}.nstep small{color:#98a3b3;font-size:11px}'
      + '.navctl{position:fixed;left:8px;bottom:calc(env(safe-area-inset-bottom) + 120px);z-index:680;display:flex;flex-direction:column;gap:6px}'
      + '.navctl button{width:44px;height:44px;border-radius:12px;background:rgba(21,26,33,.96);border:1px solid #2a333f;color:#eef2f7;font-size:18px;font-weight:800}'
      + '.navctl button.wide{width:auto;padding:0 10px;font-size:12px;font-weight:700;white-space:nowrap}'
      + '.navctl button.on{background:#c08a4a;color:#14181e;border-color:#c08a4a}'
      + '.navctl button.off{opacity:.45}'
      + '.destmk .destpin{font-size:28px;line-height:1;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}'
      + '.turnmk .turnarrow{width:30px;height:30px;border-radius:50%;background:#c08a4a;color:#14181e;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:800;box-shadow:0 0 0 4px rgba(192,138,74,.25)}'
      + 'body.zoomfar .maplibregl-marker{display:none}'
      + 'body.zoomfar .maplibregl-marker.usermk{display:block}'
      + 'body.navmode #fab{display:none}'
      + '.navhud{position:fixed;bottom:calc(env(safe-area-inset-bottom) + 10px);right:8px;left:8px;z-index:694;display:none;align-items:center;justify-content:center;gap:14px;background:rgba(21,26,33,.97);border:1px solid #2a333f;border-radius:16px;padding:10px 14px;box-shadow:0 -6px 26px rgba(0,0,0,.5)}'
      + '.navhud.show{display:flex}'
      + '.navhud b{font-size:17px;color:#ffd79a}.navhud small{display:block;color:#98a3b3;font-size:10.5px;text-align:center}'
      + '.navhud i{width:1px;height:26px;background:#2a333f;display:block}'
      + 'body.navmode #speedo{bottom:calc(env(safe-area-inset-bottom) + 76px)}';
    var s = document.createElement('style');
    s.id = 'navcss'; s.textContent = css;
    document.head.appendChild(s);
  }

  /* ================= تشغيل ================= */
  function init(a) {
    app = a || {};
    map = app.map && app.map();
    if (!map) { setTimeout(function () { init(a); }, 400); return; }
    style(); buildSearch(); buildControls();
    function zoomCls() { document.body.classList.toggle('zoomfar', map.getZoom() < 11); }
    map.on('zoomend', zoomCls); zoomCls();
    map.on('style.load', function(){ setTimeout(applySatLayers, 300); });
    if (app.onPos) app.onPos(onPos);
    window.MJDNav._map = map;
  }

  window.MJDNav = { init: init, goTo: goTo, state: N, onPos: onPos, clear: clearRoute };
})();
