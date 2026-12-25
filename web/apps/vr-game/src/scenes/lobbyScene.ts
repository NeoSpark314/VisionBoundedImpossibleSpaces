import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import { DEPTH_TIER_LABELS, type DebugConfig } from "../core/debugConfig.js";
import { GAME_VERSION, gridToWorld, MAX_TILE_SIZE, MIN_TILE_SIZE } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "../ui/spatialPanel.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

export interface LobbyCallbacks {
  onAdjustTileSize: (deltaMeters: number) => void;
  onAdjustGridSize: (deltaWidth: number, deltaHeight: number) => void;
  onCycleRoomPreset: () => void;
  onNewSeed: () => void;
  onStartDescent: () => void;
  onInstantEnter: () => void;
  onToggleDebugMode: () => void;
  onCycleTier: () => void;
  onToggleShowcase: () => void;
}

/**
 * Passthrough Main Menu Lobby:
 * - Renders live tiled physical floor-area preview directly onto the real room floor (`fog: false`)
 * - Places a 3D brass Elevator Tile on the exact physical start tile (0, 0) with a facing chevron
 *   and diegetic radial charge-up ring for the 1.5 s VR auto-descent countdown
 * - Hosts a unified 3D SpatialPanel laid out declaratively via `layoutButtonRows`
 */
export class LobbyScene {
  readonly root = new THREE.Group();
  readonly menuPanel: SpatialPanel;

  private readonly previewGroup = new THREE.Group();
  private readonly elevatorBeacon: THREE.Mesh;
  private readonly elevatorChargeRing: THREE.Mesh;
  private readonly elevatorChargeMat: THREE.MeshBasicMaterial;
  private readonly elevatorGuideLine: THREE.Line;
  private readonly fallbackWalls = new THREE.Group();

