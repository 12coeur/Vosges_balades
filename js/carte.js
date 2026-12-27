(() => {
"use strict";
const ADMIN_CODE = "1212";

const status = document.getElementById("status");

const INITIAL_BOUNDS = L.latLngBounds(
  [47.85, 6.90],
  [48.15, 7.45]
);

/* Cadre du bouton de recentrage (boussole) : d'Épinal à Bâle, avec une marge */
const RECENTER_BOUNDS = L.latLngBounds(
  [47.45, 6.30],   // sud-ouest, sous Bâle / à l'ouest d'Épinal
  [48.28, 7.75]    // nord-est, au-dessus d'Épinal / à l'est de Bâle
);

/* ---------- Carte ---------- */
const map = L.map("map", {
  zoomControl: false,
  attributionControl: true,
  minZoom: 8,
  maxZoom: 18,
  zoomSnap: 0.5,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 90,
  bounceAtZoomLimits: false
});
map.fitBounds(INITIAL_BOUNDS);

/* Fonds de carte au choix (sélecteur en haut à droite) */
const fonds = {
  "Plan": L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }),
  "Topographique": L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    maxNativeZoom: 17,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
  }),
  "Satellite": L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri'
  })
};
fonds["Topographique"].addTo(map);   // fond affiché par défaut
L.control.layers(fonds).addTo(map);


window.vosgesMap = map;
window.map = map;
window.dispatchEvent(new CustomEvent("vosges:map-ready", { detail: { map } }));

/* ---------- Outils carte ---------- */
document.getElementById("btnZoomIn").onclick  = () => map.zoomIn();
document.getElementById("btnZoomOut").onclick = () => map.zoomOut();
/* Bouton "zoom tout" (anciennement boussole) : cadre Épinal -> Bâle.
   L'icône du bouton est définie dans le CSS (#btnCompass). */
const btnCompass = document.getElementById("btnCompass");
btnCompass.title = "Zoom tout : d'Épinal à Bâle";
btnCompass.setAttribute("aria-label", "Zoom tout : d'Épinal à Bâle");
btnCompass.onclick = () => {
  map.fitBounds(RECENTER_BOUNDS, { padding: [20, 20] });
  map.setBearing && map.setBearing(0);
};

/* Bouton de recentrage sur ma position, juste au-dessus du bouton + */
const btnZoomIn = document.getElementById("btnZoomIn");
const btnLocate = document.createElement("button");
btnLocate.id = "btnLocate";
btnLocate.className = "icon-btn";
btnLocate.type = "button";
btnLocate.title = "Recentrer sur ma position";
btnLocate.setAttribute("aria-label", "Recentrer sur ma position");
btnLocate.innerHTML =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round">' +
  '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>' +
  '<path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';
const mapTools = document.getElementById("mapTools");
if(mapTools && btnZoomIn.parentNode === mapTools){
  mapTools.insertBefore(btnLocate, btnZoomIn);
} else if(mapTools){
  mapTools.prepend(btnLocate);
} else {
  btnZoomIn.parentNode.insertBefore(btnLocate, btnZoomIn);
}
console.info("Bouton position ajouté :", btnLocate);

let locateMarker = null;
let locateCircle = null;
btnLocate.onclick = () => {
  if(!navigator.geolocation){
    setStatus("Géolocalisation non disponible sur cet appareil.");
    return;
  }
  setStatus("Recherche de votre position…");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const latlng = [pos.coords.latitude, pos.coords.longitude];
      if(locateMarker) locateMarker.remove();
      if(locateCircle) locateCircle.remove();
      locateCircle = L.circle(latlng, {
        radius: pos.coords.accuracy,
        color: "#309CA6", weight: 1, fillColor: "#309CA6", fillOpacity: 0.15
      }).addTo(map);
      locateMarker = L.circleMarker(latlng, {
        radius: 7, color: "#fff", weight: 2, fillColor: "#309CA6", fillOpacity: 1
      }).addTo(map).bindPopup("Vous êtes ici").openPopup();
      map.flyTo(latlng, Math.max(map.getZoom(), 15));
      setStatus("Position trouvée (±" + Math.round(pos.coords.accuracy) + " m).");
    },
    (err) => {
      const messages = {
        1: "Position refusée : autorisez la géolocalisation dans le navigateur.",
        2: "Position introuvable pour le moment.",
        3: "La recherche de position a pris trop de temps."
      };
      setStatus(messages[err.code] || "Erreur de géolocalisation.");
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
  );
};

/* ---------- État ---------- */
function setStatus(msg){ if(status) status.textContent = msg; }
setStatus("Carte prête");

