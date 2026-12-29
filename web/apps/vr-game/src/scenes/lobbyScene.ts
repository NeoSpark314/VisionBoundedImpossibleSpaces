import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import { gridToWorld } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { SpatialPanel } from "../ui/spatialPanel.js";
import { renderLobbyMenu, type LobbyCallbacks, type LobbyMode } from "../ui/lobbyMenu.js";
export type { LobbyCallbacks, LobbyMode } from "../ui/lobbyMenu.js";
import { MultiTapTrigger, THEME } from "../ui/theme.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { lobbyLayout, viewerMenu } from "./lobbyLayout.js";
import { buildLiftDeck } from "../generators/props/hero/liftDeck.js";
import { ElevatorPedestal } from "./elevatorPedestal.js";
import { PlaySpaceHandles } from "./playSpaceHandles.js";

/**
 * Clean, Demeo-inspired Passthrough Lobby:
 * - Zero math jargon or developer chrome in player view
 * - Always opens in serene **Ready Mode** (`DESCEND` + `Adjust Play Space`)
 * - Renders an etched brass-and-slate floor blueprint directly over the real passthrough floor
 * - Features an ornate Brass Lift Seal on start tile (0, 0) with directional chevron & 3D charge ring
 * - Hosts two clean 3D floor alignment handles (`PlaySpaceHandles`: Move + Rotate) in Adjust Mode
 * - Subtle bottom-right version stamp supports triple-tap to open the hidden Dev Drawer
 */
export class LobbyScene {
  readonly root = new THREE.Group();
  readonly playSpaceGroup = new THREE.Group();
  readonly menuPanel: SpatialPanel;
  readonly handles: PlaySpaceHandles;
  readonly pedestal: ElevatorPedestal;

  private readonly previewGroup = new THREE.Group();
  private readonly boundaryGroup = new THREE.Group();
  private readonly fallbackRoom = new THREE.Group();
  private readonly elevatorBeacon: THREE.Mesh;
  private readonly elevatorGuideLine: THREE.Line;
  private readonly versionTapTrigger = new MultiTapTrigger(3, 1500);
  private wasOnElevatorTile = false;

  // Reusable un-fogged Demeo-palette materials shared across lobby rebuilds
  private readonly boundaryLineMat = new THREE.LineBasicMaterial({
    color: THEME.hex.brass,
    transparent: true,
    opacity: 0.42,
    fog: false,
  });
  private readonly outerFrameReadyMat = new THREE.LineBasicMaterial({
    color: THEME.hex.brassBright,
    transparent: true,
    opacity: 0.85,
    fog: false,
  });
  private readonly outerFrameWarnMat = new THREE.LineBasicMaterial({
    color: THEME.hex.warnCrimson,
    transparent: true,
    opacity: 0.92,
    fog: false,
  });
  private readonly fallbackFloorMat = new THREE.MeshStandardMaterial({
    color: THEME.hex.floorFallback,
    roughness: 0.96,
    metalness: 0.04,
    fog: false,
  });
  private readonly fallbackRimMat = new THREE.LineBasicMaterial({
    color: THEME.hex.floorFallbackRim,
    fog: false,
  });
  private readonly tileElevMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.brass,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileBlockedMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.tileBlockedFill,
    transparent: true,
    opacity: 0.30,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileOpenArMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.tileFillAr,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileOpenDesktopMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.tileFillDesktop,
    transparent: true,
    opacity: 0.64,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly edgeElevMat = new THREE.LineBasicMaterial({
    color: THEME.hex.brassBright,
    transparent: true,
    opacity: 0.92,
    fog: false,
  });
  private readonly edgeBlockedMat = new THREE.LineBasicMaterial({
    color: THEME.hex.tileBlockedEdge,
    transparent: true,
    opacity: 0.65,
    fog: false,
  });
  private readonly edgeOpenMat = new THREE.LineBasicMaterial({
    color: THEME.hex.tileEdge,
    transparent: true,
    opacity: 0.56,
    fog: false,
  });
  private readonly chevronMat = new THREE.MeshBasicMaterial({
    color: THEME.hex.amberGlow,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    fog: false,
  });

  private elevatorLocalPos = new THREE.Vector3();
  private elevatorWorldPos = new THREE.Vector3();
  private tileSize = 0.5;
  private pulseTime = 0;

