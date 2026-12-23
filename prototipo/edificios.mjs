// Prepara los edificios de una ciudad: contornos de OpenStreetMap y, donde faltan, de Microsoft.
// Cada edificio se guarda como una caja orientada de 10 bytes: x, z, ancho y largo (dm), giro y altura (medio metro).
// Uso: node prototipo/edificios.mjs asuncion
import {existsSync,mkdirSync,readFileSync,createReadStream,writeFileSync,renameSync} from 'node:fs'
import {createGunzip,gunzipSync} from 'node:zlib'
import {createInterface} from 'node:readline'
const city=JSON.parse(readFileSync('prototipo/ciudades.json','utf8')).find(c=>c.id===process.argv[2]);if(!city)throw Error('Ciudad desconocida')
const folder='data/prototipo/descargas/';mkdirSync(folder,{recursive:true});mkdirSync('data/prototipo/ciudades',{recursive:true})
const get=async(u,o={})=>{for(let k=0;;k++)try{const r=await fetch(u,{...o,signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('HTTP '+r.status);return r}catch(e){if(k>3)throw e}}
const pool=(jobs,n,f)=>Promise.all(Array.from({length:n},async()=>{for(let j;(j=jobs.pop());)await f(j)}))
const merc=l=>.5-Math.log(Math.tan(Math.PI/4+l*Math.PI/360))/(2*Math.PI)
const {north,south,west,east}=city,mx=111320*Math.cos((north+south)/2*Math.PI/180),my=110770,W=(east-west)*mx,H=(north-south)*my
const list=[],G=5,gw=Math.ceil(W/G),used=new Uint8Array(gw*Math.ceil(H/G))
const cell=(x,y)=>x>=0&&y>=0&&x<W&&y<H?(y/G|0)*gw+(x/G|0):-1
// Contorno (en metros) a caja orientada según su lado más largo, con la misma superficie que el contorno.
function box(ring){
  let area=0,best=0,angle=0;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[j],[c,d]=ring[i];area+=a*d-c*b;const l=Math.hypot(c-a,d-b);if(l>best){best=l;angle=Math.atan2(d-b,c-a)}}
  area=Math.abs(area)/2;const cs=Math.cos(angle),sn=Math.sin(angle);let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9
  for(const [x,y] of ring){const u=x*cs+y*sn,v=-x*sn+y*cs;u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v)}
  const w=u1-u0,l=v1-v0,k=Math.sqrt(Math.min(1,area/(w*l||1))),u=(u0+u1)/2,v=(v0+v1)/2
  return {x:u*cs-v*sn,y:u*sn+v*cs,w:w*k,l:l*k,angle,area}
}
const guess=a=>a<150?3.5:a<600?5:7,stat={osm:0,alturaReal:0,microsoft:0}
function add(ring,height,source){
  const b=box(ring);if(b.area<20||b.area>60000||b.x<0||b.y<0||b.x>=W||b.y>=H)return
  list.push({...b,h:height||guess(b.area)});stat[source]++;if(height)stat.alturaReal++
  return b
}
// --- OpenStreetMap, en mosaicos vectoriales de OpenFreeMap
const template=(await (await get('https://tiles.openfreemap.org/planet')).json()).tiles[0],Z=2**14,tiles=[]
for(let x=Math.floor((west+180)/360*Z);x<=Math.floor((east+180)/360*Z);x++)for(let y=Math.floor(merc(north)*Z);y<=Math.floor(merc(south)*Z);y++)tiles.push([x,y])
function reader(b){let o=0;const r={more:()=>o<b.length,int(){let s=0,m=1,c;do{c=b[o++];s+=(c&127)*m;m*=128}while(c&128);return s},bytes(){const l=r.int(),s=b.subarray(o,o+l);o+=l;return s},skip(w){if(w===0)r.int();else if(w===2)r.bytes();else o+=w===5?4:8}};return r}
const number=v=>{const t=v[0]>>3;if(t===2)return v.readFloatLE(1);if(t===3)return v.readDoubleLE(1);if(t<4||t>6)return NaN;const n=reader(v.subarray(1)).int();return t===6?(n&1?-(n+1)/2:n/2):n}
const osm=[]
await pool(tiles,10,async([x,y])=>{
  const file=`${folder}osm-${x}-${y}.pbf`;let raw
  if(existsSync(file))raw=readFileSync(file);else{raw=Buffer.from(await (await get(template.replace('{z}',14).replace('{x}',x).replace('{y}',y))).arrayBuffer());writeFileSync(file,raw)}
  if(raw[0]===31&&raw[1]===139)raw=gunzipSync(raw)
  for(const t=reader(raw);t.more();){const tag=t.int();if(tag!==26){t.skip(tag&7);continue}
    let name='',extent=4096;const keys=[],values=[],features=[]
    for(const l=reader(t.bytes());l.more();){const k=l.int(),f=k>>3;if(f===1)name=l.bytes().toString();else if(f===2)features.push(l.bytes());else if(f===3)keys.push(l.bytes().toString());else if(f===4)values.push(l.bytes());else if(f===5)extent=l.int();else l.skip(k&7)}
    if(name!=='building')continue
    for(const raw of features){let geometry,height=0
      for(const f=reader(raw);f.more();){const k=f.int();if(k===18){for(const g=reader(f.bytes());g.more();){const a=g.int(),v=g.int();if(keys[a]==='render_height')height=number(values[v])}}else if(k===34)geometry=f.bytes();else f.skip(k&7)}
      if(!geometry)continue;let cx=0,cy=0,ring=[];const g=reader(geometry),z=()=>{const n=g.int();return n&1?-(n+1)/2:n/2}
      while(g.more()){const c=g.int(),n=c>>3;if((c&7)===7){let s=0;for(let i=0,j=ring.length-1;i<ring.length;j=i++)s+=ring[j][0]*ring[i][1]-ring[i][0]*ring[j][1];if(s>0)osm.push([ring.map(([a,b])=>{const m=(y+b/extent)/Z;return [((x+a/extent)/Z*360-180-west)*mx,(north-Math.atan(Math.sinh(Math.PI*(1-2*m)))*180/Math.PI)*my]}),height>0&&height!==5?height:0]);ring=[];continue}
        for(let i=0;i<n;i++){cx+=z();cy+=z();ring.push([cx,cy])}}
    }}
})
const seen=new Set()
for(const [ring,h] of osm){const b=box(ring),key=(b.x/3|0)+','+(b.y/3|0);if(seen.has(key))continue;seen.add(key);if(!add(ring,h,'osm'))continue
  const c=Math.cos(b.angle),s=Math.sin(b.angle);for(let u=-b.w/2;u<=b.w/2;u+=G/2)for(let v=-b.l/2;v<=b.l/2;v+=G/2){const k=cell(b.x+u*c-v*s,b.y+u*s+v*c);if(k>=0)used[k]=1}}
