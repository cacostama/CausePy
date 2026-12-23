// Nubes observadas por GOES-East y una estimación propia a una hora: mide cómo se movieron y las sigue desplazando.
// El viento y la lluvia son un pronóstico de Open-Meteo, no una observación.
import {motion as moving} from './movimiento'

const X0=20,Y0=35,COLS=4,ROWS=3,W=COLS*256,H=ROWS*256,n=64,min=60_000
const mercator=(lat:number)=>.5-Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))/(2*Math.PI)
const at=(lon:number,lat:number)=>[((lon+180)/360*n-X0)*256,(mercator(lat)*n-Y0)*256] as const
const $=<E extends HTMLElement>(id:string)=>document.getElementById(id) as E
const clock=(ms:number)=>new Date(ms-3*3600_000).toISOString().slice(11,16)
type Frame={time:number;pixels:ImageData;light:Float32Array}
const SW=W/2,SH=H/2

async function frame(time:string):Promise<Frame|undefined>{
  const c=new OffscreenCanvas(W,H),g=c.getContext('2d',{willReadFrequently:true})!
  try{await Promise.all(Array.from({length:COLS*ROWS},async(_,i)=>{const x=i%COLS,y=i/COLS|0,r=await fetch(`/goes/${time}/6/${X0+x}/${Y0+y}`);if(!r.ok)throw Error('sin imagen');g.drawImage(await createImageBitmap(await r.blob()),x*256,y*256)}))}catch{return}
  const pixels=g.getImageData(0,0,W,H),light=new Float32Array(SW*SH),d=pixels.data
  for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){let s=0;for(const [a,b] of [[0,0],[1,0],[0,1],[1,1]]){const k=((y*2+b)*W+x*2+a)*4;s+=Math.min(d[k],d[k+1],d[k+2])}light[y*SW+x]=s/4}
  return {time:Date.parse(time),pixels,light}
}
// Desplazamiento de cada bloque entre dos imágenes, en píxeles por minuto, suavizado con sus vecinos.
const B=32,GX=SW/B,GY=SH/B
function motion(a:Frame,b:Frame){
  const vx=new Float32Array(GX*GY),vy=new Float32Array(GX*GY),weight=new Float32Array(GX*GY),R=12,span=(b.time-a.time)/min
  for(let gy=0;gy<GY;gy++)for(let gx=0;gx<GX;gx++){
    const x0=gx*B,y0=gy*B;let mean=0,varr=0;for(let y=0;y<B;y+=2)for(let x=0;x<B;x+=2)mean+=b.light[(y0+y)*SW+x0+x];mean/=B*B/4
    for(let y=0;y<B;y+=2)for(let x=0;x<B;x+=2)varr+=(b.light[(y0+y)*SW+x0+x]-mean)**2;varr/=B*B/4
    let best=Infinity,bx=0,by=0
    for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){let s=0,m=0;for(let y=0;y<B;y+=2)for(let x=0;x<B;x+=2){const X=x0+x-dx,Y=y0+y-dy;if(X<0||Y<0||X>=SW||Y>=SH)continue;s+=Math.abs(b.light[(y0+y)*SW+x0+x]-a.light[Y*SW+X]);m++}
      if(m<B*B/8)continue;s=s/m*(1+.004*Math.hypot(dx,dy));if(s<best){best=s;bx=dx;by=dy}}
    const k=gy*GX+gx;vx[k]=bx/span;vy[k]=by/span;weight[k]=Math.min(1,varr/900)*Math.min(1,mean/60)+.02
  }
  const sx=new Float32Array(GX*GY),sy=new Float32Array(GX*GY)
  for(let gy=0;gy<GY;gy++)for(let gx=0;gx<GX;gx++){let s=0,a1=0,b1=0;for(let y=0;y<GY;y++)for(let x=0;x<GX;x++){const k=y*GX+x,q=weight[k]*Math.exp(-((x-gx)**2+(y-gy)**2)/4.5);s+=q;a1+=q*vx[k];b1+=q*vy[k]}sx[gy*GX+gx]=a1/s;sy[gy*GX+gx]=b1/s}
  return (x:number,y:number)=>{const u=Math.max(0,Math.min(GX-1.001,x/B-.5)),v=Math.max(0,Math.min(GY-1.001,y/B-.5)),i=u|0,j=v|0,p=u-i,q=v-j,k=j*GX+i,l=(f:Float32Array)=>(f[k]*(1-p)+f[k+1]*p)*(1-q)+(f[k+GX]*(1-p)+f[k+GX+1]*p)*q;return [l(sx),l(sy)] as const}
}
function carry(field:Float32Array,move:ReturnType<typeof motion>,minutes:number){
  const out=new Float32Array(SW*SH)
  for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){const [dx,dy]=move(x,y),X=Math.max(0,Math.min(SW-1.001,x-dx*minutes)),Y=Math.max(0,Math.min(SH-1.001,y-dy*minutes)),i=X|0,j=Y|0,p=X-i,q=Y-j,k=j*SW+i;out[y*SW+x]=(field[k]*(1-p)+field[k+1]*p)*(1-q)+(field[k+SW]*(1-p)+field[k+SW+1]*p)*q}
  return out
}
type Series={time:number[];u:Float32Array[];v:Float32Array[];rain:Float32Array[];temp:Float32Array[]}
const LON0=-67.5,LAT0=-32,D=1.5,NX=16,NY=11
async function model():Promise<Series|undefined>{
  try{
    const list=await (await fetch('/viento')).json() as {minutely_15:Record<string,number[]>&{time:string[]}}[],time=list[0].minutely_15.time.map(t=>Date.parse(t+':00Z'))
    const make=(f:(p:Record<string,number[]>,i:number)=>number)=>time.map((_,i)=>Float32Array.from(list,p=>f(p.minutely_15 as Record<string,number[]>,i)||0))
    const part=(trig:(a:number)=>number)=>make((p,i)=>-p.wind_speed_10m[i]*trig(p.wind_direction_10m[i]*Math.PI/180))
    return {time,u:part(Math.sin),v:part(Math.cos),rain:make((p,i)=>p.precipitation[i]*4),temp:make((p,i)=>p.temperature_2m[i])}
  }catch{return}
}
function sample(s:Series,key:'u'|'v'|'rain'|'temp',t:number,lon:number,lat:number){
  const e=Math.max(0,Math.min(s.time.length-1.001,(t-s.time[0])/(15*min))),i=e|0,f=e-i,x=Math.max(0,Math.min(NX-1.001,(lon-LON0)/D)),y=Math.max(0,Math.min(NY-1.001,(lat-LAT0)/D)),a=x|0,b=y|0,p=x-a,q=y-b,k=b*NX+a
  const g=(z:Float32Array)=>(z[k]*(1-p)+z[k+1]*p)*(1-q)+(z[k+NX]*(1-p)+z[k+NX+1]*p)*q
  return g(s[key][i])*(1-f)+g(s[key][i+1])*f
}
async function outlines(){
  const g=$<HTMLCanvasElement>('lines'),c=g.getContext('2d')!;g.width=W*2;g.height=H*2;c.scale(2,2)
  const svg=await (await fetch('/paraguay.svg')).text(),style:Record<string,[string,number]>={'#b1c5bc':['#ffffff70',.8],'#91aea5':['#ffffffe0',1.5],'#65b4eb':['#7fd0ff',1.1]}
  for(const m of svg.matchAll(/<path d="([^"]*)"[^>]*stroke="(#[0-9a-f]{6})"/g)){
    const s=style[m[2]];if(!s)continue;c.strokeStyle=s[0];c.lineWidth=s[1];c.beginPath()
    for(const part of m[1].split('M').filter(Boolean)){part.replace('Z','').trim().split(/\s+/).forEach((p,i)=>{const [a,b]=p.split(',').map(Number),[x,y]=at(a/91.7-58.45,-b/100-23.45);if(i)c.lineTo(x,y);else c.moveTo(x,y)});if(part.includes('Z'))c.closePath()}
    c.stroke()
  }
  for(const [name,lon,lat] of [['Asunción',-57.64,-25.28],['Concepción',-57.43,-23.41],['Pilar',-58.3,-26.86],['Encarnación',-55.87,-27.33],['Ciudad del Este',-54.61,-25.51],['Filadelfia',-60.03,-22.35],['Bahía Negra',-58.17,-20.23]] as const){const [x,y]=at(lon,lat),el=document.createElement('span');el.textContent=name;if(name==='Bahía Negra'||name==='Ciudad del Este')el.className='minor';el.style.left=x/W*100+'%';el.style.top=y/H*100+'%';$('places').append(el)}
}
export async function startSky(){
  $('sky').style.aspectRatio=`${W}/${H}`
  const [times,wind]=await Promise.all([fetch('/goes/tiempos').then(r=>r.json()) as Promise<string[]>,model(),outlines()])
  if(!times.length)throw Error('Sin imágenes')
  const lastTime=Date.parse(times[0]),wanted=times.filter(t=>(lastTime-Date.parse(t))%(20*min)===0).slice(0,7)
  const frames=(await Promise.all(wanted.map(frame))).filter(f=>f!==undefined).sort((a,b)=>a.time-b.time)
  if(frames.length<2)throw Error('Faltan imágenes')
  const newest=frames.at(-1)!,older=frames.filter(f=>newest.time-f.time>=40*min).at(-1)??frames[0]
  // Fondo: lo más oscuro que se vio en cada punto. Lo que brilla por encima se toma como nube.
  const ground=new ImageData(W,H),low=new Float32Array(SW*SH).fill(255)
  for(let k=0;k<W*H*4;k+=4){let m=999,b=frames[0];for(const f of frames){const v=Math.min(f.pixels.data[k],f.pixels.data[k+1],f.pixels.data[k+2]);if(v<m){m=v;b=f}}for(let i=0;i<4;i++)ground.data[k+i]=b.pixels.data[k+i]}
  for(const f of frames)for(let k=0;k<low.length;k++)low[k]=Math.min(low[k],f.light[k])
  const cloud=(f:Frame)=>f.light.map((v,k)=>Math.max(0,(v-low[k])/(256-low[k])))
  const move=motion(older,newest)
  // Prueba honesta: con datos de hace un rato, ¿habría adivinado la última imagen mejor que dejar las nubes quietas?
  let check=''
  const middle=frames.filter(f=>newest.time-f.time>=60*min).at(-1),early=middle&&frames.filter(f=>middle.time-f.time>=40*min).at(-1)
  if(middle&&early){const guess=carry(middle.light,motion(early,middle),(newest.time-middle.time)/min);let a=0,b=0,c=0;for(let y=24;y<SH-24;y++)for(let x=24;x<SW-24;x++){const k=y*SW+x;if(Math.max(newest.light[k],middle.light[k])-low[k]<18)continue;a+=Math.abs(guess[k]-newest.light[k]);b+=Math.abs(middle.light[k]-newest.light[k]);c++}
    const gain=Math.round((1-a/b)*100);console.log('comprobacion',{minutos:(newest.time-middle.time)/min,movida:a/c,quieta:b/c,mejora:gain,celdas:c});check=gain>0?` En la prueba con la última hora, mover las nubes erró un ${gain}% menos que dejarlas quietas.`:' En la prueba con la última hora, mover las nubes no fue mejor que dejarlas quietas: tomala solo como una orientación.'}

  const now=Math.floor(Date.now()/(5*min))*5*min,end=now+60*min,slider=$<HTMLInputElement>('time'),start=frames[0].time
  slider.min='0';slider.max=String((end-start)/min);slider.value=String((now-start)/min)
  const mark=(t:number,text:string,est=false)=>{const s=document.createElement('span');s.textContent=text;if(est)s.className='e';s.style.left=(t-start)/(end-start)*100+'%';$('marks').append(s)}
  mark(start,clock(start));mark(newest.time,'Satélite '+clock(newest.time));mark(now,'Ahora',true);mark(end,'+1 h',true)
  $('skynote').textContent=`La última imagen satelital es de las ${clock(newest.time)}, hace ${Math.round((Date.now()-newest.time)/min)} minutos. Desde ahí, las nubes son una estimación que las desplaza según su movimiento reciente: no prevé tormentas que recién se forman.${check} El viento y la lluvia son un pronóstico, no una medición.`

  const view=$<HTMLCanvasElement>('clouds'),g=view.getContext('2d')!;view.width=W;view.height=H
  const veil=new OffscreenCanvas(SW,SH),vg=veil.getContext('2d')!,rainy=new OffscreenCanvas(96,72),rg=rainy.getContext('2d')!,base=new OffscreenCanvas(W,H);base.getContext('2d')!.putImageData(ground,0,0)
  const on=(id:string)=>$<HTMLInputElement>(id).checked,lastCloud=cloud(newest);let t=now
  let dirty=true
  function paint(){
    dirty=true
    const guess=t>newest.time
    if(!on('l-clouds'))g.drawImage(base,0,0)
    else if(!guess){let f=frames[0];for(const x of frames)if(Math.abs(x.time-t)<Math.abs(f.time-t))f=x;g.putImageData(f.pixels,0,0)}
    else{const c=carry(lastCloud,move,(t-newest.time)/min),d=vg.createImageData(SW,SH);for(let k=0;k<c.length;k++){d.data[k*4]=d.data[k*4+1]=d.data[k*4+2]=250;d.data[k*4+3]=c[k]*255}vg.putImageData(d,0,0);g.drawImage(base,0,0);g.imageSmoothingEnabled=true;g.drawImage(veil,0,0,W,H)}
    if(wind&&on('l-rain')){const d=rg.createImageData(96,72);for(let y=0;y<72;y++)for(let x=0;x<96;x++){const lon=(X0+(x+.5)/96*COLS)/n*360-180,m=(Y0+(y+.5)/72*ROWS)/n,lat=Math.atan(Math.sinh(Math.PI*(1-2*m)))*180/Math.PI,r=sample(wind,'rain',t,lon,lat),k=(y*96+x)*4;if(r<.05)continue;const c=r<1?[90,190,255]:r<4?[40,110,255]:r<10?[255,205,40]:[240,60,50];d.data.set([...c,Math.min(200,Math.min(1,(r-.05)/.5)*(80+r*22))],k)}rg.putImageData(d,0,0);g.drawImage(rainy,0,0,W,H)}
    const s=$('stamp');s.className='stamp'+(guess?' est':'');s.innerHTML='';s.append(clock(t)+(guess?' · Estimado':' · Observado'),Object.assign(document.createElement('small'),{textContent:t>now?`dentro de ${Math.round((t-now)/min)} minutos`:t===now?'ahora':`hace ${Math.round((now-t)/min)} minutos`}))
    if(wind){const a=[t,-57.64,-25.28] as const,u=sample(wind,'u',...a),v=sample(wind,'v',...a),r=sample(wind,'rain',...a),from=['norte','noreste','este','sureste','sur','suroeste','oeste','noroeste'][Math.round(((Math.atan2(-u,-v)*180/Math.PI+360)%360)/45)%8]
      $('here').textContent=`Asunción: ${sample(wind,'temp',...a).toFixed(0)} °C · viento ${(Math.hypot(u,v)*3.6).toFixed(0)} km/h del ${from} · ${r<.1?'sin lluvia':'lluvia '+r.toFixed(1).replace('.',',')+' mm/h'}`}
    else $('here').textContent='El pronóstico de viento y lluvia no está disponible.'
  }
  slider.oninput=()=>{playing=false;$('play').textContent='▶';t=start+Number(slider.value)*min;paint()}
  for(const id of ['l-clouds','l-rain','l-wind'])$(id).onchange=paint
  let playing=false,held=0;$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'❚❚':'▶';if(playing&&t>=end)t=start}

  const layer=$<HTMLCanvasElement>('wind'),wg=layer.getContext('2d')!;layer.width=W;layer.height=H
  const count=1500,p=Array.from({length:count},()=>({x:Math.random()*W,y:Math.random()*H,age:Math.random()*90}));wg.lineWidth=1.8
  let alive=true
  addEventListener('motion',()=>{dirty=true})
  let last=performance.now(),owed=0
  const loop=()=>{
    if(!alive)return
    const now=performance.now(),dt=Math.min(.1,(now-last)/1000);last=now;held+=dt;owed+=dt*60
    if(playing&&held>=.13){held=0;t+=5*min;if(t>end)t=start;slider.value=String((t-start)/min);paint()}
    // Con movimiento, avanza a ritmo fijo; sin movimiento, dibuja una sola vez las estelas completas.
    if(!moving.on&&dirty)wg.clearRect(0,0,W,H)
    let steps=moving.on?owed|0:dirty?34:0;owed%=1;dirty=false
    for(;steps>0;steps--)step()
    requestAnimationFrame(loop)
  }
  const step=()=>{
    wg.globalCompositeOperation='destination-in';wg.fillStyle='rgba(0,0,0,.95)';wg.fillRect(0,0,W,H);wg.globalCompositeOperation='source-over'
    if(wind&&on('l-wind')){wg.strokeStyle='#ffffffe0';wg.beginPath();for(const q of p){const lon=(X0+q.x/256)/n*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*(Y0+q.y/256)/n)))*180/Math.PI,u=sample(wind,'u',t,lon,lat),v=sample(wind,'v',t,lon,lat);wg.moveTo(q.x,q.y);q.x+=u*.28;q.y-=v*.28;wg.lineTo(q.x,q.y);if(++q.age>90||q.x<0||q.y<0||q.x>W||q.y>H){q.x=Math.random()*W;q.y=Math.random()*H;q.age=0}}wg.stroke()}
  }
  $('skyload').remove();paint();loop()
  const jump=Number(new URLSearchParams(location.hash.split('?')[1]).get('min'));if(jump){t=now+jump*min;slider.value=String((t-start)/min);paint()}
  return {active(show:boolean){const was=alive;alive=show;if(show&&!was)loop()}}
}