/* ---------- Menu hamburger ---------- */
const sidePanel = document.getElementById("sidePanel");
const btnMenu = document.getElementById("btnMenu");
const btnClosePanel = document.getElementById("btnClosePanel");

btnMenu.onclick = () => sidePanel.classList.toggle("hidden");
btnClosePanel.onclick = () => sidePanel.classList.add("hidden");
map.on("click", () => sidePanel.classList.add("hidden"));

/* ---------- Recherche de lieu (loupe, Nominatim / OpenStreetMap) ---------- */
const searchForm = document.createElement("form");
searchForm.id = "placeSearch";
searchForm.innerHTML =
  '<input type="search" placeholder="Rechercher un lieu…" aria-label="Rechercher un lieu">' +
  '<button type="submit" title="Rechercher" aria-label="Rechercher">🔍</button>' +
  '<div id="placeResults" hidden></div>';
/* Dans le volet menu du visiteur, en haut, pour libérer la carte */
const panelBody = document.querySelector("#sidePanel .panel-body");
(panelBody || document.body).prepend(searchForm);

const searchInput   = searchForm.querySelector("input");
const searchResults = searchForm.querySelector("#placeResults");
let searchMarker = null;

function hideSearchResults(){
  searchResults.hidden = true;
  searchResults.innerHTML = "";
}

searchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = searchInput.value.trim();
  if(!q) return;
  setStatus("Recherche : " + q + "…");
  try {
    /* viewbox = cadre Épinal-Bâle, en zone préférée (les lieux hors cadre restent trouvables) */
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5" +
      "&accept-language=fr&viewbox=6.30,48.28,7.75,47.45&q=" + encodeURIComponent(q);
    const res = await fetch(url);
    if(!res.ok) throw new Error("HTTP " + res.status);
    const lieux = await res.json();

    searchResults.innerHTML = "";
    if(!lieux.length){
      const div = document.createElement("div");
      div.className = "place-none";
      div.textContent = "Aucun lieu trouvé.";
      searchResults.appendChild(div);
      searchResults.hidden = false;
      setStatus("Aucun lieu trouvé : " + q);
      return;
    }

    lieux.forEach(lieu => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = lieu.display_name;
      b.onclick = () => {
        const lat = parseFloat(lieu.lat), lon = parseFloat(lieu.lon);
        if(searchMarker) searchMarker.remove();
        const popup = document.createElement("div");
        popup.textContent = lieu.display_name;
        searchMarker = L.marker([lat, lon]).addTo(map).bindPopup(popup).openPopup();
        map.flyTo([lat, lon], Math.max(map.getZoom(), 14));
        hideSearchResults();
        sidePanel.classList.add("hidden"); /* refermer le volet pour voir le lieu */
        setStatus(lieu.display_name);
      };
      searchResults.appendChild(b);
    });
    searchResults.hidden = false;
    setStatus(lieux.length + " résultat(s) pour : " + q);
  } catch(err){
    console.error(err);
    setStatus("Erreur de recherche : " + err.message);
  }
});

searchInput.addEventListener("keydown", (e) => {
  if(e.key === "Escape") hideSearchResults();
});
document.addEventListener("click", (e) => {
  if(!searchForm.contains(e.target)) hideSearchResults();
});

/* À l'ouverture du volet, placer le curseur dans la recherche */
btnMenu.addEventListener("click", () => {
  if(!sidePanel.classList.contains("hidden")) searchInput.focus();
});

/* ---------- Petit Poucet : enregistrement du parcours ---------- */
const btnPoucet = document.createElement("button");
btnPoucet.id = "btnPoucet";
btnPoucet.className = "menu-btn";
btnPoucet.type = "button";
btnPoucet.textContent = "👣 Petit Poucet ";
btnPoucet.title = "Petit Poucet : enregistrer mon parcours";
btnPoucet.setAttribute("aria-label", "Petit Poucet : enregistrer mon parcours");
/* En haut du volet menu, avant la recherche */
const panelBodyTop = document.querySelector("#sidePanel .panel-body");
if(panelBodyTop) panelBodyTop.insertBefore(btnPoucet, searchForm);

const panelBodyPoucet = document.querySelector("#sidePanel .panel-body");
const btnExportGPX = document.createElement("button");
btnExportGPX.className = "menu-btn";
btnExportGPX.type = "button";
btnExportGPX.textContent = "⬇️ 👣 GPX";
const btnClearPoucet = document.createElement("button");
btnClearPoucet.className = "menu-btn";
btnClearPoucet.type = "button";
btnClearPoucet.textContent = "❌ Effacer👣";
if(panelBodyPoucet) panelBodyPoucet.append(btnExportGPX, btnClearPoucet);

