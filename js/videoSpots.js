(() => {
"use strict";

let spots = [];
let layerGroup = null;
let mapRef = null;
let boundMap = null;
let adminMode = false;

const SPOTS_URL = "./VideoSpots.json";

/* ---------- Réglages du regroupement ---------- */
const PIN_R         = 11;   // rayon (px) d'un disque de spot = 22 px / 2 (cf. .spot-pin)
const BUBBLE_MIN_D  = 30;   // diamètre (px) d'une bulle de 2 spots
const BUBBLE_STEP   = 5;    // + 5 px de diamètre par spot supplémentaire
const BUBBLE_MAX_D  = 72;   // plafond du diamètre

/* ---------- Réglages de l'étoile de miniatures ---------- */
const STAR_W        = 64;   // largeur d'une miniature (px)
const STAR_H        = 48;   // hauteur d'une miniature (px)
const STAR_MARGIN   = 8;    // marge minimale avec le bord de la carte
const STAR_RINGS    = 4;    // nombre maximal de couronnes
const STAR_MAX      = 24;   // nombre maximal de miniatures (au-delà : bouton « +N » qui zoome)

async function loadJSON(){
  const res = await fetch(SPOTS_URL + "?v=" + Date.now());
  if(!res.ok) throw new Error("Impossible de charger " + SPOTS_URL);
  const data = await res.json();
  const raw = data.spotsvideo || [];
  /* Ancien format (0 = à vérifier, 1 = vérifié) converti une fois :
     0 -> 1 orange, 1 -> 3 cyan. Le nouveau format est marqué aVerifierVersion: 2. */
  const ancienFormat = data.aVerifierVersion !== 2 &&
    raw.every(s => s.aVerifier === 0 || s.aVerifier === 1 || s.aVerifier == null);
  spots = raw.map(s => {
    let a = s.aVerifier;
    if(ancienFormat) a = (a === 1) ? 3 : 1;
    if(![1,2,3,4,5,6,7,8].includes(a)) a = 1;
    const spot = { ...s, aVerifier: a, _dirty: false };
    if([4,5,6].includes(a)) spot.lat = 47.3;   /* bonus/APK/PWA : toujours alignés sur 47,3 */
    return spot;
  });
  return spots;
}

/* ---------- Icône selon état ---------- */
// états aVerifier : 1 orange à vérifier | 2 jaune non positionné | 3 cyan positionné | 4 vert bonus
// "selected" = sélection admin, "glide" = rouge pendant le glissement aux molettes
function spotIcon(state){
  return L.divIcon({
    className: "spot-icon spot-" + state,
    html: '<div class="spot-pin"></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
}

function stateFromSpot(spot){
  return { 1:"a-verifier", 2:"non-positionne", 3:"marche", 4:"bonus",
           5:"apk", 6:"pwa", 7:"snow", 8:"parapente" }[spot.aVerifier] || "a-verifier";
}

function buildPopup(spot){
  const hasVideo = spot.videoId && spot.videoId.length > 0;
  const thumb = hasVideo
    ? `https://img.youtube.com/vi/${spot.videoId}/hqdefault.jpg`
    : "";

  const videoHtml = hasVideo
    ? `<a href="https://www.youtube.com/watch?v=${spot.videoId}"
          target="_blank" rel="noopener noreferrer"
          class="yt-open-btn">
         <img src="${thumb}" alt="Miniature" style="width:100%;border-radius:4px">
         <span>▶ Ouvrir sur YouTube</span>
       </a>`
    : `<div class="no-video">Aucune vidéo</div>`;

  const warn = (spot.aVerifier === 1) ? '<span class="warn">⚠ à vérifier</span>'
    : (spot.aVerifier === 2) ? '<span class="warn">⚠ non positionné</span>' : '';

  return `<div class="spot-popup">
    <div class="spot-title">${escapeHtml(spot.titre)} ${warn}</div>
    ${videoHtml}
  </div>`;
}

function escapeHtml(s){
  return String(s).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"
  })[c]);
}

/* ============================================================
   REGROUPEMENT DES DISQUES SÉCANTS (recalculé à chaque zoom)
   ============================================================ */
function bubbleDiameter(n){
  return Math.min(BUBBLE_MAX_D, BUBBLE_MIN_D + BUBBLE_STEP * (n - 2));
}
function itemRadius(n){
  return n > 1 ? bubbleDiameter(n) / 2 : PIN_R;
}

/* Retourne une liste de groupes { idx:[indices de spots], latlng } */
function computeGroups(){
  const z = mapRef.getZoom();
  let items = [];
  spots.forEach((s, i) => {
    if(isNaN(s.lat) || isNaN(s.lon)) return;
    if([4,5,6].includes(s.aVerifier)) return;   /* alignés 47,3 : toujours individuels */
    items.push({ idx: [i], p: mapRef.project([s.lat, s.lon], z), n: 1, r: PIN_R });
  });

  /* Fusionne tant que deux disques (ou bulles) se coupent */
  let changed = true;
  while(changed){
    changed = false;
    for(let i = 0; i < items.length; i++){
      for(let j = i + 1; j < items.length; j++){
        const a = items[i], b = items[j];
        const dx = a.p.x - b.p.x, dy = a.p.y - b.p.y;
        if(Math.hypot(dx, dy) < a.r + b.r){
          const n = a.n + b.n;
          items[i] = {
            idx: a.idx.concat(b.idx),
            p: L.point((a.p.x * a.n + b.p.x * b.n) / n, (a.p.y * a.n + b.p.y * b.n) / n),
            n,
            r: itemRadius(n)
          };
          items.splice(j, 1);
          j = i;            // la bulle a changé : on la re-teste avec les suivants
          changed = true;
        }
      }
    }
  }
  return items.map(it => ({ idx: it.idx, latlng: mapRef.unproject(it.p, z) }));
}

/* ============================================================
   ÉTOILE DE MINIATURES (survol d'une bulle)
   ============================================================ */
let star = null;
let starKey = null;
let starTimer = null;
let starOpenedAt = 0;

function cancelStarClose(){ clearTimeout(starTimer); }
function scheduleStarClose(){
  clearTimeout(starTimer);
  starTimer = setTimeout(closeStar, 300);
}
function closeStar(){
  clearTimeout(starTimer);
  if(star){ star.remove(); star = null; }
  starKey = null;
}

/* Positions des miniatures, en pixels dans la fenêtre de la carte :
   couronnes successives autour de la bulle, en ne gardant que les places
   qui tiennent entièrement dans la fenêtre. */
function starSlots(c, size, D, n){
  const out = [];
  const hw = STAR_W / 2, hh = STAR_H / 2;
  for(let k = 0; k < STAR_RINGS && out.length < n; k++){
    const r = D / 2 + 70 + k * (STAR_H + 16);
    const cap = Math.max(1, Math.floor(2 * Math.PI * r / (STAR_W + 16)));
    const count = Math.min(cap, n - out.length);
    const off = -Math.PI / 2 + (k % 2 ? Math.PI / count : 0);
    for(let i = 0; i < count; i++){
      const a = off + i * 2 * Math.PI / count;
      const x = c.x + r * Math.cos(a), y = c.y + r * Math.sin(a);
      if(x - hw >= STAR_MARGIN && x + hw <= size.x - STAR_MARGIN &&
         y - hh >= STAR_MARGIN && y + hh <= size.y - STAR_MARGIN){
        out.push({ x, y });
      }
    }
  }
  return out;
}

function zoomToGroup(group){
  closeStar();
  const b = L.latLngBounds(group.idx.map(i => [spots[i].lat, spots[i].lon]));
  mapRef.fitBounds(b, { padding: [90, 90], maxZoom: mapRef.getMaxZoom() });
}

function openStar(group, D){
  closeStar();
  const n = group.idx.length;
  const key = group.idx.join(",");
  const size = mapRef.getSize();
  const c = mapRef.latLngToContainerPoint(group.latlng);

  let slots = starSlots(c, size, D, Math.min(n, STAR_MAX));
  let thumbs = n, more = 0, moreSlot = null;
  if(slots.length < n){
    /* Trop de spots ou pas assez de place : la dernière place devient « +N » (clic = zoom sur le groupe) */
    moreSlot = slots.length ? slots.pop() : { x: c.x, y: Math.max(STAR_H, c.y - D / 2 - 50) };
    thumbs = slots.length;
    more = n - thumbs;
  }

  const el = document.createElement("div");
el.className = "spot-star";
L.DomEvent.disableClickPropagation(el);

el.addEventListener("mouseenter", cancelStarClose);
el.addEventListener("mouseleave", scheduleStarClose);

  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  const addLine = (s) => {
    const ln = document.createElementNS(NS, "line");
    ln.setAttribute("x1", c.x); ln.setAttribute("y1", c.y);
    ln.setAttribute("x2", s.x); ln.setAttribute("y2", s.y);
    svg.appendChild(ln);
  };
  el.appendChild(svg);

  for(let i = 0; i < thumbs; i++){
    const spot = spots[group.idx[i]];
    const s = slots[i];
    addLine(s);
    const a = document.createElement(spot.videoId ? "a" : "div");
    a.className = "spot-star-thumb " + stateFromSpot(spot);
    a.style.left = (s.x - STAR_W / 2) + "px";
    a.style.top  = (s.y - STAR_H / 2) + "px";
    a.style.animationDelay = (i * 15) + "ms";
    a.title = spot.titre || "";
    if(spot.videoId){
      a.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(spot.videoId);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      const img = document.createElement("img");
      img.src = "https://img.youtube.com/vi/" + encodeURIComponent(spot.videoId) + "/mqdefault.jpg";
      img.alt = spot.titre || "";
      img.loading = "lazy";
      a.appendChild(img);
    } else {
      a.textContent = "∅";
    }
    a.addEventListener("mouseenter", cancelStarClose);
    a.addEventListener("mouseleave", scheduleStarClose);
    el.appendChild(a);
  }

  if(more){
    addLine(moreSlot);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "spot-star-more";
    b.style.left = (moreSlot.x - 24) + "px";
    b.style.top  = (moreSlot.y - 24) + "px";
    b.textContent = "+" + more;
    b.title = "Zoomer sur ce groupe";
    b.addEventListener("click", () => zoomToGroup(group));
    b.addEventListener("mouseenter", cancelStarClose);
    b.addEventListener("mouseleave", scheduleStarClose);
    el.appendChild(b);
  }

  mapRef.getContainer().appendChild(el);
  star = el;
  starKey = key;
  starOpenedAt = Date.now();
}

/* ---------- Marqueurs ---------- */
function createClusterMarker(group){
  const n = group.idx.length;
  const D = bubbleDiameter(n);
  const key = group.idx.join(",");
  const icon = L.divIcon({
    className: "spot-cluster",
    html: `<div class="spot-bubble" style="width:${D}px;height:${D}px;font-size:${Math.round(12 + D / 8)}px">${n}</div>`,
    iconSize: [D, D],
    iconAnchor: [D / 2, D / 2]
  });
  const marker = L.marker(group.latlng, { icon, zIndexOffset: 500, keyboard: false });
  marker.on("mouseover", () => { cancelStarClose(); if(starKey !== key) openStar(group, D); });
  marker.on("mouseout", scheduleStarClose);
  marker.on("click", () => {
    if(starKey === key && Date.now() - starOpenedAt > 400) zoomToGroup(group); // 2e clic / 2e appui
    else if(starKey !== key) openStar(group, D);                                // 1er appui (tactile)
  });
  return marker;
}

function createSpotMarker(spot, idx){
  const marker = L.marker([spot.lat, spot.lon], {
    icon: spotIcon(stateFromSpot(spot)),
    draggable: false
  });

  // Référence vers le spot pour que carte.js puisse retrouver le marker
  marker._spotIndex = idx;

  if(!adminMode){
    // ---------- MODE VISITEUR : popup au survol ----------
    const popup = L.popup({
      maxWidth: 280,
      className: "spot-popup-wrapper",
      closeButton: false,
      autoClose: false,
      closeOnClick: false,
      autoPan: false
    }).setContent(buildPopup(spot));

    let closeTimer = null;

    const openPopup = () => {
      clearTimeout(closeTimer);
      marker.bindPopup(popup).openPopup();
    };

    const scheduleClose = () => {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => marker.closePopup(), 250);
    };

    marker.on("mouseover", openPopup);
    marker.on("mouseout", scheduleClose);

    popup.on("add", () => {
      const el = popup.getElement();
      if(!el) return;
      el.addEventListener("mouseenter", () => clearTimeout(closeTimer));
      el.addEventListener("mouseleave", scheduleClose);
    });

  } else {
    // ---------- MODE ADMIN : pas de popup ----------
    // La sélection est gérée par carte.js via attachAdminEvents()
    marker.unbindPopup();
  }
  return marker;
}

