(function () {
  const JSON_URL = './VidéoSpots.json';
  const SAVE_ENDPOINT = '/__save_spots';
  const IS_ADMIN = new URLSearchParams(window.location.search).get('admin') === '1';

  let mapRef = null;
  let spots = [];
  let layerGroup = null;
  let selectedIndex = -1;
  let hoveredIndex = -1;
  let glidingIndex = -1;
  const markersByIndex = new Map();
  let tempMarker = null;
  let dirty = false;
  let fileHandle = null;

  // Diamètre des points en fonction du niveau de tuile (zoom)
  function getDotDiameter(zoom) {
    if (zoom <= 9) return 10;
    if (zoom <= 11) return 14;
    if (zoom <= 13) return 18;
    if (zoom === 14) return 22;
    return 26; // zoom >= 15
  }

  // Filtre / extrait l'ID court YouTube (11 caractères) depuis une URL ou un ID brut
  function extractYouTubeId(input) {
    if (!input) return '';
    const raw = String(input).trim();

    // ID direct (11 caractères)
    if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;

    // Recherche ciblée sur formats youtu.be, watch?v=, shorts/, embed/, live/, v=
    const match = raw.match(
      /(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/|\/v\/)([A-Za-z0-9_-]{11})/
    );
    if (match) return match[1];

    try {
      const url = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    } catch (_) {}

    return '';
  }

  function isRealLeafletMap(candidate) {
    return Boolean(
      candidate &&
      typeof L !== 'undefined' &&
      candidate instanceof L.Map &&
      typeof candidate.addLayer === 'function'
    );
  }

  function findLeafletMap() {
    if (isRealLeafletMap(window.vosgesMap)) return window.vosgesMap;
    if (isRealLeafletMap(window.map)) return window.map;

    for (const key of Object.keys(window)) {
      try {
        const val = window[key];
        if (isRealLeafletMap(val)) return val;
      } catch (_) {}
    }
    return null;
  }

  function bootVideoSpots(mapInstance) {
    if (mapRef || !isRealLeafletMap(mapInstance)) return;
    mapRef = mapInstance;
    window.vosgesMap = mapInstance;
    layerGroup = L.layerGroup().addTo(mapRef);
    loadSpots();

    mapRef.on('zoomend moveend', () => {
      updateAdminMeta();
      renderSpots();
      hideStarMenu();
      hidePreviewCard();
    });

    if (IS_ADMIN) {
      setupAdminUI();
      setupAdminGlide();
      mapRef.on('click', onMapClickAdmin);
    } else {
      setupPreviewUI();
    }
  }

  function initWhenMapReady() {
    const immediate = findLeafletMap();
    if (immediate) {
      bootVideoSpots(immediate);
      return;
    }

    window.addEventListener('vosges:map-ready', (e) => {
      if (e.detail && isRealLeafletMap(e.detail.map)) {
        bootVideoSpots(e.detail.map);
      }
    }, { once: true });

    const timer = setInterval(() => {
      const found = findLeafletMap();
      if (found) {
        clearInterval(timer);
        bootVideoSpots(found);
      }
    }, 150);
  }

  // Chargement initial de VidéoSpots.json
  async function loadSpots() {
    try {
      const res = await fetch(JSON_URL + '?t=' + Date.now());
      const data = await res.json();
      spots = Array.isArray(data.spotsvideo) ? data.spotsvideo : [];
    } catch (e) {
      console.warn('Impossible de charger VidéoSpots.json, base vide initialisée.', e);
      spots = [];
    }
    renderSpots();
  }

  // Agrégation (clustering) selon distance écran en pixels
  function computeClusters(zoom) {
    const diameter = getDotDiameter(zoom);
    const threshold = zoom < 15 ? diameter * 1.15 : 0;
    const used = new Array(spots.length).fill(false);
    const clusters = [];

    for (let i = 0; i < spots.length; i++) {
      if (used[i]) continue;
      const p1 = mapRef.latLngToContainerPoint([spots[i].lat, spots[i].lon]);
      const group = [{ index: i, spot: spots[i], pt: p1 }];
      used[i] = true;

      if (threshold > 0) {
        for (let j = i + 1; j < spots.length; j++) {
          if (used[j]) continue;
          const p2 = mapRef.latLngToContainerPoint([spots[j].lat, spots[j].lon]);
          const dist = p1.distanceTo(p2);
          if (dist < threshold) {
            group.push({ index: j, spot: spots[j], pt: p2 });
            used[j] = true;
          }
        }
      }
      clusters.push(group);
    }
    return clusters;
  }

  function renderSpots() {
    if (!mapRef || !layerGroup) return;
    layerGroup.clearLayers();
    markersByIndex.clear();

    const zoom = mapRef.getZoom();
    const diameter = getDotDiameter(zoom);
    const clusters = computeClusters(zoom);

    clusters.forEach((group) => {
      if (group.length === 1) {
        const { index, spot } = group[0];
        const isSel = IS_ADMIN && index === selectedIndex;
        const icon = L.divIcon({
          className: `vs-dot ${spot.aVerifier ? 'a-verifier' : ''} ${isSel ? 'admin-selected' : ''}`,
          iconSize: [diameter, diameter],
          iconAnchor: [diameter / 2, diameter / 2]
        });

        const marker = L.marker([spot.lat, spot.lon], {
          icon,
          draggable: IS_ADMIN
        }).addTo(layerGroup);

        if (IS_ADMIN) {
          markersByIndex.set(index, marker);

          marker.on('mouseover', () => {
            hoveredIndex = index;
          });
          marker.on('mouseout', () => {
            if (hoveredIndex === index && glidingIndex === -1) {
              hoveredIndex = -1;
            }
          });
          marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            selectSpot(index);
          });
          marker.on('drag', (e) => {
            const ll = e.target.getLatLng();
            selectSpot(index, false);
            updateLatLonFields(ll.lat, ll.lng);
          });
          marker.on('dragend', async (e) => {
            const ll = e.target.getLatLng();
            spots[index].lat = +ll.lat.toFixed(6);
            spots[index].lon = +ll.lng.toFixed(6);
            dirty = true;
            updateLatLonFields(ll.lat, ll.lng);
            renderSpots();
          });
        } else {
          marker.on('mouseover', () => {
            hideStarMenu();
            showPreviewCard(spot, mapRef.latLngToContainerPoint([spot.lat, spot.lon]));
          });
        }
      } else {
        const avgLat = group.reduce((s, g) => s + g.spot.lat, 0) / group.length;
        const avgLon = group.reduce((s, g) => s + g.spot.lon, 0) / group.length;
        const size = diameter + Math.min(20, group.length * 4);

        const icon = L.divIcon({
          className: 'vs-cluster',
          html: `${group.length}`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });

        const marker = L.marker([avgLat, avgLon], { icon }).addTo(layerGroup);

        if (!IS_ADMIN) {
          marker.on('mouseover', () => {
            hidePreviewCard();
            const pt = mapRef.latLngToContainerPoint([avgLat, avgLon]);
            showStarMenu(group.map(g => g.spot), pt);
          });
        } else {
          marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            mapRef.setView([avgLat, avgLon], Math.min(16, zoom + 2));
          });
        }
      }
    });
  }

  // ---------- GLIDE ADMIN (survol + touche G) ----------
  function setupAdminGlide() {
    mapRef.on('mousemove', (e) => {
      if (glidingIndex === -1) return;
      const spot = spots[glidingIndex];
      if (!spot) return;

      spot.lat = +e.latlng.lat.toFixed(6);
      spot.lon = +e.latlng.lng.toFixed(6);
      dirty = true;

      const marker = markersByIndex.get(glidingIndex);
      if (marker) marker.setLatLng(e.latlng);

      if (selectedIndex === glidingIndex) {
        updateLatLonFields(spot.lat, spot.lon);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (!IS_ADMIN || e.key.toLowerCase() !== 'g' || e.repeat) return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (hoveredIndex === -1 || !spots[hoveredIndex]) return;

      glidingIndex = hoveredIndex;
      const spot = spots[glidingIndex];
      spot.aVerifier = 0;
      dirty = true;

      if (selectedIndex === glidingIndex && inpVerify) {
        inpVerify.checked = false;
      }

      const el = markersByIndex.get(glidingIndex)?.getElement();
      if (el) el.classList.remove('a-verifier');

      mapRef.dragging.disable();
      mapRef.getContainer().style.cursor = 'grabbing';
      if (lblStatus) {
        lblStatus.textContent = `Glide actif (à vérifier = 0) : ${spot.titre}`;
      }
    });

    document.addEventListener('keyup', (e) => {
      if (!IS_ADMIN || e.key.toLowerCase() !== 'g' || glidingIndex === -1) return;
      glidingIndex = -1;
      mapRef.dragging.enable();
      mapRef.getContainer().style.cursor = '';
    });
  }

  // ---------- MODE LECTURE (miniatures & étoile) ----------
  let previewEl = null;
  let starEls = [];
  let starTooltip = null;

  function setupPreviewUI() {
    previewEl = document.createElement('div');
    previewEl.id = 'vs-preview-card';
    previewEl.innerHTML = `
      <img src="" alt="">
      <div class="vs-card-body">
        <div class="vs-card-title"></div>
        <a href="#" target="_blank" rel="noopener">Ouvrir dans YouTube ↗</a>
      </div>`;
    document.body.appendChild(previewEl);

    previewEl.addEventListener('mouseleave', hidePreviewCard);

    starTooltip = document.createElement('div');
    starTooltip.id = 'vs-star-tooltip';
    document.body.appendChild(starTooltip);

    mapRef.on('click', () => {
      hidePreviewCard();
      hideStarMenu();
    });
  }

  function showPreviewCard(spot, pt) {
    if (!previewEl) return;
    const rect = mapRef.getContainer().getBoundingClientRect();
    const img = previewEl.querySelector('img');
    const title = previewEl.querySelector('.vs-card-title');
    const link = previewEl.querySelector('a');
    const vid = extractYouTubeId(spot.videoId);

    img.src = vid ? `https://img.youtube.com/vi/${vid}/hqdefault.jpg` : '';
    title.textContent = spot.titre || 'Sans titre';
    link.href = vid ? `https://www.youtube.com/watch?v=${vid}` : '#';

    previewEl.style.display = 'block';
    const cardW = 220;
    const cardH = previewEl.offsetHeight || 190;

    let left = rect.left + pt.x - cardW / 2;
    let top = rect.top + pt.y - cardH - 18;

    left = Math.max(8, Math.min(window.innerWidth - cardW - 8, left));
    if (top < 8) top = rect.top + pt.y + 18;
    top = Math.max(8, Math.min(window.innerHeight - cardH - 8, top));

    previewEl.style.left = `${left}px`;
    previewEl.style.top = `${top}px`;
  }

  function hidePreviewCard() {
    if (previewEl) previewEl.style.display = 'none';
  }

  function showStarMenu(spotList, pt) {
    hideStarMenu();
    const rect = mapRef.getContainer().getBoundingClientRect();
    const cx = rect.left + pt.x;
    const cy = rect.top + pt.y;
    const radius = Math.max(58, Math.min(95, spotList.length * 14));
    const itemSize = 56;

    spotList.forEach((spot, i) => {
      const angle = (2 * Math.PI * i) / spotList.length - Math.PI / 2;
      let x = cx + Math.cos(angle) * radius - itemSize / 2;
      let y = cy + Math.sin(angle) * radius - itemSize / 2;

      x = Math.max(6, Math.min(window.innerWidth - itemSize - 6, x));
      y = Math.max(6, Math.min(window.innerHeight - itemSize - 6, y));

      const vid = extractYouTubeId(spot.videoId);
      const el = document.createElement('a');
      el.className = 'vs-star-item';
      el.href = vid ? `https://www.youtube.com/watch?v=${vid}` : '#';
      el.target = '_blank';
      el.rel = 'noopener';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.innerHTML = `<img src="https://img.youtube.com/vi/${vid}/default.jpg" alt="">`;

      el.addEventListener('mouseenter', () => {
        starTooltip.textContent = spot.titre || 'Sans titre';
        starTooltip.style.display = 'block';
        const tx = Math.max(8, Math.min(window.innerWidth - 200, x));
        const ty = y - 28 < 8 ? y + itemSize + 6 : y - 28;
        starTooltip.style.left = `${tx}px`;
        starTooltip.style.top = `${ty}px`;
      });
      el.addEventListener('mouseleave', () => {
        starTooltip.style.display = 'none';
      });

      document.body.appendChild(el);
      starEls.push(el);
    });
  }

  function hideStarMenu() {
    starEls.forEach(el => el.remove());
    starEls = [];
    if (starTooltip) starTooltip.style.display = 'none';
  }

  // ---------- MODE ADMIN (?admin=1) ----------
  let panel, inpTitle, inpId, inpLat, inpLon, inpVerify, lblZoom, lblDiam, lblStatus;

  function setupAdminUI() {
    panel = document.createElement('div');
    panel.id = 'vs-admin-panel';
    panel.innerHTML = `
      <div id="vs-admin-header">
        <span>Nouvelle vidéo (Admin)</span>
        <button id="vs-close-btn" style="background:none;border:none;color:#fff;font-size:16px;cursor:pointer;">✕</button>
      </div>
      <div id="vs-admin-body">
        <p class="vs-hint">Cliquez sur la carte pour placer un point rouge déplaçable, ou glissez un point existant (survol + G pour Glide).</p>
        <label>Titre
          <input type="text" id="vs-title" value="Nouvelle vidéo">
        </label>
        <label>ID ou lien YouTube
          <input type="text" id="vs-vid" placeholder="ex: o-UAPbMHH44 ou https://youtu.be/...">
        </label>
        <div class="vs-row">
          <label>Latitude
            <input type="number" step="0.000001" id="vs-lat">
          </label>
          <label>Longitude
            <input type="number" step="0.000001" id="vs-lon">
          </label>
        </div>
        <label class="vs-check">
          <input type="checkbox" id="vs-verify"> À vérifier
        </label>
        <div class="vs-meta">
          <span id="vs-zoom-info">Tuile / Zoom : -</span>
          <span id="vs-diam-info">Ø : - px</span>
        </div>
        <div id="vs-save-status" class="vs-hint">Prêt</div>
        <div class="vs-actions">
          <button class="vs-btn vs-btn-primary" id="vs-save-btn">Enregistrer</button>
          <button class="vs-btn vs-btn-danger" id="vs-del-btn">Supprimer</button>
          <button class="vs-btn vs-btn-sec" id="vs-export-btn">Export JSON</button>
        </div>
      </div>`;
    document.body.appendChild(panel);

    inpTitle = panel.querySelector('#vs-title');
    inpId = panel.querySelector('#vs-vid');
    inpLat = panel.querySelector('#vs-lat');
    inpLon = panel.querySelector('#vs-lon');
    inpVerify = panel.querySelector('#vs-verify');
    lblZoom = panel.querySelector('#vs-zoom-info');
    lblDiam = panel.querySelector('#vs-diam-info');
    lblStatus = panel.querySelector('#vs-save-status');

    inpId.addEventListener('change', () => {
      inpId.value = extractYouTubeId(inpId.value);
    });

    makeDraggable(panel, panel.querySelector('#vs-admin-header'));
    updateAdminMeta();

    panel.querySelector('#vs-save-btn').addEventListener('click', saveCurrentSpot);
    panel.querySelector('#vs-del-btn').addEventListener('click', deleteCurrentSpot);
    panel.querySelector('#vs-export-btn').addEventListener('click', downloadJSON);
    panel.querySelector('#vs-close-btn').addEventListener('click', closeAdmin);
  }

  function updateAdminMeta() {
    if (!IS_ADMIN || !mapRef || !lblZoom) return;
    const z = mapRef.getZoom();
    lblZoom.textContent = `Tuile / Zoom : ${z}`;
    lblDiam.textContent = `Ø : ${getDotDiameter(z)} px`;
  }

  function updateLatLonFields(lat, lon) {
    if (!inpLat) return;
    inpLat.value = lat.toFixed(6);
    inpLon.value = lon.toFixed(6);
  }

  function onMapClickAdmin(e) {
    const { lat, lng } = e.latlng;
    selectedIndex = -1;
    inpTitle.value = 'Nouvelle vidéo';
    inpId.value = '';
    inpVerify.checked = false;
    updateLatLonFields(lat, lng);

    if (tempMarker) mapRef.removeLayer(tempMarker);
    const d = getDotDiameter(mapRef.getZoom());
    tempMarker = L.marker([lat, lng], {
      draggable: true,
      icon: L.divIcon({
        className: 'vs-dot admin-selected',
        iconSize: [d, d],
        iconAnchor: [d / 2, d / 2]
      })
    }).addTo(mapRef);

    tempMarker.on('drag', (ev) => {
      const ll = ev.target.getLatLng();
      updateLatLonFields(ll.lat, ll.lng);
    });
    tempMarker.on('dragend', (ev) => {
      const ll = ev.target.getLatLng();
      updateLatLonFields(ll.lat, ll.lng);
    });
    renderSpots();
  }

  function selectSpot(idx, fillFields = true) {
    if (tempMarker) {
      mapRef.removeLayer(tempMarker);
      tempMarker = null;
    }
    selectedIndex = idx;
    const s = spots[idx];
    if (fillFields && s) {
      inpTitle.value = s.titre || '';
      inpId.value = extractYouTubeId(s.videoId || '');
      inpVerify.checked = !!s.aVerifier;
      updateLatLonFields(s.lat, s.lon);
    }
    renderSpots();
  }

  async function saveCurrentSpot() {
    const lat = parseFloat(inpLat.value);
    const lon = parseFloat(inpLon.value);
    if (isNaN(lat) || isNaN(lon)) {
      alert('Veuillez d’abord cliquer sur la carte pour définir Lat/Long.');
      return;
    }
    const cleanId = extractYouTubeId(inpId.value);
    inpId.value = cleanId;

    const obj = {
      titre: inpTitle.value.trim() || 'Nouvelle vidéo',
      lat: +lat.toFixed(6),
      lon: +lon.toFixed(6),
      videoId: cleanId,
      aVerifier: inpVerify.checked ? 1 : 0
    };

    if (selectedIndex >= 0) {
      spots[selectedIndex] = obj;
    } else {
      spots.push(obj);
      selectedIndex = spots.length - 1;
      if (tempMarker) {
        mapRef.removeLayer(tempMarker);
        tempMarker = null;
      }
    }
    dirty = true;
    renderSpots();
    await saveSpotsToDisk();
  }

  async function deleteCurrentSpot() {
    if (selectedIndex >= 0) {
      spots.splice(selectedIndex, 1);
      selectedIndex = -1;
      dirty = true;
      renderSpots();
      await saveSpotsToDisk();
    } else if (tempMarker) {
      mapRef.removeLayer(tempMarker);
      tempMarker = null;
    }
  }

  async function saveSpotsToDisk() {
    const payload = JSON.stringify({ spotsvideo: spots }, null, 2) + '\n';

    try {
      const res = await fetch(SAVE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      });
      if (res.ok) {
        dirty = false;
        if (lblStatus) lblStatus.textContent = 'Enregistré dans VidéoSpots.json';
        return true;
      }
    } catch (_) {}

    if ('showSaveFilePicker' in window) {
      try {
        if (!fileHandle) {
          fileHandle = await window.showSaveFilePicker({
            suggestedName: 'VidéoSpots.json',
            types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
          });
        }
        const writable = await fileHandle.createWritable();
        await writable.write(payload);
        await writable.close();
        dirty = false;
        if (lblStatus) lblStatus.textContent = 'Enregistré via File System Access';
        return true;
      } catch (err) {
        if (err && err.name === 'AbortError') return false;
      }
    }

    downloadJSON();
    return true;
  }

  function downloadJSON() {
    const blob = new Blob([JSON.stringify({ spotsvideo: spots }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'VidéoSpots.json';
    a.click();
    dirty = false;
    if (lblStatus) lblStatus.textContent = 'Téléchargé (repli)';
  }

  async function closeAdmin() {
    if (dirty && confirm('Des modifications ne sont pas enregistrées. Voulez-vous enregistrer VidéoSpots.json avant de fermer ?')) {
      await saveSpotsToDisk();
    }
    window.location.search = '';
  }

  function makeDraggable(el, handle) {
    let offX = 0, offY = 0, dragging = false;
    handle.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      dragging = true;
      offX = e.clientX - el.offsetLeft;
      offY = e.clientY - el.offsetTop;
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      el.style.left = `${Math.max(0, Math.min(window.innerWidth - el.offsetWidth, e.clientX - offX))}px`;
      el.style.top = `${Math.max(0, Math.min(window.innerHeight - el.offsetHeight, e.clientY - offY))}px`;
      el.style.right = 'auto';
    });
    window.addEventListener('mouseup', () => { dragging = false; });
  }

  initWhenMapReady();

})();