let poucetPoints = [];        // [lat, lon, altitude, heure]
let poucetLine = null;
let poucetMarker = null;
let poucetWatch = null;
let poucetDistance = 0;
let wakeLock = null;

function poucetStatus(prefix){
  const km = (poucetDistance / 1000).toFixed(2).replace(".", ",");
  setStatus(prefix + " : " + km + " km • " + poucetPoints.length + " points");
}
function poucetDraw(){
  const latlngs = poucetPoints.map(p => [p[0], p[1]]);
  if(poucetLine) poucetLine.setLatLngs(latlngs);
  else if(latlngs.length) poucetLine = L.polyline(latlngs, {
    color: "#e67e22", weight: 4, opacity: 0.95
  }).addTo(map);
  if(latlngs.length){
    const last = latlngs[latlngs.length - 1];
    if(poucetMarker) poucetMarker.setLatLng(last);
    else poucetMarker = L.circleMarker(last, {
      radius: 6, color: "#fff", weight: 2, fillColor: "#e67e22", fillOpacity: 1
    }).addTo(map);
  }
}
function poucetSave(){
  try { localStorage.setItem("petitPoucet", JSON.stringify(poucetPoints)); } catch(e){}
}
async function poucetWakeLock(){
  /* Empêche la mise en veille de l'écran pendant l'enregistrement, si le navigateur le permet */
  try {
    if("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch(e){ /* refusé ou non supporté : l'enregistrement continue quand même */ }
}
function poucetStop(){
  if(poucetWatch !== null) navigator.geolocation.clearWatch(poucetWatch);
  poucetWatch = null;
  if(wakeLock){ wakeLock.release().catch(() => {}); wakeLock = null; }
  btnPoucet.classList.remove("poucet-active");
  btnPoucet.textContent = poucetPoints.length
    ? "👣 Petit Poucet : reprendre l'enregistrement"
    : "👣 Petit Poucet : enregistrer mon parcours";
  btnPoucet.title = "Petit Poucet : enregistrer mon parcours";
  poucetStatus("Petit Poucet arrêté");
}
function poucetStart(){
  if(!navigator.geolocation){
    setStatus("Géolocalisation non disponible sur cet appareil.");
    return;
  }
  btnPoucet.classList.add("poucet-active");
  btnPoucet.textContent = "👣 Petit Poucet : arrêter l'enregistrement";
  btnPoucet.title = "Petit Poucet : arrêter l'enregistrement";
  poucetStatus("Petit Poucet en cours");
  poucetWakeLock();
  poucetWatch = navigator.geolocation.watchPosition(
    (pos) => {
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      if(poucetPoints.length && pos.coords.accuracy > 100) return;
      if(poucetPoints.length){
        const last = poucetPoints[poucetPoints.length - 1];
        const d = L.latLng(last[0], last[1]).distanceTo([lat, lon]);
        if(d < 5) return;
        poucetDistance += d;
      }
      poucetPoints.push([lat, lon, pos.coords.altitude, Date.now()]);
      poucetDraw();
      poucetSave();
      poucetStatus("Petit Poucet en cours");
      if(!map.getBounds().pad(-0.2).contains([lat, lon])) map.panTo([lat, lon]);
    },
    (err) => setStatus("Petit Poucet : position introuvable (" + err.message + ")"),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 }
  );
}
btnPoucet.onclick = () => {
  if(poucetWatch !== null) poucetStop();
  else poucetStart();
};
document.addEventListener("visibilitychange", () => {
  /* Au retour sur la page, redemander le maintien de l'écran allumé */
  if(document.visibilityState === "visible" && poucetWatch !== null) poucetWakeLock();
});

btnExportGPX.onclick = () => {
  if(!poucetPoints.length){
    setStatus("Petit Poucet : aucun point à exporter.");
    return;
  }
  if(poucetWatch !== null &&
     confirm("Arrêter l'enregistrement du Petit Poucet avant l'export GPX ?")){
    poucetStop();
  }
  const pts = poucetPoints.map(p =>
    '      <trkpt lat="' + p[0].toFixed(7) + '" lon="' + p[1].toFixed(7) + '">' +
    (p[2] != null ? "<ele>" + p[2].toFixed(1) + "</ele>" : "") +
    "<time>" + new Date(p[3]).toISOString() + "</time></trkpt>"
  ).join("\n");
  const gpx = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Petit Poucet" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    "  <trk><name>Petit Poucet</name><trkseg>\n" + pts + "\n  </trkseg></trk>\n</gpx>\n";
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  const name = "petit-poucet-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
               "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".gpx";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  poucetStatus("Petit Poucet exporté (" + name + ")");
};

btnClearPoucet.onclick = () => {
  if(poucetWatch !== null) poucetStop();
  if(!poucetPoints.length) return;
  if(!confirm("Effacer le parcours Petit Poucet (" + poucetPoints.length + " points) ?")) return;
  poucetPoints = [];
  poucetDistance = 0;
  if(poucetLine){ poucetLine.remove(); poucetLine = null; }
  if(poucetMarker){ poucetMarker.remove(); poucetMarker = null; }
  try { localStorage.removeItem("petitPoucet"); } catch(e){}
  btnPoucet.textContent = "👣 Petit Poucet : enregistrer mon parcours";
  setStatus("Petit Poucet effacé.");
};

/* Restaurer un parcours sauvegardé (rechargement, navigateur fermé par Android…) */
try {
  const saved = JSON.parse(localStorage.getItem("petitPoucet") || "[]");
  if(Array.isArray(saved) && saved.length){
    poucetPoints = saved;
    for(let i = 1; i < poucetPoints.length; i++){
      poucetDistance += L.latLng(poucetPoints[i-1][0], poucetPoints[i-1][1])
                           .distanceTo([poucetPoints[i][0], poucetPoints[i][1]]);
    }
    poucetDraw();
    btnPoucet.textContent = "👣 Petit Poucet : reprendre l'enregistrement";
  }
} catch(e){}



/* ---------- Spots vidéo ---------- */
let spotsLayer = null;
let spotsVisible = true;

const btnToggleSpots = document.getElementById("btnToggleSpots");

function updateSpotsButton() {
  if (!btnToggleSpots) return;
  btnToggleSpots.textContent = spotsVisible
    ? "👁 Masquer les spots vidéo"
    : "👁 Afficher les spots vidéo";
}

function showSpots() {
  spotsVisible = true;
  updateSpotsButton();
  if (window.VideoSpots && typeof window.VideoSpots.show === "function") {
    spotsLayer = window.VideoSpots.show(map);
  } else {
    console.warn("[carte] VideoSpots.js non chargé ou API manquante");
  }
}

function hideSpots() {
  spotsVisible = false;
  updateSpotsButton();
  if (spotsLayer) {
    map.removeLayer(spotsLayer);
    spotsLayer = null;
  }
  if (window.VideoSpots && typeof window.VideoSpots.hide === "function") {
    window.VideoSpots.hide();
  }
}

if (btnToggleSpots) {
  btnToggleSpots.onclick = () => {
    if (spotsVisible) hideSpots();
    else showSpots();
  };
}

showSpots();

/* ---------- Import trace GPX/KML ---------- */
const fileTrace = document.getElementById("fileTrace");
const btnImportTrace = document.getElementById("btnImportTrace");
const labelImportTrace = btnImportTrace.textContent;
let traceLayer = null;

btnImportTrace.onclick = () => {
  if(traceLayer){
    traceLayer.remove();
    traceLayer = null;
    btnImportTrace.textContent = labelImportTrace;
    setStatus("Trace effacée.");
  } else {
    fileTrace.click();
  }
};

fileTrace.onchange = async (e) => {
  const file = e.target.files[0];
  if(!file) return;
  try {
    const text = await file.text();
    let geojson;
    if(file.name.toLowerCase().endsWith(".kml")){
      const parser = new DOMParser();
      const kml = parser.parseFromString(text, "text/xml");
      geojson = toGeoJSON.kml(kml);
    } else {
      geojson = parseGPX(text);
    }
    if(traceLayer) traceLayer.remove();
    traceLayer = L.geoJSON(geojson, {
      style: { color: "#c8102e", weight: 3, opacity: 0.9 }
    }).addTo(map);
    btnImportTrace.textContent = "Effacer la trace";
    map.fitBounds(traceLayer.getBounds(), { padding: [40, 40] });
    setStatus("Trace importée : " + file.name);
  } catch(err){
    console.error(err);
    setStatus("Erreur import trace : " + err.message);
  }
  fileTrace.value = "";
};

function parseGPX(xmlText){
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  const pts = [...doc.querySelectorAll("trkpt, rtept")];
  const coords = pts.map(p => [parseFloat(p.getAttribute("lon")), parseFloat(p.getAttribute("lat"))])
                    .filter(c => !isNaN(c[0]) && !isNaN(c[1]));
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates: coords },
    properties: {}
  };
}

