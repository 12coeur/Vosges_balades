(() => {
"use strict";
const DB_URL="./cartes/Vosges.bin", CENTER=[47.92, 7.15];
// "auto" : au demarrage le script sonde la base et determine lui-meme
//   - la correspondance entre la colonne z et le ZOOM LEAFLET reel. Beaucoup d'exports Android numerotent
//     les niveaux A L'ENVERS (z=7 -> grille 2**10, z=2 -> grille 2**15) : sans cela la carte reste vide,
//   - la taille reelle des tuiles (256 / 512 px) -> tileSize du calque + plage de zoom de la carte,
//   - le sens des rangees (xyz / tms), l'inversion eventuelle des colonnes x/y, le filtre "s=0".
// Pour forcer : "xyz" ou "tms", suffixes possibles " swap", "+" (imposer s=0), "-" (ignorer s).
// Exemples : "auto" | "tms" | "tms swap" | "xyz-"
const TILE_ROW_SCHEME="auto";
const DEBUG=true;                              // true = journalise le diagnostic dans la console
const status=document.getElementById("status");
const log=l=>{rapport.push(l); if(DEBUG) console.log("[carte] "+l);};
let db, stmt, urls=new Set(), hits=0, misses=0, mode=null, rapport=[], nomMode="", deplacer=null;

/* --- math tuiles --- */
function tileOf(lat,lon,z){                       // Tuile Web Mercator au sens "xyz"
 const n=Math.pow(2,z), r=lat*Math.PI/180;
 const x=Math.min(n-1,Math.max(0,Math.floor((lon+180)/360*n)));
 const y=Math.min(n-1,Math.max(0,Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n)));
 return [x,y];
}
function scalar(sql,params){                      // 1re colonne de la 1re ligne
 const st=db.prepare(sql);
 try{ st.bind(params||[]); if(!st.step()) return null; const k=st.getAsObject(), key=Object.keys(k)[0]; return k[key]==null?null:Number(k[key]); }
 finally{ st.free(); }
}
function tileToLatLon(z,x,y){                    // inverse de tileOf : sert a afficher l'emprise reelle de la base
 const n=Math.pow(2,z), lon=x/n*360-180, r=Math.atan(Math.sinh(Math.PI*(1-2*y/n)));
 return [r*180/Math.PI, lon];
}
function bboxOf(z,x0,x1,yNorth,ySouth){   // yNorth = plus petite rangee xyz; retourne [latMax, lonMin, latMin, lonMax]
 const a=tileToLatLon(z,x0,yNorth), b=tileToLatLon(z,x1,ySouth+1);
 return [Math.max(a[0],b[0]), Math.min(a[1],b[1]), Math.min(a[0],b[0]), Math.max(a[1],b[1])];
}
function rows(sql,params){
 const st=db.prepare(sql), out=[];
 try{ st.bind(params||[]); while(st.step()) out.push(st.getAsObject()); }
 finally{ st.free(); }
 return out;
}
function imgSize(d){                              // Dimensions reelles : utile si tes tuiles font 512 (ou 256)
 if(!d||d.length<24) return null;
 if(d[0]===0x89&&d[1]===0x50) return {w:(d[16]<<24)+(d[17]<<16)+(d[18]<<8)+d[19], h:(d[20]<<24)+(d[21]<<16)+(d[22]<<8)+d[23], type:"png"};
 if(d[0]===0xFF&&d[1]===0xD8){                    // JPEG : cherche le segment SOF
  let i=2;
  while(i+9<d.length){
   if(d[i]!==0xFF){ i++; continue; }
   const m=d[i+1];
   if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC) return {w:(d[i+7]<<8)+d[i+8], h:(d[i+5]<<8)+d[i+6], type:"jpeg"};
   i+=2+((d[i+2]<<8)+d[i+3]);
  }
  return {w:null,h:null,type:"jpeg"};
 }
 if(d[0]===0x52&&d[2]===0x49&&d[3]===0x46){       // WebP : VP8 (lossy) => dimensions dans les octets 26..29
  const v=String.fromCharCode(d[16],d[17],d[18],d[19]);
  if(v==="VP8 ") return {w:(d[26]<<8)|d[27], h:(d[28]<<8)|d[29], type:"webp"};
  return {w:null,h:null,type:"webp"};
 }
 return null;
}

