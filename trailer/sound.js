// Temporary 96 BPM score and spectator cues. Time in seconds on the same cut as the picture.
import { arrivals, starts } from './take.js'
import { trace, swap, wallStart, lesson } from './trace.js'
import { contacts } from './opening.js'
import { editTime, travel, bursts, forkTime } from './edit.js'
import { grip, release, impact } from './performance.js'
export async function soundtrack(effectsOnly=false,study=false,edit=false) {
  const {step}=await trace(study)
  const rate=48000, ctx=new OfflineAudioContext(2,rate*90,rate)
  const master=ctx.createGain(), delay=ctx.createDelay(), echo=ctx.createGain()
  delay.delayTime.value=.3125; echo.gain.value=.18
  master.connect(delay).connect(echo).connect(delay)
  echo.connect(ctx.destination);master.connect(ctx.destination)
  master.gain.setValueAtTime(.72,0);master.gain.setValueAtTime(.72,88)
  master.gain.linearRampToValueAtTime(0,89.85)
  const noise=ctx.createBuffer(1,rate*2,rate)
  let seed=5721
  const samples=noise.getChannelData(0)
  for(let i=0;i<samples.length;i++){
    seed=Math.imul(seed,1664525)+1013904223>>>0
    samples[i]=seed/2147483648-1
  }
  // Short, diffuse room reflections without a rhythmic echo on footsteps.
  const room=ctx.createGain(), air=ctx.createConvolver(), wet=ctx.createGain()
  const impulse=ctx.createBuffer(2,rate*.6,rate)
  for(let ch=0;ch<2;ch++){
    const tail=impulse.getChannelData(ch)
    for(let i=700;i<tail.length;i++)tail[i]=samples[i+ch*tail.length]*Math.exp(-11*i/rate)
  }
  air.buffer=impulse
  room.gain.value=.72
  wet.gain.value=.22
  room.connect(ctx.destination)
  room.connect(air).connect(wet).connect(ctx.destination)
  function voice(time,...params){
    const t=edit?editTime(time):time
    if(t!==null)emit(t,...params)
  }
  function emit(t,hz,vol,attack,decay,pan=0,hiss=false,end=hz){
    const src=hiss?ctx.createBufferSource():ctx.createOscillator()
    const gain=ctx.createGain(), stereo=ctx.createStereoPanner()
    stereo.pan.value=pan
    gain.gain.setValueAtTime(0,t)
    gain.gain.linearRampToValueAtTime(vol,t+attack)
    gain.gain.exponentialRampToValueAtTime(.00001,t+attack+decay)
    if(hiss){
      const filter=ctx.createBiquadFilter()
      filter.type='bandpass';filter.frequency.value=hz
      src.buffer=noise;src.connect(filter).connect(gain)
    }else{
      src.frequency.setValueAtTime(hz,t)
      src.frequency.exponentialRampToValueAtTime(end,t+attack+decay)
      src.connect(gain)
    }
    gain.connect(stereo).connect(t<(edit?65:52.5)?room:master)
    if(hiss&&(edit||t<52.5)){
      src.loop=true
      src.start(t,t%2)
    }else src.start(t)
    src.stop(t+attack+decay+.01)
  }
  const freq=n=>440*2**((n-69)/12)
  function key(t,n,level,pan){
    if(t<12){
      // Paired strings with a soft hammer attack and faster upper-partial decay.
      for(const [ratio,amp,len] of [[1,.68,3.8],[1.0016,.34,3.2],[2.001,.32,1.8],
        [3.005,.14,1.15],[4.011,.052,.74],[5.024,.033,.42]])
        voice(t,freq(n)*ratio,level*amp,.007,len,pan)
      voice(t,780,level*.29,.004,.12,pan,true)
      voice(t,175,level*.14,.009,.22,pan,true)
      return
    }
    for(const [ratio,amp,len] of [[1,1,2.1],[2.003,.29,.88],[3.008,.1,.38],[.998,.33,1.9]])
      voice(t,freq(n)*ratio,level*amp,.014,len,pan)
    voice(t,1200,level*.12,.008,.06,pan,true)
  }
  if(!effectsOnly){
    const chords=[[38,57,64,65],[34,53,60,62],[41,57,60,67],[36,55,62,64]]
    for(let bar=0;bar<34;bar++){
      const t=bar*2.5, notes=chords[Math.floor(bar/2)%4]
      if(bar%2===0)notes.forEach((note,i)=>{
        const pitch=freq(note-(bar>=28&&i>0?12:0))
        voice(t,pitch,i?.029:t<12?.054:.09,1.35,6.6,(i-1.5)*.32,false,pitch*1.004)
      })
      if(bar>=4&&bar<27&&![7,8,18,19,22,23,24].includes(bar)){
        for(const [j,n] of [1,3,2,3].entries())
          key(t+j*.625,notes[n]+(j===1?12:0),j===0?.049:.025,(j-1)*.24)
      }
    }
    for(const t of [1.25,18.75,57.5,85]){
      const notes=[69,76,74,t===57.5?70:65]
      notes.forEach((n,i)=>key(t+[0,.625,.9375,1.875][i],n,t<12?[.094,.079,.065,.084][i]:.115,i*.18-.3))
    }
    key(4.44,57,.048,-.18)
    key(4.49,64,.041,.14)
    key(5.625,69,.035,.23)
  }
  // Quiet fabric and air under the title, fading with the furnished room.
  for(const [t,pan] of [[0,-.55],[.17,.54],[3.62,-.42],[4.17,.5]]){
    voice(t,510,.003,1.4,6,pan,true)
    voice(t,1450,.001,1.6,5.7,pan,true)
  }
  voice(.16,1120,.01,.18,.38,.08,true)
  voice(.55,490,.065,.003,.121,.11,false,334)
  voice(.55,2420,.058,.002,.075,.11,true)
  voice(1.02,810,.009,.12,.43,.09,true)
  // Quiet air in the player panel. Keep the look toward the niche free of cues.
  for(let i=0;i<11;i++){
    const t=12.6+3.7*i
    voice(t,460,.005,1.52,6,.39,true)
    voice(t,1030,.002,1.7,5,.57,true)
  }
  voice(12.88,630,.035,1.18,1.96,.5,true)
  voice(15.05,392,.021,.01,.58,.36)
  const outline=study?lesson.outline:21.52
  voice(outline+.02,1620,.019,.54,.67,-.38,true)
  voice(outline+.84,880,.028,.004,.46,-.38)
  voice(outline+.84,1320,.01,.005,.38,-.38)
  if(study){
    voice(lesson.lower,412,.062,.61,1.25,-.68,true)
    for(const [i,pitch] of [784,587].entries()){
      const seat=lesson.lower+swap.duration+i*lesson.stagger
      voice(seat,pitch,.038,.003,.36,-.68)
      voice(seat,1170,.069,.004,.12,-.68,true)
      voice(seat,177,.041,.009,.21,-.68,false,86)
    }
  }
  // Each straight move plants the first foot at its midpoint and the second on arrival.
  const steps=starts.slice(0,16).flatMap((start,i)=>[(start+arrivals[i+1])/2,arrivals[i+1]])
  steps.splice(6,0,26.75,27.5)
  for(const [i,t] of steps.entries()){
    const pan=i%2?.43:.22
    const weight=i===6||i===7?.49:i%2?.87:1
    voice(t-.08,1190,.015*weight,.06,.17,pan,true)
    voice(t,182,.053*weight,.009,.29,pan,false,77)
    voice(t,520,.135*weight,.009,.22,pan,true)
    voice(t+.017,935,.037*weight,.015,.24,pan,true)
  }
  for(const [i,t] of [...contacts,...arrivals.slice(1)].entries()){
    if(t>=16&&t<=52)continue
    if(i<contacts.length){
      const strength=[1,.94,.55,.39][i],pan=i%2?-.12:.01
      voice(t-.084,1530,.019*strength,.058,.17,pan,true)
      voice(t,158,.066*strength,.013,.26,pan,false,77)
      voice(t,365,.19*strength,.015,.29,pan,true)
      voice(t+.027,917,.036*strength,.024,.26,pan,true)
    }else{
      voice(t,126,.13,.009,.29,i%2?.1:-.1,false,43)
      voice(t,430,.18,.012,.16,0,true)
    }
  }
  for(const [i,t] of [7.88,8.21].entries()){
    const pan=i?.27:-.12
    voice(t-.44,2160,.019,.34,.21,pan,true)
    voice(t,1319+i*441,.042,.002,.36,pan)
    voice(t,3300,.067,.002,.054,pan,true)
  }
  for(const [i,t] of [10.18,10.51,10.86,11.24].entries()){
    const pan=[-.31,.05,.31,-.09][i],pitch=[587,740,880,440][i]
    voice(t-.29,490,.078,.23,.47,pan,true)
    voice(t,pitch,.044,.003,.44,pan)
    voice(t,pitch*2.71,.018,.002,.18,pan)
    voice(t,1120,.102,.004,.11,pan,true)
    voice(t,213,.047,.006,.24,pan,false,98)
  }
  // Keep the model on the left and the player's footfalls on the right.
  voice(30.42,1440,.016,.43,.75,-.24,true)
  voice(step.at,1124,.032,.004,.39,-.24)
  voice(step.at,2080,.048,.006,.12,-.24,true)
  voice(44.2,1760,.012,.014,.61,-.32)
  for(const [solid,y,pitch,pan] of [[true,0,523,-.26],[false,1,784,-.39]]){
    const seat=wallStart(y,solid)+swap.duration
    const start=solid?swap.close:swap.open
    voice(start,388,.089,(seat-start)*.68,1.36,pan,true)
    voice(seat-.19,985,.03,.13,.26,pan,true)
    voice(seat,176,.069,.005,.28,pan,false,81)
    voice(seat,pitch,.054,.003,.43,pan)
    voice(seat,pitch*2.71,.016,.002,.2,pan)
    voice(seat,1380,.096,.003,.114,pan,true)
  }
  voice(60.5,632,.078,.002,.29,-.35)
  voice(60.5,632*1.63,.036,.001,.12,-.35)
  voice(60.5,1600,.11,.001,.06,-.35,true)
  voice(8.42,350,.115,.76,1.55,-.12,true)
  for(const t of [65.9,84.2])voice(t,250,.22,.59,1.1,-.25,true)
  voice(67.5,95,.21,.03,3,0,false,32)
  for(const t of [68,71,74,78,82])voice(t,120,.21,.72,1.24,.15,true)
  if(edit){
    // Editorial effects use cut time. Keep mechanical sounds separate from music.
    const click=(t,pan,level=1)=>{
      emit(t,1240,.056*level,.002,.081,pan,true)
      emit(t,447,.027*level,.004,.137,pan,false,263)
      emit(t,2090,.011*level,.001,.23,pan)
    }
    for(const t of [42.12,52.07,60.09,63.58]){
      emit(t,425,.037,.47,.95,.18,true)
      emit(t+.12,120,.065,.32,1.23,-.16,true)
    }
    // Trace the route with small material sounds, accenting the bends.
    click(travel.begin,.23,.7)
    for(let i=1;i<=18;i++){
      const u=.5-Math.sin(Math.asin(1-i/9)/3)
      const at=travel.begin+(travel.end-travel.begin)*u
      const pan=.21+.25*Math.sin(i*.39)
      emit(at,760+(i%5)*137,.037,.004,.119,pan,true)
      emit(at,215+(i%3)*33,.012,.007,.13,pan,false,126)
      if([1,6,10,15].includes(i))click(at,pan,.51)
    }
    emit(44.25,218,.049,1.94,3.8,.11,true)
    emit(46.43,510,.024,1.6,2.1,.42,true)
    click(travel.end,.24,1.2)
    emit(travel.end,790,.025,.5,.7,.25,true)
    emit(49.4,642,.034,.003,1.05,.21)
    emit(49.4,1584,.012,.002,.68,.21)
    emit(49.4,202,.061,.012,.44,.21,false,87)
    click(53.35,.27,.87)
    // Paired attacks widen and merge into one sweep as the tree fills the frame.
    for(const depth of bursts.keys()){
      const at=forkTime(depth)
      for(const side of [-1,1]){
        const pan=side*(.22+.087*depth)
        const start=at+.027*side
        emit(start-.17,670+175*depth,.018,.12,.43,pan,true)
        emit(start,1360+depth*47+side*40,.035,.005,.12,pan,true)
        emit(start,487+side*18+depth*58,.017,.003,.29,pan)
      }
    }
    emit(55.87,320,.047,2.35,2.13,-.31,true)
    emit(56.55,592,.041,1.86,1.7,.32,true)
    for(let i=0;i<16;i++)emit(58.86+i*.041,2050+93*i,.014,.032,.17,i/9-.83,true)
    for(const [i,t] of [60.91,61.12,61.42,61.76,61.97,62.14].entries())click(t,.18+.12*(i%2),.48)
    emit(61.97,848,.025,.003,.73,.32)
    emit(63.18,205,.069,1.23,1.96,.07,true)
    for(const t of [65.5,66.34,67.5,68.5,69.5,70.5,71.5]){
      emit(t,118,.071,.013,.37,.09,false,48)
      emit(t,343,.135,.009,.29,.12,true)
    }
    for(const t of [65,69.42,73.2,76.94,80.8]){
      emit(t,275,.031,1.45,5.1,-.38,true)
      emit(t,520,.012,1.6,4.6,.47,true)
    }
    for(const t of [66.14,69.6,72.71,75.2,77.52,80.8,81.85]){
      emit(t,2100,.048,.062,.36,.33,true)
      emit(t+.07,968,.019,.003,.48,.33)
    }
    // Glove, shelf scrape and the brief hollow resonance of lifting the urn.
    voice(grip-.38,730,.026,.29,.46,-.32,true)
    voice(grip,335,.042,.006,.26,-.18,false,156)
    voice(grip+.008,860,.066,.028,.29,-.16,true)
    voice(grip+.035,512,.021,.005,.54,-.17)
    voice(76.4,536,.034,.31,.52,-.19,true)
    voice(78.13,720,.016,.25,.47,-.27,true)
    voice(release-.08,1200,.024,.07,.29,-.32,true)
    const hit=editTime(impact)
    // Natural pitch at contact. Scatter the later shard and coin strikes across the stereo field.
    emit(hit,163,.112,.004,.39,-.1,false,61)
    emit(hit,527,.15,.003,.25,-.13,true)
    emit(hit+.004,2430,.105,.003,.18,-.08,true)
    for(const [i,pitch] of [387,681,1120,1883,3027].entries()){
      emit(hit+i*.002,pitch,.034/(1+i*.36),.002,.38-i*.038,-.12)
    }
    for(let i=0;i<34;i++){
      const t=hit+.016+.95*(i/34)**1.64,pan=-.12+.55*Math.sin(2.4*i)
      const f=1-i/38
      emit(t,1100+(i*913)%2800,.061*f,.001,.1,pan,true)
      emit(t+.002,660+(i*729)%1567,.019*f,.002,.18,pan)
    }
    for(const [i,delay] of [.24,.43,.57,.68,.76,.82].entries()){
      const pan=i%2?.14:-.31
      emit(hit+delay,2470+44*i,.015*(1-i*.116),.001,.37,pan)
      emit(hit+delay,3905+58*i,.008*(1-i*.116),.002,.16,pan)
    }
    // Carry the lantern's ring into the daylight. Repeat the visor touch from the opening.
    emit(82.02,278,.074,.5,1.52,.08,true)
    emit(82.32,893,.024,.18,2.16,.11)
    emit(82.46,1788,.009,.052,1.79,-.08)
    emit(83.4,482,.025,1.17,3.8,.07,true)
    emit(84.75,1120,.01,.28,.59,.19,true)
    emit(85.43,490,.037,.003,.13,.19,false,334)
    emit(85.43,2420,.036,.002,.075,.19,true)
  }
  const audio=await ctx.startRendering()
  const data=new ArrayBuffer(44+audio.length*4), view=new DataView(data)
  const tag=(i,s)=>[...s].forEach((ch,j)=>view.setUint8(i+j,ch.charCodeAt(0)))
  tag(0,'RIFF');tag(8,'WAVEfmt ');tag(36,'data')
  for(const [i,n] of [[4,data.byteLength-8],[16,16],[24,rate],[28,rate*4],[40,data.byteLength-44]])
    view.setUint32(i,n,true)
  for(const [i,n] of [[20,1],[22,2],[32,4],[34,16]])view.setUint16(i,n,true)
  for(let ch=0;ch<2;ch++){
    const channel=audio.getChannelData(ch)
    for(let i=0;i<audio.length;i++)view.setInt16(44+4*i+2*ch,32767*Math.tanh(channel[i]),true)
  }
  return data
}
