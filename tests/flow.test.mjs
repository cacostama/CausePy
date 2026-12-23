import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {course,flow} from '../lib/flow.ts'

test('Las flechas están sobre el río dibujado y apuntan aguas abajo',async()=>{
  const svg=await readFile('public/paraguay.svg','utf8')
  const lines=[...svg.matchAll(/<path d="([^"]*)"[^>]*#65b4eb/g)].flatMap(m=>m[1].split('M').filter(Boolean).map(s=>s.trim().split(/\s+/).map(p=>p.split(',').map(Number))))
  const distance=([x,y],[a,b],[c,d])=>{
    const l=(c-a)**2+(d-b)**2,t=l?Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/l)):0
    return Math.hypot(x-a-t*(c-a),y-b-t*(d-b))
  }
  // Rumbo general conocido de cada río en el mapa: x crece al este, y crece al sur.
  const down={'Río Paraguay':(dx,dy)=>dy>.5,'Río Paraná':(dx,dy)=>dy>.5||dx<-.5,'Río Pilcomayo':(dx,dy)=>dx>.5&&dy>0}
  assert.deepEqual(Object.keys(flow),Object.keys(down))
  for(const [river,arrows] of Object.entries(flow)){
    assert.ok(course[river])
    for(const [x,y,turn] of arrows){
      assert.ok(Math.min(...lines.flatMap(l=>l.slice(1).map((p,i)=>distance([x,y],l[i],p))))<1,river+' fuera del trazo')
      assert.ok(down[river](Math.cos(turn*Math.PI/180),Math.sin(turn*Math.PI/180)),river+' '+turn)
    }
  }
})
