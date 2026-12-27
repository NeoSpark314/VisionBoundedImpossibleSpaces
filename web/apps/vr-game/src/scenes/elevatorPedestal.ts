import * as THREE from "three";
import { THEME } from "../ui/theme.js";
import { DiegeticPushButton, type DiegeticButtonCallbacks } from "../world/interactables.js";

/**
 * Grounded Demeo-inspired brass & carved-stone Lift Pedestal standing at waist height (~0.94 m)
 * on the rim of the Brass Lift Seal.
 *
 * Hosts a physically pushable `DiegeticPushButton` (works via direct VR hand reach-and-press
 * OR far-field laser/mouse click) so descending into the dungeon is a tactile, intentional action.
 */
export class ElevatorPedestal {
  readonly root = new THREE.Group();
  readonly button: DiegeticPushButton;

  private readonly haloMat: THREE.MeshBasicMaterial;
  private pulseTime = 0;

  constructor() {
    this.root.name = "elevator_pedestal_root";

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x2c2621,
      roughness: 0.88,
      metalness: 0.08,
      fog: false,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: THEME.hex.ironDark,
      roughness: 0.62,
      metalness: 0.7,
      fog: false,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: THEME.hex.brass,
      roughness: 0.34,
      metalness: 0.8,
      fog: false,
    });

    // Octagonal carved stone plinth anchored to the lift platform rim
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.102, 0.14, 8), stoneMat);
    plinth.position.y = 0.07;
    this.root.add(plinth);

    const plinthCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.022, 8), brassMat);
    plinthCollar.position.y = 0.145;
    this.root.add(plinthCollar);

    // Fluted dark iron column rising cleanly to waist height
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 0.68, 8), ironMat);
    shaft.position.y = 0.49;
    this.root.add(shaft);

    // Mid-column antique-brass band
    const midBand = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.028, 8), brassMat);
    midBand.position.y = 0.48;
    this.root.add(midBand);

    // Chamfered brass capital & angled lectern head tilted gently toward the player (+Z local)
    const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.052, 0.085, 8), brassMat);
    capital.position.y = 0.86;
    this.root.add(capital);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.92, 0);
    headGroup.rotation.x = 0.34; // ~19° ergonomic tilt toward the player standing at seal center
    this.root.add(headGroup);

    const headPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.098, 0.036, 8), stoneMat);
    headPlate.position.y = -0.018;
    headGroup.add(headPlate);

    const headRim = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.009, 8, 8), brassMat);
    headRim.rotation.x = Math.PI / 2;
    headRim.rotation.z = Math.PI / 8;
    headRim.position.y = 0.002;
    headGroup.add(headRim);

    // Subtle warm brass halo ring around the console top (brightens when player steps onto Seal)
    this.haloMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberGlow,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      fog: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.082, 0.096, 24), this.haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.004;
    headGroup.add(halo);

    // Physically pushable brass descent button mounted flush atop the angled head
    this.button = new DiegeticPushButton({
      id: "elevator_descend_button",
      label: "Descend Lift Button",
      radius: 0.056,
      travelMeters: 0.018,
      unFogged: true,
    });
    this.button.mesh.position.y = 0.006;
    headGroup.add(this.button.mesh);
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
    // Forward direction along `openYaw`: (+sin, -cos); Right direction: (+cos, +sin)
    const fwdDist = Math.min(0.28, tileSize * 0.42);
    const rightDist = Math.min(0.14, tileSize * 0.21);
    const px = elx + Math.sin(openYaw) * fwdDist + Math.cos(openYaw) * rightDist;
    const pz = elz - Math.cos(openYaw) * fwdDist + Math.sin(openYaw) * rightDist;
    this.root.position.set(px, 0.028, pz);
    // Face +Z local of pedestal straight back toward seal center (elx, elz)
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