/* --- Pyramide : le "z" de la base n'est PASforcement le zoom Leaflet.
   Beaucoup d'exports Android (ApeMap / BackCountry Layers, .sqlitedb / .bin avec table info +
   android_metadata) numerotent les niveaux A L'ENVERS (z petit = tres zoome) et stockent des tuiles
   de 512 px. On retrouve, pour chaque z, le zoom reel R de sa grille (2**R colonnes) en testant
   lequel encadre la tuile du point demande, puis on impose une relation lineaire R = b + s*z
   verifiee par TOUS les niveaux ce qui elimine les coincidences. --- */
function surGrille(p,R,sens,tol){
 const N=Math.pow(2,R), t=tileOf(CENTER[0],CENTER[1],R);
 const y = sens==="tms" ? N-1-t[1] : t[1];
 return t[0]>=p.st.x0-tol && t[0]<=p.st.x1+tol && y>=p.st.y0-tol && y<=p.st.y1+tol;
}
function sondePyramide(levels){
 const per=[];
 for(const z of levels){
  const st=rows("SELECT MIN(x) AS x0, MAX(x) AS x1, MIN(y) AS y0, MAX(y) AS y1, COUNT(*) AS n FROM tiles WHERE z=?",[z])[0];
  if(!st||!st.n) continue;
  let px=null; try{ const r=rows("SELECT image FROM tiles WHERE z=? LIMIT 1",[z])[0]; const s=r&&imgSize(r.image); px=s&&s.w; }catch(e){}
  const heights=[]; for(let R=0;R<=24;R++) if(surGrille({st:st},R,"xyz",1e9)) heights.push(R);
  per.push({z:z,st:st,px:px});
 }
 if(!per.length) return null;
 log("Grilles : "+per.map(p=>"z"+p.z+" [x "+p.st.x0+".."+p.st.x1+", y "+p.st.y0+".."+p.st.y1+", "+p.st.n+" tuiles, "+(p.px||"?")+" px]").join("  ;  "));
 for(const tol of [1,2,4,10]){
  const sols=[];
  for(const sens of ["xyz","tms"]) for(const sign of [-1,1]) for(let b=0;b<=31;b++){
   const map=[]; let ok=true;
   for(const p of per){ const R=b+sign*p.z; if(R<0||R>24||!surGrille(p,R,sens,tol)){ ok=false; break; }
    map.push({z:p.z,R:R,px:p.px,x0:p.st.x0,x1:p.st.x1,y0:p.st.y0,y1:p.st.y1}); }
   if(ok) sols.push({sens:sens,sign:sign,b:b,map:map,tol:tol});
  }
  if(!sols.length) continue;
  sols.sort((a,b)=>(a.sens==="xyz"?0:1)-(b.sens==="xyz"?0:1));
  const sol=sols[0];
  for(const m of sol.map) m.res=m.R+Math.log2((m.px||256)/256);
  log("=> z de la base -> zoom Leaflet : "+sol.map.map(m=>"z"+m.z+" = grille 2**"+m.R+(m.px?" ("+m.px+"px)":"")+" -> zoom "+m.res).join(" ; "));
  log("=> sens des rangees : "+sol.sens+" ; relation : R = "+sol.b+(sol.sign<0?" - z":" + z")+" ; tolerance "+sol.tol+" tuile(s) ; "+sols.length+" solution(s) equivalentes");
  if(sols.length>1) log("   autres solutions candidates : "+sols.slice(1).map(s=>s.sens+" R="+s.b+(s.sign<0?"-":"+")+"z").join(" | "));
  return sol;
 }
 log("Pyramide non reconnue : aucun couple (sens, R = b + s*z) ne place le point demande dans les tuiles de chaque niveau.");
 return null;
}

