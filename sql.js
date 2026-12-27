<script src="https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/sql-wasm.js"></script>

<input type="file" id="dbFile" accept=".bin,.sqlite,.mbtiles">

<script>
let db = null;

document.getElementById('dbFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const buffer = await file.arrayBuffer();

  const SQL = await initSqlJs({
    locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${file}`
  });

  db = new SQL.Database(new Uint8Array(buffer));

  // Lecture des infos
  const info = db.exec("SELECT * FROM info")[0];
  console.log("Infos carte :", info);

  // Exemple : récupérer une tuile
  const tile = getTile(12, 2100, 1450); // z, x, y
  if (tile) {
    const blob = new Blob([tile], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    // tu peux l’afficher dans une <img> ou dans Leaflet
    console.log("Tuile trouvée, URL :", url);
  }
});

function getTile(z, x, y, s = 0) {
  //const stmt = db.prepare("SELECT image FROM tiles WHERE z = ? AND x = ? AND y = ? AND s = ?");
 const    stmt=db.prepare("SELECT image FROM tiles WHERE z=? AND x=? AND y=? LIMIT 1");
  
  stmt.bind([z, x, y, s]);
  if (stmt.step()) {
    const row = stmt.getAsObject();
    return row.image; // Uint8Array
  }
  return null;
}
</script>
