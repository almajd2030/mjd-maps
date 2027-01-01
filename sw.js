/* خرائط المجد — عامل الخدمة: تخزين هيكل التطبيق + مربعات الخريطة للأوفلاين */
var SHELL = 'mjd-shell-v31';
var TILES = 'mjd-tiles-v1';
var SHELL_FILES = [
  './', 'index.html', 'config.js', 'nav.js', 'engine.js', 'manifest.webmanifest',
  'points.json', 'icon-192.png', 'icon-512.png', 'logo-medal.jpg',
  'mjd-alert-radar-500.mp3', 'mjd-alert-radar-200.mp3', 'mjd-alert-check-500.mp3', 'mjd-alert-check-200.mp3',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return Promise.all(SHELL_FILES.map(function(u){
      var abs = new URL(u, self.registration.scope).href;
      return c.add(new Request(abs, {mode: u.indexOf('http')===0 ? 'no-cors' : 'same-origin', cache: 'reload'})).catch(function(){});
    }));
  }).then(function(){ return self.skipWaiting(); }));
});

self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){
      if (k !== SHELL && k !== TILES) return caches.delete(k);
    }));
  }).then(function(){ return self.clients.claim(); }));
});

function isTile(url){
  return url.indexOf('arcgisonline.com') >= 0 || url.indexOf('basemaps.cartocdn.com') >= 0 || url.indexOf('tile.openstreetmap.org') >= 0;
}

self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = req.url;

  /* أي فتح للتطبيق (حتى بدون نت) يرجّع النسخة المحفوظة */
  if (req.mode === 'navigate'){
    e.respondWith(caches.open(SHELL).then(function(c){
      return c.match('index.html', {ignoreSearch:true}).then(function(hit){
        if (hit) return hit;
        return fetch(req).catch(function(){
          return new Response('<html dir="rtl"><body style="background:#0e1116;color:#e8c07a;font-family:sans-serif;text-align:center;padding:40px">خرائط المجد<br><br>افتح التطبيق مرة واحدة والنت شغال عشان يتحفظ على الجهاز.</body></html>',
            {headers:{'Content-Type':'text/html; charset=utf-8'}});
        });
      });
    }));
    return;
  }

  if (isTile(url)){
    e.respondWith(caches.open(TILES).then(function(c){
      return c.match(url).then(function(hit){
        if (hit) return hit;
        return fetch(req).then(function(res){
          if (res && (res.ok || res.type === 'opaque')) c.put(url, res.clone());
          return res;
        }).catch(function(){ return new Response('', {status:404}); });
      });
    }));
    return;
  }

  if (url.indexOf(self.location.origin) === 0 || url.indexOf('unpkg.com') >= 0){
    e.respondWith(caches.open(SHELL).then(function(c){
      return c.match(req, {ignoreSearch:true}).then(function(hit){
        var net = fetch(req).then(function(res){
          if (res && res.ok) c.put(req, res.clone());
          return res;
        }).catch(function(){ return hit; });
        return hit || net;
      });
    }));
  }
});