/* --- diagnostic : qui dit vrai, xyz ou tms, et faut-il garder s=0 ? --- */
function diagnose(levels){
 log("Schema : "+JSON.stringify(rows("SELECT type,name,sql FROM sqlite_master").map(r=>r.name+" :: "+(r.sql||"").replace(/\s+/g," "))));
 const idx=rows("PRAGMA index_list('tiles')");
 log("Index sur tiles : "+(idx.length? idx.map(i=>i.name).join(", ") : "AUCUN : chaque requête balaie toute la base"));
 log("Distinct s : "+JSON.stringify(rows("SELECT s, COUNT(*) AS n FROM tiles GROUP BY s ORDER BY n DESC LIMIT 8").map(r=>r.s+"="+r.n)));
 	const stat={};
	for(const r of rows("SELECT z, COUNT(*) AS n, MIN(x) AS x0, MAX(x) AS x1, MIN(y) AS y0, MAX(y) AS y1 FROM tiles GROUP BY z ORDER BY z")){
	 stat[r.z]=r;
	 const p0=tileToLatLon(r.z,r.x0,r.y0), p1=tileToLatLon(r.z,r.x1,r.y1);   // rangées lues au sens "xyz"
	 log("Niveau "+r.z+" : "+r.n+" tuiles, x in ["+r.x0+","+r.x1+"], y in ["+r.y0+","+r.y1+"]"
		 +"  ->  emprise ~ lat "+p1[0].toFixed(2)+".."+p0[0].toFixed(2)+", lon "+p0[1].toFixed(2)+".."+p1[1].toFixed(2));
	}
	// Le point CENTER est-il seulement dans la zone couverte par la base ? (les rangees, ambigu: x2)
	const zl=levels[levels.length-1], zr=rows("SELECT MIN(x) AS x0, MAX(x) AS x1, MIN(y) AS y0, MAX(y) AS y1 FROM tiles WHERE z=?",[zl])[0];
	if(zr&&zr.x0!=null){
	 const N=Math.pow(2,zl), bx=bboxOf(zl,zr.x0,zr.x1,zr.y0,zr.y1), bt=bboxOf(zl,zr.x0,zr.x1,N-1-zr.y1,N-1-zr.y0);
	 const f=b=>"lat "+b[2].toFixed(2)+".."+b[0].toFixed(2)+", lon "+b[1].toFixed(2)+".."+b[3].toFixed(2);
	 const dans=(b)=>CENTER[0]>=b[2]-1&&CENTER[0]<=b[0]+1&&CENTER[1]>=b[1]-1&&CENTER[1]<=b[3]+1;
	 log("Niveau "+zl+" couverture : lues en xyz -> "+f(bx)+" | lues en tms -> "+f(bt));
	 log("CENTER = "+CENTER.join(", ")+" -> "+(dans(bx)?"couvert si rangées xyz ":"")+(dans(bt)?"couvert si rangées tms ":"")
		 +((!dans(bx)&&!dans(bt))?"HORS DES DEUX ZONES : la carte restera vide, corrige CENTER":""));
	 if(!dans(bx)&&!dans(bt)) console.warn("[carte] CENTER est hors de l'emprise de la base, dans les deux sens de lecture. Déplace la carte / corrige CENTER.");
	}

 // Échantillon brut : ce que la base contient vraiment près du point central.
 log("Échantillon : "+JSON.stringify(rows("SELECT z,x,y,s,length(image) AS octets FROM tiles WHERE z=? LIMIT 6",[levels[levels.length-1]])));

 // 1) Qui, du CENTRE demande, trouve le plus de tuiles ? Pondere par niveau : le niveau le plus
 //    fin compte x4, sinon une seule tuile grossiere (niveau 2) ferait gagner le mauvais candidat.
 const out=[];
 for(const swap of [false,true]) for(const flip of [false,true]) for(const useS of [true,false]){
  let h=0, detail=[], finest=null;
  for(let i=0;i<levels.length;i++){
   const z=levels[i], n=Math.pow(2,z), poids=(i===levels.length-1?4:1);
   let [x,y]=tileOf(CENTER[0],CENTER[1],z);
   if(flip) y=n-1-y;
   const w=[Math.max(0,x-1),Math.min(n-1,x+1),Math.max(0,y-1),Math.min(n-1,y+1)];
   const q="SELECT COUNT(*) FROM tiles WHERE z=?"+(useS?" AND s=0":"")+" AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?";
   const c=(swap? scalar(q,[z,w[2],w[3],w[0],w[1]]) : scalar(q,[z,w[0],w[1],w[2],w[3]]))||0;
   h+=c*poids; if(i===levels.length-1) finest=c;
   detail.push("z"+z+":"+(c?c+" tuile"+(c>1?"s":""):"VIDE"));
  }
  const nom=(flip?"tms":"xyz")+(swap?" +x/y inverses":"")+(useS?" avec s=0":" sans filtre s");
  log("Test "+nom+" [fenetre 3x3 autour du centre] -> "+(h?"score "+h:"rien")+"   ("+detail.join(", ")+")");
  if(h) out.push({flip,swap,useS,h,finest,nom,detail});
 }
 out.sort((a,b)=>(b.finest-a.finest)||(b.h-a.h));
 if(!out.length){
  log("AUCUNE combinaison ne trouve la tuile du centre, dans aucun sens de lecture.");
  for(const z of levels){ const [x,y]=tileOf(CENTER[0],CENTER[1],z);
   log("Attendu au niveau "+z+" : xyz x="+x+" y="+y+" | tms y="+(Math.pow(2,z)-1-y)); }
 }
 // 2) Le probleme vient-il des rangees (y) seulement ? Test colonne x seule, puis rangee y seule.
 if(finestProbe(levels)){ /* journalise ci-dessus */ }
 return out.length?out[0]:null;
}
function finestProbe(levels){
 const zl=levels[levels.length-1], [cx,cy]=tileOf(CENTER[0],CENTER[1],zl);
 const Nx=Math.pow(2,zl);
 const parX=rows("SELECT y FROM tiles WHERE z=? AND x=? ORDER BY y LIMIT 10",[zl,cx]).map(r=>r.y);
 const parY=rows("SELECT x FROM tiles WHERE z=? AND y=? ORDER BY x LIMIT 10",[zl,cy]).map(r=>r.x);
 const parYt=rows("SELECT x FROM tiles WHERE z=? AND y=? ORDER BY x LIMIT 10",[zl,Nx-1-cy]).map(r=>r.x);
 log("Au niveau "+zl+" : colonne x="+cx+" existe et contient y = ["+parX.join(", ")+"]");
 log("Au niveau "+zl+" : rangée y(xyz)="+cy+" existe et contient x = ["+parY.join(", ")+"] | rangée y(tms)="+(Nx-1-cy)+" contient x = ["+parYt.join(", ")+"]");
 if(!parX.length) log("-> meme la colonne x="+cx+" est absente : ce n'est pas (ou plus) une histoire de sens des rangees.");
 else if(!parY.length&&!parYt.length) log("-> la colonne x est bonne mais AUCUNE de ses rangees ne correspond : compare y attendus vs ["+parX.join(", ")+"]");
 return true;
}
// Centroide reel des donnees, decode selon un mode, -> lat/lon (sert a recentrer si CENTER est a cote)
function centroid(z,flip,swap,useS){
 const r=rows("SELECT AVG(x) AS mx, AVG(y) AS my, COUNT(*) AS n FROM tiles WHERE z=?"+(useS?" AND s=0":""),[z])[0];
 if(!r||!r.n||r.mx==null) return null;
 const N=Math.pow(2,z); const tx=swap?r.my:r.mx, tyRaw=swap?r.mx:r.my, ty=flip?N-1-tyRaw:tyRaw;
 return [tileToLatLon(z,tx,ty)[0], tileToLatLon(z,tx,ty)[1], r.n];
}

