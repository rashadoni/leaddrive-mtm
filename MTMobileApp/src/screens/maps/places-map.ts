import { cartoTileMarkup, cartoTileScript, cartoTileStyles, type CartoTileLabels, type CartoTileOptions } from "./carto-tiles"

/**
 * A small still map of a few named points — where the doctor worked, where he
 * goes and where the agent's phone stood (the manager's «Təsdiqlər» card), or
 * the point where the agent stands now («Buradayam»). Owner-approved mockup
 * 2026-12-02.
 *
 * Built like the other maps of the app: raster tiles from CARTO under the
 * points, no remote JavaScript, navigation blocked; without tiles the points
 * still stand on the local grid. Nothing on it moves or answers a finger: it
 * sits inside a scrolling page.
 *
 * The colours come from the caller (the app's palette of the moment), so the
 * map follows the phone's day or night theme like the screen around it.
 */

export type PlacesMapTone = "old" | "new" | "agent"

export interface PlacesMapPoint {
  latitude: number
  longitude: number
  label: string
  tone: PlacesMapTone
  /** Metres: drawn as a circle around the agent's point. */
  accuracy?: number
}

export interface PlacesMapColors {
  ground: string
  grid: string
  surface: string
  ink: string
  onColor: string
  old: string
  new: string
  agent: string
}

export interface PlacesMapLabels extends CartoTileLabels {
  language: string
  accessibilityLabel: string
}

function htmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** JSON that cannot close the script element it is written into. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")
}

/** Only the points a map can draw. */
export function drawablePlacesMapPoints(points: ReadonlyArray<PlacesMapPoint | null | undefined>): PlacesMapPoint[] {
  return points.filter((point): point is PlacesMapPoint => !!point
    && Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
    && Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180
    && !(point.latitude === 0 && point.longitude === 0))
}

export function buildPlacesMapDocument(
  points: readonly PlacesMapPoint[],
  labels: PlacesMapLabels,
  colors: PlacesMapColors,
  tiles: CartoTileOptions = {},
): string {
  const drawn = drawablePlacesMapPoints(points)
  return `<!doctype html>
<html lang="${htmlText(labels.language)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://*.basemaps.cartocdn.com data:; connect-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <style>
    * { box-sizing: border-box; }
    html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; font-family: -apple-system, Roboto, "Segoe UI", sans-serif; }
    #map { position: relative; width: 100%; height: 100%; overflow: hidden; background-size: 28px 28px; }
    .pin { position: absolute; z-index: 3; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, calc(-100% + 7px)); white-space: nowrap; pointer-events: none; }
    .tag { font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 999px; margin-bottom: 4px; border: 1.5px solid; }
    .dot { width: 14px; height: 14px; border-radius: 50%; border: 3px solid; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
    .ring { position: absolute; z-index: 2; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; opacity: .18; }
    ${cartoTileStyles()}
  </style>
</head>
<body>
  <div id="map" role="img" aria-label="${htmlText(labels.accessibilityLabel)}">
    ${cartoTileMarkup({ loading: labels.loading, unavailable: labels.unavailable, attribution: labels.attribution })}
  </div>
  <script>
    ${cartoTileScript(tiles)}
    (function () {
      var points = ${scriptJson(drawn)};
      var colors = ${scriptJson(colors)};
      var tileSize = 256;
      var box = document.getElementById("map");
      box.style.backgroundColor = colors.ground;
      box.style.backgroundImage = "linear-gradient(" + colors.grid + " 1px, transparent 1px), linear-gradient(90deg, " + colors.grid + " 1px, transparent 1px)";

      function project(point, zoom) {
        var scale = tileSize * Math.pow(2, zoom);
        var latitude = Math.max(-85.05112878, Math.min(85.05112878, point.latitude));
        var sin = Math.sin(latitude * Math.PI / 180);
        return { x: (point.longitude + 180) / 360 * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
      }

      function fitZoom(width, height) {
        if (points.length <= 1) return 16;
        for (var zoom = 17; zoom >= 3; zoom -= 1) {
          var projected = points.map(function (point) { return project(point, zoom); });
          var xs = projected.map(function (p) { return p.x; });
          var ys = projected.map(function (p) { return p.y; });
          if (Math.max.apply(null, xs) - Math.min.apply(null, xs) <= width - 120 &&
              Math.max.apply(null, ys) - Math.min.apply(null, ys) <= height - 70) return zoom;
        }
        return 3;
      }

      function draw() {
        Array.prototype.slice.call(box.querySelectorAll(".pin, .ring")).forEach(function (node) { node.remove(); });
        if (!points.length) return;
        var width = Math.max(box.clientWidth, 200);
        var height = Math.max(box.clientHeight, 96);
        var zoom = fitZoom(width, height);
        var projected = points.map(function (point) { return project(point, zoom); });
        var xs = projected.map(function (p) { return p.x; });
        var ys = projected.map(function (p) { return p.y; });
        var originX = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2 - width / 2;
        // A tag stands above its dot: the middle sits a little lower.
        var originY = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2 - height / 2 - 12;
        window.__renderCartoTiles(originX, originY, zoom, width, height);
        var metresPerPixel = 156543.03392 * Math.cos(points[0].latitude * Math.PI / 180) / Math.pow(2, zoom);
        points.forEach(function (point, index) {
          var x = projected[index].x - originX;
          var y = projected[index].y - originY;
          var color = colors[point.tone] || colors.ink;
          if (point.accuracy && point.accuracy > 0) {
            var ring = document.createElement("div");
            var size = Math.min(Math.max(2 * point.accuracy / metresPerPixel, 18), 2 * Math.max(width, height));
            ring.className = "ring";
            ring.style.left = x + "px";
            ring.style.top = y + "px";
            ring.style.width = size + "px";
            ring.style.height = size + "px";
            ring.style.background = color;
            box.appendChild(ring);
          }
          var pin = document.createElement("div");
          pin.className = "pin";
          pin.style.left = x + "px";
          pin.style.top = y + "px";
          var tag = document.createElement("div");
          tag.className = "tag";
          tag.textContent = point.label;
          tag.style.background = point.tone === "agent" ? color : colors.surface;
          tag.style.color = point.tone === "agent" ? colors.onColor : colors.ink;
          tag.style.borderColor = color;
          var dot = document.createElement("div");
          dot.className = "dot";
          dot.style.background = point.tone === "new" ? colors.surface : color;
          dot.style.borderColor = point.tone === "new" ? color : colors.surface;
          pin.appendChild(tag);
          pin.appendChild(dot);
          box.appendChild(pin);
        });
      }

      draw();
      window.addEventListener("resize", draw);
    })();
  </script>
</body>
</html>`
}
