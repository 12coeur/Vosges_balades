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
  [47.22, 6.30],   // sud-ouest, sous la ligne bonus 47,3 / à l'ouest d'Épinal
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
        searchMarker = L.marker([lat, lon], { icon: L.icon({
          iconUrl: "icons/cigogne-video-balades-152x152.png",
          iconSize: [44, 44], iconAnchor: [22, 42], popupAnchor: [0, -40]
        }) }).addTo(map).bindPopup(popup).openPopup();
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

/* ---------- Petit Poucet : case en haut à gauche ---------- */
const poucetBox = document.createElement("div");
poucetBox.id = "poucetBox";
poucetBox.className = "leaflet-bar";
poucetBox.innerHTML =
  '<button type="button" id="btnPoucet" title="Petit Poucet : options de randonnée" ' +
  'aria-label="Petit Poucet : options de randonnée" aria-expanded="false">' +
  '<img id="poucetMainImg" src="images/Enmouvement.gif" alt="Petit Poucet"></button>' +
  '<div id="poucetPanel" hidden>' +
  '  <button type="button" id="btnPoucetRecord"><img src="images/AvanceEnregistre.gif" alt=""><span>Enregistrer</span></button>' +
  '  <button type="button" id="btnPoucetPause"><img id="poucetPauseImg" src="images/Enregistre.gif" alt=""><span>Pause</span></button>' +
  '  <button type="button" id="btnExportGPX"><img src="images/exportGPX.gif" alt=""><span>Arrêt + Export</span></button>' +
  '  <button type="button" id="btnClearPoucet"><img src="images/Poubelle.gif" alt=""><span>Effacer</span></button>' +
  '</div>';
L.DomEvent.disableClickPropagation(poucetBox);
L.DomEvent.disableScrollPropagation(poucetBox);
const PoucetControl = L.Control.extend({
  options: { position: "topleft" },
  onAdd(){ return poucetBox; }
});
map.addControl(new PoucetControl());

const btnPoucet       = poucetBox.querySelector("#btnPoucet");
const poucetPanel     = poucetBox.querySelector("#poucetPanel");
const poucetMainImg   = poucetBox.querySelector("#poucetMainImg");
const btnPoucetRecord = poucetBox.querySelector("#btnPoucetRecord");
const btnPoucetPause  = poucetBox.querySelector("#btnPoucetPause");
const poucetPauseImg  = poucetBox.querySelector("#poucetPauseImg");
const btnExportGPX    = poucetBox.querySelector("#btnExportGPX");
const btnClearPoucet  = poucetBox.querySelector("#btnClearPoucet");

function poucetCollapse(){
  poucetPanel.hidden = true;
  btnPoucet.setAttribute("aria-expanded", "false");
}
btnPoucet.onclick = () => {
  const open = poucetPanel.hidden;
  poucetPanel.hidden = !open;
  btnPoucet.setAttribute("aria-expanded", String(open));
};
/* Se replie après un choix parmi les 4, ou au clic / doigt dans la carte */
poucetPanel.querySelectorAll("button").forEach(b =>
  b.addEventListener("click", poucetCollapse));
map.on("click", poucetCollapse);

let poucetPoints = [];        // [lat, lon, altitude, heure]
let poucetLine = null;
let poucetMarker = null;
let poucetWatch = null;
let poucetDistance = 0;
let wakeLock = null;
/* États : "neutre" | "enregistrement" | "pause-assis" (GPS continue) | "pause-arret" (guette un déplacement > 20 m) */
let poucetState = "neutre";
let poucetPausePoint = null;

