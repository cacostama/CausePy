import * as THREE from 'three'

// Cajas orientadas, agrupadas por zonas de 1 km. Lo alto o grande se ve siempre; las casas, solo cerca de la cámara.
// El radio en que se ven las casas se achica solo si el equipo no llega a mover la escena con fluidez.
type Site={kx:number;kz:number;height:(x:number,z:number)=>number;water:(x:number,z:number)=>{reach:number;level:number;seen:number}|null}
const exaggerate=2,root=.03
export function buildingLayer(raw:ArrayBuffer,site:Site,shared:{rise:{value:number};lift:{value:number};image:{value:number}}){
  const view=new DataView(raw),total=raw.byteLength/10,across=Math.ceil(site.kx),group=new THREE.Group(),zones=new Map<number,number[]>()
  let count=0
  for(let i=0;i<total;i++){
    const o=i*10,x=view.getUint16(o,true)/65535,z=view.getUint16(o+2,true)/65535,w=view.getUint16(o+4,true)/10,l=view.getUint16(o+6,true)/10,angle=view.getUint8(o+8)/255*Math.PI,h=view.getUint8(o+9)/2,wet=site.water(x,z)
    if(!wet)continue
    const key=h>=12||w*l>=700?-1:Math.floor(z*site.kz)*across+Math.floor(x*site.kx),base=site.height(x,z);let list=zones.get(key);if(!list)zones.set(key,list=[])
    list.push((x-.5)*site.kx,base,(z-.5)*site.kz,angle,w/1000,l/1000,h/1000*exaggerate,wet.reach,wet.level,wet.seen);count++
  }
  const box=new THREE.BoxGeometry(1,1,1).toNonIndexed(),corner:number[]=[],normal:number[]=[]
  for(let f=0;f<6;f++)if(f!==3)for(let i=0;i<6;i++){const k=f*6+i;corner.push(box.attributes.position.getX(k),box.attributes.position.getY(k)+.5,box.attributes.position.getZ(k));normal.push(box.attributes.normal.getX(k),box.attributes.normal.getY(k),box.attributes.normal.getZ(k))}
  box.dispose()
  const position=new THREE.Float32BufferAttribute(corner,3),normals=new THREE.Float32BufferAttribute(normal,3)
  const material=new THREE.ShaderMaterial({uniforms:shared,
    vertexShader:`attribute vec4 spot;attribute vec3 size;attribute vec3 wet;uniform float rise,lift,image;varying vec3 tone;varying float far;
      void main(){float c=cos(spot.w),s=sin(spot.w);vec2 q=position.xz*size.xy;vec2 g=vec2(q.x*c-q.y*s,q.x*s+q.y*c);
        float base=spot.y;bool soaked=image<0.?wet.x<=rise:mod(floor(wet.z/pow(2.,image)+.01),2.)>.5;if(soaked)base=max(base,wet.y+lift);
        vec3 p=vec3(spot.x+g.x,position.y>.5?base+size.z:base-${root},spot.z+g.y);
        vec3 n=vec3(normal.x*c-normal.z*s,normal.y,normal.x*s+normal.z*c);
        float r=fract(sin(dot(spot.xz,vec2(91.7,47.3)))*4375.5);
        vec3 roof=size.z>.0239?vec3(.80,.81,.82):mix(vec3(.70,.42,.32),vec3(.76,.71,.66),step(.55,r));
        vec3 wall=size.z>.0239?vec3(.88,.89,.90):vec3(.90,.86,.79);
        tone=(normal.y>.5?roof:wall)*(.9+.16*r)*(.62+.5*max(0.,dot(n,normalize(vec3(-.56,.8,-.32)))));
        vec4 e=modelViewMatrix*vec4(p,1.);far=-e.z;gl_Position=projectionMatrix*e;}`,
    fragmentShader:`varying vec3 tone;varying float far;void main(){gl_FragColor=vec4(mix(tone,vec3(.812,.878,.918),smoothstep(38.,75.,far)),1.);}`})
  const meshes:{mesh:THREE.Mesh;at:THREE.Vector3}[]=[],geometries:THREE.InstancedBufferGeometry[]=[]
  for(const [key,list] of zones){
    const g=new THREE.InstancedBufferGeometry(),data=new THREE.InstancedInterleavedBuffer(new Float32Array(list),10);g.setAttribute('position',position);g.setAttribute('normal',normals)
    g.setAttribute('spot',new THREE.InterleavedBufferAttribute(data,4,0));g.setAttribute('size',new THREE.InterleavedBufferAttribute(data,3,4));g.setAttribute('wet',new THREE.InterleavedBufferAttribute(data,3,7));g.instanceCount=list.length/10
    const middle=key<0?new THREE.Vector3():new THREE.Vector3(key%across+.5-site.kx/2,list[1],Math.floor(key/across)+.5-site.kz/2);g.boundingSphere=new THREE.Sphere(middle,key<0?99:1.3)
    const mesh=new THREE.Mesh(g,material);group.add(mesh);geometries.push(g);if(key>=0)meshes.push({mesh,at:middle})
  }
  let radius=6,slow=0,quick=0
  return {group,count,get radius(){return radius},
    update(camera:THREE.Camera,dt:number){
      if(dt<.5){slow=dt>1/28?slow+dt:0;quick=dt<1/50?quick+dt:0}
      if(slow>.7&&radius>1.5){radius*=.8;slow=0}else if(quick>2&&radius<9){radius*=1.1;quick=0}
      for(const {mesh,at} of meshes)mesh.visible=at.distanceTo(camera.position)<radius
    },
    dispose(){material.dispose();for(const g of geometries)g.dispose()}}
}
