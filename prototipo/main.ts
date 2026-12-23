import {startRiver} from './rio'
import {startSky} from './tiempo'

const views={rio:startRiver,tiempo:startSky} as const,started=new Map<string,{active:(on:boolean)=>void}>()
async function show(name:keyof typeof views){
  for(const b of document.querySelectorAll<HTMLButtonElement>('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===name))
  for(const id of Object.keys(views))document.getElementById(id)!.hidden=id!==name
  for(const [id,v] of started)v.active(id===name)
  if(!started.has(name)){
    started.set(name,{active(){}})
    try{started.set(name,await views[name]())}
    catch(error){console.error(error);const l=document.querySelector(`#${name} .load`);if(l)l.textContent='No se pudo cargar esta vista.'}
  }
}
for(const b of document.querySelectorAll<HTMLButtonElement>('[data-view]'))b.onclick=()=>{location.hash=b.dataset.view!;void show(b.dataset.view as keyof typeof views)}
void show(location.hash.startsWith('#tiempo')?'tiempo':'rio')