/* ============================================================
   ADMIN
   ============================================================ */
const btnAdmin = document.getElementById("btnAdmin");
const urlParams = new URLSearchParams(location.search);
let isAdmin = urlParams.get("admin") === ADMIN_CODE;

/* ---------- Références fenêtre admin ---------- */
const adminWindow       = document.getElementById("adminWindow");
const adminWindowHeader = document.getElementById("adminWindowHeader");
const adminWindowClose  = document.getElementById("adminWindowClose");
const adminStatus       = document.getElementById("adminStatus");
const adminFormTitle    = document.getElementById("adminFormTitle");
const inputTitre        = document.getElementById("inputTitre");
const inputUrl          = document.getElementById("inputUrl");
const inputLat          = document.getElementById("inputLat");
const inputLon          = document.getElementById("inputLon");
const sliderX           = document.getElementById("sliderX");
const sliderY           = document.getElementById("sliderY");
const btnToggleVerif    = document.getElementById("btnToggleVerif");
const btnAddSpot        = document.getElementById("btnAddSpot");
const btnUpdateSpot     = document.getElementById("btnUpdateSpot");
const btnDeleteSpot     = document.getElementById("btnDeleteSpot");
const btnSaveAll        = document.getElementById("btnSaveAll");
const adminMarquee      = document.getElementById("adminMarquee");

