import * as THREE from "three";
import type { ExpeditionTotals } from "../core/expeditionTotals.js";

/** One reusable transparent layer over physical slate. The relief is baked on redraw. */
export class TabletInscription {
  private readonly canvas = document.createElement("canvas");
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(.292,.38),
    new THREE.MeshBasicMaterial({map:this.texture, transparent:true, depthWrite:false, fog:false}));

  constructor() {
    this.canvas.width = 600;
    this.canvas.height = 780;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  draw(totals: ExpeditionTotals) {
    const c = this.canvas.getContext("2d")!;
    c.clearRect(0,0,600,780);
    c.fillStyle = "#b09159";
    for (const y of [260,520]) c.fillRect(22,y,556,3);
    const values = [totals.dungeons,totals.gold,totals.gems];
    for (const [i,n] of values.entries()) {
      c.save();
      c.translate(130,130+260*i);
      const brass = c.createLinearGradient(0,-72,0,75);
      brass.addColorStop(0,"#ffe2a5");
      brass.addColorStop(.52,"#d4aa61");
      brass.addColorStop(1,"#a97b40");
      c.fillStyle = brass;
      c.strokeStyle = "#492e16";
      c.shadowColor = "#100b06";
      c.shadowBlur = 4;
      c.shadowOffsetY = 4;
      c.lineWidth = 3;
      c.font = "bold 125px Georgia, serif";
      c.textBaseline = "middle";
      c.fillText(String(n),123,5,320);
      const relief = (path: Path2D) => { c.fill(path); c.stroke(path); };
      if (i === 0) {
        for (const x of [-76,40]) for (const y of [0,34]) c.fillRect(x,y,36,31);
        for (let k=0;k<7;k++) {
          const a = Math.PI*(1+k/7), b = a+Math.PI/7;
          const wedge = new Path2D();
          wedge.arc(0,0,76,a,b);
          wedge.arc(0,0,40,b,a,true);
          wedge.closePath();
          relief(wedge);
        }
      } else if (i === 1) {
        for (const [x,y] of [[-36,26],[28,44],[22,15],[-18,-9],[-18,-34]] as const) {
          for (const offset of [13,0]) {
            const disc = new Path2D();
            disc.ellipse(x,y+offset,44,19,0,0,Math.PI*2);
            relief(disc);
          }
        }
      } else {
        relief(new Path2D("M-82 -18 L-44 -60 H44 L82 -18 L0 74 Z"));
        c.stroke(new Path2D("M-82 -18 H82 M-44 -60 L-34 -18 L0 74 L34 -18 L44 -60 M-34 -18 L0 -60 L34 -18"));
      }
      c.restore();
    }
    this.texture.needsUpdate = true;
  }
}
