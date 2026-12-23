import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {motion} from './movimiento'
import {buildingLayer} from './edificios'

// `reference` es el nivel del puerto al que corresponde el agua del relieve: la mediana de 2011 a 2015, los años del satélite.
export type City={id:string;name:string;station:string;reference:number;north:number;south:number;west:number;east:number;center:[number,number];view?:[number,number,number];tags:[string,number,number][];check:string;images:{date:string;level:number}[]}
type Seen={date:string;level:number;valid:number;both:number;onlySatellite:number;onlyModel:number}
type Info=City&{w:number;h:number;cellX:number;cellY:number;riverKm:number}
const exaggerate=8,span=850
const $=<E extends HTMLElement>(id:string)=>document.getElementById(id) as E
const comma=(n:number,d:number)=>n.toFixed(d).replace('.',',')
const mercator=(lat:number)=>.5-Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))/(2*Math.PI)
const day=(iso:string)=>Number(iso.slice(8))+' '+'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ')[Number(iso.slice(5,7))-1]
const up=(cm:number)=>cm/100000*exaggerate
const get=(p:string)=>fetch(p).then(r=>r.ok?r.json():null).catch(()=>null)
const file=async(c:string,kind:string)=>{const r=await fetch(`/ciudad/${c}.${kind}`);if(!r.ok)throw Error(`Falta ${c}.${kind}`);return r}

function picture(i:Info,renew:()=>void){
  const z=14,n=2**z,x0=(i.west+180)/360*n,x1=(i.east+180)/360*n,y0=mercator(i.north)*n,y1=mercator(i.south)*n,size=250
  const c=document.createElement('canvas');c.width=Math.round((x1-x0)*size);c.height=Math.round((y1-y0)*size)
  const g=c.getContext('2d')!;g.fillStyle='#5d6f4e';g.fillRect(0,0,c.width,c.height)
  let fresh=performance.now()
  const jobs:[number,number][]=[];for(let x=Math.floor(x0);x<x1;x++)for(let y=Math.floor(y0);y<y1;y++)jobs.push([x,y])
  void Promise.all(Array.from({length:8},async()=>{for(let j;(j=jobs.pop());){const [x,y]=j,img=new Image();img.src=`/sat/${z}/${x}/${y}`;try{await img.decode();g.drawImage(img,(x-x0)*size,(y-y0)*size,size+1,size+1)}catch{};if(performance.now()-fresh>900){fresh=performance.now();renew()}}})).then(renew)
  return c
}

