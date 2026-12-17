(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  const state = {
    config: null,
    map: null,
    zones: [],            // { name, description, category, layer, bounds, polygons, sourceName }
    groups: {},           // category -> L.LayerGroup
    hidden: {},           // category -> true when switched off
    me: null              // { marker, circle }
  };

  // ---------- helpers ----------
  function setStatus(msg, isError) {
    const el = $('status');
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function classify(name, layerCfg) {
    if (layerCfg.category) return layerCfg.category;
    if (layerCfg.classifyByPrefix) {
      const n = name.trim().toUpperCase();
      // longest prefix first, so e.g. "NSX" would beat "NS"
      const cats = Object.keys(state.config.categories)
        .filter(function (k) { return state.config.categories[k].prefix; })
        .sort(function (a, b) {
          return state.config.categories[b].prefix.length - state.config.categories[a].prefix.length;
        });
      for (let i = 0; i < cats.length; i++) {
        if (n.indexOf(state.config.categories[cats[i]].prefix.toUpperCase()) === 0) return cats[i];
      }
    }
    return 'OTHER';
  }

  // Ray-casting point in ring; ring = [[lat, lon], ...]
  function inRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const yi = ring[i][0], xi = ring[i][1], yj = ring[j][0], xj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inPolygon(lat, lon, rings) {
    if (!inRing(lat, lon, rings[0])) return false;
    for (let i = 1; i < rings.length; i++) if (inRing(lat, lon, rings[i])) return false;
    return true;
  }

  function popupHtml(z) {
    const c = state.config.categories[z.category];
    return '<div class="pop">' +
      '<div class="pop-name">' + esc(z.name) + '</div>' +
      '<div class="pop-tag" style="background:' + c.color + '">' + esc(c.label) + '</div>' +
      (z.description ? '<div class="pop-desc">' + esc(z.description) + '</div>' : '') +
      '<div class="pop-src">' + esc(z.sourceName) + '</div></div>';
  }

  // ---------- map ----------
  function initMap() {
    const m = state.config.map;
    const map = L.map('map', {
      center: m.startCenter,
      zoom: m.startZoom,
      minZoom: m.minZoom,
      maxZoom: m.maxZoom,
      maxBounds: m.bounds,
      maxBoundsViscosity: 1.0,
      zoomControl: false,
      worldCopyJump: false
    });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    L.control.scale({ position: 'bottomright', imperial: false, maxWidth: 110 }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: m.maxZoom,
      maxNativeZoom: 19,
      attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
    }).addTo(map);

    // Dim layer for everything outside India, below all zones
    const maskPane = map.createPane('maskPane');
    maskPane.style.zIndex = 300;
    maskPane.style.pointerEvents = 'none';
    // Govt zones drawn underneath our own zones
    map.createPane('govPane').style.zIndex = 410;
    map.createPane('ownPane').style.zIndex = 420;
    state.map = map;
  }

  function loadMask() {
    const d = state.config.dimOutsideIndia;
    if (!d || !d.file) return Promise.resolve();
    return fetch(d.file, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (gj) {
        const holes = [];
        (gj.features || [gj]).forEach(function (f) {
          const g = f.geometry || f;
          const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
          polys.forEach(function (p) {
            holes.push(p[0].map(function (c) { return [c[1], c[0]]; }));
          });
        });
        if (!holes.length) return;
        const world = [[-30, 20], [-30, 150], [70, 150], [70, 20]];
        L.polygon([world].concat(holes), {
          pane: 'maskPane', interactive: false, stroke: false,
          fillColor: d.color || '#000', fillOpacity: d.opacity == null ? 0.55 : d.opacity
        }).addTo(state.map);
        if (d.outline !== false) {
          L.polygon(holes, {
            pane: 'maskPane', interactive: false, fill: false,
            color: '#ffffff', opacity: 0.45, weight: 1.2
          }).addTo(state.map);
        }
      })
      .catch(function (err) { console.warn('India boundary not loaded', err); });
  }

  function fitIndia() {
    state.map.fitBounds([[8, 68], [35.5, 97.4]], { animate: true });
  }

  // ---------- last updated (from GitHub commit history) ----------
  function githubRepo() {
    const g = state.config.github || {};
    let owner = g.owner, repo = g.repo;
    const host = location.hostname;
    if ((!owner || !repo) && /\.github\.io$/i.test(host)) {
      owner = owner || host.split('.')[0];
      const seg = location.pathname.split('/').filter(Boolean)[0];
      repo = repo || (seg && seg.indexOf('.') === -1 ? seg : host);
    }
    if (!owner || !repo) return null;
    return { owner: owner, repo: repo, branch: g.branch || '', pathPrefix: g.pathPrefix || '' };
  }

  function fmtDate(d) {
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function lastUpdated(layerCfg) {
    const gh = githubRepo();
    const key = 'bz-upd-' + layerCfg.file;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && Date.now() - c.t < 10 * 60 * 1000) return Promise.resolve({ date: new Date(c.d), source: 'push' });
    } catch (e) { /* storage unavailable */ }

    const fromHeader = function () {
      return fetch(layerCfg.file, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        const lm = r.headers.get('Last-Modified');
        return lm ? { date: new Date(lm), source: 'deploy' } : null;
      }).catch(function () { return null; });
    };
    if (!gh) return fromHeader();

    const url = 'https://api.github.com/repos/' + gh.owner + '/' + gh.repo + '/commits?per_page=1&path=' +
      encodeURIComponent(gh.pathPrefix + layerCfg.file) + (gh.branch ? '&sha=' + encodeURIComponent(gh.branch) : '');
    return fetch(url, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (list) {
        if (!list.length) throw new Error('no commits');
        const d = list[0].commit.committer.date;
        try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d: d })); } catch (e) { /* ignore */ }
        return { date: new Date(d), source: 'push' };
      })
      .catch(fromHeader);
  }

  function renderUpdated() {
    const box = $('updated');
    box.innerHTML = '<div class="upd-title">Last updated</div>' + state.config.layers.map(function (l) {
      return '<div class="upd-row"><span>' + esc(l.name) + '</span><span class="upd-val" data-file="' + esc(l.file) + '">…</span></div>';
    }).join('');
    state.config.layers.forEach(function (l) {
      lastUpdated(l).then(function (res) {
        const el = box.querySelector('[data-file="' + l.file + '"]');
        if (!el) return;
        el.textContent = res ? fmtDate(res.date) : 'Unknown';
        el.title = res ? (res.source === 'push' ? 'Last git push that changed ' + l.file : 'Last site deploy (approx.)') : '';
      });
    });
  }

  // ---------- loading ----------
  function loadLayer(layerCfg) {
    return fetch(layerCfg.file + '?v=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
        return r.text();
      })
      .then(function (txt) {
        const feats = KML.parse(txt);
        const pane = layerCfg.category === 'RESTRICTED' ? 'govPane' : 'ownPane';
        feats.forEach(function (f) { addFeature(f, layerCfg, pane); });
        return { ok: true, file: layerCfg.file, count: feats.length };
      })
      .catch(function (err) {
        console.warn('Could not load', layerCfg.file, err);
        return { ok: false, file: layerCfg.file, error: err.message };
      });
  }

  function addFeature(f, layerCfg, pane) {
    const category = classify(f.name, layerCfg);
    const cat = state.config.categories[category];
    let color = cat.color, fillOpacity = 0.28;
    if (layerCfg.useKmlColors && f.style) {
      const s = f.style.poly || f.style.line || f.style.icon;
      if (s) { color = s.color; fillOpacity = Math.max(0.15, Math.min(0.5, s.opacity)); }
    }

    const group = L.featureGroup();
    const polygons = [];
    f.geometries.forEach(function (g) {
      if (g.type === 'Polygon') {
        group.addLayer(L.polygon(g.rings, { pane: pane, color: color, weight: 2, fillColor: color, fillOpacity: fillOpacity }));
        polygons.push(g.rings);
      } else if (g.type === 'LineString') {
        group.addLayer(L.polyline(g.coords, { pane: pane, color: color, weight: 3 }));
      } else if (g.type === 'Point') {
        group.addLayer(L.circleMarker(g.coords, {
          pane: pane, radius: 8, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1
        }));
      }
    });

    const zone = {
      name: f.name,
      description: f.description,
      category: category,
      sourceName: layerCfg.name,
      layer: group,
      bounds: group.getBounds(),
      polygons: polygons
    };
    group.bindPopup(popupHtml(zone), { maxWidth: 280 });
    group.bindTooltip(esc(f.name), { sticky: true, direction: 'top', className: 'zone-tip' });

    if (!state.groups[category]) state.groups[category] = L.layerGroup().addTo(state.map);
    state.groups[category].addLayer(group);
    state.zones.push(zone);
  }

  // ---------- UI ----------
  function renderLegend() {
    const counts = {};
    state.zones.forEach(function (z) { counts[z.category] = (counts[z.category] || 0) + 1; });
    const html = Object.keys(state.config.categories).map(function (k) {
      const c = state.config.categories[k];
      if (k === 'OTHER' && !counts[k]) return '';
      return '<label class="leg-row">' +
        '<input type="checkbox" data-cat="' + k + '"' + (state.hidden[k] ? '' : ' checked') + '>' +
        '<span class="swatch" style="background:' + c.color + '"></span>' +
        '<span class="leg-text"><b>' + esc(c.label) + '</b>' +
        (c.prefix ? ' <code>' + esc(c.prefix) + '</code>' : '') +
        '<small>' + esc(c.note || '') + '</small></span>' +
        '<span class="count">' + (counts[k] || 0) + '</span></label>';
    }).join('');
    $('legend').innerHTML = html;
    $('legend').querySelectorAll('input').forEach(function (cb) {
      cb.addEventListener('change', function () {
        const k = cb.getAttribute('data-cat');
        state.hidden[k] = !cb.checked;
        const g = state.groups[k];
        if (g) { cb.checked ? g.addTo(state.map) : state.map.removeLayer(g); }
        renderList();
      });
    });
  }

  function renderList() {
    const q = $('search').value.trim().toLowerCase();
    const items = state.zones
      .filter(function (z) { return !state.hidden[z.category]; })
      .filter(function (z) { return !q || z.name.toLowerCase().indexOf(q) !== -1 || z.description.toLowerCase().indexOf(q) !== -1; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });

    if (!items.length) {
      $('zoneList').innerHTML = '<li class="empty">' + (state.zones.length ? 'No matching zones' : 'No zones loaded') + '</li>';
      return;
    }
    $('zoneList').innerHTML = items.map(function (z) {
      const c = state.config.categories[z.category];
      return '<li data-i="' + state.zones.indexOf(z) + '"><span class="dot" style="background:' + c.color + '"></span>' +
        '<span class="zl-name">' + esc(z.name) + '</span><span class="zl-cat">' + esc(c.label) + '</span></li>';
    }).join('');
  }

  function flyToZone(z) {
    if (!z.bounds.isValid()) return;
    const sw = z.bounds.getSouthWest(), ne = z.bounds.getNorthEast();
    if (sw.equals(ne)) state.map.flyTo(sw, 16);
    else state.map.flyToBounds(z.bounds, { padding: [40, 40], maxZoom: 17 });
    state.map.once('moveend', function () { z.layer.openPopup(z.bounds.getCenter()); });
    if (window.innerWidth < 768) togglePanel(false);
  }

  function togglePanel(open) {
    const p = $('panel');
    const willOpen = open === undefined ? !p.classList.contains('open') : open;
    p.classList.toggle('open', willOpen);
    p.setAttribute('aria-hidden', willOpen ? 'false' : 'true');
    $('btnPanel').classList.toggle('active', willOpen);
  }

  // ---------- location ----------
  function locate() {
    const btn = $('btnLocate');
    if (!navigator.geolocation) { showHere('Location is not supported on this device.', true); return; }
    btn.classList.add('busy');
    if (window.innerWidth < 768) togglePanel(false);
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.classList.remove('busy');
      const lat = pos.coords.latitude, lon = pos.coords.longitude, acc = pos.coords.accuracy;
      const ll = L.latLng(lat, lon);
      if (!state.me) {
        state.me = {
          circle: L.circle(ll, { radius: acc, color: '#3b82f6', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(state.map),
          marker: L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#3b82f6', fillOpacity: 1, pane: 'markerPane' }).addTo(state.map)
        };
      } else {
        state.me.circle.setLatLng(ll).setRadius(acc);
        state.me.marker.setLatLng(ll);
      }
      state.map.flyTo(ll, Math.max(state.map.getZoom(), 15));

      const inside = state.zones.filter(function (z) {
        return z.polygons.some(function (rings) { return inPolygon(lat, lon, rings); });
      });
      let msg = '<b>You are here</b> <small>' + lat.toFixed(5) + ', ' + lon.toFixed(5) + ' (±' + Math.round(acc) + ' m)</small>';
      if (inside.length) {
        msg += '<div class="here-zones">Inside: ' + inside.map(function (z) {
          return '<span class="chip" style="background:' + state.config.categories[z.category].color + '">' + esc(z.name) + '</span>';
        }).join(' ') + '</div>';
      } else {
        msg += '<div class="here-zones muted">Not inside any marked zone</div>';
      }
      showHere(msg, inside.some(function (z) { return z.category === 'RESTRICTED'; }));
    }, function (err) {
      btn.classList.remove('busy');
      const why = err.code === 1 ? 'Location permission was denied.' :
                  err.code === 3 ? 'Location request timed out.' : 'Could not get your location.';
      showHere(why, true);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  }

  let hereTimer;
  function showHere(html, warn) {
    const card = $('hereCard');
    card.innerHTML = html + '<button class="here-x" aria-label="Close">✕</button>';
    card.classList.remove('hidden');
    card.classList.toggle('warn', !!warn);
    card.querySelector('.here-x').onclick = function () { card.classList.add('hidden'); };
    clearTimeout(hereTimer);
    hereTimer = setTimeout(function () { card.classList.add('hidden'); }, 12000);
  }

  // ---------- boot ----------
  function bindUI() {
    $('btnPanel').onclick = function () { togglePanel(); };
    $('btnClose').onclick = function () { togglePanel(false); };
    $('btnLocate').onclick = locate;
    $('btnIndia').onclick = fitIndia;
    $('search').addEventListener('input', renderList);
    $('zoneList').addEventListener('click', function (e) {
      const li = e.target.closest('li[data-i]');
      if (li) flyToZone(state.zones[+li.getAttribute('data-i')]);
    });
    if (window.innerWidth >= 768) togglePanel(true);
  }

  function start() {
    if (location.protocol === 'file:') {
      setStatus('Open this site through GitHub Pages or a local web server – browsers block KML loading from file://', true);
    }
    fetch('config.json?v=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('config.json not found'); return r.json(); })
      .then(function (cfg) {
        state.config = cfg;
        document.title = cfg.title;
        $('title').textContent = cfg.title;
        initMap();
        bindUI();
        loadMask();
        return Promise.all(cfg.layers.map(loadLayer));
      })
      .then(function (results) {
        renderLegend();
        renderList();
        renderUpdated();
        const failed = results.filter(function (r) { return !r.ok; });
        const total = state.zones.length;
        if (failed.length) {
          setStatus(total + ' zones · missing: ' + failed.map(function (f) { return f.file; }).join(', '), true);
        } else {
          setStatus(total + ' zones loaded');
        }
      })
      .catch(function (err) {
        setStatus(err.message, true);
      });
  }

  start();
})();
