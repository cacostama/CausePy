// Agua vista por Sentinel-2 en las fechas de ciudades.json, sobre la misma grilla del relieve.
// Por celda: 0 sin dato (nube o fuera de la imagen), 1 seco, 2 agua, 3 fuera de la zona baja que el río podría alcanzar.
// Uso: node prototipo/satelite.mjs asuncion   (después de relieve.mjs)
import {readFileSync,writeFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
const id=process.argv[2],city=JSON.parse(readFileSync('prototipo/ciudades.json','utf8')).find(c=>c.id===id);if(!city)throw Error('Ciudad desconocida')
const folder='data/prototipo/ciudades/',info=JSON.parse(readFileSync(folder+id+'.json','utf8')),raw=readFileSync(folder+id+'.bin'),{w,h}=info,n=w*h
const reach=new Uint16Array(raw.buffer.slice(raw.byteOffset+n*2,raw.byteOffset+n*4)),LOW=1200,side=5490
async function range(url,from,size){for(let k=0;;k++)try{const r=await fetch(url,{headers:{Range:`bytes=${from}-${from+size-1}`},signal:AbortSignal.timeout(20000)});if(r.status!==206)throw Error('HTTP '+r.status+' '+url);return Buffer.from(await r.arrayBuffer())}catch(e){if(k>2)throw e}}
// Latitud y longitud a UTM 21 sur.
function utm(lat,lon){const a=6378137,f=1/298.257223563,e=f*(2-f),p=lat*Math.PI/180,q=e/(1-e),N=a/Math.sqrt(1-e*Math.sin(p)**2),T=Math.tan(p)**2,C=q*Math.cos(p)**2,A=(lon+57)*Math.PI/180*Math.cos(p),M=a*((1-e/4-3*e**2/64-5*e**3/256)*p-(3*e/8+3*e**2/32+45*e**3/1024)*Math.sin(2*p)+(15*e**2/256+45*e**3/1024)*Math.sin(4*p)-35*e**3/3072*Math.sin(6*p))
  return [500000+.9996*N*(A+(1-T+C)*A**3/6+(5-18*T+T*T+72*C-58*q)*A**5/120),1e7+.9996*(M+N*Math.tan(p)*(A*A/2+(5-T+9*C+4*C*C)*A**4/24+(61-58*T+T*T+600*C-330*q)*A**6/720))]}
const corners=[[city.north,city.west],[city.north,city.east],[city.south,city.west],[city.south,city.east]].map(c=>utm(...c)),xs=corners.map(c=>c[0]),ys=corners.map(c=>c[1])
// Lee solo los recuadros necesarios de la capa de 20 m de una banda.
async function band(url,bytes){
  const head=await range(url,0,65536),u16=o=>head.readUInt16LE(o),u32=o=>head.readUInt32LE(o);let ifd=u32(4),tag,origin
  const value=(x,k=0)=>x.type===3?u16(x.at+k*2):x.type===4?u32(x.at+k*4):head.readDoubleLE(x.at+k*8)
  while(ifd&&!tag){const count=u16(ifd),t={};for(let k=0;k<count;k++){const o=ifd+2+k*12,type=u16(o+2),m=u32(o+4),size={3:2,4:4,12:8}[type];if(size)t[u16(o)]={type,m,at:m*size<=4?o+8:u32(o+8)}}
    origin??=[value(t[33922],3),value(t[33922],4)];if(value(t[256])===side)tag=t;ifd=u32(ifd+2+count*12)}
  if(!tag)throw Error('Falta la capa de 20 m en '+url)
  const size=value(tag[322]),across=Math.ceil(side/size),list=async t=>{const l=t.m*4,b=t.at+l<=head.length?head.subarray(t.at,t.at+l):await range(url,t.at,l);return k=>b.readUInt32LE(k*4)}
  const [from,length]=await Promise.all([list(tag[324]),list(tag[325])]),tiles=new Map(),clamp=v=>Math.max(0,Math.min(across-1,Math.floor(v/20/size))),jobs=[]
  for(let y=clamp(origin[1]-Math.max(...ys));y<=clamp(origin[1]-Math.min(...ys));y++)for(let x=clamp(Math.min(...xs)-origin[0]);x<=clamp(Math.max(...xs)-origin[0]);x++){const k=y*across+x;if(length(k))jobs.push(range(url,from(k),length(k)).then(b=>{
    const r=inflateSync(b),o=bytes===2?new Uint16Array(r.buffer.slice(r.byteOffset,r.byteOffset+r.length)):Uint8Array.from(r)
    if(tag[317]&&value(tag[317])===2)for(let Y=0;Y<size;Y++)for(let X=1;X<size;X++)o[Y*size+X]+=o[Y*size+X-1]
    tiles.set(k,o)}))}
  await Promise.all(jobs)
  return (x,y)=>{const a=Math.floor((x-origin[0])/20),b=Math.floor((origin[1]-y)/20);if(a<0||b<0||a>=side||b>=side)return 0;return tiles.get(Math.floor(b/size)*across+Math.floor(a/size))?.[b%size*size+a%size]??0}
}
const place=new Float64Array(n*2);for(let k=0;k<n;k++)place.set(utm(city.north-(city.north-city.south)*((k/w|0)+.5)/h,city.west+(city.east-city.west)*(k%w+.5)/w),k*2)
const km2=info.cellX*info.cellY/1e6,out=[],summary=[]
for(const image of city.images){
  const scenes=await Promise.all(image.scenes.map(s=>{const [,t,d]=s.split('_'),u=`https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/${+t.slice(0,2)}/${t[2]}/${t.slice(3)}/${d.slice(0,4)}/${+d.slice(4,6)}/${s}/`;return Promise.all([band(u+'B03.tif',2),band(u+'B11.tif',2),band(u+'SCL.tif',1)])}))
  const seen=new Uint8Array(n),rise=image.level-city.reference;let valid=0,both=0,onlySatellite=0,onlyModel=0
  for(let k=0;k<n;k++){
    // El agua refleja más verde que infrarrojo. Se descartan nubes, sus sombras y píxeles defectuosos.
    for(const [green,infrared,kind] of scenes){const x=place[k*2],y=place[k*2+1],g=green(x,y),r=infrared(x,y);if(!g||!r||[0,1,3,8,9,10].includes(kind(x,y)))continue;seen[k]=g>r?2:1;break}
    if(!seen[k])continue;valid++;if(reach[k]>LOW){seen[k]=3;continue}
    const m=reach[k]<=rise;if(seen[k]===2&&m)both++;else if(seen[k]===2)onlySatellite++;else if(m)onlyModel++
  }
  out.push(seen);summary.push({date:image.date,level:image.level,valid:Math.round(valid/n*100),both:both*km2,onlySatellite:onlySatellite*km2,onlyModel:onlyModel*km2})
}
writeFileSync(folder+id+'.satelite',Buffer.concat(out));writeFileSync(folder+id+'.satelite.json',JSON.stringify(summary)+'\n')
for(const s of summary)console.log(city.name,s.date,s.level,'visible '+s.valid+'%','coincide',s.both.toFixed(1),'solo satelite',s.onlySatellite.toFixed(1),'solo simulacion',s.onlyModel.toFixed(1))
