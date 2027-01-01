import { Map, TileLayer, Marker, Polyline } from 'leaflet';

const map = new Map('map').setView([48.85, 2.35], 13);
new TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  { attribution: '© OpenStreetMap' }).addTo(map);
new Marker([48.85, 2.35]).addTo(map).bindPopup('Paris');