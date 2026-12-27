import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import { GAME_VERSION, gridToWorld, MAX_TILE_SIZE, MIN_TILE_SIZE } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import {
  layoutButtonRows,
  SpatialPanel,
  type PanelButtonRowSpec,
} from "../ui/spatialPanel.js";
import { MultiTapTrigger, THEME } from "../ui/theme.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { PlaySpaceHandles } from "./playSpaceHandles.js";

export type LobbyMode = "ready" | "adjust";

export interface LobbyCallbacks {
  readonly onStartDescent: () => void;
  readonly onEnterAdjustMode: () => void;
  readonly onSaveAndDoneAdjust: () => void;
  readonly onAdjustTileSize: (deltaMeters: number) => void;
  readonly onAdjustGridSize: (deltaWidth: number, deltaHeight: number) => void;
  readonly onRotateQuarterTurn: () => void;
  readonly onAutoFit: () => void;
  readonly onVersionStampTripleTap: () => void;
}

/**
 * Clean, Demeo-inspired Passthrough Lobby:
 * - Zero math jargon or developer chrome in player view
 * - Always opens in serene **Ready Mode** (`DESCEND` + `Adjust Play Space`)
 * - Renders an etched brass-and-slate floor blueprint directly over the real passthrough floor
 * - Features an ornate Brass Lift Seal on start tile (0, 0) with directional chevron & 3D charge ring
 * - Hosts two clean 3D floor alignment handles (`PlaySpaceHandles`: Move + Rotate) in Adjust Mode
 * - Subtle bottom-right version stamp (`v0.2`) supports triple-tap to open the hidden Dev Drawer
 */
export class LobbyScene {
  readonly root = new THREE.Group();
  readonly playSpaceGroup = new THREE.Group();
  readonly menuPanel: SpatialPanel;
  readonly handles: PlaySpaceHandles;

  private readonly previewGroup = new THREE.Group();
  private readonly boundaryGroup = new THREE.Group();
  private readonly fallbackRoom = new THREE.Group();
  private readonly elevatorBeacon: THREE.Mesh;
  private readonly elevatorChargeRing: THREE.Mesh;
  private readonly elevatorChargeMat: THREE.MeshBasicMaterial;
  private readonly elevatorGuideLine: THREE.Line;
  private readonly versionTapTrigger = new MultiTapTrigger(3, 1500);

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

    this.handles = new PlaySpaceHandles();
    this.root.add(this.handles.root);

    // Compact carved-stone & brass floating plaque
    this.menuPanel = new SpatialPanel(0.86, 0.58, false, 768, 520);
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

