# Buzz Zone – India

Static satellite map of India that shows flying zones from KML files. Plain HTML, CSS and JS. No build step and no API keys.

## Files

```
index.html          page
config.json         layers, prefixes, colours, map limits
css/style.css
js/app.js           map, legend, zone list, "my location"
js/kml.js           KML reader
vendor/leaflet/     map library (bundled, no CDN)
data/zones.kml      YOUR zones        <- replace the sample
data/restricted.kml GOVT restricted   <- replace the sample
data/india-boundary.geojson  India outline used to dim everything outside India
.nojekyll           tells GitHub Pages to serve files as-is
```

## Updating zones

1. Export your zones from Google Earth / Google My Maps as **KML** and save the file as `data/zones.kml`.
2. Save the government restricted-zone file as `data/restricted.kml`.
3. Commit and push. The site picks up the new files on reload.

**Naming rule in `zones.kml`** (case does not matter):

| Name starts with | Shown as | Colour |
|---|---|---|
| `PTG` | Potential test ground (not flown yet) | green |
| `NS` | Flown, but with risk | amber |
| anything else | Other | blue |

Every placemark in `restricted.kml` is shown red as Govt restricted.

**KMZ files:** a KMZ is a zipped KML. Rename `x.kmz` to `x.zip`, extract it, and use the `doc.kml` inside.

**More files / new prefixes:** add an entry under `layers` or `categories` in `config.json`. To keep the original colours from the Govt file (for example its red/yellow zones), set `"useKmlColors": true` on that layer.

## "Last updated" dates

The Zones panel shows when each KML file was last changed. The date comes from the last git push that touched that file (read from the GitHub API).
On `https://<user>.github.io/<repo>/` the repository is detected automatically. If you use a custom domain, fill in `github.owner` and `github.repo` in `config.json`. If the site is served from `/docs`, set `"pathPrefix": "docs/"`.
For a private repo the API can't be read, so the site falls back to the last deploy time.

## Hosting on GitHub Pages

1. Push this folder to a repository (the files must be at the repo root, or in `/docs`).
2. Go to **Settings → Pages**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then save.
3. Open `https://<user>.github.io/<repo>/`.

The "my location" button needs HTTPS, which GitHub Pages provides.

## Testing on your PC

Browsers block loading KML from a page opened by double-clicking (`file://`). Run a small server in the folder instead:

```
python -m http.server 8000
```

Then open http://localhost:8000.

## Dimming outside India

`dimOutsideIndia` in `config.json` sets how dark the area outside India is (`opacity`, 0–1) and whether a thin outline is drawn (`outline`). Remove that block to turn the dimming off.
The outline is a simplified copy of `india-composite.geojson` from datameet/maps (CC-0). It follows the official Survey of India boundary.

Satellite imagery: Esri World Imagery.