function poucetSetState(state){
  poucetState = state;
  const img = {
    "neutre": "images/Enmouvement.gif",
    "enregistrement": "images/AvanceEnregistre.gif",
    "pause-assis": "images/Enregistre.gif",
    "pause-arret": "images/Enmouvement.gif",
    "attente-gps": "images/Pause.gif"
  }[state];
  poucetMainImg.src = img;
  poucetPauseImg.src = (state === "pause-arret") ? "images/Pause.gif" : "images/Enregistre.gif";
  btnPoucet.title = {
    "neutre": "Petit Poucet : options de randonnée",
    "enregistrement": "Petit Poucet : enregistrement en cours",
    "pause-assis": "Petit Poucet : pause, enregistrement maintenu",
    "pause-arret": "Petit Poucet : pause avec arrêt, reprise si déplacement > 20 m",
    "attente-gps": "Petit Poucet : en attente d'une précision GPS ≤ 10 m"
  }[state];
}

let poucetNonTimer = null;
function poucetDitNon(cause){
  /* Refus temporaire : le Petit Poucet dit non, la cause s'affiche,
     puis tout disparaît et la figure de l'état courant revient. */
  poucetMainImg.src = "images/PetitPoucetquiditNon.gif";
  setStatus("Petit Poucet : " + cause);
  clearTimeout(poucetNonTimer);
  poucetNonTimer = setTimeout(() => poucetSetState(poucetState), 3500);
}
function poucetStatus(prefix){
  const km = (poucetDistance / 1000).toFixed(2).replace(".", ",");
  setStatus(prefix + " : " + km + " km • " + poucetPoints.length + " points");
}
function poucetDraw(){
  const latlngs = poucetPoints.map(p => [p[0], p[1]]);
  if(poucetLine) poucetLine.setLatLngs(latlngs);
  else if(latlngs.length) poucetLine = L.polyline(latlngs, {
    color: "#ef801d", weight: 5, opacity: 1, dashArray: "1 9", lineCap: "round"
  }).addTo(map);
  if(latlngs.length){
    const last = latlngs[latlngs.length - 1];
    if(poucetMarker) poucetMarker.setLatLng(last);
    else poucetMarker = L.circleMarker(last, {
      radius: 6, color: "#fff", weight: 2, fillColor: "#ef801d", fillOpacity: 1
    }).addTo(map);
  }
}
function poucetSave(){
  try { localStorage.setItem("petitPoucet", JSON.stringify(poucetPoints)); } catch(e){}
}
async function poucetWakeLock(){
  try {
    if("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch(e){ /* refusé ou non supporté : l'enregistrement continue quand même */ }
}
function poucetStopWatch(){
  if(poucetWatch !== null) navigator.geolocation.clearWatch(poucetWatch);
  poucetWatch = null;
  if(wakeLock){ wakeLock.release().catch(() => {}); wakeLock = null; }
}
function poucetStop(){
  poucetStopWatch();
  poucetPausePoint = null;
  poucetSetState("neutre");
  poucetStatus("Petit Poucet arrêté");
}
function poucetOnPosition(pos){
  const lat = pos.coords.latitude, lon = pos.coords.longitude;
  /* Filtre d'admissibilité : seules les positions GPS crédibles comptent.
     Précision > 10 m (poste fixe, intérieur, perte de satellites…) :
     point écarté, on garde le dernier connu, l'enregistrement continue.
     Seul l'arrêt demandé stoppe l'enregistrement. */
  if(!(pos.coords.accuracy <= 10)){
    if(poucetState === "attente-gps")
      setStatus("Petit Poucet : précision " + Math.round(pos.coords.accuracy) +
                " m > 10 m, satellites insuffisants (appareils mobiles uniquement). En attente…");
    else if(poucetState === "enregistrement"){
      poucetMainImg.src = "images/Pause.gif";   /* réception en défaut */
      setStatus("Petit Poucet : réception GPS en défaut (" +
                Math.round(pos.coords.accuracy) + " m), dernier point conservé…");
    }
    return;
  }
  if(poucetState === "attente-gps"){
    poucetSetState("enregistrement");           /* précision ≤ 10 m : on démarre */
    poucetStatus("Petit Poucet en cours (précision " +
                 Math.round(pos.coords.accuracy) + " m)");
  } else if(poucetState === "enregistrement"){
    poucetMainImg.src = "images/AvanceEnregistre.gif";
  }
  if(poucetState === "pause-arret"){
    /* Enregistrement arrêté, mais on guette : reprise automatique si
       déplacement logique retrouvé (> 20 m depuis le point de pause) */
    if(poucetPausePoint &&
       L.latLng(poucetPausePoint[0], poucetPausePoint[1]).distanceTo([lat, lon]) > 20){
      poucetPausePoint = null;
      poucetSetState("enregistrement");
      poucetStatus("Petit Poucet : reprise automatique");
    } else {
      return;
    }
  }
  if(poucetPoints.length){
    const last = poucetPoints[poucetPoints.length - 1];
    const d = L.latLng(last[0], last[1]).distanceTo([lat, lon]);
    /* Rayon 3D de 10 m : en deçà, c'est du débordement, pas un déplacement */
    const dz = (pos.coords.altitude != null && last[2] != null)
      ? pos.coords.altitude - last[2] : 0;
    if(Math.hypot(d, dz) < 10) return;
    poucetDistance += d;
  }
  poucetPoints.push([lat, lon, pos.coords.altitude, Date.now()]);
  poucetDraw();
  poucetSave();
  poucetStatus(poucetState === "pause-assis"
    ? "Petit Poucet en pause (enregistrement maintenu)"
    : "Petit Poucet en cours");
  if(!map.getBounds().pad(-0.2).contains([lat, lon])) map.panTo([lat, lon]);
}
function poucetStart(){
  if(!navigator.geolocation){
    setStatus("Géolocalisation non disponible sur cet appareil.");
    return;
  }
  poucetSetState("attente-gps");
  setStatus("Petit Poucet : recherche d'une précision GPS ≤ 10 m…");
  poucetWakeLock();
  if(poucetWatch === null){
    poucetWatch = navigator.geolocation.watchPosition(
      poucetOnPosition,
      (err) => {
        /* Autorisation refusée ou GPS indisponible : on le dit, sans
           arrêter le suivi, la réception peut revenir. */
        if(poucetState === "attente-gps" || poucetState === "enregistrement")
          poucetDitNon(err.code === 1
            ? "autorisation de localisation refusée."
            : "GPS indisponible, satellites insuffisants (appareils mobiles uniquement).");
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }
}
btnPoucetRecord.onclick = () => {
  if(poucetState === "enregistrement"){ poucetStop(); return; }
  poucetPausePoint = null;
  poucetStart();
};
btnPoucetPause.onclick = () => {
  if(poucetState === "enregistrement"){
    /* 1er appui : pause sans arrêt d'enregistrement (assis, il enregistre) */
    poucetSetState("pause-assis");
    poucetStatus("Petit Poucet en pause (enregistrement maintenu)");
  } else if(poucetState === "pause-assis"){
    /* 2e appui : pause avec arrêt (GPS sans satellites), guet du déplacement */
    const last = poucetPoints[poucetPoints.length - 1];
    poucetPausePoint = last ? [last[0], last[1]] : null;
    poucetSetState("pause-arret");
    setStatus("Petit Poucet : pause avec arrêt. Reprise automatique si déplacement > 20 m.");
  } else if(poucetState === "pause-arret"){
    poucetPausePoint = null;
    poucetStart();
  } else {
    poucetDitNon("démarrez d'abord l'enregistrement, précision GPS ≤ 10 m requise.");
  }
};
/* Écran éteint / page masquée : on n'arrête RIEN. Le watchPosition reste
   actif et les points continuent d'être sauvegardés dès qu'Android les
   livre ; au retour, on rattrape la position et on réarme le wake lock
   (qui empêche l'extinction automatique pendant l'enregistrement). */
document.addEventListener("visibilitychange", () => {
  if(poucetWatch === null) return;
  if(document.visibilityState === "hidden"){
    poucetSave();
  } else {
    poucetWakeLock();
    navigator.geolocation.getCurrentPosition(poucetOnPosition, () => {},
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
});

btnExportGPX.onclick = () => {
  if(!poucetPoints.length){
    poucetDitNon("aucun point admissible à exporter (précision GPS ≤ 10 m requise).");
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
  poucetStop();               /* retour au neutre après l'export */
  poucetStatus("Petit Poucet exporté (" + name + ")");
};

btnClearPoucet.onclick = () => {
  if(!poucetPoints.length){ poucetStop(); return; }
  if(!confirm("Effacer le parcours Petit Poucet (" + poucetPoints.length + " points) ?")) return;
  poucetStopWatch();
  poucetPoints = [];
  poucetDistance = 0;
  if(poucetLine){ poucetLine.remove(); poucetLine = null; }
  if(poucetMarker){ poucetMarker.remove(); poucetMarker = null; }
  try { localStorage.removeItem("petitPoucet"); } catch(e){}
  poucetSetState("neutre");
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
  }
} catch(e){}
poucetSetState("neutre");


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
const moletteLat        = document.getElementById("moletteLat");
const moletteLon        = document.getElementById("moletteLon");
const btnRefreshServer  = document.getElementById("btnRefreshServer");
const btnAddSpot        = document.getElementById("btnAddSpot");
const btnUpdateSpot     = document.getElementById("btnUpdateSpot");
const btnDeleteSpot     = document.getElementById("btnDeleteSpot");
const btnSaveAll        = document.getElementById("btnSaveAll");
const adminMarquee      = document.getElementById("adminMarquee");

let selectedMarker    = null;
let selectedSpotIndex = -1;
let pendingLatLon     = null;
let pendingAVerifier  = 1; // 1 orange à vérifier, 2 jaune non positionné, 3 cyan positionné, 4 vert bonus
/* Catégorie d'origine d'un spot passé en jaune par un glide aux molettes,
   par index : restaurée à la mise à jour, pour ne pas perdre marche/vélo/
   drone/snow/parapente en déplaçant simplement le spot. */
const aVerifierAvantGlide = {};
/* Latitude d'origine d'un spot passé en Bonus/APK/PWA (4/5/6, forcés à
   47,3) pendant l'édition en cours, par index (-1 = nouveau spot) :
   restaurée si on revient à une autre catégorie avant la mise à jour,
   pour qu'un simple essai du bouton rouge/violet/vert ne perde pas
   la position réelle du spot. */
const latAvantAlignement = {};

function setAdminStatus(msg){
  if(adminStatus) adminStatus.textContent = msg;
}

/* ---------- Helper : état couleur d'un spot ---------- */
function spotState(spot){
  return { 1:"a-verifier", 2:"non-positionne", 3:"marche", 4:"bonus",
           5:"apk", 6:"pwa", 7:"snow", 8:"parapente" }[spot && spot.aVerifier] || "a-verifier";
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

/* ---------- Coordonnées : champs + molettes (sans inertie) ---------- */
function setCoordsFields(lat, lon){
  inputLat.value = lat.toFixed(6);
  inputLon.value = lon.toFixed(6);
}

/* Mise à jour live du marqueur sélectionné (ou du pending) */
function applyCoordsFromFields(){
  let lat = parseFloat(inputLat.value);
  const lon = parseFloat(inputLon.value);
  /* Bonus / APK / PWA : latitude verrouillée à 47,3, seule la longitude
     se règle (molette ou champ), pour rester alignés sur la ligne. */
  if([4,5,6].includes(pendingAVerifier)) lat = 47.3;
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

inputLat.addEventListener("input", applyCoordsFromFields);
inputLon.addEventListener("input", applyCoordsFromFields);

/* Molette : on la glisse au doigt ou à la souris ; tant qu'on tient
   appuyé, la mire continue à la vitesse du geste ; relâcher arrête net,
   sans inertie. Rouge pendant le glide ; si le spot a bougé, il passe
   en jaune « non positionné » (2) tant qu'il n'est pas mis à jour. */
function makeMolette(el, axis){
  if(!el) return;
  let angle = 0, dragging = false, lastPos = 0, lastTime = 0, raf = null, moved = false;
  let holdVel = 0;   /* px/ms du dernier geste : tant qu'on tient, ça continue */

  function render(){ el.style.setProperty("--angle", angle + "deg"); }
  function degPerPixel(){
    return 360 / (256 * Math.pow(2, map.getZoom()));
  }
  function applyDelta(px){
    if(!px) return;
    if(axis === "lat" && [4,5,6].includes(pendingAVerifier)){
      inputLat.value = "47.300000";
      setAdminStatus("Latitude verrouillée à 47,3 (Bonus/APK/PWA) : réglez la longitude.");
      return;
    }
    moved = true;
    angle += px * 2;
    render();
    const d = px * degPerPixel();
    if(axis === "lat"){
      const lat = parseFloat(inputLat.value);
      if(!isNaN(lat)) inputLat.value = (lat + d).toFixed(6);
    } else {
      const lon = parseFloat(inputLon.value);
      if(!isNaN(lon)) inputLon.value = (lon + d).toFixed(6);
    }
    applyCoordsFromFields();
    if(selectedMarker) setMarkerIcon(selectedMarker, "glide");
  }
  function endGlide(){
    if(selectedMarker && moved){
      const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
      const spot = spots[selectedSpotIndex];
      if(spot && ![4,5,6].includes(spot.aVerifier)){
        if(spot.aVerifier !== 2) aVerifierAvantGlide[selectedSpotIndex] = spot.aVerifier;
        spot.aVerifier = 2;               /* bougé, non mis à jour : jaune */
        setVerifChoice(2);
      }
      setMarkerIcon(selectedMarker, spot ? spotState(spot) : "selected");
      setAdminStatus("Spot déplacé (jaune = non positionné). Mettez à jour : sa catégorie d'origine sera restaurée, puis enregistrez.");
    }
    moved = false;
  }
  function holdLoop(){
    if(!dragging){ raf = null; return; }
    /* Bouton maintenu sans bouger : la mire continue à la vitesse du geste */
    if(performance.now() - lastTime > 60 && Math.abs(holdVel) > 0.02){
      applyDelta(holdVel * 16);
    }
    raf = requestAnimationFrame(holdLoop);
  }
  el.addEventListener("pointerdown", (e) => {
    dragging = true; moved = false; holdVel = 0;
    lastPos = (axis === "lat") ? e.clientY : e.clientX;
    lastTime = performance.now();
    el.setPointerCapture(e.pointerId);
    if(!raf) raf = requestAnimationFrame(holdLoop);
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if(!dragging) return;
    const pos = (axis === "lat") ? e.clientY : e.clientX;
    const now = performance.now();
    const delta = (axis === "lat") ? (lastPos - pos) : (pos - lastPos);
    const dt = Math.max(1, now - lastTime);
    if(delta) holdVel = 0.7 * holdVel + 0.3 * (delta / dt);
    lastPos = pos; lastTime = now;
    applyDelta(delta);
  });
  const release = () => {
    if(!dragging) return;
    dragging = false; holdVel = 0;        /* pas d'inertie : relâcher arrête net */
    if(raf){ cancelAnimationFrame(raf); raf = null; }
    endGlide();
  };
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("wheel", (e) => {
    e.preventDefault();
    applyDelta(-Math.sign(e.deltaY) * 12);
    clearTimeout(el._wheelTimer);
    el._wheelTimer = setTimeout(endGlide, 250);
  }, { passive: false });
  render();
}
makeMolette(moletteLat, "lat");
makeMolette(moletteLon, "lon");

/* ---------- Choix de l'état aVerifier (4 couleurs) ---------- */
function setVerifChoice(val){
  document.querySelectorAll('input[name="aVerifier"]').forEach(r => {
    r.checked = (parseInt(r.value, 10) === val);
  });
  pendingAVerifier = val;
}
document.querySelectorAll('input[name="aVerifier"]').forEach(radio => {
  radio.addEventListener("change", () => {
    const val = parseInt(radio.value, 10);
    const avant = pendingAVerifier;
    pendingAVerifier = val;
    /* Choix explicite de l'administrateur : il prime sur la catégorie
       d'origine mémorisée lors du glide. */
    if(selectedSpotIndex >= 0) delete aVerifierAvantGlide[selectedSpotIndex];
    const spots = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    const spot = selectedMarker ? spots[selectedSpotIndex] : null;
    if([4,5,6].includes(val) && ![4,5,6].includes(avant)){
      /* Mémoriser la latitude réelle avant l'alignement à 47,3 */
      const latActuelle = spot ? spot.lat : parseFloat(inputLat.value);
      if(!isNaN(latActuelle)) latAvantAlignement[selectedSpotIndex] = latActuelle;
    }
    if([4,5,6].includes(val)){
      /* Bonus / APK / PWA : alignés systématiquement sur la latitude 47,3 */
      inputLat.value = "47.300000";
      applyCoordsFromFields();
    } else if([4,5,6].includes(avant) &&
              latAvantAlignement[selectedSpotIndex] != null){
      /* Retour à une autre catégorie avant mise à jour : la position
         réelle du spot est restaurée, rien n'est perdu. */
      const latOrigine = latAvantAlignement[selectedSpotIndex];
      delete latAvantAlignement[selectedSpotIndex];
      inputLat.value = latOrigine.toFixed(6);
      if(spot) spot.lat = latOrigine;
      applyCoordsFromFields();
    }
    if(selectedMarker && spot){
      spot.aVerifier = val;
      if([4,5,6].includes(val)) spot.lat = 47.3;
      setMarkerIcon(selectedMarker, spotState(spot));
    }
  });
});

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
  delete latAvantAlignement[-1];
  pendingLatLon = latlng ? [latlng.lat, latlng.lng] : null;
  pendingAVerifier = 1;   /* orange, à vérifier, par défaut */

  adminFormTitle.textContent = "Nouveau spot";
  inputTitre.value = "";
  inputUrl.value = "";
  if(latlng) setCoordsFields(latlng.lat, latlng.lng);   /* clic carte : molettes réinitialisées ici */
  else { inputLat.value = ""; inputLon.value = ""; }
  setVerifChoice(1);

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
  if(![4,5,6].includes(spot.aVerifier)) delete latAvantAlignement[idx];
  setMarkerIcon(marker, "selected");

  adminFormTitle.textContent = "✏️ Spot sélectionné";
  inputTitre.value = spot.titre || "";
  inputUrl.value = spot.videoId || "";
  setCoordsFields(spot.lat, spot.lon);
  setVerifChoice(spot.aVerifier);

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
    const newSpot = { titre, lat: [4,5,6].includes(pendingAVerifier) ? 47.3 : lat,
                      lon, videoId, aVerifier: pendingAVerifier };
    delete latAvantAlignement[-1];

    if(window.VideoSpots?.addSpot){
      window.VideoSpots.addSpot(newSpot);
      refreshMarkers();
      enterCreateMode(null);
      setAdminStatus("Spot ajouté. Pensez à enregistrer.");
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
    /* Jaune venu d'un glide : restaurer la catégorie d'origine
       (marche/vélo/drone/snow/parapente/orange) au lieu de l'écraser. */
    const avantGlide = aVerifierAvantGlide[selectedSpotIndex];
    if(pendingAVerifier === 2 && avantGlide != null && avantGlide !== 2){
      spot.aVerifier = avantGlide;
      delete aVerifierAvantGlide[selectedSpotIndex];
    } else {
      spot.aVerifier = pendingAVerifier;   /* choix couleur en cours */
    }
    if([4,5,6].includes(spot.aVerifier)) spot.lat = 47.3;
    delete latAvantAlignement[selectedSpotIndex];  /* alignement confirmé */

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
    const supprime = selectedSpotIndex;
    window.VideoSpots.removeSpot(supprime);
    /* La suppression décale les index suivants : décaler aussi les
       mémoires par index (catégorie avant glide, latitude avant
       alignement), sinon la restauration viserait le mauvais spot. */
    [aVerifierAvantGlide, latAvantAlignement].forEach(memoire => {
      Object.keys(memoire).map(Number).sort((a, b) => a - b).forEach(k => {
        if(k === supprime) delete memoire[k];
        else if(k > supprime){ memoire[k - 1] = memoire[k]; delete memoire[k]; }
      });
    });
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
  /* Ne pas supprimer le spot quand on tape dans un champ (titre, URL…) */
  if(e.target && e.target.closest &&
     e.target.closest("input, textarea, select, [contenteditable]")) return;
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
    /* Spots déplacés aux molettes mais pas encore « mis à jour » : le jaune
       est transitoire, on restaure leur catégorie d'origine avant
       l'enregistrement, sinon elle serait perdue dans le fichier. */
    const spotsSave = window.VideoSpots?.getSpots ? window.VideoSpots.getSpots() : [];
    let restaures = 0;
    Object.keys(aVerifierAvantGlide).forEach(k => {
      const s = spotsSave[k];
      if(s && s.aVerifier === 2){ s.aVerifier = aVerifierAvantGlide[k]; restaures++; }
      delete aVerifierAvantGlide[k];
    });
    if(restaures){
      const lg = window.VideoSpots?.getLayerGroup ? window.VideoSpots.getLayerGroup() : null;
      if(lg) lg.eachLayer(layer => {
        if(layer instanceof L.Marker && spotsSave[layer._spotIndex])
          setMarkerIcon(layer, spotState(spotsSave[layer._spotIndex]));
      });
      if(selectedSpotIndex >= 0 && spotsSave[selectedSpotIndex]){
        setVerifChoice(spotsSave[selectedSpotIndex].aVerifier);
        if(selectedMarker) setMarkerIcon(selectedMarker, "selected");
      }
    }
    const data = window.VideoSpots.exportJSON();
    setAdminStatus("Enregistrement en cours…");
    try {
      const res = await fetch("/__save_spots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if(!res.ok) throw new Error("HTTP " + res.status);
      Object.keys(latAvantAlignement).forEach(k => delete latAvantAlignement[k]);
      setAdminStatus("✅ Enregistré (" + data.spotsvideo.length + " spots" +
        (restaures ? ", " + restaures + " catégorie(s) restaurée(s)" : "") + ")");
      setStatus("Base VideoSpots mise à jour");
    } catch(err){
      console.error(err);
      setAdminStatus("❌ Erreur : " + err.message);
      alert("Échec de l'enregistrement : " + err.message +
            "\n\nVérifiez que serve_admin.py est lancé (python serve_admin.py).");
    }
  };
}

/* ---------- Mettre à jour : cache vidé, rechargement fort ---------- */
if(btnRefreshServer){
  btnRefreshServer.onclick = async () => {
    setAdminStatus("Mise à jour : vidage des caches…");
    try {
      /* 1) caches du service worker */
      if("caches" in window){
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      /* 2) service worker : mise à jour forcée */
      if("serviceWorker" in navigator){
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.update().catch(() => {})));
      }
      /* 3) si serve_admin.py répond, il relit la base ; sinon on continue quand même */
      try { await fetch("/__refresh", { method: "POST", cache: "no-store" }); } catch(e){}
      setAdminStatus("✅ Caches vidés, rechargement…");
    } catch(err){
      console.warn("[mise à jour]", err);
    }
    /* 4) rechargement avec cache-busting : fichiers frais garantis */
    const url = new URL(location.href);
    url.searchParams.set("maj", Date.now());
    location.replace(url.toString());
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