    // Diegetic 3D radial charge-up disc that fills smoothly while standing on the lift
    const chargeGeo = new THREE.RingGeometry(0.055, 0.228, 36);
    chargeGeo.rotateX(-Math.PI / 2);
    this.elevatorChargeMat = new THREE.MeshBasicMaterial({
      color: 0xffe6a3,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.elevatorChargeRing = new THREE.Mesh(chargeGeo, this.elevatorChargeMat);
    this.elevatorChargeRing.position.y = 0.042;
    this.elevatorChargeRing.visible = false;
    this.playSpaceGroup.add(this.elevatorChargeRing);

    // Subtle warm brass floor guide line leading off-tile VR players onto the Brass Lift Seal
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
    const elx = (director.startTile[0] - (tf.width - 1) / 2) * s;
    const elz = -(director.startTile[1] - (tf.height - 1) / 2) * s;
    this.elevatorLocalPos.set(elx, 0, elz);
    this.elevatorWorldPos = gridToWorld(director.startTile, tf, 0);

    const plat = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.45, s * 0.47, 0.028, 8),
      mats.ironGrate
    );
    plat.rotation.y = Math.PI / 8;
    plat.position.set(elx, 0.014, elz);
    this.previewGroup.add(plat);

    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.485, s * 0.5, 0.016, 8),
      mats.brass
    );
    bezel.rotation.y = Math.PI / 8;
    bezel.position.set(elx, 0.008, elz);
    this.previewGroup.add(bezel);

    // 4 subtle brass corner stanchions with finial caps
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = elx + sx * (s * 0.44);
        const pz = elz + sz * (s * 0.44);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.017, 0.78, 8), mats.brass);
        post.position.set(px, 0.39, pz);
        this.previewGroup.add(post);

        const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), mats.brass);
        finial.position.set(px, 0.80, pz);
        this.previewGroup.add(finial);
      }
    }

    // Inlaid glowing brass chevron pointing into the Start Chamber opening
    const nodes = director.session.getNodes();
    const firstNbrId = director.session.getNeighbors(director.startNodeId)[0];
    if (firstNbrId !== undefined && nodes[firstNbrId]) {
      const nbrTile = nodes[firstNbrId]!.tile;
      const dlx = (nbrTile[0] - director.startTile[0]) * s;
      const dlz = -(nbrTile[1] - director.startTile[1]) * s;
      const localYaw = Math.atan2(dlx, -dlz);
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
    this.elevatorChargeRing.position.set(elx, 0.042, elz);

    // 4. Sync 3D Floor Alignment Handles (visible only in Adjust Mode)
    this.handles.syncLayout(tf.width, tf.height, s, ox, oz, yaw);
    this.handles.setVisible(mode === "adjust");

    if (!preserveMenuTransform) {
      const panelDist = Math.min(1.02, Math.max(0.68, halfD * 0.72));
      const localZ = -panelDist;
      const rotX = ox + Math.sin(yaw) * localZ;
      const rotZ = oz + Math.cos(yaw) * localZ;
      this.menuPanel.mesh.position.set(rotX, 1.40, rotZ);
      this.menuPanel.mesh.lookAt(ox, 1.40, oz);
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
    const tf = director.transform;
    const s = tf.tileSize;
    const canDescend = director.capabilities.dominantSccSize > 0;
    const widthM = (tf.width * s).toFixed(1);
    const depthM = (tf.height * s).toFixed(1);
    const cm = Math.round(s * 100);
    const handleVersionTap = (): void => {
      if (this.versionTapTrigger.recordTap()) {
        cb.onVersionStampTripleTap();
      }
    };

    if (mode === "ready") {
      const canTriggerNow = canDescend && onElevatorTile;
      const rows: PanelButtonRowSpec[] = [
        {
          height: 1.45,
          items: [
            {
              id: "descend",
              label: !canDescend
                ? "Adjust Space First"
                : onElevatorTile
                  ? "DESCEND NOW"
                  : "Step onto Brass Seal",
              primary: true,
              disabled: !canTriggerNow,
              onClick: cb.onStartDescent,
            },
          ],
        },
        {
          height: 1.0,
          items: [
            {
              id: "adjust_space",
              label: "Adjust Play Space",
              variant: "subtle",
              onClick: cb.onEnterAdjustMode,
            },
          ],
        },
      ];

      const buttons = layoutButtonRows(rows, {
        top: 0.52,
        bottom: 0.88,
        marginX: 0.11,
        gapY: 0.032,
      });

      this.menuPanel.setContent({
        title: "IMPOSSIBLE DESCENT",
        centerHeader: true,
        statusBadge: !canDescend
          ? { text: "Play Space Too Small  ·  Adjust to Begin", tone: "warn" }
          : onElevatorTile
            ? { text: `On Brass Seal  ·  Ready to Descend`, tone: "ready" }
            : { text: `Play Space Ready  ·  ${widthM} × ${depthM} m`, tone: "ready" },
        lines: [
          statusNotice
            ? `! ${statusNotice}`
            : !canDescend
              ? "! Open Adjust Play Space to widen your floor area."
              : onElevatorTile
                ? "Hold steady to descend, or press Descend Now."
                : "Walk onto the glowing Brass Seal on the floor to descend.",
        ],
        buttons,
        versionStamp: GAME_VERSION,
        onVersionStampTap: handleVersionTap,
      });
    } else {
      const rows: PanelButtonRowSpec[] = [
        {
          height: 1.0,
          items: [
            {
              id: "grid_w_minus",
              label: "Width −",
              disabled: tf.width <= 3,
              onClick: () => cb.onAdjustGridSize(-1, 0),
            },
            {
              id: "grid_w_plus",
              label: "Width +",
              disabled: tf.width >= 10,
              onClick: () => cb.onAdjustGridSize(1, 0),
            },
            {
              id: "grid_d_minus",
              label: "Depth −",
              disabled: tf.height <= 3,
              onClick: () => cb.onAdjustGridSize(0, -1),
            },
            {
              id: "grid_d_plus",
              label: "Depth +",
              disabled: tf.height >= 10,
              onClick: () => cb.onAdjustGridSize(0, 1),
            },
          ],
        },
        {
          height: 1.0,
          items: [
            {
              id: "tile_minus",
              label: "Tile −5 cm",
              disabled: s <= MIN_TILE_SIZE + 0.001,
              onClick: () => cb.onAdjustTileSize(-0.05),
            },
            {
              id: "tile_plus",
              label: "Tile +5 cm",
              disabled: s >= MAX_TILE_SIZE - 0.001,
              onClick: () => cb.onAdjustTileSize(0.05),
            },
            {
              id: "rotate_90",
              label: "Rotate 90°",
              variant: "subtle",
              onClick: cb.onRotateQuarterTurn,
            },
            {
              id: "auto_fit",
              label: "Auto-Fit",
              variant: "subtle",
              onClick: cb.onAutoFit,
            },
          ],
        },
        {
          height: 1.3,
          items: [
            {
              id: "save_done",
              label: "Save & Done",
              primary: true,
              onClick: cb.onSaveAndDoneAdjust,
            },
          ],
        },
      ];

      const buttons = layoutButtonRows(rows, {
        top: 0.44,
        bottom: 0.89,
        marginX: 0.06,
        gapX: 0.018,
        gapY: 0.024,
      });

      this.menuPanel.setContent({
        title: "Adjust Play Space",
        centerHeader: true,
        statusBadge: canDescend
          ? { text: `${widthM} × ${depthM} m   ·   ${tf.width} × ${tf.height} tiles @ ${cm} cm`, tone: "neutral" }
          : { text: `Too Small (${tf.width} × ${tf.height})  ·  Increase Width / Depth`, tone: "warn" },
        lines: [
          statusNotice
            ? `! ${statusNotice}`
            : "Drag the floor compass to move or spin your grid.",
        ],
        buttons,
        versionStamp: GAME_VERSION,
        onVersionStampTap: handleVersionTap,
      });
    }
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
   * Animate lift seal beacon, update 3D radial charge-up disc (`chargeProgress` in 0..1),
   * animate active handles, and report whether the player stands on the Brass Lift Seal.
   */
  update(
    dt: number,
    headPos: THREE.Vector3,
    showFloorGuide = false,
    chargeProgress = 0
  ): { onElevatorTile: boolean } {
    this.pulseTime += dt;
    this.handles.update(dt);

    const pulse = 1.0 + 0.06 * Math.sin(this.pulseTime * 3.6);
    const base = this.tileSize / 0.5;
    this.elevatorBeacon.scale.set(base * pulse, 1, base * pulse);

    // Distance check in world XZ against the live (possibly rotated) elevator center
    const dx = headPos.x - this.elevatorWorldPos.x;
    const dz = headPos.z - this.elevatorWorldPos.z;
    const onElevatorTile = Math.hypot(dx, dz) < this.tileSize * 0.44;

    // Diegetic 3D radial charge-up ring when standing on the Brass Lift Seal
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