  // Reusable un-fogged materials shared across lobby rebuilds (zero material leaks, crisp during shaft rise)
  private readonly polyLineMat = new THREE.LineBasicMaterial({ color: 0xd9a95c, fog: false });
  private readonly fallbackFloorMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    roughness: 0.95,
    fog: false,
  });
  private readonly fallbackTopLineMat = new THREE.LineBasicMaterial({ color: 0x383d46, fog: false });
  private readonly tileElevMat = new THREE.MeshBasicMaterial({
    color: 0xd9a95c,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileBlockedMat = new THREE.MeshBasicMaterial({
    color: 0x6e2b2b,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileOpenArMat = new THREE.MeshBasicMaterial({
    color: 0x2c3440,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly tileOpenDesktopMat = new THREE.MeshBasicMaterial({
    color: 0x2c3440,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    fog: false,
  });
  private readonly edgeElevMat = new THREE.LineBasicMaterial({
    color: 0xffd782,
    transparent: true,
    opacity: 0.78,
    fog: false,
  });
  private readonly edgeBlockedMat = new THREE.LineBasicMaterial({
    color: 0x994444,
    transparent: true,
    opacity: 0.75,
    fog: false,
  });
  private readonly edgeOpenMat = new THREE.LineBasicMaterial({
    color: 0x6c7a8e,
    transparent: true,
    opacity: 0.75,
    fog: false,
  });
  private readonly chevronMat = new THREE.MeshBasicMaterial({
    color: 0xffdf94,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    fog: false,
  });

  private elevatorWorldPos = new THREE.Vector3();
  private tileSize = 0.5;
  private pulseTime = 0;

  constructor() {
    this.root.name = "lobby_passthrough_root";
    this.root.add(this.previewGroup);
    this.root.add(this.fallbackWalls);

    // Unified 3D menu panel hovering comfortably in front of the player
    this.menuPanel = new SpatialPanel(0.92, 0.66);
    this.menuPanel.mesh.position.set(0, 1.44, -1.15);
    this.root.add(this.menuPanel.mesh);

    // Subtle pulsing brass ring marking the Elevator Tile
    const ringGeo = new THREE.RingGeometry(0.17, 0.215, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf4c266,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.elevatorBeacon = new THREE.Mesh(ringGeo, ringMat);
    this.elevatorBeacon.position.y = 0.036;
    this.root.add(this.elevatorBeacon);

    // Diegetic 3D radial charge-up disc that fills smoothly while standing on the lift in VR/Desktop
    const chargeGeo = new THREE.RingGeometry(0.06, 0.225, 32);
    chargeGeo.rotateX(-Math.PI / 2);
    this.elevatorChargeMat = new THREE.MeshBasicMaterial({
      color: 0xffe49c,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.elevatorChargeRing = new THREE.Mesh(chargeGeo, this.elevatorChargeMat);
    this.elevatorChargeRing.position.y = 0.042;
    this.elevatorChargeRing.visible = false;
    this.root.add(this.elevatorChargeRing);

    // Subtle brass floor guide line leading off-tile VR players onto the Brass Elevator Tile
    const guideGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const guideMat = new THREE.LineBasicMaterial({
      color: 0xf4c266,
      transparent: true,
      opacity: 0.78,
      fog: false,
    });
    this.elevatorGuideLine = new THREE.Line(guideGeo, guideMat);
    this.elevatorGuideLine.visible = false;
    this.root.add(this.elevatorGuideLine);
  }

  /**
   * Rebuild the physical floor preview, boundary outline, elevator tile, and menu text.
   * Pass `preserveMenuTransform = true` when updating settings in-place so the 3D panel
   * never jumps while the VR player is actively clicking buttons.
   */
  rebuild(
    director: DungeonDirector,
    mats: MaterialLibrary,
    isArPassthrough: boolean,
    debug: DebugConfig,
    cb: LobbyCallbacks,
    statusNotice = "",
    preserveMenuTransform = false
  ): void {
    this.clearGroup(this.previewGroup);
    this.clearGroup(this.fallbackWalls);

    const fit = director.fit;
    const tf = director.transform;
    const caps = director.capabilities;
    this.tileSize = tf.tileSize;
    this.elevatorWorldPos = gridToWorld(director.startTile, tf, 0);

    // 1. Tracking boundary polygon outline on floor
    if (fit.polygonMeters.length >= 3) {
      const pts = fit.polygonMeters.map(([x, z]) => new THREE.Vector3(x, 0.012, z));
      pts.push(pts[0]!.clone());
      const polyGeo = new THREE.BufferGeometry().setFromPoints(pts);
      this.previewGroup.add(new THREE.Line(polyGeo, this.polyLineMat));

      if (!isArPassthrough) {
        const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), this.fallbackFloorMat);
        floorPlane.rotation.x = -Math.PI / 2;
        floorPlane.position.set(tf.originOffsetX ?? 0, -0.01, tf.originOffsetZ ?? 0);
        this.fallbackWalls.add(floorPlane);

        const wallPts = fit.polygonMeters.map(([x, z]) => new THREE.Vector3(x, 2.35, z));
        wallPts.push(wallPts[0]!.clone());
        const topLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(wallPts),
          this.fallbackTopLineMat
        );
        this.fallbackWalls.add(topLine);
      }
    }

    // 2. Live tiled floor preview showing every physical tile & blocked obstacle
    const blockedSet = new Set(fit.mask.blocked.map(tileKey));
    const startKey = tileKey(director.startTile);
    const tileGap = Math.max(0.016, tf.tileSize * 0.04);

    for (let gx = 0; gx < tf.width; gx++) {
      for (let gy = 0; gy < tf.height; gy++) {
        const k = `${gx},${gy}`;
        const pos = gridToWorld([gx, gy], tf, 0);
        const isBlocked = blockedSet.has(k);
        const isElevator = k === startKey;

        const tileGeo = new THREE.PlaneGeometry(tf.tileSize - tileGap, tf.tileSize - tileGap);
        tileGeo.rotateX(-Math.PI / 2);

        const tileMat = isElevator
          ? this.tileElevMat
          : isBlocked
            ? this.tileBlockedMat
            : isArPassthrough
              ? this.tileOpenArMat
              : this.tileOpenDesktopMat;
        const tileMesh = new THREE.Mesh(tileGeo, tileMat);
        tileMesh.position.set(pos.x, 0.005, pos.z);
        this.previewGroup.add(tileMesh);

        const edges = new THREE.EdgesGeometry(tileGeo);
        const edgeMat = isElevator ? this.edgeElevMat : isBlocked ? this.edgeBlockedMat : this.edgeOpenMat;
        const edgeLine = new THREE.LineSegments(edges, edgeMat);
        edgeLine.position.set(pos.x, 0.007, pos.z);
        this.previewGroup.add(edgeLine);
      }
    }

    // 3. 3D Brass Elevator Platform Base + Corner Bollards + Facing Direction Chevron on Start Tile
    const s = tf.tileSize;
    const plat = new THREE.Mesh(new THREE.BoxGeometry(s * 0.96, 0.032, s * 0.96), mats.ironGrate);
    plat.position.set(this.elevatorWorldPos.x, 0.016, this.elevatorWorldPos.z);
    this.previewGroup.add(plat);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(s * 1.0, 0.018, s * 1.0), mats.brass);
    bezel.position.set(this.elevatorWorldPos.x, 0.009, this.elevatorWorldPos.z);
    this.previewGroup.add(bezel);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.85, 8), mats.brass);
        post.position.set(
          this.elevatorWorldPos.x + sx * (s * 0.46),
          0.425,
          this.elevatorWorldPos.z + sz * (s * 0.46)
        );
        this.previewGroup.add(post);
      }
    }

    // Diegetic brass chevron on the lift floor pointing toward the Start Chamber's interior opening
    const nodes = director.session.getNodes();
    const firstNbrId = director.session.getNeighbors(director.startNodeId)[0];
    if (firstNbrId !== undefined && nodes[firstNbrId]) {
      const nbrPos = gridToWorld(nodes[firstNbrId]!.tile, tf, 0);
      const dx = nbrPos.x - this.elevatorWorldPos.x;
      const dz = nbrPos.z - this.elevatorWorldPos.z;
      const yaw = Math.atan2(dx, -dz);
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
        this.elevatorWorldPos.x + Math.sin(yaw) * (s * 0.25),
        0.035,
        this.elevatorWorldPos.z - Math.cos(yaw) * (s * 0.25)
      );
      chevMesh.rotation.y = -yaw;
      this.previewGroup.add(chevMesh);
    }

    const scale = tf.tileSize / 0.5;
    this.elevatorBeacon.position.set(this.elevatorWorldPos.x, 0.036, this.elevatorWorldPos.z);
    this.elevatorBeacon.scale.set(scale, 1, scale);
    this.elevatorChargeRing.position.set(this.elevatorWorldPos.x, 0.042, this.elevatorWorldPos.z);

    if (!preserveMenuTransform) {
      const ox = tf.originOffsetX ?? 0;
      const oz = tf.originOffsetZ ?? 0;
      const halfRoomZ = Math.max(0.55, tf.height * s * 0.5 - 0.25);
      const panelZ = oz - Math.min(0.95, halfRoomZ * 0.72);
      this.menuPanel.mesh.position.set(ox, 1.42, panelZ);
      this.menuPanel.mesh.lookAt(ox, 1.42, panelZ + 2.0);
    }

    // 4. Refresh Unified 3D SpatialPanel Content via declarative layoutButtonRows
    const cm = Math.round(tf.tileSize * 100);
    const roomsStr =
      caps.supportedRoomSizes.length > 0
        ? caps.supportedRoomSizes.map((r) => `${r.width}×${r.height}`).join(", ")
        : "corridors only";
    const canDescend = caps.dominantSccSize > 0;
    const modeBtnLabel =
      fit.source === "xr_boundary"
        ? "XR Bounds"
        : fit.source === "manual_grid"
          ? "Reset Room"
          : "Room Preset";

    const rows: PanelButtonRowSpec[] = [
      {
        height: 1.0,
        items: [
          {
            id: "tile_minus",
            label: "Tile −5 cm",
            disabled: tf.tileSize <= MIN_TILE_SIZE + 0.001,
            onClick: () => cb.onAdjustTileSize(-0.05),
          },
          {
            id: "tile_plus",
            label: "Tile +5 cm",
            disabled: tf.tileSize >= MAX_TILE_SIZE - 0.001,
            onClick: () => cb.onAdjustTileSize(0.05),
          },
          { id: "new_seed", label: "New Seed", onClick: cb.onNewSeed },
        ],
      },
      {
        height: 1.0,
        items: [
          { id: "grid_w_minus", label: "W −", weight: 0.62, disabled: tf.width <= 3, onClick: () => cb.onAdjustGridSize(-1, 0) },
          { id: "grid_w_plus", label: "W +", weight: 0.62, disabled: tf.width >= 10, onClick: () => cb.onAdjustGridSize(1, 0) },
          { id: "grid_d_minus", label: "D −", weight: 0.62, disabled: tf.height <= 3, onClick: () => cb.onAdjustGridSize(0, -1) },
          { id: "grid_d_plus", label: "D +", weight: 0.62, disabled: tf.height >= 10, onClick: () => cb.onAdjustGridSize(0, 1) },
          { id: "cycle_room", label: modeBtnLabel, weight: 1.25, onClick: cb.onCycleRoomPreset },
        ],
      },
    ];

    if (debug.debugMode) {
      rows.push(
        {
          height: 1.0,
          items: [
            { id: "dbg_tier", label: `Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]}`, weight: 1.9, onClick: cb.onCycleTier },
            { id: "dbg_showcase", label: `Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`, weight: 1.15, onClick: cb.onToggleShowcase },
            { id: "debug_toggle", label: "Debug: ON", weight: 0.9, onClick: cb.onToggleDebugMode },
          ],
        },
        {
          height: 1.45,
          items: [
            { id: "descend", label: "DESCEND (Elevator)", primary: true, disabled: !canDescend, onClick: cb.onStartDescent },
            { id: "instant_enter", label: "INSTANT ENTER (Skip)", primary: true, disabled: !canDescend, onClick: cb.onInstantEnter },
          ],
        }
      );
    } else {
      rows.push({
        height: 1.55,
        items: [
          {
            id: "descend",
            label: "DESCEND INTO DUNGEON",
            weight: 2.1,
            primary: true,
            disabled: !canDescend,
            onClick: cb.onStartDescent,
          },
          {
            id: "debug_toggle",
            label: "Debug: OFF",
            weight: 1.0,
            onClick: cb.onToggleDebugMode,
          },
        ],
      });
    }

    const buttons = layoutButtonRows(rows, {
      top: 0.455,
      bottom: debug.debugMode ? 0.945 : 0.89,
      marginX: 0.045,
      gapX: 0.016,
      gapY: 0.018,
    });

    this.menuPanel.setContent({
      title: `Impossible Descent · ${GAME_VERSION}`,
      subtitle: `${fit.label}  ·  ${debug.debugMode ? "Debug Sandbox Lobby" : "Early Prototype · W/D ± fits room"}`,
      lines: [
        `Grid Fit:  ${tf.width} × ${tf.height} tiles @ ${cm} cm  (${caps.walkableTiles} walkable)`,
        `Capacity:  SCC ${caps.dominantSccSize} states  ·  λ = ${caps.parryLambda.toFixed(3)} · ${caps.canUnwind ? "Cable-safe" : "Unbounded"}`,
        `Chambers:  ${roomsStr}`,
        statusNotice
          ? `! ${statusNotice}`
          : canDescend
            ? "Use W/D ± or Tile ± to fit room, then step onto Brass Lift."
            : "! Grid too small — increase W / D or decrease Tile size.",
      ],
      buttons,
    });
  }

  /** Place the Lobby panel comfortably in front of a VR player's head, facing directly toward them. */
  placeMenuFacingViewer(headPos: THREE.Vector3, forwardXZ: THREE.Vector3): void {
    const fwd = forwardXZ.clone();
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();

    const dist = 1.05;
    const panelY = Math.max(1.18, headPos.y - 0.12);
    this.menuPanel.mesh.position.set(
      headPos.x + fwd.x * dist,
      panelY,
      headPos.z + fwd.z * dist
    );
    this.menuPanel.mesh.lookAt(headPos.x, panelY, headPos.z);
  }

  /**
   * Animate elevator ring, update radial charge-up disc (`chargeProgress` in 0..1) and
   * optional VR floor guide line, and report whether the player is on the Elevator Tile.
   */
  update(
    dt: number,
    headPos: THREE.Vector3,
    showFloorGuide = false,
    chargeProgress = 0
  ): { onElevatorTile: boolean } {
    this.pulseTime += dt;
    const pulse = 1.0 + 0.06 * Math.sin(this.pulseTime * 3.8);
    const base = this.tileSize / 0.5;
    this.elevatorBeacon.scale.set(base * pulse, 1, base * pulse);
    const dx = Math.abs(headPos.x - this.elevatorWorldPos.x);
    const dz = Math.abs(headPos.z - this.elevatorWorldPos.z);
    const onElevatorTile = dx < this.tileSize * 0.42 && dz < this.tileSize * 0.42;

    // Diegetic 3D radial charge-up ring when standing on the Brass Elevator Tile
    const clampedCharge = Math.max(0, Math.min(1, chargeProgress));
    this.elevatorChargeRing.visible = onElevatorTile && clampedCharge > 0.02;
    if (this.elevatorChargeRing.visible) {
      const sScale = base * (0.25 + 0.85 * clampedCharge);
      this.elevatorChargeRing.scale.set(sScale, 1, sScale);
      this.elevatorChargeMat.opacity = 0.25 + 0.65 * clampedCharge;
    }

    const guideVisible = showFloorGuide && !onElevatorTile;
    this.elevatorGuideLine.visible = guideVisible;
    if (guideVisible) {
      const posAttr = this.elevatorGuideLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, headPos.x, 0.035, headPos.z);
      posAttr.setXYZ(1, this.elevatorWorldPos.x, 0.035, this.elevatorWorldPos.z);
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