  constructor() {
    this.root.name = "lobby_passthrough_root";
    this.root.add(this.fallbackRoom);
    this.root.add(this.boundaryGroup);
    this.root.add(this.playSpaceGroup);
    this.playSpaceGroup.add(this.previewGroup);

    this.pedestal = new ElevatorPedestal();
    this.playSpaceGroup.add(this.pedestal.root);

    this.handles = new PlaySpaceHandles();
    this.root.add(this.handles.root);

    // Compact carved-stone & brass floating plaque
    this.menuPanel = new SpatialPanel(...THEME.panels.lobby);
    this.menuPanel.mesh.position.set(0, 1.42, -1.12);
    this.root.add(this.menuPanel.mesh);

    // Ornate pulsing brass seal ring on the Lift Tile (local to playSpaceGroup so live drag is O(1))
    const ringGeo = new THREE.RingGeometry(0.165, 0.212, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberGlow,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.elevatorBeacon = new THREE.Mesh(ringGeo, ringMat);
    this.elevatorBeacon.position.y = 0.036;
    this.playSpaceGroup.add(this.elevatorBeacon);

    // Subtle warm brass floor guide line leading off-tile players onto the Brass Lift Seal
    const guideGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const guideMat = new THREE.LineBasicMaterial({
      color: THEME.hex.brassBright,
      transparent: true,
      opacity: 0.72,
      fog: false,
    });
    this.elevatorGuideLine = new THREE.Line(guideGeo, guideMat);
    this.elevatorGuideLine.visible = false;
    this.root.add(this.elevatorGuideLine);
  }

  /**
   * Rebuild the etched floor blueprint, Brass Lift Seal, handles layout, and clean player plaque.
   * Pass `preserveMenuTransform = true` when updating settings in-place so the 3D panel
   * never jumps while the player is interacting.
   */
  rebuild(
    director: DungeonDirector,
    mats: MaterialLibrary,
    isArPassthrough: boolean,
    mode: LobbyMode,
    onElevatorTile: boolean,
    cb: LobbyCallbacks,
    statusNotice = "",
    preserveMenuTransform = false
  ): void {
    this.clearGroup(this.previewGroup);
    this.clearGroup(this.boundaryGroup);
    this.clearGroup(this.fallbackRoom);

    const fit = director.fit;
    const tf = director.transform;
    const caps = director.capabilities;
    const s = tf.tileSize;
    const ox = tf.originOffsetX ?? 0;
    const oz = tf.originOffsetZ ?? 0;
    const yaw = tf.rotationYaw ?? 0;
    const canDescend = caps.dominantSccSize > 0;

    this.tileSize = s;
    this.playSpaceGroup.position.set(ox, 0, oz);
    this.playSpaceGroup.rotation.y = yaw;

    // 1. Optional faint XR tracking polygon outline (stays in world space) & Desktop warm dark floor
    if (fit.source === "xr_boundary" && fit.polygonMeters.length >= 3) {
      const pts = fit.polygonMeters.map(([x, z]) => new THREE.Vector3(x, 0.008, z));
      pts.push(pts[0]!.clone());
      this.boundaryGroup.add(
        new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.boundaryLineMat)
      );
    }

    if (!isArPassthrough) {
      const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), this.fallbackFloorMat);
      floorPlane.rotation.x = -Math.PI / 2;
      floorPlane.position.set(ox, -0.012, oz);
      this.fallbackRoom.add(floorPlane);