/* --- suite : calques + demarrage --- */
function levelFor(z,levels){ let best=levels[0]; for(const l of levels) if(l<=z) best=l; return best; }

function checkDOM(){
 const el=document.getElementById("map");
 if(!el) throw Error("Élément #map introuvable dans le HTML.");
 const r=el.getBoundingClientRect();
 log("Container #map : "+Math.round(r.width)+" x "+Math.round(r.height)+" px");
 if(r.width<10||r.height<10) console.warn("[carte] #map a une taille nulle : Leaflet place les tuiles hors de l'écran. Donne une hauteur explicite (#map{height:100vh}).");
 const p=document.createElement("div"); p.className="leaflet-tile"; el.appendChild(p);
 const pos=getComputedStyle(p).position; p.remove();
 if(pos!=="absolute") console.warn("[carte] leaflet.css semble absente (.leaflet-tile n'est pas positionne en absolute) : les tuiles se superposent au lieu de se placer. Position=" + pos);
}
function start(){
 if(!window.L||!window.initSqlJs) throw Error("Leaflet ou SQL.js introuvable. Voir README.txt.");
 checkDOM();
 status.textContent="Chargement de SQL.js...";
 return initSqlJs({locateFile:f=>"./js/"+f})
  .then(SQL=>{ status.textContent="Chargement de "+DB_URL+"..."; return fetch(DB_URL).then(res=>{
    if(!res.ok) throw Error("Impossible de charger "+DB_URL+" : "+res.status);
    return res.arrayBuffer().then(buf=>{ log("Octets recus : "+buf.byteLength); db=new SQL.Database(new Uint8Array(buf)); });
  });})
  .then(boot);
}
function ensureIndex(lv){                    // sans index, chaque tuile = un balayage complet des 269 Mo
 const z=lv[lv.length-1], [x,y]=tileOf(CENTER[0],CENTER[1],z);
 const t=Date.now(); scalar("SELECT COUNT(*) FROM tiles WHERE z=? AND x=? AND y=?",[z,x,y]); const dt=Date.now()-t;
 log("Requête témoin non indexée : "+dt+" ms");
 if(dt<40) return;
 status.textContent="Création d'un index (z,x,y) en mémoire...";
 const t2=Date.now();
 try{ db.run("CREATE INDEX IF NOT EXISTS ix_tiles ON tiles(z,x,y,s)");
      log("Index créé en "+(Date.now()-t2)+" ms (copie en mémoire uniquement, le fichier .bin reste intact)"); }
 catch(e){ log("Création d'index impossible : "+e.message); }
}
function dumpInfos(){
 for(const t of ["info","android_metadata","providers","sqlite_sequence"]){
  try{ const r=rows("SELECT * FROM "+t+" LIMIT 4"); if(r.length) log("Table "+t+" : "+JSON.stringify(r).slice(0,400)); }catch(e){}
 }
}
function boot(){
 const lv=rows("SELECT DISTINCT z FROM tiles ORDER BY z").map(r=>Number(r.z))
        .filter(z=>Number.isFinite(z)&&z>=0&&z<=24);            // ignore les lignes parasites
 if(!lv.length) throw Error("Aucun niveau de zoom trouvé (z compris entre 0 et 24).");
 log("Niveaux (colonne z de la base) : "+lv.join(", "));
 dumpInfos();
 ensureIndex(lv);
 const pyr=sondePyramide(lv);
 let NIV, det=null;
 const sAutre=scalar("SELECT COUNT(*) FROM tiles WHERE s<>0")||0;
 if(pyr){
  NIV=pyr.map.map(m=>({z:m.z,R:m.R,res:m.res,px:m.px,x0:m.x0,x1:m.x1,y0:m.y0,y1:m.y1})).sort((a,b)=>a.res-b.res);
  mode={flip:pyr.sens==="tms", swap:false, useS:sAutre===0, centre:false, pyr:pyr, niv:NIV};
  for(const n of NIV){
   const t=tileOf(CENTER[0],CENTER[1],n.R); let y=t[1]; if(mode.flip) y=Math.pow(2,n.R)-1-y;
   const c=scalar("SELECT COUNT(*) FROM tiles WHERE z=? AND x=? AND y=?"+(mode.useS?" AND s=0":""),[n.z,t[0],y])||0;
   if(c) mode.centre=true;
   log("   verif z="+n.z+" : tuile ("+t[0]+","+y+") sur grille 2**"+n.R+" -> "+(c?"PRESENTE":"absente"));
  }
 } else {
  det=diagnose(lv);
  const force=String(TILE_ROW_SCHEME).toLowerCase();
  const base=(force.match(/xyz|tms/)||[null])[0];
  const wantSwap=/swap/.test(force);
  const sFlag=/\+/.test(force)?true:/-/.test(force)?false:null;
  mode={
   flip: base==="tms" ? true : base==="xyz" ? false : !!(det&&det.flip),
   swap: wantSwap || (!base && !!(det&&det.swap)),
   useS: sFlag!==null ? sFlag : (det ? !!det.useS : true),
   centre: !!det, niv:null
  };
  if(!det){
   let best=null;
   for(const f of [false,true]) for(const s of [false,true]) for(const u of [true,false]){
    const c=centroid(lv[lv.length-1],f,s,u); if(!c) continue;
    const d=Math.sqrt(Math.pow((c[0]-CENTER[0])*111,2)+Math.pow((c[1]-CENTER[1])*111*Math.cos(c[0]*Math.PI/180),2));
    if(!best||d<best.d) best={f:f,s:s,u:u,d:d,c:c};
   }
   if(best){ mode={flip:best.f,swap:best.s,useS:best.u,centre:false,niv:null}; deplacer=[best.c[0],best.c[1]];
    log("Le point demande n'a aucune tuile. Ou sont vraiment les donnees du niveau "+lv[lv.length-1]+" :");
    for(const f of [false,true]) for(const s of [false,true]){ const q=centroid(lv[lv.length-1],f,s,best.u);
     if(q) log("   lecture "+(f?"tms":"xyz")+(s?" + x/y inverses":"")+" -> lat "+q[0].toFixed(3)+", lon "+q[1].toFixed(3)+"  ("+q[2]+" tuiles)"); }
    log("   -> garde celle qui ressemble a ta region (Vosges = 48.1 N, 7.0 E).");
   }
  }
  NIV=lv.map(function(z){ return {z:z,R:z,res:z,px:256}; });
  mode.niv=NIV;
 }
 // Surcharge manuelle toujours possible via TILE_ROW_SCHEME
 const force2=String(TILE_ROW_SCHEME).toLowerCase();
 if(/tms/.test(force2)) mode.flip=true;
 if(/xyz/.test(force2)) mode.flip=false;
 if(/-/.test(force2)) mode.useS=false;
 if(/\+/.test(force2)) mode.useS=true;
 if(/swap/.test(force2)) mode.swap=true;

 // Cases de 256 px (la regle Leaflet) ; une image de 512 px est mise a l'echelle/decoupee dans la case.
 const T0=256;
 NIV.sort(function(a,b){ return a.R-b.R; });
 const Rmin=NIV[0].R, Rmax=NIV[NIV.length-1].R;
 const zmin=Math.max(0,Rmin), zmax=Rmax+2, z0=NIV.length>1?NIV[1].res:NIV[0].res;
 nomMode=(mode.flip?"tms":"xyz")+" · "+NIV.map(function(n){return "z"+n.z+"→"+n.res;}).join(" ")+(mode.useS?" · s=0":"")+(mode.swap?" · x/y inverses":"");
 log("Calque : cases "+T0+" px, zooms utiles "+zmin+".."+zmax+" (niveaux natifs "+NIV.map(function(n){return n.res;}).join("/")+")");
 stmt=db.prepare("SELECT image FROM tiles WHERE z=? AND x=? AND y=?"+(mode.useS?" AND s=0":"")+" LIMIT 1");
 // Niveau a utiliser pour un zoom affiche : le plus fin dont la grille est plus grande que l'affiche.
 // e = nombre de cases Leaflet couvertes par une tuile de la base -> toujours entier (e>=1), sinon on
 // serait sous la grille la plus grossiere et il faudrait assembler 4 tuiles : interdit par minZoom.
 function niveauPour(z){ let best=NIV[0]; for(const n of NIV) if(n.R<=z) best=n; return best; }
 window.__carteDiag={levels:lv,mode:mode,niveaux:NIV,taille:T0,cases:function(z){ const n=niveauPour(z); return Math.pow(2,z-n.R); },
  rapport:function(){return rapport.join("\n");}, detail:det?det.detail:null, deplacer:deplacer,
  tuile:function(lat,lon,z){ const n=niveauPour(z==null?z0:z);
   const t=tileOf(lat||CENTER[0],lon||CENTER[1],n.R), y=mode.flip?Math.pow(2,n.R)-1-t[1]:t[1];
   const ok=!!(scalar("SELECT COUNT(*) FROM tiles WHERE z=? AND x=? AND y=?"+(mode.useS?" AND s=0":""),[n.z,t[0],y])||0);
   log("__carteDiag.tuile("+lat+","+lon+","+z+") -> z="+n.z+" x="+t[0]+" y="+y+" : "+(ok?"PRESENTE":"absente")); return ok; },
  test:function(z,x,y){ stmt.bind([z,x,y]); const ok=stmt.step(); stmt.reset(); return ok; }};

 // Emprise reelle des donnees, pour empecher de partir dans le vide (et de duplicater les bords).
 let bounds=null;
 try{
  let bx0=1e9,bx1=-1e9,by0=1e9,by1=-1e9;
  for(const n of NIV){ const N=Math.pow(2,n.R);
   const yN=mode.flip?N-1-n.y1:n.y0, yS=mode.flip?N-1-n.y0:n.y1;
   const b=bboxOf(n.R,n.x0,n.x1,yN,yS);
   bx0=Math.min(bx0,b[1]); bx1=Math.max(bx1,b[3]); by1=Math.max(by1,b[0]); by0=Math.min(by0,b[2]); }
  if(by1>by0){ bounds=[[by0,bx0],[by1,bx1]];
   log("Emprise des donnees : lat "+by0.toFixed(3)+".."+by1.toFixed(3)+", lon "+bx0.toFixed(3)+".."+bx1.toFixed(3)
      +" ("+NIV.map(function(n){return "z"+n.z+":"+(n.x1-n.x0+1)+"x"+(n.y1-n.y0+1);}).join(", ")+")"); }
 }catch(e){ log("Emprise indisponible : "+e.message); }

 const SqlLayer=L.GridLayer.extend({
  createTile(coords,done){
   const nv=niveauPour(coords.z), e=Math.pow(2,coords.z-nv.R);          // cases Leaflet par tuile de la base
   const xi=Math.floor(coords.x/e), yi=Math.floor(coords.y/e);          // tuile de la vue, avant conventions
   let x=xi, y=yi;
   if(mode.flip) y=Math.pow(2,nv.R)-1-y;                                 // sens des rangees, sur la grille du niveau
   if(mode.swap){ const t=x; x=y; y=t; }                                 // colonnes/rangees inversees
   const ie=coords.x-xi*e, je=coords.y-yi*e;                             // place de la case DANS la tuile
   const caseEl=document.createElement("div"); caseEl.style.overflow="hidden";
   const img=document.createElement("img"); img.alt=""; img.decoding="async";
   img.style.cssText="position:absolute;max-width:none;width:"+(e*T0)+"px;height:"+(e*T0)+"px;left:"+(-ie*T0)+"px;top:"+(-je*T0)+"px";
   caseEl.appendChild(img);
   const vide=function(){ done(null,caseEl); };
   const born=Math.pow(2,nv.R);
   if(x<0||x>=born||y<0||y>=born){ vide(); return caseEl; }              // hors monde : rien a lire
   try{
    stmt.bind([nv.z,x,y]);
    if(stmt.step()){
     const d=stmt.getAsObject().image;
     if(!d||!d.length){ misses++; vide(); }
     else{
      hits++;
      if(hits===1){ const s=imgSize(d);
       log("Première tuile : z="+nv.z+" x="+x+" y="+y+" -> "+d.length+" octets "+(s?(s.type+" "+s.w+"x"+s.h):"")
          +", affichee a "+(e*T0)+"px dans une case de "+T0+"px"); }
      const riff=d[0]===0x52&&d[1]===0x49&&d[2]===0x46&&d[3]===0x46&&d[8]===0x57&&d[9]===0x45&&d[10]===0x42&&d[11]===0x50;
      const type=(d[0]===0x89&&d[1]===0x50)?"image/png":(d[0]===0xFF&&d[1]===0xD8)?"image/jpeg":
                 (d[0]===0x47&&d[1]===0x49&&d[2]===0x46)?"image/gif":riff?"image/webp":"image/png";
      const url=URL.createObjectURL(new Blob([d],{type:type})); urls.add(url);
      img.onload=function(){ URL.revokeObjectURL(url); urls.delete(url); done(null,caseEl); };
      img.onerror=function(){ URL.revokeObjectURL(url); urls.delete(url);
                              console.warn("[carte] image illisible : "+d.length+" octets en "+type);
                              done(Error("image illisible"),caseEl); };
      img.src=url;
     }
    }else{
     misses++;
     if(misses===1) log("Premier MISS -> SELECT image FROM tiles WHERE z="+nv.z+" AND x="+x+" AND y="+y+(mode.useS?" AND s=0":""));
     if(misses>=30&&hits===0){ etat("AUCUNE tuile trouvee ("+misses+" requetes vides)"); panneau(true); }
     vide();
    }
   }catch(err){ done(err,caseEl); }
   finally{ stmt.reset(); }
   return caseEl;
  }
 });

 function etat(msg){
  status.textContent=(msg?msg+" - ":"")+"niveaux "+NIV.map(function(n){return n.res;}).join("/")
    +" | "+nomMode+" | plage "+zmin+".."+zmax+" - tuiles OK "+hits+"/"+(hits+misses)+" - rapport : window.__carteDiag.pan()";
 }
 function panneau(auto){
  if(panneau.ok) return; panneau.ok=true;
  const box=document.createElement("div");
  box.setAttribute&&box.setAttribute("id","carte-diag");
  box.style.cssText="position:fixed;right:8px;bottom:8px;max-width:56ch;max-height:62vh;overflow:auto;z-index:9999;"
   +"background:#12161c;color:#dfe6ee;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;padding:10px 12px;border:1px solid #2b3644;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.35)";
  const pre=document.createElement("pre"); pre.style.cssText="margin:0;white-space:pre-wrap"; pre.textContent=rapport.join("\n");
  const bar=document.createElement("div"); bar.style.cssText="display:flex;gap:6px;margin-bottom:8px";
  const cp=document.createElement("button"); cp.textContent="Copier"; cp.style.cssText="font:inherit;padding:2px 8px";
  cp.onclick=function(){ try{ navigator.clipboard&&navigator.clipboard.writeText(rapport.join("\n")); }catch(e){} };
  const cl=document.createElement("button"); cl.textContent="Fermer"; cl.style.cssText="font:inherit;padding:2px 8px";
  cl.onclick=function(){ box.parentNode&&box.parentNode.removeChild(box); };
  bar.appendChild(cp); bar.appendChild(cl); box.appendChild(bar); box.appendChild(pre);
  document.getElementById("map").appendChild(box);
 }
 window.__carteDiag.pan=function(){ panneau(false); };

 // Pas d'aimantation du zoom sur les niveaux : niveauPour() interpole deja d'un niveau a l'autre.
 // Avec zoomSnap:0, un setZoom dans zoomend annule chaque cran de molette (la vue retombe sans cesse).
 const opts={center:deplacer||CENTER,zoom:z0,minZoom:zmin,maxZoom:zmax,zoomSnap:0,zoomDelta:1,
             wheelPxPerZoomLevel:90, bounceAtZoomLimits:false,           // pas de retour elastique "ca repart en arriere"
             wrap:false, worldCopyJump:false};                           // pas de copie du monde -> plus de kaleidoscope
 if(bounds&&L.latLngBounds){ const pad=0.15*(bounds[1][0]-bounds[0][0]), padx=0.15*(bounds[1][1]-bounds[0][1]);
  opts.maxBounds=L.latLngBounds([[bounds[0][0]-pad,bounds[0][1]-padx],[bounds[1][0]+pad,bounds[1][1]+padx]]);
  opts.maxBoundsViscosity=0.75; }
 const map=L.map("map",opts);
window.vosgesMap = map;
window.map = map; // optionnel, si vous gardez la compatibilité
window.dispatchEvent(new CustomEvent("vosges:map-ready", { detail: { map } }));

 if(deplacer) log("La carte a ete recentree sur les donnees trouvees.");
 new SqlLayer({tileSize:T0,keepBuffer:2,updateWhenZooming:false}).addTo(map);
 requestAnimationFrame(function(){ map.invalidateSize(); });
 addEventListener("resize",function(){ map.invalidateSize(); });
 map.on("zoomend",function(){ etat("Zoom "+map.getZoom().toFixed(1)+" (niveau base z="+niveauPour(Math.round(map.getZoom())).z+")"); });
 map.on("moveend",function(){ etat("Zoom "+map.getZoom().toFixed(1)); });
 addEventListener("pagehide",function(){ for(const u of urls) URL.revokeObjectURL(u); urls.clear(); if(stmt) stmt.free(); if(db) db.close(); });
 etat(pyr?"Carte prête - pyramide "+NIV.map(function(n){return n.res;}).join("/"):"Carte prête");
 if(!mode.centre){ panneau(true); etat("ATTENTION : aucune tuile au point demande"); }
}
start().catch(function(e){ console.error(e); status.textContent="Erreur : "+(e&&e.message); });
})();
