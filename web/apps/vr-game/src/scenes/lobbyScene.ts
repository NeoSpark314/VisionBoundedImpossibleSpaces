import { buildTabletPier } from "../generators/props/hero/liftPier.js";
import { buildLiftCurb } from "../generators/props/hero/liftDeck.js";
import { TabletInscription } from "../ui/tabletInscription.js";
import { ExpeditionTotals } from "../core/expeditionTotals.js";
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
import type { ElevatorRig } from "./elevatorRig.js";
import { ElevatorPedestal } from "./elevatorPedestal.js";
import { PlaySpaceHandles } from "./playSpaceHandles.js";

/**
 * Clean, Demeo-inspired Passthrough Lobby:
 * - Zero math jargon or developer chrome in player view
 * - Ready mode shows the tile count and play area adjustment
 * - Renders an etched brass-and-slate floor blueprint directly over the real passthrough floor
 * - Keeps the brake and record tablet on the upper landing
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
  readonly piers = new THREE.Group();
  readonly totals = new ExpeditionTotals();
  private readonly inscription = new TabletInscription();

  private elevatorLocalPos = new THREE.Vector3();
  private elevatorWorldPos = new THREE.Vector3();
  private tileSize = 0.5;

  constructor() {
    this.root.name = "lobby_passthrough_root";
    this.root.add(this.fallbackRoom);
    this.root.add(this.boundaryGroup);
    this.root.add(this.playSpaceGroup);
    this.playSpaceGroup.add(this.previewGroup);

    this.pedestal = new ElevatorPedestal();
    this.piers.add(this.pedestal.root);

    this.handles = new PlaySpaceHandles();
    this.root.add(this.handles.root);

    // Compact carved-stone & brass floating plaque
    this.menuPanel = new SpatialPanel(...THEME.panels.lobby);
    this.menuPanel.mesh.position.set(0, 1.42, -1.12);
    this.root.add(this.menuPanel.mesh);

    // Subtle warm brass floor guide line leading off-tile players onto the lift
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
   * Rebuild the etched floor blueprint, lift, handles layout, and clean player plaque.
   * Pass `preserveMenuTransform = true` when updating settings in-place so the 3D panel
   * never jumps while the player is interacting.
   */
  rebuild(
    director: DungeonDirector,
    mats: MaterialLibrary,
    elevator: ElevatorRig,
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

    if (mode === "adjust" || !canDescend) for (let gx = 0; gx < tf.width; gx++) {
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

    // 3. Lift on Start Tile (local inside playSpaceGroup)
    const { deck: layout, brake, tablet, startPosition, target, menu } = lobbyLayout(director);
    const { x: elx, z: elz } = startPosition;
    this.elevatorLocalPos.set(elx, 0, elz);
    this.elevatorWorldPos = gridToWorld(director.startTile, tf, 0);

    if (mode === "ready" && canDescend) {
      const deck = elevator.prepare(layout.span, tf.ceilingHeight, mats);
      deck.position.copy(layout.local);
      this.previewGroup.add(deck);
    }

    // Reclaim the fixed upper landing from the shaft on subsequent visits.
    this.playSpaceGroup.add(this.piers);
    this.piers.position.set(0,0,0);
    this.piers.rotation.set(0,0,0);
    this.piers.remove(this.pedestal.root);
    this.inscription.mesh.removeFromParent();
    this.clearGroup(this.piers);
    this.piers.add(this.pedestal.root);
    this.pedestal.build(mats, brake);
    this.piers.visible = this.pedestal.root.visible = mode === "ready" && canDescend;
    if (this.piers.visible) {
      const curb = buildLiftCurb(mats, layout.span);
      curb.position.copy(layout.local);
      this.piers.add(curb);
      const plinth = buildTabletPier(mats);
      plinth.root.position.set(tablet.x,0,tablet.z);
      plinth.root.rotation.y = tablet.yaw;
      this.inscription.draw(this.totals);
      plinth.face.add(this.inscription.mesh);
      this.piers.add(plinth.root);
    }
    this.pedestal.setArmed(mode === "ready" && canDescend && onElevatorTile);

    // 4. Sync 3D Floor & Overhead Alignment Handles (visible only in Adjust Mode)
    this.handles.syncLayout(tf.width, tf.height, s, ox, oz, yaw, tf.ceilingHeight);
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
   * `onElevatorTile` transitions so standing on/off the lift updates instantaneously.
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
    renderLobbyMenu(this.menuPanel, this.versionTapTrigger, director.transform, director.mode,
      mode, canDescend, onElevatorTile, cb, statusNotice, director.capabilities);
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
   * Report whether the player stands on the lift.
   */
  update(
    dt: number,
    headPos: THREE.Vector3,
    showFloorGuide = false
  ): { onElevatorTile: boolean } {
    this.handles.update(dt);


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

  tabletPosition() {
    return this.inscription.mesh.getWorldPosition(new THREE.Vector3());
  }

  getElevatorWorldPosition(): THREE.Vector3 {
    return this.elevatorWorldPos.clone();
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const child = g.children[0]!;
      g.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
          obj.geometry?.dispose();
        }
      });
    }
  }
}
