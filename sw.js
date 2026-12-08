/* TOMCO V196 - service worker: always fetch the newest index.html, never serve a stale app. */
var CACHE='tomco-v196';
self.addEventListener('install', function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(['/','/index.html']); }).catch(function(){}));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){ if(k!==CACHE) return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  var url = new URL(e.request.url);
  var isPage = e.request.mode==='navigate' || url.pathname==='/' || url.pathname.endsWith('/index.html');
  if(isPage){
    e.respondWith(fetch(e.request).then(function(res){
      var copy=res.clone();
      caches.open(CACHE).then(function(c){ c.put('/index.html', copy); }).catch(function(){});
      return res;
    }).catch(function(){ return caches.match('/index.html'); }));
    return;
  }
  e.respondWith(caches.match(e.request).then(function(hit){
    if(hit) return hit;
    return fetch(e.request).then(function(res){
      if(res && res.status===200 && e.request.method==='GET'){
        var copy=res.clone();
        caches.open(CACHE).then(function(c){ c.put(e.request, copy); }).catch(function(){});
      }
      return res;
    });
  }));
});
