import {Euler,Quaternion,Vector3,MathUtils} from 'three'

// Source seconds and metres in the physical room, before rebasing to the replay origin.
export const grip=75.63,release=80.25,impact=80.75
const smooth=MathUtils.smoothstep
function sample(t,keys){
  const i=keys.findIndex(([time])=>time>=t)
  if(i<0)return keys.at(-1).slice(1)
  if(!i)return keys[0].slice(1)
  const a=keys[i-1],b=keys[i],f=smooth(t,a[0],b[0])
  return b.slice(1).map((v,k)=>MathUtils.lerp(a[k+1],v,f))
}
export function gaze(t){
  const [yaw,pitch]=sample(t,[
    [67.5,.04,-.80],[69.35,.24,-.71],[71.85,.23,-.55],[73.95,.11,-.28],
    [75.7,.1,-.32],[77.55,.47,-.41],[79.4,.69,-.38],[80.19,.73,-.60],
    [80.83,.77,-1.35],[82.4,.74,-1.36],[84.25,.03,-.74],[85,-.06,-.73]
  ])
  return {yaw,pitch}
}
export function lean(t){
  const back=smooth(t,73.4,75.2)
  return new Vector3(-.026*back,-.066*smooth(t,79.8,81.4)+.066*smooth(t,82,84.6),.136*back)
}
export function lamp(t){
  return sample(t,[
    [67,.345,1.37,-.23],[68.75,.27,1.38,-.25],[71.32,.244,1.4,-.23],
    [73.8,.368,1.46,-.135],[75.9,.378,1.48,-.113],[77.56,.312,1.45,-.08],
    [79.7,.27,1.38,-.068],[81.3,.255,1.04,.046],[82.4,.27,1.01,.04],
    [84.46,.318,1.37,-.118],[85,.305,1.432,-.131]
  ])
}
// Reach in past the lip, clear the shelf, roll the wrist, then open the hand.
function palm(t){
  const [x,y,z,roll,turn]=sample(t,[
    [73,-.02,.92,-.13,0,-.2],[74.56,.045,1.19,-.373,-.13,-.39],
    [grip,.165,1.47,-.46,0,-.15],[75.99,.203,1.497,-.47,0,-.15],
    [76.96,.161,1.45,-.386,.04,-.07],[77.96,.075,1.394,-.335,.28,.4],
    [79.07,.041,1.46,-.348,-.16,.65],[release,.018,1.285,-.349,-.06,.58],
    [80.67,-.042,1.215,-.251,.26,.4],[82.4,-.05,1.08,-.118,0,.1],
    [85,.024,1.04,-.252,0,.08]
  ])
  return {p:new Vector3(x,y,z),q:new Quaternion().setFromEuler(new Euler(0,turn,roll,'YXZ'))}
}
export function leftHand(t,hz,origin){
  if(t<73)return
  const {p,q}=palm(t)
  const down=t>=grip&&t<release
  const velocity=p.clone().sub(palm(t-1/hz).p).multiplyScalar(hz)
  return {source:'controller',pos:p.sub(origin).toArray(),quat:q.toArray(),
    aimDir:new Vector3(0,0,-1).applyQuaternion(q).toArray(),linearVel:velocity.toArray(),
    gripDown:down,gripPressed:down&&t-1/hz<grip,gripReleased:t>=release&&t-1/hz<release,
    triggerDown:false,triggerPressed:false,triggerReleased:false}
}
