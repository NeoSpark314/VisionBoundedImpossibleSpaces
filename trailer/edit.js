export const travel={begin:43.45,end:48.6}
export const bursts=[54.1,55.06,55.91,56.6,57.16,57.62,58.01,58.34]
export const forkTime=depth=>bursts[depth]+.91-.068*depth
// [edit in, edit out, source in, source out]. Gaps cut along forward looks.
export const clips=[
  [0,12.5,0,12.5],[12.5,22.5,12.5,25.25],[22.5,30,25.25,35],
  [30,32.5,35,38.3],[32.5,34,42.4,44.55],[34,37.75,44.55,50.7],
  [37.75,39.5,55,58],[39.5,42.5,58,62.9],
  // Half speed on the physical drop, then shorten the still look at the floor.
  [65,77.75,67.5,80.25],[77.75,79.25,80.25,81],[79.25,79.9,81,82.4],
  [79.9,82.5,82.4,85],[82.5,90,85,90]
]
export function sourceTime(t){
  for(const [a,b,x,y] of clips)if(t>=a&&t<b)return x+(y-x)*(t-a)/(b-a)
  return null
}
export function editTime(t){
  for(const [a,b,x,y] of clips)if(t>=x&&t<y)return a+(b-a)*(t-x)/(y-x)
  return null
}
