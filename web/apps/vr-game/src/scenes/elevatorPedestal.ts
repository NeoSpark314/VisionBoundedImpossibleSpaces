import * as THREE from "three";
import { buildElevatorPedestalProp } from "../generators/props/hero/elevatorPedestal.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { DiegeticPushButton, type DiegeticButtonCallbacks } from "../world/interactables.js";

/**
 * Grounded Lift Pedestal controller standing at waist height (~0.94 m) on the rim of the
 * Brass Lift Seal. Purely binds `DiegeticPushButton` and armed-halo visuals onto the
 * procedural `elevator_pedestal` generator's named sockets (`buttonMount`, `haloMat`).
 */
export class ElevatorPedestal {
  readonly root = new THREE.Group();
  readonly button: DiegeticPushButton;

  private readonly haloMat: THREE.MeshBasicMaterial;
  private pulseTime = 0;

  constructor(mats?: MaterialLibrary) {
    this.root.name = "elevator_pedestal_root";

    const prop = buildElevatorPedestalProp((mats ?? {}) as MaterialLibrary, {
      unFogged: true,
      latchedCap: false,
    });
    this.root.add(prop.root);
    this.haloMat = prop.sockets.haloMat;

    // Attach physically pushable brass descent button cleanly to `sockets.buttonMount`
    this.button = new DiegeticPushButton({
      id: "elevator_descend_button",
      label: "Descend Lift Button",
      radius: 0.056,
      travelMeters: 0.018,
      unFogged: true,
    });
    this.button.mesh.position.y = 0.006;
    prop.sockets.buttonMount.add(this.button.mesh);
  }

  setCallbacks(cb: DiegeticButtonCallbacks | null): void {
    this.button.setCallbacks(cb);
  }

  setArmed(armed: boolean): void {
    this.button.setArmed(armed);
  }

  /**
   * Place the pedestal cleanly on the front-right rim of the Brass Lift Seal (in `playSpaceGroup`
   * local coordinates), facing back toward the player standing at the seal center `(elx, elz)`.
   */
  placeOnLiftTile(elx: number, elz: number, tileSize: number, openYaw: number): void {
    const fwdDist = Math.min(0.28, tileSize * 0.42);
    const rightDist = Math.min(0.14, tileSize * 0.21);
    const px = elx + Math.sin(openYaw) * fwdDist + Math.cos(openYaw) * rightDist;
    const pz = elz - Math.cos(openYaw) * fwdDist + Math.sin(openYaw) * rightDist;
    this.root.position.set(px, 0.028, pz);
    this.root.rotation.y = Math.atan2(elx - px, elz - pz);
  }

  update(
    dt: number,
    leftHandPos: THREE.Vector3 | null,
    rightHandPos: THREE.Vector3 | null
  ): void {
    this.pulseTime += dt;
    this.button.update(dt, leftHandPos, rightHandPos);
    if (this.button.isArmed()) {
      this.haloMat.opacity = 0.55 + 0.3 * Math.sin(this.pulseTime * 3.4);
    } else {
      this.haloMat.opacity = 0.14;
    }
  }
}