      // Subtle distant tabletop horizon ring so the dark void feels grounded
      const rimPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        rimPts.push(new THREE.Vector3(ox + Math.cos(a) * 4.5, -0.004, oz + Math.sin(a) * 4.5));
      }
      this.fallbackRoom.add(
        new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimPts), this.fallbackRimMat)
      );
    }

    // 2. Etched Rune-Stone Floor Blueprint (local inside playSpaceGroup so Move/Rotate drags are O(1)!)
    const blockedSet = new Set(fit.mask.blocked.map(tileKey));
    const startKey = tileKey(director.startTile);
    const tileGap = Math.max(0.018, s * 0.045);

    for (let gx = 0; gx < tf.width; gx++) {
      for (let gy = 0; gy < tf.height; gy++) {
        const k = `${gx},${gy}`;
        const lx = (gx - (tf.width - 1) / 2) * s;
        const lz = -(gy - (tf.height - 1) / 2) * s;
        const isBlocked = blockedSet.has(k);
        const isElevator = k === startKey;

        const tileGeo = new THREE.PlaneGeometry(s - tileGap, s - tileGap);
        tileGeo.rotateX(-Math.PI / 2);

        const tileMat = isElevator
          ? this.tileElevMat
          : isBlocked
            ? this.tileBlockedMat
            : isArPassthrough
              ? this.tileOpenArMat
              : this.tileOpenDesktopMat;
        const tileMesh = new THREE.Mesh(tileGeo, tileMat);
        tileMesh.position.set(lx, 0.005, lz);
        this.previewGroup.add(tileMesh);

        const edges = new THREE.EdgesGeometry(tileGeo);
        const edgeMat = isElevator
          ? this.edgeElevMat
          : isBlocked
            ? this.edgeBlockedMat
            : this.edgeOpenMat;
        const edgeLine = new THREE.LineSegments(edges, edgeMat);
        edgeLine.position.set(lx, 0.008, lz);
        this.previewGroup.add(edgeLine);
      }
    }

    // Clean glowing antique-brass double perimeter frame around the play space
    const halfW = (tf.width * s) * 0.5;
    const halfD = (tf.height * s) * 0.5;
    const frameMat = canDescend ? this.outerFrameReadyMat : this.outerFrameWarnMat;
    for (const expand of [0.006, 0.032]) {
      const fw = halfW + expand;
      const fd = halfD + expand;
      const framePts = [
        new THREE.Vector3(-fw, 0.014, -fd),
        new THREE.Vector3(fw, 0.014, -fd),
        new THREE.Vector3(fw, 0.014, fd),
        new THREE.Vector3(-fw, 0.014, fd),
        new THREE.Vector3(-fw, 0.014, -fd),
      ];
      this.previewGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(framePts), frameMat));
    }

    // 3. Ornate Brass Lift Seal on Start Tile (local inside playSpaceGroup)
    const { deck: layout, arrow: localYaw, furnitureYaw, seal, target, menu } = lobbyLayout(director);
    const { x: elx, z: elz } = seal;
    this.elevatorLocalPos.set(elx, 0, elz);
    this.elevatorWorldPos = gridToWorld(director.startTile, tf, 0);

    if (mode === "ready" && canDescend) {
      const deck = buildLiftDeck(mats,layout.span,tf.ceilingHeight);
      deck.position.copy(layout.local);
      this.previewGroup.add(deck);
    }

    // Inlaid glowing brass chevron pointing into the Start Chamber opening
    if (localYaw !== undefined) {
      const chevShape = new THREE.Shape();
      const cw = s * 0.16;
      const cl = s * 0.14;
      chevShape.moveTo(0, cl);
      chevShape.lineTo(cw, -cl * 0.4);
      chevShape.lineTo(cw * 0.55, -cl * 0.4);
      chevShape.lineTo(0, cl * 0.35);
      chevShape.lineTo(-cw * 0.55, -cl * 0.4);
      chevShape.lineTo(-cw, -cl * 0.4);
      chevShape.closePath();
      const chevGeo = new THREE.ShapeGeometry(chevShape);
      chevGeo.rotateX(-Math.PI / 2);
      const chevMesh = new THREE.Mesh(chevGeo, this.chevronMat);
      chevMesh.position.set(
        elx + Math.sin(localYaw) * (s * 0.23),
        0.034,
        elz - Math.cos(localYaw) * (s * 0.23)
      );
      chevMesh.rotation.y = -localYaw;
      this.previewGroup.add(chevMesh);
    }

    const scale = s / 0.5;
    this.elevatorBeacon.position.set(elx, 0.035, elz);
    this.elevatorBeacon.scale.set(scale, 1, scale);

    // Face the room interior, or the open neighbour on a single-tile lift.
    this.playSpaceGroup.add(this.pedestal.root);
    this.pedestal.build(mats,layout.wide,s,furnitureYaw,elx,elz);
    this.pedestal.root.visible = mode === "ready" && canDescend;
    this.pedestal.setArmed(mode === "ready" && canDescend && onElevatorTile);

    // 4. Sync 3D Floor Alignment Handles (visible only in Adjust Mode)
    this.handles.syncLayout(tf.width, tf.height, s, ox, oz, yaw);
    this.handles.setVisible(mode === "adjust");

    if (!preserveMenuTransform) {
      this.menuPanel.mesh.position.copy(menu);
      this.menuPanel.mesh.lookAt(target);
    }

    // 5. Render Clean Player-First Plaque (zero math jargon, zero debug chrome)
    this.refreshPlaque(director, mode, onElevatorTile, cb, statusNotice);
  }

  /**
   * Lightweight 2D canvas plaque redraw (zero 3D geometry rebuilds) used whenever
   * `onElevatorTile` transitions so standing on/off the Brass Seal updates instantaneously.
   */
  refreshPlaque(
    director: DungeonDirector,
    mode: LobbyMode,
    onElevatorTile: boolean,
    cb: LobbyCallbacks,
    statusNotice = ""
  ): void {
    const canDescend = director.capabilities.dominantSccSize > 0;
    if (mode === "ready") this.pedestal.setArmed(canDescend && onElevatorTile);
    renderLobbyMenu(this.menuPanel, this.versionTapTrigger, director.transform, !!director.lab,
      mode, canDescend, onElevatorTile, cb, statusNotice);
  }

  /**
   * O(1) live pose update while the player drags the Move or Rotate handle
   * (zero geometry rebuilds, steady 90 fps on Quest).
   */
  updateLivePose(originOffsetX: number, originOffsetZ: number, rotationYaw: number): void {
    this.playSpaceGroup.position.set(originOffsetX, 0, originOffsetZ);
    this.playSpaceGroup.rotation.y = rotationYaw;
    const c = Math.cos(rotationYaw);
    const sn = Math.sin(rotationYaw);
    this.elevatorWorldPos.set(
      originOffsetX + this.elevatorLocalPos.x * c + this.elevatorLocalPos.z * sn,
      0,
      originOffsetZ - this.elevatorLocalPos.x * sn + this.elevatorLocalPos.z * c
    );
  }

  /** Place the Lobby plaque comfortably in front of a VR player's head, facing directly toward them. */
  placeMenuFacingViewer(headPos: THREE.Vector3, forwardXZ: THREE.Vector3): void {
    const { menu, target } = viewerMenu(headPos, forwardXZ);
    this.menuPanel.mesh.position.copy(menu);
    this.menuPanel.mesh.lookAt(target);
  }

  /**
   * Animate the lift seal beacon
   * and report whether the player stands on the Brass Lift Seal.
   */
  update(
    dt: number,
    headPos: THREE.Vector3,
    showFloorGuide = false
  ): { onElevatorTile: boolean } {
    this.pulseTime += dt;
    this.handles.update(dt);


    const pulse = 1.0 + 0.06 * Math.sin(this.pulseTime * 3.6);
    const base = this.tileSize / 0.5;
    this.elevatorBeacon.scale.set(base * pulse, 1, base * pulse);

    // Distance check in world XZ against the live (possibly rotated) elevator center,
    // with comfortable lean-forward hysteresis so reaching for the brake never locks it mid-pull.
    const dx = headPos.x - this.elevatorWorldPos.x;
    const dz = headPos.z - this.elevatorWorldPos.z;
    const dist = Math.hypot(dx, dz);
    const stayRadius = Math.max(0.42, this.tileSize * 0.72);
    const enterRadius = Math.max(0.30, this.tileSize * 0.56);
    const onElevatorTile = this.pedestal.driver !== undefined
      ? dist < stayRadius + 0.1
      : dist < (this.wasOnElevatorTile ? stayRadius : enterRadius);
    this.wasOnElevatorTile = onElevatorTile;

    const guideVisible = showFloorGuide && !onElevatorTile;
    this.elevatorGuideLine.visible = guideVisible;
    if (guideVisible) {
      const posAttr = this.elevatorGuideLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, headPos.x, 0.032, headPos.z);
      posAttr.setXYZ(1, this.elevatorWorldPos.x, 0.032, this.elevatorWorldPos.z);
      posAttr.needsUpdate = true;
    }

    return { onElevatorTile };
  }

  getElevatorWorldPosition(): THREE.Vector3 {
    return this.elevatorWorldPos.clone();
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const child = g.children.pop()!;
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
          obj.geometry?.dispose();
        }
      });
    }
  }
}
