/* Minimal KML parser: Placemarks with Point / LineString / Polygon / MultiGeometry,
   plus Style / StyleMap colours. No external dependencies. */
(function (global) {
  'use strict';

  function text(el, tag) {
    const n = el.getElementsByTagName(tag)[0];
    return n ? n.textContent.trim() : '';
  }

  // "lon,lat[,alt] lon,lat ..." -> [[lat, lon], ...]
  function parseCoords(str) {
    const out = [];
    str.trim().split(/\s+/).forEach(function (t) {
      const p = t.split(',');
      const lon = parseFloat(p[0]), lat = parseFloat(p[1]);
      if (!isNaN(lat) && !isNaN(lon)) out.push([lat, lon]);
    });
    return out;
  }

  // KML colour is aabbggrr
  function kmlColor(str) {
    if (!str) return null;
    str = str.trim().replace('#', '');
    if (str.length !== 8) return null;
    const a = parseInt(str.substr(0, 2), 16) / 255;
    const b = str.substr(2, 2), g = str.substr(4, 2), r = str.substr(6, 2);
    return { color: '#' + r + g + b, opacity: a };
  }

  function readStyles(doc) {
    const styles = {};
    Array.prototype.forEach.call(doc.getElementsByTagName('Style'), function (s) {
      const id = s.getAttribute('id');
      if (!id) return;
      const line = s.getElementsByTagName('LineStyle')[0];
      const poly = s.getElementsByTagName('PolyStyle')[0];
      const icon = s.getElementsByTagName('IconStyle')[0];
      styles['#' + id] = {
        line: line ? kmlColor(text(line, 'color')) : null,
        poly: poly ? kmlColor(text(poly, 'color')) : null,
        icon: icon ? kmlColor(text(icon, 'color')) : null
      };
    });
    // StyleMap -> use the "normal" pair
    Array.prototype.forEach.call(doc.getElementsByTagName('StyleMap'), function (sm) {
      const id = sm.getAttribute('id');
      if (!id) return;
      Array.prototype.forEach.call(sm.getElementsByTagName('Pair'), function (p) {
        if (text(p, 'key') === 'normal') {
          const ref = text(p, 'styleUrl');
          if (styles[ref]) styles['#' + id] = styles[ref];
        }
      });
    });
    return styles;
  }

  function readGeometries(pm) {
    const geoms = [];
    Array.prototype.forEach.call(pm.getElementsByTagName('Polygon'), function (pg) {
      const outerEl = pg.getElementsByTagName('outerBoundaryIs')[0];
      if (!outerEl) return;
      const outer = parseCoords(text(outerEl, 'coordinates'));
      const holes = Array.prototype.map.call(pg.getElementsByTagName('innerBoundaryIs'), function (ib) {
        return parseCoords(text(ib, 'coordinates'));
      });
      if (outer.length > 2) geoms.push({ type: 'Polygon', rings: [outer].concat(holes) });
    });
    Array.prototype.forEach.call(pm.getElementsByTagName('LineString'), function (ls) {
      const c = parseCoords(text(ls, 'coordinates'));
      if (c.length > 1) geoms.push({ type: 'LineString', coords: c });
    });
    Array.prototype.forEach.call(pm.getElementsByTagName('Point'), function (pt) {
      const c = parseCoords(text(pt, 'coordinates'));
      if (c.length) geoms.push({ type: 'Point', coords: c[0] });
    });
    return geoms;
  }

  function stripHtml(s) {
    const d = document.createElement('div');
    d.innerHTML = s;
    return (d.textContent || '').trim();
  }

  function parseKML(xmlString) {
    const doc = new DOMParser().parseFromString(xmlString, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) {
      throw new Error('File is not valid KML/XML');
    }
    const styles = readStyles(doc);
    const features = [];
    Array.prototype.forEach.call(doc.getElementsByTagName('Placemark'), function (pm) {
      // name must be the Placemark's own <name>, not a nested one
      let name = '';
      for (let i = 0; i < pm.children.length; i++) {
        if (pm.children[i].localName === 'name') { name = pm.children[i].textContent.trim(); break; }
      }
      const geoms = readGeometries(pm);
      if (!geoms.length) return;
      const styleUrl = text(pm, 'styleUrl');
      features.push({
        name: name || '(unnamed)',
        description: stripHtml(text(pm, 'description')),
        style: styles[styleUrl] || null,
        geometries: geoms
      });
    });
    return features;
  }

  global.KML = { parse: parseKML };
})(window);
