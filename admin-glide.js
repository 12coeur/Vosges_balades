(() => {
  "use strict";

  // map : window.vosgesMap (exposé dans carte.js)
  // isAdmin() : retourne true si le mode admin est actif
  // onSpotUpdate(spot) : optionnel, pour rafraîchir la couleur / le formulaire admin
  function attachHoverGlide(map, spots, { isAdmin, onSpotUpdate } = {}) {
    let hovered = null;
    let gliding = null;

    // 1) Détection du survol sur chaque marqueur
    for (const spot of spots) {
      if (!spot.marker) continue;
      spot.marker.on("mouseover", () => {
        if (isAdmin && isAdmin()) hovered = spot;
      });
      spot.marker.on("mouseout", () => {
        if (hovered === spot && !gliding) hovered = null;
      });
    }

    // 2) Touche G enfoncée => aVerifier = 0 + début du Glide
    document.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() !== "g" || e.repeat) return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (!isAdmin || !isAdmin() || !hovered) return;

      gliding = hovered;
      gliding.aVerifier = 0;
      map.dragging.disable();
      map.getContainer().style.cursor = "grabbing";

      if (typeof onSpotUpdate === "function") onSpotUpdate(gliding);
    });

    // 3) Déplacement fluide avec la souris
    map.on("mousemove", (e) => {
      if (!gliding) return;
      gliding.lat = Number(e.latlng.lat.toFixed(6));
      gliding.lon = Number(e.latlng.lng.toFixed(6));
      gliding.marker.setLatLng(e.latlng);

      if (typeof onSpotUpdate === "function") onSpotUpdate(gliding);
    });

    // 4) Touche G relâchée => fin du Glide (sans enregistrer)
    document.addEventListener("keyup", (e) => {
      if (e.key.toLowerCase() !== "g" || !gliding) return;
      gliding = null;
      map.dragging.enable();
      map.getContainer().style.cursor = "";
    });
  }

  window.attachHoverGlide = attachHoverGlide;
})();