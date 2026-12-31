// Offline lighting and lens for the trailer only. The replay still controls
// the eye position, lantern, visibility mask, hands and breakable props.
import * as T from 'three'
import { ramp } from './take.js'
import { grip, release, impact } from './performance.js'

export function filmLighting(game){
  const key=game.lantern.light
  const bounce=new T.PointLight(0xffe6c6,.18,1.45,1.25)
  const rim=new T.PointLight(0xa6cfff,.16,1.5,1.55)
  const fill=new T.HemisphereLight(0xaccbf4,0xc99564,.35)
  game.scene.add(bounce,rim,fill)

  // Keep the flame housing outside the shadow map. Cast the moving urn
  // onto the surrounding masonry as it leaves the shelf.
  key.castShadow=true
  key.shadow.mapSize.set(512,512)
  key.shadow.camera.near=.105
  key.shadow.camera.far=key.distance
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias=-.0006
  key.shadow.normalBias=.002
  key.shadow.radius=2
  const right=new T.Vector3()
  return (camera,t)=>{
    const reach=ramp(t,71.5,grip)*(1-ramp(t,release,impact))
    const fall=ramp(t,release-.09,impact+.04)*(1-ramp(t,82.4,84.06))
    const passage=1-ramp(t,71.22,73.24)
    camera.fov=83-5*reach-47*fall-8*ramp(t,83.45,85)
    // Shift the optical axis toward the falling urn without moving the tracked head.
    camera.filmOffset=-camera.getFilmWidth()*.075*fall
    camera.rotation.y-=.085*passage
    camera.rotation.x-=.065*reach+(.125+.31*ramp(t,68,71.4))*passage
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    bounce.position.copy(camera.position).addScaledVector(right,-.19-.08*fall)
    bounce.position.y-=.08+1.01*fall
    bounce.intensity=.185+.065*reach+.42*fall
    rim.position.copy(game.lantern.getWorldPosition()).addScaledVector(right,-.54)
    rim.position.z-=.16
    rim.position.y+=.21-.72*fall
    rim.intensity=.24+.15*reach+.22*fall
    fill.intensity=.44+.26*fall
    game.scene.traverseVisible(m=>{
      if(m.name==='prop_shelf_urn')m.traverse(child=>{
        if(child.isMesh)child.castShadow=true
      })
      if(m.isMesh&&m.material?.userData?.hasLanternXzFog)m.receiveShadow=true
    })
  }
}