let selectedMarker    = null;
let selectedSpotIndex = -1;
let pendingLatLon     = null;
let pendingAVerifier  = 0; // 0 = orange (non vérifié), 1 = cyan (vérifié)

function setAdminStatus(msg){
  if(adminStatus) adminStatus.textContent = msg;
}

/* ---------- Helper : état couleur d'un spot ---------- */
function spotState(spot){
  return (spot && spot.aVerifier === 0) ? "a-verifier" : "verifie";
}

/* ---------- Helper : changer l'icône d'un marqueur via VideoSpots ---------- */
function setMarkerIcon(marker, state){
  if(!marker) return;
  if(window.VideoSpots && typeof window.VideoSpots.setMarkerState === "function"){
    window.VideoSpots.setMarkerState(marker, state);
  }
}

/* ---------- Drag & drop fenêtre admin ---------- */
(function enableDrag(){
  if(!adminWindowHeader) return;
  let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
  adminWindowHeader.addEventListener("mousedown", (e) => {
    if(e.target.closest("button")) return;
    dragging = true;
    adminWindow.classList.add("dragging");
    const rect = adminWindow.getBoundingClientRect();
    startLeft = rect.left; startTop = rect.top;
    startX = e.clientX; startY = e.clientY;
    e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    if(!dragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    adminWindow.style.left = Math.max(0, Math.min(innerWidth - 60, startLeft + dx)) + "px";
    adminWindow.style.top  = Math.max(48, Math.min(innerHeight - 60, startTop + dy)) + "px";
  });
  document.addEventListener("mouseup", () => {
    if(dragging){ dragging = false; adminWindow.classList.remove("dragging"); }
  });
})();

if(adminWindowClose){
  adminWindowClose.onclick = () => adminWindow.classList.add("hidden");
}

if(adminMarquee){
  adminMarquee.ondblclick = () => {
    if(!isAdmin) return;
    adminWindow.classList.toggle("hidden");
  };
}

/* ---------- YouTube ID ---------- */
function extractYouTubeId(input){
  if(!input) return "";
  const s = input.trim();
  if(/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let m = s.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
  if(m) return m[1];
  m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  if(m) return m[1];
  m = s.match(/(?:embed|shorts)\/([A-Za-z0-9_-]{11})/);
  if(m) return m[1];
  return s;
}

/* ---------- Refresh marqueurs + rattachement événements ---------- */
function refreshMarkers(){
  if(window.VideoSpots && typeof window.VideoSpots.show === "function"){
    window.VideoSpots.hide();
    spotsLayer = window.VideoSpots.show(map);
    if(isAdmin) attachAdminEvents();
  }
}

/* ---------- Synchronisation curseurs ↔ lat/lon ---------- */
const SLIDER_LAT_MIN = 47.85, SLIDER_LAT_MAX = 48.15;
const SLIDER_LON_MIN = 6.90,  SLIDER_LON_MAX = 7.45;

function latToSliderY(lat){
  const t = (lat - SLIDER_LAT_MIN) / (SLIDER_LAT_MAX - SLIDER_LAT_MIN);
  return Math.round(Math.max(0, Math.min(1, t)) * 1000);
}
function sliderYToLat(v){
  const t = v / 1000;
  return SLIDER_LAT_MIN + t * (SLIDER_LAT_MAX - SLIDER_LAT_MIN);
}
function lonToSliderX(lon){
  const t = (lon - SLIDER_LON_MIN) / (SLIDER_LON_MAX - SLIDER_LON_MIN);
  return Math.round(Math.max(0, Math.min(1, t)) * 1000);
}
function sliderXToLon(v){
  const t = v / 1000;
  return SLIDER_LON_MIN + t * (SLIDER_LON_MAX - SLIDER_LON_MIN);
}

function setCoordsFields(lat, lon){
  inputLat.value = lat.toFixed(6);
  inputLon.value = lon.toFixed(6);
  sliderY.value  = latToSliderY(lat);
  sliderX.value  = lonToSliderX(lon);
}

/* Mise à jour live du marqueur sélectionné (ou du pending) */
function applyCoordsFromFields(){
  const lat = parseFloat(inputLat.value);
  const lon = parseFloat(inputLon.value);
  if(isNaN(lat) || isNaN(lon)) return;
  if(selectedMarker){
    selectedMarker.setLatLng([lat, lon]);
    const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    if(spots[selectedSpotIndex]){
      spots[selectedSpotIndex].lat = lat;
      spots[selectedSpotIndex].lon = lon;
    }
  } else {
    pendingLatLon = [lat, lon];
  }
}

/* ---------- Flèches ▲▼ sur les champs lat/lon ---------- */
document.querySelectorAll(".coord-row .arrow").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = document.getElementById(btn.dataset.target);
    const dir = parseFloat(btn.dataset.dir);
    if(!target) return;
    const cur = parseFloat(target.value);
    const step = 0.0001;
    target.value = (isNaN(cur) ? 0 : cur + dir * step).toFixed(6);
    applyCoordsFromFields();
  });
});

