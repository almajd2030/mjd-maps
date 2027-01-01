/* خرائط المجد — عامل الخدمة: تخزين هيكل التطبيق + مربعات الخريطة للأوفلاين */
var SHELL = 'mjd-shell-v10';
var TILES = 'mjd-tiles-v1';
var SHELL_FILES = [
  './', 'index.html', 'config.js', 'engine.js', 'manifest.webmanifest',
  'points.json', 'icon-192.png', 'icon-512.png', 'logo-medal.jpg',
  'mjd-alert-radar-500.mp3', 'mjd-alert-radar-200.mp3', 'mjd-alert-check-500.mp3', 'mjd-alert-check-200.mp3',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return Promise.all(SHELL_FILES.map(function(u){
      return c.add(new Request(u, {mode: u.indexOf('http')===0 ? 'no-cors' : 'same-origin'})).catch(function(){});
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
      return c.match(req).then(function(hit){
        var net = fetch(req).then(function(res){
          if (res && res.ok) c.put(req, res.clone());
          return res;
        }).catch(function(){ return hit; });
        return hit || net;
      });
    }));
  }
});
