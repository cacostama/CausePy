// Prepara el relieve de una ciudad para la vista 3D. Baja solo los recuadros necesarios de Copernicus GLO-30.
// Por cada celda guarda la altura sobre el río, cuánto tendría que subir el río para que el agua llegue y la corriente.
// Uso: node prototipo/relieve.mjs asuncion
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {inflateSync} from 'node:zlib'

const city=JSON.parse(readFileSync('prototipo/ciudades.json','utf8')).find(c=>c.id===process.argv[2]);if(!city)throw Error('Ciudad desconocida')
const area=city,row=Math.ceil(-city.south),column=Math.ceil(-city.west)
if(Math.floor(-city.north)!==row-1||Math.floor(-city.east)!==column-1)throw Error('El área cruza dos hojas del relieve')
const name=`Copernicus_DSM_COG_10_S${row}_00_W0${column}_00_DEM`,url=`https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`
async function range(a,n){
  for(let k=0;;k++)try{
    const r=await fetch(url,{headers:{Range:`bytes=${a}-${a+n-1}`},signal:AbortSignal.timeout(25000)})
    if(r.status!==206)throw Error('HTTP '+r.status)
    return Buffer.from(await r.arrayBuffer())
  }catch(e){if(k>2)throw e}
}
const head=await range(0,65536),u16=o=>head.readUInt16LE(o),u32=o=>head.readUInt32LE(o),tag={}
for(let i=0,ifd=u32(4);i<u16(ifd);i++){const o=ifd+2+i*12,ty=u16(o+2),n=u32(o+4);if(ty===4||ty===3){const at=n*(ty===4?4:2)<=4?o+8:u32(o+8);tag[u16(o)]=Array.from({length:n},(_,k)=>ty===4?u32(at+k*4):u16(at+k*2))}}
const W=tag[256][0],T=tag[322][0],across=Math.ceil(W/T),deg=1/3600
const r1=Math.round((1-row-area.north)/deg),r2=Math.round((1-row-area.south)/deg),c1=Math.round((area.west+column)/deg),c2=Math.round((area.east+column)/deg)
const w=c2-c1,h=r2-r1,G=new Float32Array(w*h),tiles=[]
for(let y=Math.floor(r1/T);y<=Math.floor((r2-1)/T);y++)for(let x=Math.floor(c1/T);x<=Math.floor((c2-1)/T);x++)tiles.push([x,y])
await Promise.all(tiles.map(async([tx,ty])=>{
  const i=ty*across+tx,from=tag[324][i],size=tag[325][i],step=700_000
  const parts=await Promise.all(Array.from({length:Math.ceil(size/step)},(_,k)=>range(from+k*step,Math.min(step,size-k*step))))
  const raw=inflateSync(Buffer.concat(parts)),s=T*4,cell=Buffer.alloc(4)
  for(let y=0;y<T;y++){
    const l=raw.subarray(y*s,y*s+s);for(let k=1;k<s;k++)l[k]=(l[k]+l[k-1])&255
    const Y=ty*T+y-r1;if(Y<0||Y>=h)continue
    for(let x=0;x<T;x++){const X=tx*T+x-c1;if(X<0||X>=w)continue;for(let q=0;q<4;q++)cell[q]=l[(3-q)*T+x];G[Y*w+X]=cell.readFloatLE(0)}
  }
}))
const near=(k,diagonal)=>{const x=k%w,o=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy||!diagonal&&dx&&dy)continue;const X=x+dx,m=k+dy*w+dx;if(X>=0&&X<w&&m>=0&&m<w*h)o.push(m)}return o}
// El modelo aplana el agua: el río es la superficie plana conectada más grande.
const flat=G.map((v,k)=>near(k).filter(m=>Math.abs(G[m]-v)<.011).length>=3?1:0),label=new Int32Array(w*h),sizes=[0];let main=0,most=0,ids=0
for(let k=0;k<w*h;k++)if(flat[k]&&!label[k]){let n=0;const q=[k];label[k]=++ids;while(q.length){const a=q.pop();n++;for(const m of near(a,true))if(flat[m]&&!label[m]){label[m]=ids;q.push(m)}}sizes[ids]=n;if(n>most){most=n;main=ids}}
// Donde el modelo escalona el agua, el río queda cortado: se unen los tramos grandes separados por hasta 3 celdas y casi a la misma altura.
const wet=label.map(v=>sizes[v]>=300?1:0)
for(let k=0;k<w*h;k++){if(wet[k])continue;const x=k%w,y=k/w|0;let first=0;for(let j=-3;j<=3&&!wet[k];j++)for(let i=-3;i<=3;i++){const X=x+i,Y=y+j,m=Y*w+X;if(X<0||Y<0||X>=w||Y>=h||sizes[label[m]]<300||Math.abs(G[m]-G[k])>1)continue;if(!first)first=label[m];else if(first!==label[m]){wet[k]=2;break}}}
const river=new Uint8Array(w*h);{const q=[label.indexOf(main)];river[q[0]]=1;while(q.length)for(const m of near(q.pop(),true))if(wet[m]&&!river[m]){river[m]=1;q.push(m)}}
// Altura del río más cercano a cada celda, suavizada, porque el río baja a lo largo de la escena.
let ref=new Float32Array(w*h);{const seen=Uint8Array.from(river),q=[];river.forEach((v,k)=>{if(v){ref[k]=G[k];q.push(k)}});for(let i=0;i<q.length;i++)for(const m of near(q[i]))if(!seen[m]){seen[m]=1;ref[m]=ref[q[i]];q.push(m)}}
for(let pass=0;pass<3;pass++)for(const [n,len,at] of [[h,w,(a,b)=>a*w+b],[w,h,(a,b)=>b*w+a]]){const out=new Float32Array(w*h),R=25;for(let a=0;a<n;a++){let s=0;const g=b=>ref[at(a,Math.max(0,Math.min(len-1,b)))];for(let b=-R;b<=R;b++)s+=g(b);for(let b=0;b<len;b++){out[at(a,b)]=s/(2*R+1);s+=g(b+R+1)-g(b-R)}}ref=out}
// Cuánto debe subir el río para llegar a cada celda por tierra conectada, en centímetros.
const LIMIT=2000,rel=G.map((v,k)=>river[k]?0:v-ref[k]),reach=new Uint16Array(w*h).fill(65535),bucket=Array.from({length:LIMIT+1},()=>[])
river.forEach((v,k)=>{if(v){reach[k]=0;bucket[0].push(k)}})
for(let level=0;level<=LIMIT;level++)for(let i=0;i<bucket[level].length;i++){const k=bucket[level][i];if(reach[k]!==level)continue;for(const m of near(k)){const need=Math.max(level,Math.ceil(rel[m]*100));if(need<=LIMIT&&need<reach[m]){reach[m]=need;bucket[need].push(m)}}}
// Corriente: distancia por agua hasta la salida sur.
// La salida es el tramo de borde con el agua más baja; si empatan, el que queda más al sur.
const dist=new Float32Array(w*h).fill(-1),edge=new Uint8Array(w*h);let q=[]
for(let k=0;k<w*h;k++){const x=k%w,y=k/w|0;if(river[k]&&(x<3||y<3||x>=w-3||y>=h-3))edge[k]=1}
const ends=[];{let lowest=Infinity;for(let k=0;k<w*h;k++)if(edge[k]===1){const part=[k];edge[k]=2;let s=0;for(let i=0;i<part.length;i++){s+=G[part[i]]-(part[i]/w|0)/h*.1;for(const m of near(part[i],true))if(edge[m]===1){edge[m]=2;part.push(m)}}if(part.length>=12){ends.push([part[0]%w,part[0]/w|0,part.length,+(s/part.length).toFixed(2)].join(" "));if(s/part.length<lowest){lowest=s/part.length;q=part}}}for(const k of q)dist[k]=0}
for(let i=0;i<q.length;i++)for(const m of near(q[i],true))if(river[m]&&dist[m]<0){dist[m]=dist[q[i]]+1;q.push(m)}
const flow=new Int8Array(w*h*2);for(let k=0;k<w*h;k++){if(dist[k]<=0)continue;let dx=0,dy=0;for(let y=-5;y<=5;y++)for(let x=-5;x<=5;x++){const X=k%w+x,m=k+y*w+x;if(X<0||X>=w||m<0||m>=w*h||dist[m]<0)continue;const g=dist[k]-dist[m];dx+=x*g;dy+=y*g}const l=Math.hypot(dx,dy)||1;flow[k*2]=dx/l*127;flow[k*2+1]=dy/l*127}
// La dirección se promedia con las celdas vecinas del río, para que las líneas no se crucen.
{const R=6;let v=Float32Array.from(flow);for(let pass=0;pass<2;pass++){const o=new Float32Array(w*h*2);for(let k=0;k<w*h;k++){if(!river[k])continue;const x=k%w,y=k/w|0;let a=0,b=0;for(let j=-R;j<=R;j+=2)for(let i=-R;i<=R;i+=2){const X=x+i,m=(y+j)*w+X;if(X<0||X>=w||y+j<0||y+j>=h||!river[m])continue;a+=v[m*2];b+=v[m*2+1]}const l=Math.hypot(a,b)||1;o[k*2]=a/l*127;o[k*2+1]=b/l*127}v=o}flow.set(v)}
const cellX=deg*111320*Math.cos((area.north+area.south)/2*Math.PI/180),cellY=deg*110770
const u=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
mkdirSync('data/prototipo/ciudades',{recursive:true})
writeFileSync(`data/prototipo/ciudades/${city.id}.bin`,Buffer.concat([u(Int16Array.from(rel,v=>Math.max(-3000,Math.min(32000,v*100)))),u(reach),u(Uint16Array.from(ref,v=>v*100)),u(flow),u(Uint8Array.from(river))]))
const info={...city,w,h,cellX,cellY,riverKm:q.length?dist.reduce((a,b)=>Math.max(a,b),0)*(cellX+cellY)/2000:0}
writeFileSync(`data/prototipo/ciudades/${city.id}.json`,JSON.stringify(info)+'\n')
const km2=c=>(reach.reduce((n,v)=>n+(v<=c),0)*cellX*cellY/1e6).toFixed(1)
console.log(city.name,w,h,'bordes (x y celdas altura):',ends.join(' | '),'salida en',q[0]%w,q[0]/w|0,'río km',info.riverKm.toFixed(1),'km² con +0, +3, +5, +7 m:',[0,300,500,700].map(km2).join(', '),'| río',river.reduce((a,b)=>a+b,0),'celdas, con corriente',q.length)