inputLat.addEventListener("input", () => {
  const lat = parseFloat(inputLat.value);
  if(!isNaN(lat)) sliderY.value = latToSliderY(lat);
  applyCoordsFromFields();
});
inputLon.addEventListener("input", () => {
  const lon = parseFloat(inputLon.value);
  if(!isNaN(lon)) sliderX.value = lonToSliderX(lon);
  applyCoordsFromFields();
});

sliderY.addEventListener("input", () => {
  const lat = sliderYToLat(parseFloat(sliderY.value));
  inputLat.value = lat.toFixed(6);
  applyCoordsFromFields();
});
sliderX.addEventListener("input", () => {
  const lon = sliderXToLon(parseFloat(sliderX.value));
  inputLon.value = lon.toFixed(6);
  applyCoordsFromFields();
});

/* ---------- Toggle « À vérifier » ---------- */
if(btnToggleVerif){
  btnToggleVerif.addEventListener("click", () => {
    const pressed = btnToggleVerif.getAttribute("aria-pressed") === "true";
    const newVal = pressed ? 1 : 0; // pressed=true (actuellement "À vérifier") -> on passe à "Vérifié" (1)
    const newPressed = !pressed;
    btnToggleVerif.setAttribute("aria-pressed", String(newPressed));
    btnToggleVerif.textContent = newPressed ? "⚠️ À vérifier" : "✅ Vérifié";

    if(selectedMarker){
      const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
      if(spots[selectedSpotIndex]){
        spots[selectedSpotIndex].aVerifier = newVal;
        setMarkerIcon(selectedMarker, newVal === 0 ? "a-verifier" : "verifie");
      }
    } else {
      pendingAVerifier = newVal;
    }
  });
}

function setToggleVerif(aVerifier){
  const pressed = (aVerifier === 0);
  btnToggleVerif.setAttribute("aria-pressed", String(pressed));
  btnToggleVerif.textContent = pressed ? "⚠️ À vérifier" : "✅ Vérifié";
}

/* ---------- Passage en mode édition / création ---------- */
function enterCreateMode(latlng){
  // Restaurer l'icône du précédent marqueur sélectionné
  if(selectedMarker){
    const prevIdx = selectedMarker._spotIndex;
    const spots  = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    const prevSpot = (prevIdx != null) ? spots[prevIdx] : null;
    if(prevSpot) setMarkerIcon(selectedMarker, spotState(prevSpot));
  }

  selectedSpotIndex = -1;
  selectedMarker = null;
  pendingLatLon = latlng ? [latlng.lat, latlng.lng] : null;
  pendingAVerifier = 0;

  adminFormTitle.textContent = "Nouveau spot";
  inputTitre.value = "";
  inputUrl.value = "";
  if(latlng) setCoordsFields(latlng.lat, latlng.lng);
  else { inputLat.value = ""; inputLon.value = ""; sliderX.value = 500; sliderY.value = 500; }
  setToggleVerif(0);

  btnAddSpot.style.display = "";
  btnUpdateSpot.style.display = "none";
  btnDeleteSpot.style.display = "none";
  btnAddSpot.disabled = !latlng;
  setAdminStatus(latlng
    ? "Nouveau spot : " + latlng.lat.toFixed(6) + ", " + latlng.lng.toFixed(6)
    : "Cliquez sur la carte pour créer un spot.");
}

