import * as T from 'three'
import { pose, ramp, replay, hz } from './take.js'
import { model } from './model.js'
import { trace, lesson } from './trace.js'
import { soundtrack } from './sound.js'
import { integrator, still } from './studio.js'
import { dimensions } from './opening.js'
import { sourceTime } from './edit.js'
import { research } from './research.js'
import { filmLighting } from './gameplay.js'
import { homecoming, glow } from './home.js'

const el=id=>document.getElementById(id)
const status=el('status'),screen=el('screen'),ctx=screen.getContext('2d')
const query=new URLSearchParams(location.search)
const edit=query.has('animatic')
const batch=query.has('batch')
const shots=edit?[[0,'The room'],[12.5,'Vision'],[17.5,'First visit'],[20.5,'Hidden walls'],
  [27,'Overlap'],[30,'Junction'],[34,'Rebuild'],[39.5,'Return'],[42.5,'Unfold'],
  [52.5,'Junction'],[56.5,'Branches'],[60.5,'Rooms'],[65,'Dungeon'],[74,'Chamber'],[82.5,'Home']]
  :[[0,'The room'],[6,'Scale'],[13,'Assembly'],[19,'First visit'],[21,'Niche'],[30,'Overlap'],[36,'Junction'],[44,'Hidden'],[46.7,'Close'],[48.5,'Open'],[53,'Return'],[58,'Wall'],[61,'Passage'],[68,'Dungeon'],[78,'Chamber'],[86,'Home']]
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
let view,game,steps,tick=-1,playing=false,version=0,loading,diagram,home
const width=Number(query.get('width'))||960
const height=width*9/16
screen.width=width;screen.height=height
renderer.setSize(width,height,false)
const accumulate=integrator(renderer)
const lightingSamples=Number(query.get('lights'))||(batch?32:4)
const camera=new T.PerspectiveCamera(76,16/9,.05,40)
function render(scene,cam,x,w){
  if(w<2)return
  const full=Math.max(w,Math.round(width*.42))
  if(cam.isPerspectiveCamera){cam.aspect=full/height;cam.updateProjectionMatrix()}
  renderer.setViewport(0,0,full,height)
  renderer.render(scene,cam)
  ctx.drawImage(renderer.domElement,Math.floor((full-w)/2),0,w,height,x,0,w,height)
}
function words(text,x,y,size,color='#172f50',align='center'){
  ctx.font='600 '+size+'px "Segoe UI",sans-serif';ctx.fillStyle=color;ctx.textAlign=align
  ctx.fillText(text,x,y)
}
// Project the guard's entire box onto the rug. The boundary stays put during a glance.
function boundary(t,w){
  const start=edit?lesson.outline:21.52
  if(t<start||t>=65)return
  const tiles=view.protectedTiles(t)
  const xs=tiles.map(([x])=>x),ys=tiles.map(([,y])=>y)
  const corner=(x,y)=>{
    const p=new T.Vector3((x-3)*.5,.04,(3-y)*.5).project(view.plan)
    return [(1+p.x)*w/2,(1-p.y)*height/2]
  }
  const [x,y]=corner(Math.min(...xs),Math.max(...ys)+1)
  const [right,bottom]=corner(Math.max(...xs)+1,Math.min(...ys))
  const reveal=ramp(t,start,start+.85)
  // Keep the brass landmark visible where the box meets the rug border.
  const [mx,my]=corner(3.5,.02)
  ctx.save()
  if(edit){
    ctx.save()
    // A translucent cool glaze keeps the changing architecture legible to the audience.
    const fade=reveal*(1-ramp(t,63,64))
    const [left,top]=corner(0,6),[end,base]=corner(6,0)
    const tint=ctx.createLinearGradient(left,top,end,base)
    tint.addColorStop(0,'#527798')
    tint.addColorStop(1,'#19395c')
    ctx.fillStyle=tint
    ctx.globalAlpha=fade*(.51-.18*ramp(t,42,45))
    ctx.beginPath()
    ctx.rect(left,top,end-left,base-top)
    ctx.moveTo(mx+22*width/1920,my)
    ctx.arc(mx,my,22*width/1920,0,Math.PI*2)
    ctx.clip('evenodd')
    ctx.fillRect(left,top,end-left,y-top)
    ctx.fillRect(left,bottom,end-left,base-bottom)
    ctx.fillRect(left,y,x-left,bottom-y)
    ctx.fillRect(right,y,end-right,bottom-y)
    ctx.restore()
    // A soft travelling reflection draws the eye without adding a second boundary.
    const light=ramp(t,22.28,23.04)*(1-ramp(t,24.27,24.88))
    if(light){
      const [cx,cy]=corner(.5,1.52-ramp(t,23.05,24.2))
      const r=(end-left)*.245
      const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,r)
      glow.addColorStop(0,'#fff6d5bd')
      glow.addColorStop(1,'#fffae000')
      ctx.globalAlpha=light
      ctx.fillStyle=glow
      ctx.fillRect(left,top,end-left,base-top)
    }
  }
  // Briefly catch the light on the fixed landmark before the wall change.
  const glint=ramp(t,43.32,44.22)*(1-ramp(t,44.22,45.21))
  if(glint){
    const r=width/1920*(24+glint*37)
    const halo=ctx.createRadialGradient(mx,my,0,mx,my,r)
    halo.addColorStop(0,'#fffef1')
    halo.addColorStop(.31,'#ffde87b0')
    halo.addColorStop(1,'#ffb93700')
    ctx.globalAlpha=glint
    ctx.fillStyle=halo
    ctx.fillRect(mx-r,my-r,2*r,2*r)
  }
  ctx.beginPath()
  ctx.rect(0,0,w,height)
  ctx.moveTo(mx+22*width/1920,my)
  ctx.arc(mx,my,22*width/1920,0,Math.PI*2)
  ctx.clip('evenodd')
  ctx.globalAlpha=ramp(t,start,start+.36)*(1-ramp(t,64,65))
  ctx.fillStyle='rgba(255,176,35,'+(.14*reveal)+')'
  ctx.fillRect(x,y,right-x,bottom-y)
  if(t>30&&t<34.95){
    const {at,overlap,before,after}=view.step
    const scale=width/1920
    const shared=new Set(overlap.map(String))
    for(const [a,b] of [...before,...after]){
      if(shared.has([a,b].join()))continue
      const entering=after.some(([u,v])=>a===u&&b===v)
      const alpha=entering?ramp(t,at,at+.24)*(1-ramp(t,at+.24,at+.94))
        :ramp(t,at-.33,at)*(1-ramp(t,at,at+.43))
      const [left,top]=corner(a,b+1),[right,bottom]=corner(a+1,b)
      ctx.save()
      ctx.globalAlpha=alpha
      ctx.beginPath()
      ctx.roundRect(left+7*scale,top+7*scale,right-left-14*scale,bottom-top-14*scale,10*scale)
      ctx.fillStyle=entering?'#fff5b798':'#ffe6ad46'
      ctx.fill()
      ctx.strokeStyle=entering?'#fffcdd':'#e4ad52'
      ctx.lineWidth=6*scale
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.beginPath()
  ctx.roundRect(x,y,right-x,bottom-y,10*width/1920)
  const length=2*(right-x+bottom-y)
  ctx.setLineDash([length*reveal,length])
  ctx.lineCap='round'
  ctx.strokeStyle='#fff7e2'
  ctx.lineWidth=12*width/1920
  ctx.stroke()
  ctx.strokeStyle='#d8850c'
  ctx.lineWidth=8*width/1920
  ctx.stroke()
  ctx.restore()
}
// Text positions use a 1920 × 1080 reference frame throughout the cut.
function plate(text,x,y,size,accent=false){
  ctx.font='600 '+size+'px "Segoe UI",sans-serif'
  const w=Math.ceil(ctx.measureText(text).width)+64,h=size+36
  ctx.fillStyle='#132b4df5'
  ctx.fillRect(x-w/2,y-h/2,w,h)
  if(accent){
    ctx.fillStyle='#efb449'
    ctx.fillRect(x-w/2,y-h/2,7,h)
  }
  words(text,x,y+size*.34,size,'#fff')
}

const releaseYear=2026
function graphics(t,split,time=t){
  ctx.save();ctx.scale(width/1920,width/1920)
  if(edit&&time>=85.55&&!query.has('still')){
    ctx.globalAlpha=ramp(time,85.55,86.08)
    const x=100
    words('Vision-Bounded',x,414,71,'#314768','left')
    words('Impossible Spaces',x,495,71,'#142f50','left')
    words('Holger Dammertz · '+releaseYear,x,602,43,'#314768','left')
    words('holger.dammertz.org/VisionBoundedImpossibleSpaces/',x,670,32,'#142f50','left')
  }else if(t>4&&t<7.36 || t>=88){
    const end=t>=88
    ctx.globalAlpha=end?(query.has('still')?1:ramp(t,88,88.8)):ramp(t,4.04,4.76)*(1-ramp(t,6.54,7.23))
    const x=100,y=(edit&&!end?419:465)+16*(1-ctx.globalAlpha)
    words('Vision-Bounded',x,y,66,'#314768','left')
    words('Impossible Spaces',x,y+76,66,'#142f50','left')
    if(edit&&!end){
      ctx.fillStyle='#b87316';ctx.fillRect(x+2,y+117,80,6)
      words('One physical spot.',x,y+190,43,'#314768','left')
      words('Two places in VR.',x,y+242,43,'#314768','left')
    }
  }
  if(t>=68&&t<72){
    ctx.globalAlpha=ramp(t,68,68.5)*(1-ramp(t,71.5,72))
    plate('VR prototype  ·  Impossible Descent',444,967,39,true)
  }
  if(split>0&&split<1){
    const edge=1920*split
    ctx.fillStyle='#f9f8f2';ctx.fillRect(edge-3,0,6,1080)
    if(split<.8&&split>.48) {
      ctx.globalAlpha=ramp(t,14.7,15.46)*(1-ramp(t,63,64))
      plate('Physical space',edge/2,69,38)
      plate('Player view',(edge+1920)/2,69,38)
    }
  }
  // These cues use replay seconds, including the cut across the hidden swap.
  const cues=[
    [15.15,18.95,edit?'Fog or a lantern can limit visibility.':null],
    [edit?18.95:22.5,edit?22:26,edit?'Gold outlines the vision bound.':'Visible tiles stay fixed.'],
    [22,edit?26.4:25.75,edit?'Walls beyond it can change.':null],
    [29.3,34.9,'Six tiles stay fixed during this step.'],
    [37.5,42.5,edit?null:'Space beyond it can change.'],
    [44.55,49.8,edit?'The passage changes out of sight.':null],
    [55,edit?59.35:58.4,'Same tile.'],
    [edit?59.35:60.2,edit?62.2:63.8,'New passage.']
  ]
  for(const [a,b,s] of cues){
    if(!s||t<a||t>b)continue
    ctx.globalAlpha=ramp(t,a,a+.32)*(1-ramp(t,b-.32,b))
    plate(s,960*split,1002,43,true)
  }
  ctx.restore()
}

async function draw(frame){
  const token=++version,time=frame/60,t=edit?sourceTime(time):time
  if(home)home.root.visible=false
  if(t===null){
    diagram??=research(ctx,renderer,accumulate,lightingSamples)
    if(time<43.36){
      view.set(62.9,pose(62.9),width/height)
      view.furniture.visible=false
      accumulate(view.scene,view.plan,view.moveLight,lightingSamples)
      ctx.drawImage(renderer.domElement,0,0)
      ctx.globalAlpha=ramp(time,42.5,43.36)
    }
    diagram(time)
    ctx.globalAlpha=1
    el('seek').value=frame;el('clock').value=time.toFixed(2)+' s'
    status.textContent='Frame '+frame+' / 5400'
    return
  }
  const p=pose(t)
  const split=t>=85?1:edit&&time>=64?0:1-.42*T.MathUtils.smootherstep(t,12.58,15.32)-.58*ramp(t,64,67.5)
    +(edit?.42*ramp(time,41.45,42.5)*(1-ramp(time,43,44)):0)
  const edge=Math.round(width*split)
  if(t>=67.5&&t<85){
    renderer.toneMapping=T.ACESFilmicToneMapping
    renderer.toneMappingExposure=edit?1.04:1.05
    const target=Math.round((t-16)*hz)
    if(!game||tick>target||loading){
      if(!loading){
        game?.dispose()
        status.textContent='Preparing game replay…'
        loading=replay(renderer).then(result=>{
          game=result;steps=game.steps();tick=-1
          if(edit)game.lightShot=filmLighting(game)
        }).finally(()=>{loading=undefined})
      }
      await loading
      if(token!==version)return
    }
    while(tick<target){
      steps.next();tick++
      if(tick%600===0&&!batch)await new Promise(r=>setTimeout(r,0))
      if(token!==version)return
    }
    camera.position.set((p.x-2.5)*.5,1.58+p.bob,(2.5-p.y)*.5)
    camera.rotation.set(p.pitch,p.yaw,0,'YXZ')
    if(edit)game.lightShot(camera,t)
    else camera.fov=76
    render(game.scene,camera,0,width)
    if(edit)glow(ctx,game.lantern.getWorldPosition(),camera,time)
  } else if(edit&&t>=85){
    renderer.toneMapping=T.NoToneMapping
    renderer.toneMappingExposure=1
    home??=homecoming(view.scene)
    view.set(t,p,width/height)
    view.walking.visible=false
    view.furniture.visible=true
    home.root.visible=true
    home.set(time,width/height)
    accumulate(view.scene,home.camera,view.moveLight,lightingSamples)
    ctx.drawImage(renderer.domElement,0,0)
    glow(ctx,home.lantern.getWorldPosition(new T.Vector3()),home.camera,time)
  } else {
    renderer.toneMapping=T.NoToneMapping
    renderer.toneMappingExposure=1
    // Let the player view wipe over a fixed-size model as it expands.
    const modelWidth=Math.max(edge,Math.round(width*.58))
    view.set(t,p,modelWidth/height)
    const fade=view.roomFade(t)
    for(const furnished of [true,false]){
      if(furnished?fade===1:fade===0)continue
      view.furniture.visible=furnished
      accumulate(view.scene,view.plan,view.moveLight,lightingSamples,0,modelWidth)
      ctx.globalAlpha=furnished?1:fade
      ctx.drawImage(renderer.domElement,0,0,modelWidth,height)
    }
    ctx.globalAlpha=1
    dimensions(ctx,view.plan,t)
    if(!edit||time<41.6)boundary(t,modelWidth)
    if(edit){
      const mist=ramp(t,15.4,16.9)*(1-ramp(t,18.75,20))
      view.eyes.fog.near=.27-.09*mist
      view.eyes.fog.far=.711-.23*mist
      view.eyes.fog.color.setHex(0x52667c).lerp(new T.Color(0x91a6b8),mist)
    }
    render(view.eyes,view.pov,edge,width-edge)
  }
  graphics(t,t>=85?1:split,time)
  if(edit&&time>=65&&time<65.34){
    // Keep the doorway in view while the lantern replaces the tabletop light.
    diagram??=research(ctx,renderer,accumulate,lightingSamples)
    ctx.save()
    ctx.globalAlpha=1-ramp(time,65,65.34)
    diagram(time)
    ctx.restore()
  }
  el('seek').value=frame;el('clock').value=time.toFixed(2)+' s'
  status.textContent='Frame '+frame+' / 5400'
}
async function sheet(){
  const first=Number(query.get('start')||0),end=Number(query.get('end')||5400)
  const samples=Array.from({length:16},(_,i)=>Math.floor(first+(i+.5)*(end-first)/16))
  const out=document.createElement('canvas');out.width=1600;out.height=900
  const g=out.getContext('2d')
  const cols=4,w=out.width/cols,h=out.height/cols
  for(const [i,frame] of samples.entries()){
    await draw(frame)
    const x=i%cols*w,y=Math.floor(i/cols)*h
    g.drawImage(screen,x,y,w,h)
    g.fillStyle='#132b4d';g.fillRect(x+351,y+204,48,20)
    g.fillStyle='#fff';g.font='12px monospace';g.fillText((frame/60).toFixed(2)+'s',x+356,y+218)
  }
  return out
}
function stop(){playing=false;el('play').textContent='Play'}
async function start(){
  if(batch){
    const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info')
    const body=gl.getParameter(info?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)
    await fetch('/renderer',{method:'POST',body})
  }
  if(query.has('still')){
    await still(renderer,query.get('still'),query.get('actor')||'arc',Number(query.get('samples'))||128)
    ctx.drawImage(renderer.domElement,0,0)
    if(query.get('still')==='title')graphics(88,1)
    if(batch){
      await send(screen)
      await fetch('/done',{method:'POST'})
    }
    status.textContent='Studio • '+query.get('still')
    document.querySelector('footer').hidden=true
    return
  }
  if(['guide','effects'].includes(batchMode())){
    const body=await soundtrack(batchMode()==='effects',edit,edit)
    await fetch('/frame',{method:'POST',body})
    await fetch('/done',{method:'POST'})
    return
  }
  const data=await trace(edit)
  view=model(data)
  if(batch){
    if(batchMode()==='sheet')await send(await sheet())
    else {
      const start=Number(query.get('start')),end=Number(query.get('end')),stride=Number(query.get('stride'))||1
      for(let f=start;f<end;f+=stride){
        await draw(f)
        await send(screen,(f-start)/stride)
      }
    }
    await fetch('/done',{method:'POST'});return
  }
  for(const [t,name] of shots)el('shot').add(new Option(name,t))
  el('shot').onchange=e=>{stop();draw(+e.target.value*60)}
  el('seek').oninput=e=>{stop();draw(+e.target.value)}
  el('sheet').onclick=async()=>{
    stop()
    const saved=+el('seek').value
    el('sheet').disabled=true
    try {
      const link=document.createElement('a');link.download='review.png'
      link.href=(await sheet()).toDataURL();link.click()
      await draw(saved)
    } finally {el('sheet').disabled=false}
  }
  el('play').onclick=async()=>{
    if(playing)return stop()
    playing=true;el('play').textContent='Pause'
    let start=performance.now()
    const offset=+el('seek').value%5399
    while(playing){
      const before=performance.now()
      const f=Math.min(5399,offset+Math.round(.06*(before-start)))
      await draw(f)
      // Avoid skipping the doorway cut while the game scene warms up.
      if(performance.now()-before>120)start+=performance.now()-before
      if(f===5399)stop()
      await new Promise(requestAnimationFrame)
    }
  }
  window.onkeydown=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();stop();draw(T.MathUtils.clamp(+el('seek').value+(e.key==='ArrowRight'?1:-1),0,5399))
    }
  }
  await draw(0)
}
const batchMode=()=>query.get('batch')
async function send(c,index=0){
  const blob=await new Promise(r=>c.toBlob(r,'image/png'))
  const body=await blob.arrayBuffer()
  // Retry the same PNG if a loopback connection resets after the disk write.
  for(let attempt=0;;attempt++){
    try{
      const res=await fetch('/frame',{method:'POST',body,headers:{'X-Frame-Index':String(index)}})
      if(!res.ok)throw Error('Export failed: '+res.status)
      return
    }catch(error){
      if(attempt>=3||!(error instanceof TypeError))throw error
      await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)))
    }
  }
}
start().catch(e=>{status.textContent=e.message;console.error(e);if(batch)fetch('/error',{method:'POST',body:String(e.stack)})})
