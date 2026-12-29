import { listItemBehaviors } from "../generators/props/items.js";
import type { GameServices } from "../core/phaseController.js";
import type { PanelButtonRowSpec } from "../ui/spatialPanel.js";
import { InputRecording } from "./inputRecording.js";
import { gridToWorld, type FrameInput } from "../core/types.js";

export class LabTools {
  inspect = false;
  gloves = false;
  lighting = false;
  status = "";
  private index = 0;
  private readonly items = listItemBehaviors().map(item => item.model.id);

  constructor(private services: GameServices) {}

  private recording?: InputRecording;

  sample(dt: number, input: FrameInput) {
    this.recording?.sample(dt,input);
    const report = (hand: typeof input.leftHand) => !hand?.pos ? "lost" :
      (hand.source ?? "tracked") + (hand.gripDown ? " grip" : " open");
    this.status = "L " + report(input.leftHand) + "   R " + report(input.rightHand);
  }

  clear() {
    this.recording = undefined;
    this.inspect = this.lighting = this.gloves = false;
    this.services.worldProps.setDesktopGloves(false);
    this.services.worldProps.inspect(false);
  }

  rows(refresh: () => void, resume: () => void, resetProps: () => void): PanelButtonRowSpec[] {
    const s = this.services;
    const director = s.getDirector();
    const props = s.worldProps;
    const item = this.items[this.index]!;
    return [
      { height: 1, items: [
        { id: "inspect", label: this.inspect ? "Hide physics" : "Show physics", onClick: () => {
          this.inspect = !this.inspect;
          props.inspect(this.inspect);
          resume();
        }},
        { id: "illumination", label: this.lighting ? "Lantern only" : "Studio light", onClick: () => {
          this.lighting = !this.lighting;
          resume();
        }},
      ] },
      { height: 1, items: [
        { id: "item", label: item.replaceAll("_"," ") + " >", onClick: () => {
          this.index = (this.index+1)%this.items.length;
          refresh();
        }},
        { id: "spawn", label: "Spawn", onClick: () => {
          if (props.spawnLabItem(item,director,s.guard.getActiveNodeId())) resume();
          else { this.status = "Clear space on this tile first"; refresh(); }
        }},
      ] },
      { height: 1, items: [
        { id: "resetProps", label: "Reset props", onClick: resetProps },
        { id: "resetWalls", label: "Reset controls", onClick: () => {
          director.wallProgress.clear();
          props.resetMechanisms();
          resume();
        }},
      ] },
      { height: 1, items: [
        { id: "drive", label: "Grip " + props.gripStrength + "x", onClick: () => {
          const values = [.65,1,1.35];
          props.tuneGrip(values[(values.indexOf(props.gripStrength)+1)%values.length]!);
          refresh();
        }},
        ...(this.services.getRuntime().isEmulator ? [{
          id: "gloves", label: this.gloves ? "Hide gloves" : "Gloves", onClick: () => {
            this.gloves = !this.gloves;
            props.setDesktopGloves(this.gloves);
            resume();
          },
        }] : []),
        { id: "resumeLab", label: "Resume", primary: true, onClick: resume },
      ] },
      { height: 1, items: this.recording ? [
        { id:"saveClip", label:"Save " + this.recording.seconds.toFixed(1) + "s JSON", onClick: () => {
          this.recording?.download();
        }},
        { id:"discardClip", label:"Discard", onClick: () => {
          this.recording = undefined;
          refresh();
        }},
      ] : [
        { id:"recordClip", label:"Record input (20s)", onClick: () => {
          const lab = director.lab!;
          const tf = director.transform;
          const tile = director.session.getNodes()[s.guard.getActiveNodeId()]!.tile;
          this.recording = new InputRecording({
            open:lab.open,width:lab.width,height:lab.height,tileSize:tf.tileSize,
            tile:[tile[0]-lab.origin[0],tile[1]-lab.origin[1]],
          },gridToWorld(tile,tf),tf.rotationYaw ?? 0);
          resume();
        }},
      ] },
    ];
  }
}