function enterEditMode(idx, marker, spot){
  // Restaurer l'icône du précédent marqueur sélectionné (si différent)
  if(selectedMarker && selectedMarker !== marker){
    const prevIdx = selectedMarker._spotIndex;
    const spots  = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    const prevSpot = (prevIdx != null) ? spots[prevIdx] : null;
    if(prevSpot) setMarkerIcon(selectedMarker, spotState(prevSpot));
  }

  selectedSpotIndex = idx;
  selectedMarker = marker;
  setMarkerIcon(marker, "selected");

  adminFormTitle.textContent = "✏️ Spot sélectionné";
  inputTitre.value = spot.titre || "";
  inputUrl.value = spot.videoId || "";
  setCoordsFields(spot.lat, spot.lon);
  setToggleVerif(spot.aVerifier);

  btnAddSpot.style.display = "none";
  btnUpdateSpot.style.display = "";
  btnDeleteSpot.style.display = "";
  setAdminStatus("Spot sélectionné : " + (spot.titre || "(sans titre)"));
}

/* ---------- Clic carte : création (mode admin) ---------- */
let mapClickHandler = null;

function enableMapClickToAdd(){
  if(mapClickHandler) return;
  mapClickHandler = function(e){
    if(!isAdmin) return;
    // Ne pas réagir si le clic vient d'un marqueur (déjà géré par layer.click)
    if(e.originalEvent && e.originalEvent.target.closest &&
       e.originalEvent.target.closest(".leaflet-marker-icon")) return;
    enterCreateMode(e.latlng);
  };
  map.on("click", mapClickHandler);
}

function disableMapClickToAdd(){
  if(mapClickHandler){ map.off("click", mapClickHandler); mapClickHandler = null; }
}

/* ---------- Rattacher événements marqueurs ---------- */
function attachAdminEvents(){
  if(!isAdmin) return;
  const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
  const lg    = window.VideoSpots?.getLayerGroup ? window.VideoSpots.getLayerGroup() : null;
  if(!lg) return;

  lg.eachLayer(layer => {
    if(!(layer instanceof L.Marker)) return;
    const idx = layer._spotIndex;
    if(idx == null || idx < 0 || idx >= spots.length) return;
    const spot = spots[idx];

    layer.off("click"); // évite doublons
    layer.on("click", (ev) => {
      if(!isAdmin) return;
      L.DomEvent.stopPropagation(ev);
      enterEditMode(idx, layer, spot);
    });
  });
}

/* ---------- Ajout ---------- */
if(btnAddSpot){
  btnAddSpot.onclick = async () => {
    const lat = parseFloat(inputLat.value);
    const lon = parseFloat(inputLon.value);
    if(isNaN(lat) || isNaN(lon)){ alert("Coordonnées manquantes"); return; }
    const titre = inputTitre.value.trim();
    const rawUrl = inputUrl.value.trim();
    if(!titre){ alert("Titre obligatoire"); return; }
    if(!rawUrl){ alert("Lien ou ID YouTube obligatoire"); return; }
    const videoId = extractYouTubeId(rawUrl);
    const newSpot = { titre, lat, lon, videoId, aVerifier: pendingAVerifier };

    if(window.VideoSpots?.addSpot){
      window.VideoSpots.addSpot(newSpot);
      refreshMarkers();
      enterCreateMode(null);
      setAdminStatus("Spot ajouté (orange = à vérifier). Pensez à enregistrer.");
    } else {
      alert("API VideoSpots.addSpot indisponible");
    }
  };
}

/* ---------- Mise à jour ---------- */
if(btnUpdateSpot){
  btnUpdateSpot.onclick = () => {
    if(selectedSpotIndex < 0) return;
    const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    const spot = spots[selectedSpotIndex];
    if(!spot) return;

    spot.titre   = inputTitre.value.trim() || spot.titre;
    spot.videoId = extractYouTubeId(inputUrl.value.trim()) || spot.videoId;
    const lat = parseFloat(inputLat.value);
    const lon = parseFloat(inputLon.value);
    if(!isNaN(lat)) spot.lat = lat;
    if(!isNaN(lon)) spot.lon = lon;
    // aVerifier déjà mis à jour en live par le toggle

    const idxToReselect = selectedSpotIndex;
    refreshMarkers();
    // Resélectionner le même spot après refresh (par index)
    setTimeout(() => {
      const lg = window.VideoSpots?.getLayerGroup ? window.VideoSpots.getLayerGroup() : null;
      const spots2 = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
      if(!lg) return;
      let found = null;
      lg.eachLayer(layer => {
        if(!(layer instanceof L.Marker)) return;
        if(layer._spotIndex === idxToReselect) found = layer;
      });
      if(found && spots2[idxToReselect]){
        enterEditMode(idxToReselect, found, spots2[idxToReselect]);
      }
    }, 60);
    setAdminStatus("Spot mis à jour (couleur conservée). Pensez à enregistrer.");
  };
}