// --- Microsoft, por cuadros de nivel 9
const tx=l=>Math.floor((l+180)/360*512),ty=l=>Math.floor(merc(l)*512),quads=[]
for(let x=tx(west);x<=tx(east);x++)for(let y=ty(north);y<=ty(south);y++){let q='';for(let i=8;i>=0;i--)q+=(x>>i&1)+2*(y>>i&1);quads.push(q)}
let files=quads.flatMap(q=>['Paraguay','Argentina'].map(r=>folder+r+q+'.gz')).filter(existsSync)
if(!files.length){
  const rows=(await (await get('https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv')).text()).split('\n').map(l=>l.trim().split(',')).filter(l=>/^(Paraguay|Argentina)$/.test(l[0])&&quads.includes(l[1]))
  for(const [region,q,url] of rows){const n=+(await get(url,{method:'HEAD'})).headers.get('content-length'),b=Buffer.alloc(n),parts=[];for(let p=0;p<n;p+=500_000)parts.push(p)
    await pool(parts,12,async p=>{Buffer.from(await (await get(url,{headers:{Range:`bytes=${p}-${Math.min(n,p+500_000)-1}`}})).arrayBuffer()).copy(b,p)})
    const f=folder+region+q+'.gz';writeFileSync(f+'.parcial',b);renameSync(f+'.parcial',f);files.push(f)}
}
await Promise.all(files.map(async f=>{for await(const line of createInterface({input:createReadStream(f).pipe(createGunzip())})){
  const at=line.indexOf('[[['),lon=parseFloat(line.slice(at+3)),lat=parseFloat(line.slice(line.indexOf(',',at)+1))
  if(at<0||lon<west||lon>east||lat<south||lat>north)continue
  const o=JSON.parse(line);for(const poly of o.geometry.type==='Polygon'?[o.geometry.coordinates]:o.geometry.coordinates){const ring=poly[0].map(([a,b])=>[(a-west)*mx,(north-b)*my]),b=box(ring),k=cell(b.x,b.y);if(k<0||used[k])continue;add(ring,o.properties?.height>0?o.properties.height:0,'microsoft')}
}}))
list.sort((a,b)=>b.h*Math.sqrt(b.area)-a.h*Math.sqrt(a.area))
const out=Buffer.alloc(list.length*10);list.forEach((b,i)=>{const o=i*10;out.writeUInt16LE(b.x/W*65535,o);out.writeUInt16LE(b.y/H*65535,o+2);out.writeUInt16LE(Math.min(65535,b.w*10),o+4);out.writeUInt16LE(Math.min(65535,b.l*10),o+6);out[o+8]=((b.angle%Math.PI+Math.PI)%Math.PI)/Math.PI*255;out[o+9]=Math.min(255,b.h*2)})
writeFileSync(`data/prototipo/ciudades/${city.id}.edificios`,out)
console.log(city.name,list.length,JSON.stringify(stat),'mas altos',list.map(b=>b.h).sort((a,b)=>b-a).slice(0,5).join(' '),'| >100 m2',list.filter(b=>b.area>=100).length,'| MB',(out.length/1e6).toFixed(1))