async function buildCity(id:string,stage:HTMLElement,uniforms:Record<'rise'|'time'|'tint'|'lift'|'image'|'diff',{value:number}>){
  const [info,raw,boxes,masks,seen]=await Promise.all([file(id,'json').then(r=>r.json() as Promise<Info>),file(id,'bin').then(r=>r.arrayBuffer()),file(id,'edificios').then(r=>r.arrayBuffer()),file(id,'satelite').then(r=>r.arrayBuffer()),file(id,'satelite.json').then(r=>r.json() as Promise<Seen[]>)])
  const {w,h}=info,n=w*h,rel=new Int16Array(raw,0,n),reach=new Uint16Array(raw,n*2,n),ref=new Uint16Array(raw,n*4,n),flow=new Int8Array(raw,n*6,n*2),river=new Uint8Array(raw,n*8,n)
  const kx=w*info.cellX/1000,kz=h*info.cellY/1000,zero=ref.reduce((a,b)=>Math.min(a,b),65535),scene=new THREE.Group(),trash:{dispose():void}[]=[]

  // Terreno a media resolución con la imagen satelital. Donde el agua no llega se suaviza, porque el modelo incluye techos y árboles.
  const step=2,gw=Math.floor((w-1)/step)+1,gh=Math.floor((h-1)/step)+1,pos=new Float32Array(gw*gh*3),uv=new Float32Array(gw*gh*2),grid=new Float32Array(gw*gh*2),flat=new Float32Array(gw*gh*3),soil=new Float32Array(gw*gh),index=new Uint32Array((gw-1)*(gh-1)*6)
  const top=mercator(info.north),bottom=mercator(info.south)
  const smooth=(x:number,y:number)=>{const k=y*w+x;if(rel[k]<span+150)return rel[k];let s=0,c=0;for(let b=-3;b<=3;b++)for(let a=-3;a<=3;a++){const X=x+a,Y=y+b;if(X<0||Y<0||X>=w||Y>=h)continue;s+=Math.max(rel[Y*w+X],span);c++}return s/c}
  for(let r=0,k=0;r<gh;r++)for(let c=0;c<gw;c++,k++){
    const s=r*step*w+c*step,X=(c*step/(w-1)-.5)*kx,Z=(r*step/(h-1)-.5)*kz,base=up(ref[s]-zero)
    pos.set([X,base+up(river[s]?-350:smooth(c*step,r*step)),Z],k*3);flat.set([X,base,Z],k*3);soil[k]=pos[k*3+1]
    const lat=info.north-(info.north-info.south)*r*step/h
    uv.set([c*step/w,1-(mercator(lat)-top)/(bottom-top)],k*2);grid.set([(c*step+.5)/w,(r*step+.5)/h],k*2)
  }
  for(let r=0,k=0;r<gh-1;r++)for(let c=0;c<gw-1;c++){const a=r*gw+c;index.set([a,a+gw,a+1,a+1,a+gw,a+gw+1],k);k+=6}
  const geometry=(p:Float32Array)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('cell',new THREE.BufferAttribute(grid,2));g.setAttribute('soil',new THREE.BufferAttribute(soil,1));g.setIndex(new THREE.BufferAttribute(index,1));trash.push(g);return g}
  const texture=new THREE.CanvasTexture(picture(info,()=>{texture.needsUpdate=true}));texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8
  const land=geometry(pos);land.computeVertexNormals()
  const ground=new THREE.MeshStandardMaterial({map:texture,roughness:1});scene.add(new THREE.Mesh(land,ground));trash.push(texture,ground)

  // Agua: cada punto se dibuja solo si el río, al subir, llega hasta ahí por terreno conectado.
  const data=new Uint16Array(n*4),half=THREE.DataUtils.toHalfFloat
  for(let k=0;k<n;k++){data[k*4]=half(Math.min(reach[k],4000)/100);data[k*4+1]=half(Math.max(-3,Math.min(rel[k]/100,60)));data[k*4+2]=half(flow[k*2]/127);data[k*4+3]=half(flow[k*2+1]/127)}
  const field=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.HalfFloatType);field.minFilter=field.magFilter=THREE.LinearFilter;field.needsUpdate=true
  // Agua vista por el satélite, una capa por fecha. Se apoya sobre el terreno porque incluye lagunas que no están a la altura del río.
  const bits=new Uint8Array(n*4);for(let k=0;k<n;k++)for(let i=0;i<seen.length;i++)bits[k*4+i]=new Uint8Array(masks,i*n+k,1)[0]
  const observed=new THREE.DataTexture(bits,w,h,THREE.RGBAFormat,THREE.UnsignedByteType);observed.needsUpdate=true;trash.push(observed)
  const sea=new THREE.ShaderMaterial({uniforms:{...uniforms,field:{value:field},observed:{value:observed}},transparent:true,
    vertexShader:`attribute vec2 cell;attribute float soil;varying vec2 c;varying vec3 p;uniform float lift,image;void main(){c=cell;p=position;p.y+=lift;if(image>=0.)p.y=max(p.y,soil)+.008;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader:`uniform sampler2D field,observed;uniform float rise,time,tint,image,diff;varying vec2 c;varying vec3 p;
      float hash(vec2 v){return fract(sin(dot(v,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 v){vec2 i=floor(v),f=fract(v);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){vec4 f=texture2D(field,c);
        if(image>=0.){vec4 o=texture2D(observed,c)*255.;float s=image<.5?o.r:o.g;bool model=f.r<=rise+.02;
          if(s<.5){if(fract((p.x+p.z)*2.2)>.5)discard;gl_FragColor=vec4(.86,.89,.92,.62);return;}
          if(s>2.5)discard;bool wet=s>1.5;if(!wet&&!(diff>.5&&model))discard;
          vec3 k=diff>.5?(wet?(model?vec3(.12,.40,.75):vec3(.90,.16,.24)):vec3(.98,.70,.16)):(f.r<.05?vec3(.09,.33,.52):vec3(.22,.62,.95));
          gl_FragColor=vec4(k+(noise(p.xz*7.)-.5)*.08,wet?.9:.8);return;}
        if(f.r>rise+.02)discard;
        float added=smoothstep(.05,.6,f.r),depth=clamp((rise-f.g)/5.,0.,1.);
        float a=fract(time*.12),b=fract(a+.5);vec2 q=p.xz*7.;
        float ripple=mix(noise(q-f.ba*a*5.),noise(q-f.ba*b*5.),abs(a*2.-1.));
        vec3 usual=mix(vec3(.13,.40,.58),vec3(.07,.27,.44),depth),extra=mix(usual,mix(vec3(.30,.76,.82),vec3(.13,.55,.66),depth),tint);
        vec3 col=mix(usual,extra,added)+(ripple-.5)*.13;
        float edge=1.-smoothstep(0.,.35,rise-f.r);col=mix(col,vec3(.9,.97,1.),edge*added*.55);
        gl_FragColor=vec4(col,mix(.93,.62+.25*depth,added));}`})
  const water=new THREE.Mesh(geometry(flat),sea);water.renderOrder=1;scene.add(water);trash.push(field,sea)

  // Líneas que siguen la corriente del cauce.
  const cells:number[]=[];for(let k=0;k<n;k++)if(river[k]&&(flow[k*2]||flow[k*2+1]))cells.push(k)
  const count=900,dots=new Float32Array(count*6),px=new Float32Array(count),py=new Float32Array(count),life=new Float32Array(count)
  const spawn=(i:number)=>{const k=cells[Math.random()*cells.length|0];px[i]=k%w+Math.random();py[i]=(k/w|0)+Math.random();life[i]=3+Math.random()*7}
  for(let i=0;i<count;i++)spawn(i)
  const lines=new THREE.BufferGeometry(),ink=new THREE.LineBasicMaterial({color:'#e8f7ff',transparent:true,opacity:.75,depthWrite:false});lines.setAttribute('position',new THREE.BufferAttribute(dots,3))
  const current=new THREE.LineSegments(lines,ink);current.frustumCulled=false;current.renderOrder=2;scene.add(current);trash.push(lines,ink)
  const stream=(dt:number)=>{
    current.visible=uniforms.image.value<0;if(!current.visible)return
    for(let i=0;i<count;i++){
      const k=(py[i]|0)*w+(px[i]|0)
      if(motion.on&&(life[i]-=dt)<0||!river[k])spawn(i);else if(motion.on){px[i]+=flow[k*2]/127*dt*5;py[i]+=flow[k*2+1]/127*dt*5}
      const s=Math.min(n-1,(py[i]|0)*w+(px[i]|0)),X=(px[i]/w-.5)*kx,Y=up(ref[s]-zero)+uniforms.lift.value+.012,Z=(py[i]/h-.5)*kz
      dots.set([X,Y,Z,X-flow[s*2]/127*.18,Y,Z-flow[s*2+1]/127*.18],i*6)
    }
    lines.attributes.position.needsUpdate=true
  }

  const place=(lat:number,lon:number,above=0)=>{const x=(lon-info.west)/(info.east-info.west),y=(info.north-lat)/(info.north-info.south),k=Math.min(n-1,Math.floor(y*h)*w+Math.floor(x*w));return new THREE.Vector3((x-.5)*kx,up(ref[k]-zero+Math.max(rel[k],0))+above,(y-.5)*kz)}
  // Altura del terreno dibujado en un punto, para apoyar los edificios.
  const height=(x:number,z:number)=>{const u=Math.min(gw-1.001,x*(w)/step),v=Math.min(gh-1.001,z*(h)/step),i=u|0,j=v|0,p=u-i,q=v-j,a=j*gw+i,y=(k:number)=>pos[k*3+1];return (y(a)*(1-p)+y(a+1)*p)*(1-q)+(y(a+gw)*(1-p)+y(a+gw+1)*p)*q}
  const town=buildingLayer(boxes,{kx,kz,height,water:(x,z)=>{const k=Math.min(h-1,z*h|0)*w+Math.min(w-1,x*w|0);return river[k]?null:{reach:reach[k]/100,level:up(ref[k]-zero),seen:seen.reduce((s,_,i)=>s+(bits[k*4+i]===2?2**i:0),0)}}},uniforms)
  scene.add(town.group);trash.push(town)

  const tags=info.tags.map(([name,lat,lon])=>{const el=document.createElement('div');el.className='tag';el.textContent=name;stage.append(el);return {el,at:place(lat,lon,.22)}})
  const byLevel=new Uint32Array(2002);for(const v of reach)if(v<=2000)byLevel[v+1]++
  for(let i=1;i<byLevel.length;i++)byLevel[i]+=byLevel[i-1]
  return {info,scene,tags,town,stream,seen,center:place(...info.center),wide:Math.max(kx,kz),
    area:(rise:number)=>byLevel[Math.min(2001,Math.round(rise)+1)]*info.cellX*info.cellY/1e6,
    dispose(){for(const t of tags)t.el.remove();for(const t of trash)t.dispose()}}
}

export async function startRiver(){
  const stage=$('rio-stage'),load=$('rioload'),cities:City[]=await (await fetch('/ciudades.json')).json()
  const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));stage.append(renderer.domElement)
  const scene=new THREE.Scene();scene.background=new THREE.Color('#cfe0ea');scene.fog=new THREE.Fog('#cfe0ea',38,75)
  const camera=new THREE.PerspectiveCamera(42,1,.05,150),controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxPolarAngle=1.45;controls.minDistance=.5;controls.maxDistance=48
  scene.add(new THREE.HemisphereLight('#ffffff','#75856a',2.1));const sun=new THREE.DirectionalLight('#fff3df',2.2);sun.position.set(-14,20,-8);scene.add(sun)
  const uniforms={rise:{value:0},time:{value:0},tint:{value:1},lift:{value:0},image:{value:-1},diff:{value:0}},slider=$<HTMLInputElement>('slider')
  let city:Awaited<ReturnType<typeof buildCity>>|undefined,level=0,goal=0,note='',flight:{from:THREE.Vector3;to:THREE.Vector3;look:THREE.Vector3;aim:THREE.Vector3;t:number}|undefined,turn=0,today:{date:string;level:number}|undefined
  const daily=get('/sitio/datos'),bulletin=get('/sitio/estimaciones')

  function paint(){
    if(!city)return
    const rise=Math.max(0,level-city.info.reference),area=city.area(rise),width=area/city.info.riverKm
    uniforms.rise.value=rise/100;uniforms.lift.value=up(rise)
    $('level').replaceChildren(comma(level/100,2)+' m',Object.assign(document.createElement('small'),{textContent:note}))
    const s=city.seen[uniforms.image.value]
    $('area').textContent=comma(s?s.both+s.onlySatellite:area,0)+' km²';$('width').textContent=width<1?Math.round(width*100)*10+' m':comma(width,1)+' km';slider.value=String(Math.round(level))
  }
  function choose(cm:number,text:string){goal=cm;note=text;for(const b of $('presets').children)b.setAttribute('aria-pressed',String((b as HTMLElement).dataset.label===text))}
  // `image` es la fecha del satélite que se muestra; -1 es la simulación.
  function show(image:number){
    if(!city)return
    const s=city.seen[image],diff=$<HTMLInputElement>('diff').checked;uniforms.image.value=image;uniforms.diff.value=diff?1:0
    ;[...$('source').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i-1===image)))
    for(const id of ['tintrow','widthrow','modelnote'])$(id).hidden=!!s;for(const id of ['diffrow','seennote'])$(id).hidden=!s
    const rows:[string,string][]=!s?[['#1d5f8a','Cauce habitual'],['#38b6c9','Agua que se suma']]:diff?[['#1f66bf',`Coinciden: ${comma(s.both,0)} km²`],['#e62a3d',`Solo el satélite: ${comma(s.onlySatellite,0)} km²`],['#fab329',`Solo la simulación: ${comma(s.onlyModel,0)} km²`]]:[['#175485','Cauce habitual'],['#389ef2','Agua fuera del cauce']]
    if(s&&s.valid<98)rows.push(['repeating-linear-gradient(135deg,#dbe3ea 0 3px,#8fa1ae 3px 5px)','Sin dato: nubes o fuera de la imagen'])
    $('key').replaceChildren(...rows.map(([color,text])=>{const e=document.createElement('span'),i=document.createElement('i');i.style.background=color;e.append(i,text);return e}))
    const o=$('origin');o.className='stamp'+(s?'':' model');o.replaceChildren(s?'Visto por satélite':'Simulación',Object.assign(document.createElement('small'),{textContent:s?day(s.date)+' de '+s.date.slice(0,4)+', Sentinel-2':'No es una observación'}))
    $('arealabel').textContent=s?'Agua vista en la zona baja':'Superficie con agua'
    if(!s)return
    const change=today?Math.round(today.level*100)-s.level:0
    $('seennote').textContent=`Es el agua de ese día, no la de hoy.${today&&change?` Desde entonces el río ${change>0?'subió':'bajó'} ${comma(Math.abs(change)/100,2)} m.`:''} El satélite no ve el agua debajo de árboles o camalotes, y puede marcar lagunas o campos encharcados por lluvia. Solo se muestra la zona baja que el río podría alcanzar.${s.valid<98?` La imagen cubre el ${s.valid}% de la zona.`:''}`
    choose(s.level,'');note='Medido el '+day(s.date);paint()
  }
  function look(near:boolean,now=false){
    if(!city)return
    const aim=near?city.center.clone():new THREE.Vector3(-.05*city.wide,0,.05*city.wide),to=near?aim.clone().add(new THREE.Vector3(...city.info.view??[-2.1,1.7,2.3])):new THREE.Vector3(-.56,.56,.72).multiplyScalar(city.wide)
    if(now||!motion.on){camera.position.copy(to);controls.target.copy(aim);flight=undefined}else flight={from:camera.position.clone(),to,look:controls.target.clone(),aim,t:0}
  }
  async function open(id:string){
    const mine=++turn;load.textContent='Armando la ciudad…';load.hidden=false
    for(const b of $('cities').children)b.setAttribute('aria-pressed',String((b as HTMLElement).dataset.id===id))
    let next:Awaited<ReturnType<typeof buildCity>>
    try{next=await buildCity(id,stage,uniforms)}catch(e){console.error(e);if(mine===turn)load.textContent='No se pudo cargar esta ciudad.';return}
    if(mine!==turn){next.dispose();return}
    if(city){scene.remove(city.scene);city.dispose()}
    city=next;scene.add(city.scene);city.town.group.visible=$<HTMLInputElement>('buildings').checked
    const {info}=city,min=info.reference,max=min+span;slider.min=String(min);slider.max=String(max);$('low').textContent=comma(min/100,1)+' m';$('high').textContent=comma(max/100,1)+' m'
    $('check').textContent=cities.find(c=>c.id===id)!.check;$('title').textContent='El río en '+info.name;$('count').textContent=`${city.town.count.toLocaleString('es-PY')} edificios. Donde no hay una altura registrada, se estima por su tamaño. Las casas aparecen al acercarte.`
    today=undefined;$('source').replaceChildren(...['Simulación',...city.seen.map(s=>'Satélite\n'+day(s.date))].map((text,i)=>{const e=document.createElement('button');e.textContent=text;e.onclick=()=>{show(i-1);if(!i)$('presets').querySelectorAll('button')[today?1:0]?.click()};return e}))
    show(-1);const presets=[{label:'Nivel del relieve',cm:min,note:''}],[d,b]=await Promise.all([daily,bulletin]);if(mine!==turn)return
    const now=d?.data?.find((e:{id:string;level?:number})=>e.id===info.station&&e.level!=null);today=now;if(now)presets.push({label:'Medido el '+day(now.date),cm:Math.round(now.level*100),note:''})
    const port=b?.bulletin?.ports?.find((p:{id:string})=>p.id===info.station);if(port)b.bulletin.days.forEach((x:string,i:number)=>presets.push({label:'Boletín para el '+day(x),cm:port.levels[i],note:''}))
    $('presets').replaceChildren(...presets.map(p=>{const e=document.createElement('button');e.dataset.label=p.label;e.append(p.label,Object.assign(document.createElement('b'),{textContent:comma(p.cm/100,2)+' m'}));e.onclick=()=>{show(-1);choose(p.cm,p.label)};return e}))
    const first=now?presets[1]:presets[0];level=min;choose(first.cm,first.label);if(!motion.on)level=goal
    paint();look(true,true);load.hidden=true
  }
  for(const c of cities){const b=document.createElement('button');b.textContent=c.name;b.dataset.id=c.id;b.onclick=()=>void open(c.id);$('cities').append(b)}
  slider.oninput=()=>{const cm=Number(slider.value);show(-1);choose(cm,'Nivel elegido');level=goal;paint()}
  $<HTMLInputElement>('tint').onchange=e=>{uniforms.tint.value=(e.target as HTMLInputElement).checked?1:0}
  $<HTMLInputElement>('buildings').onchange=e=>{if(city)city.town.group.visible=(e.target as HTMLInputElement).checked}
  $('diff').onchange=()=>show(uniforms.image.value)
  $('near').onclick=()=>look(true);$('far').onclick=()=>look(false);controls.addEventListener('start',()=>{flight=undefined})
  const size=()=>{const {clientWidth:a,clientHeight:b}=stage;if(!a||!b)return;renderer.setSize(a,b);camera.aspect=a/b;camera.updateProjectionMatrix()}
  new ResizeObserver(size).observe(stage);size()
  const wish=new URLSearchParams(location.hash.split('?')[1]);await open(cities.find(c=>c.id===wish.get('ciudad'))?.id??cities[0].id)
  if(wish.has('zona'))look(false,true)
  if(Number(wish.get('nivel'))){slider.value=wish.get('nivel')!;choose(Number(slider.value),'Nivel elegido')}

  const wanted=city?(city as Awaited<ReturnType<typeof buildCity>>).seen.findIndex(s=>s.date===wish.get('satelite')):-1
  if(wanted>=0){$<HTMLInputElement>('diff').checked=wish.has('diferencias');show(wanted)}
  const v=new THREE.Vector3();let last=performance.now()
  const frame=(t:number)=>{
    const real=(t-last)/1000,dt=Math.min(.05,real);last=t;if(!city)return
    if(motion.on&&Math.abs(goal-level)>.5){level+=(goal-level)*Math.min(1,dt*2.2);paint()}else if(level!==goal){level=goal;paint()}
    if(motion.on)uniforms.time.value+=dt
    if(flight){flight.t=Math.min(1,flight.t+dt/1.6);const e=flight.t*flight.t*(3-2*flight.t);camera.position.lerpVectors(flight.from,flight.to,e);controls.target.lerpVectors(flight.look,flight.aim,e);if(flight.t===1)flight=undefined}
    city.stream(dt);controls.update();city.town.update(camera,real);renderer.render(scene,camera)
    const taken:[number,number,number][]=[]
    for(const {el,at} of city.tags){
      v.copy(at).project(camera);const x=(v.x+1)/2*stage.clientWidth,y=(1-v.y)/2*stage.clientHeight,half=el.textContent!.length*4+10
      const show=v.z<1&&Math.abs(v.x)<1&&Math.abs(v.y)<1&&!taken.some(([a,b,c])=>Math.abs(a-x)<c+half&&Math.abs(b-y)<26)
      el.style.visibility=show?'':'hidden';if(show)taken.push([x,y,half]);el.style.transform=`translate(${x}px,${y}px) translate(-50%,-100%)`
    }
  }
  renderer.setAnimationLoop(frame)
  return {active(on:boolean){last=performance.now();renderer.setAnimationLoop(on?frame:null)}}
}