/* ---------- Rendu des marqueurs ---------- */
function render(){
  if(!mapRef) return;

  closeStar();
  if(layerGroup) mapRef.removeLayer(layerGroup);
  layerGroup = L.layerGroup();

  if(adminMode){
    /* Admin : tous les spots restent individuels (sélection / édition) */
    spots.forEach((spot, idx) => layerGroup.addLayer(createSpotMarker(spot, idx)));
  } else {
    computeGroups().forEach(g => {
      if(g.idx.length === 1) layerGroup.addLayer(createSpotMarker(spots[g.idx[0]], g.idx[0]));
      else layerGroup.addLayer(createClusterMarker(g));
    });
    spots.forEach((spot, idx) => {
      if([4,5,6].includes(spot.aVerifier)) layerGroup.addLayer(createSpotMarker(spot, idx));
    });
  }

  layerGroup.addTo(mapRef);
  return layerGroup;
}

/* Écoute du zoom (une seule fois par carte) */
function bindMap(map){
  if(boundMap === map) return;
  boundMap = map;
  map.on("zoomend", () => { if(layerGroup && !adminMode) render(); });
  map.on("zoomstart movestart click", closeStar);
}

/* ---------- API publique ---------- */
window.VideoSpots = {
  async show(map){
    mapRef = map;
    bindMap(map);
    if(!spots.length) await loadJSON();
    return render();
  },
  hide(){
    closeStar();
    if(layerGroup && mapRef){
      mapRef.removeLayer(layerGroup);
      layerGroup = null;
    }
  },
  enableAdmin(){
    adminMode = true;
    if(layerGroup) render();
  },
  disableAdmin(){
    adminMode = false;
    if(layerGroup) render();
  },
  addSpot(spot){
    const s = { ...spot, _dirty: true };
    if([4,5,6].includes(s.aVerifier)) s.lat = 47.3;
    spots.push(s);
  },
  async reload(map){
    spots = [];
    await loadJSON();
    if(map) mapRef = map;
    return render();
  },
  removeSpot(index){
    if(index >= 0 && index < spots.length) spots.splice(index, 1);
  },
  getLayerGroup(){ return layerGroup; },
  getSpots(){ return spots; },

  /* ✅ Nouveau : changer l'icône d'un marqueur (utilisé par carte.js) */
  setMarkerState(marker, state){
    if(!marker) return;
    marker.setIcon(spotIcon(state));
  },

  exportJSON(){
    return {
      aVerifierVersion: 2,
      spotsvideo: spots.map(s => {
        const { _dirty, ...clean } = s;
        if([4,5,6].includes(clean.aVerifier)) clean.lat = 47.3;
        return clean;
      })
    };
  }
};

loadJSON().catch(err => console.warn("[videoSpots]", err));

})();