/* ---------- Suppression (bouton + touche Del) ---------- */
function deleteSelectedSpot(){
  if(selectedSpotIndex < 0) return;
  const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
  const spot = spots[selectedSpotIndex];
  if(!spot) return;
  if(!confirm("Supprimer le spot « " + (spot.titre || "(sans titre)") + " » ?")) return;
  if(window.VideoSpots?.removeSpot){
    window.VideoSpots.removeSpot(selectedSpotIndex);
    selectedSpotIndex = -1;
    selectedMarker = null;
    refreshMarkers();
    enterCreateMode(null);
    setAdminStatus("Spot supprimé. Pensez à enregistrer.");
  }
}

if(btnDeleteSpot) btnDeleteSpot.onclick = deleteSelectedSpot;

// Touche Del — active quel que soit aVerifier
document.addEventListener("keydown", (e) => {
  if(!isAdmin) return;
  if((e.key === "Delete" || e.key === "Del") && selectedSpotIndex >= 0){
    e.preventDefault();
    deleteSelectedSpot();
  }
});

/* ---------- Enregistrement ---------- */
if(btnSaveAll){
  btnSaveAll.onclick = async () => {
    if(!window.VideoSpots?.exportJSON){
      alert("API VideoSpots.exportJSON indisponible");
      return;
    }
    if(!confirm("Voulez-vous mettre à jour la base de données Spots Vidéos ?")) return;
    const data = window.VideoSpots.exportJSON();
    setAdminStatus("Enregistrement en cours…");
    try {
      const res = await fetch("/__save_spots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if(!res.ok) throw new Error("HTTP " + res.status);
      setAdminStatus("✅ Enregistré (" + data.spotsvideo.length + " spots)");
      setStatus("Base VideoSpots mise à jour");
    } catch(err){
      console.error(err);
      setAdminStatus("❌ Erreur : " + err.message);
      alert("Échec de l'enregistrement : " + err.message +
            "\n\nVérifiez que serve_admin.py est lancé (python serve_admin.py).");
    }
  };
}

/* ---------- Activation / désactivation admin ---------- */
function enableAdminEvents(){
  enableMapClickToAdd();
  adminWindow.classList.remove("hidden");
  setAdminStatus("Mode admin activé. Cliquez sur la carte pour créer un spot.");
  if(window.VideoSpots && typeof window.VideoSpots.show === "function"){
    window.VideoSpots.hide();
    spotsLayer = window.VideoSpots.show(map);
    spotsVisible = true;
    updateSpotsButton();
  }
  enterCreateMode(null);
  attachAdminEvents();
}

function disableAdminEvents(){
  disableMapClickToAdd();
  adminWindow.classList.add("hidden");

  // Restaurer l'icône du marqueur précédemment sélectionné
  if(selectedMarker){
    const prevIdx = selectedMarker._spotIndex;
    const spots  = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    const prevSpot = (prevIdx != null) ? spots[prevIdx] : null;
    if(prevSpot) setMarkerIcon(selectedMarker, spotState(prevSpot));
  }
  selectedSpotIndex = -1;
  selectedMarker = null;
  pendingLatLon = null;
  inputLat.value = ""; inputLon.value = "";
  inputTitre.value = ""; inputUrl.value = "";
  sliderX.value = 500; sliderY.value = 500;
  btnAddSpot.disabled = true;
  if(map && map.dragging) map.dragging.enable();
}

function applyAdminMode(){
  if(isAdmin){
    document.body.classList.add("admin");
    btnAdmin.textContent = "🔒 Désactiver Admin";
    btnAdmin.classList.add("admin-active");
    setStatus("Mode admin activé");
    if(window.VideoSpots?.enableAdmin) window.VideoSpots.enableAdmin();
    enableAdminEvents();
  } else {
    document.body.classList.remove("admin");
    btnAdmin.textContent = "🔓 Admin";
    btnAdmin.classList.remove("admin-active");
    setStatus("Mode admin désactivé");
    if(window.VideoSpots?.disableAdmin) window.VideoSpots.disableAdmin();
    disableAdminEvents();
  }
}

btnAdmin.onclick = () => {
  if(isAdmin){ isAdmin = false; applyAdminMode(); return; }
  const code = prompt("Code admin :");
  if(code === ADMIN_CODE){ isAdmin = true; applyAdminMode(); }
  else if(code !== null){ alert("Code incorrect"); }
};

if(isAdmin) applyAdminMode();

/* ---------- Nettoyage ---------- */
addEventListener("pagehide", () => {
  try { map.remove(); } catch(e){}
});

})();
