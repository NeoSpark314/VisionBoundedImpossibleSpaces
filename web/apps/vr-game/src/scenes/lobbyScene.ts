import * as THREE from "three";
import { tileKey } from "@vision-spaces/engine";
import { BIOME_LABELS, type DebugConfig } from "../core/debugConfig.js";
import { gridToWorld, MAX_TILE_SIZE, MIN_TILE_SIZE } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { SpatialPanel, type PanelButtonSpec } from "../ui/spatialPanel.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

export interface LobbyCallbacks {
  onAdjustTileSize: (deltaMeters: number) => void;
  onCycleRoomPreset: () => void;
  onNewSeed: () => void;
  onStartDescent: () => void;
  onInstantEnter: () => void;
  onToggleDebugMode: () => void;
  onCycleBiome: () => void;
  onToggleShowcase: () => void;
}

/**
 * Passthrough Main Menu Lobby:
 * - Renders live tiled physical floor-area preview directly onto the real room floor
 * - Places a 3D brass Elevator Tile on the exact physical start tile of the dungeon
 * - Hosts a unified 3D SpatialPanel (works identically with VR ray & Desktop mouse)
 * - In Desktop / non-AR fallback, adds a subtle architectural wireframe boundary box
 */
export class LobbyScene {
  readonly root = new THREE.Group();
  readonly menuPanel: SpatialPanel;

  private readonly previewGroup = new THREE.Group();
  private readonly elevatorBeacon: THREE.Mesh;
  private readonly fallbackWalls = new THREE.Group();
  private elevatorWorldPos = new THREE.Vector3();
  private tileSize = 0.5;
  private pulseTime = 0;

  constructor(mats: MaterialLibrary) {
    this.root.name = "lobby_passthrough_root";
    this.root.add(this.previewGroup);
    this.root.add(this.fallbackWalls);

    // Unified 3D menu panel hovering comfortably in front of the player
    this.menuPanel = new SpatialPanel(0.92, 0.66);
    this.menuPanel.mesh.position.set(0, 1.44, -1.15);
    this.root.add(this.menuPanel.mesh);

    // Subtle rising shimmer ring marking the Elevator Tile
    const ringGeo = new THREE.RingGeometry(0.17, 0.22, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf4c266,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.elevatorBeacon = new THREE.Mesh(ringGeo, ringMat);
    this.elevatorBeacon.position.y = 0.03;
    this.root.add(this.elevatorBeacon);

    // Keep reference to brass material via small decorative corner bollard template
    void mats;
  }

  /** Rebuild the physical floor preview, boundary outline, elevator tile, and menu text. */
  rebuild(
    director: DungeonDirector,
    mats: MaterialLibrary,
    isArPassthrough: boolean,
    debug: DebugConfig,
    cb: LobbyCallbacks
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
      const polyMat = new THREE.LineBasicMaterial({ color: 0xd9a95c });
      this.previewGroup.add(new THREE.Line(polyGeo, polyMat));

      // Subtle wireframe reference room when passthrough is unavailable (Desktop / VR)
      if (!isArPassthrough) {
        const floorPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(14, 14),
          new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.95 })
        );
        floorPlane.rotation.x = -Math.PI / 2;
        floorPlane.position.y = -0.01;
        this.fallbackWalls.add(floorPlane);

        const wallPts = fit.polygonMeters.map(([x, z]) => new THREE.Vector3(x, 2.35, z));
        wallPts.push(wallPts[0]!.clone());
        const topLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(wallPts),
          new THREE.LineBasicMaterial({ color: 0x383d46 })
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

        const tileMat = new THREE.MeshBasicMaterial({
          color: isElevator ? 0xd9a95c : isBlocked ? 0x6e2b2b : 0x2c3440,
          transparent: true,
          opacity: isElevator ? 0.55 : isBlocked ? 0.28 : isArPassthrough ? 0.32 : 0.65,
          side: THREE.DoubleSide,
        });
        const tileMesh = new THREE.Mesh(tileGeo, tileMat);
        tileMesh.position.set(pos.x, 0.005, pos.z);
        this.previewGroup.add(tileMesh);

        // Crisp hairline border per tile
        const edges = new THREE.EdgesGeometry(tileGeo);
        const edgeLine = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({
            color: isElevator ? 0xffd782 : isBlocked ? 0x994444 : 0x6c7a8e,
            transparent: true,
            opacity: 0.75,
          })
        );
        edgeLine.position.set(pos.x, 0.007, pos.z);
        this.previewGroup.add(edgeLine);
      }
    }

    // 3. 3D Brass Elevator Platform Base + Corner Bollards on the Start Tile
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

    const scale = tf.tileSize / 0.5;
    this.elevatorBeacon.position.set(this.elevatorWorldPos.x, 0.04, this.elevatorWorldPos.z);
    this.elevatorBeacon.scale.set(scale, 1, scale);

    // Place the SpatialPanel strictly INSIDE the physical play area (never behind a real wall!)
    const halfRoomX = Math.max(0.45, (tf.width * s) * 0.5 - 0.35);
    const halfRoomZ = Math.max(0.45, (tf.height * s) * 0.5 - 0.35);
    // Offset panel inward from the Elevator Tile toward the opposite side of the room center
    const toCenter = new THREE.Vector2(-this.elevatorWorldPos.x, -this.elevatorWorldPos.z);
    if (toCenter.lengthSq() < 0.04) {
      toCenter.set(0, -1); // Elevator near center -> place panel slightly North
    } else {
      toCenter.normalize();
    }
    const panelDist = Math.min(1.05, Math.max(0.7, Math.min(halfRoomX, halfRoomZ) * 0.85));
    const px = Math.max(-halfRoomX, Math.min(halfRoomX, this.elevatorWorldPos.x + toCenter.x * panelDist));
    const pz = Math.max(-halfRoomZ, Math.min(halfRoomZ, this.elevatorWorldPos.z + toCenter.y * panelDist));
    this.menuPanel.mesh.position.set(px, 1.42, pz);
    this.menuPanel.mesh.lookAt(this.elevatorWorldPos.x, 1.42, this.elevatorWorldPos.z);

    // 4. Refresh Unified 3D SpatialPanel Content
    const cm = Math.round(tf.tileSize * 100);
    const roomsStr =
      caps.supportedRoomSizes.length > 0
        ? caps.supportedRoomSizes.map((r) => `${r.width}×${r.height}`).join(", ")
        : "corridors only";
    const canDescend = caps.dominantSccSize > 0;

    const buttons: PanelButtonSpec[] = [
      {
        id: "tile_minus",
        label: "Tile −5 cm",
        x: 0.045,
        y: 0.49,
        w: 0.28,
        h: 0.1,
        disabled: tf.tileSize <= MIN_TILE_SIZE + 0.001,
        onClick: () => cb.onAdjustTileSize(-0.05),
      },
      {
        id: "tile_plus",
        label: "Tile +5 cm",
        x: 0.36,
        y: 0.49,
        w: 0.28,
        h: 0.1,
        disabled: tf.tileSize >= MAX_TILE_SIZE - 0.001,
        onClick: () => cb.onAdjustTileSize(0.05),
      },
      {
        id: "new_seed",
        label: "New Seed",
        x: 0.675,
        y: 0.49,
        w: 0.28,
        h: 0.1,
        onClick: cb.onNewSeed,
      },
      {
        id: "cycle_room",
        label: fit.source === "xr_boundary" ? "XR Boundary Active" : "Cycle Simulated Room",
        x: 0.045,
        y: 0.615,
        w: 0.6,
        h: 0.095,
        disabled: fit.source === "xr_boundary",
        onClick: cb.onCycleRoomPreset,
      },
      {
        id: "debug_toggle",
        label: debug.debugMode ? "Debug: ON" : "Debug: OFF",
        x: 0.675,
        y: 0.615,
        w: 0.28,
        h: 0.095,
        onClick: cb.onToggleDebugMode,
      },
    ];

    if (debug.debugMode) {
      buttons.push(
        {
          id: "dbg_biome",
          label: `Biome: ${BIOME_LABELS[debug.biomeOverride]}`,
          x: 0.045,
          y: 0.73,
          w: 0.44,
          h: 0.095,
          onClick: cb.onCycleBiome,
        },
        {
          id: "dbg_showcase",
          label: `Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`,
          x: 0.515,
          y: 0.73,
          w: 0.44,
          h: 0.095,
          onClick: cb.onToggleShowcase,
        },
        {
          id: "descend",
          label: "DESCEND (Elevator)",
          x: 0.045,
          y: 0.85,
          w: 0.44,
          h: 0.115,
          primary: true,
          disabled: !canDescend,
          onClick: cb.onStartDescent,
        },
        {
          id: "instant_enter",
          label: "INSTANT ENTER (Skip)",
          x: 0.515,
          y: 0.85,
          w: 0.44,
          h: 0.115,
          primary: true,
          disabled: !canDescend,
          onClick: cb.onInstantEnter,
        }
      );
    } else {
      buttons.push({
        id: "descend",
        label: "DESCEND INTO DUNGEON",
        x: 0.045,
        y: 0.76,
        w: 0.91,
        h: 0.15,
        primary: true,
        disabled: !canDescend,
        onClick: cb.onStartDescent,
      });
    }

    this.menuPanel.setContent({
      title: "Impossible Descent",
      subtitle: `${fit.label}  ·  ${debug.debugMode ? "Debug Sandbox Lobby" : "Passthrough Calibration Lobby"}`,
      lines: [
        `Grid Fit:  ${tf.width} × ${tf.height} tiles @ ${cm} cm  (${caps.walkableTiles} walkable)`,
        `Capacity:  SCC ${caps.dominantSccSize} states  ·  λ = ${caps.parryLambda.toFixed(3)} · ${caps.canUnwind ? "Cable-safe" : "Unbounded"}`,
        `Chambers:  ${roomsStr}`,
        canDescend
          ? "Step onto Brass Elevator Tile or click Descend."
          : "! Play area too small — decrease tile size or enlarge room.",
      ],
      buttons,
    });
  }

  /** Animate elevator ring and report whether player is standing on the Elevator Tile. */
  update(dt: number, headPos: THREE.Vector3): { onElevatorTile: boolean } {
    this.pulseTime += dt;
    const pulse = 1.0 + 0.06 * Math.sin(this.pulseTime * 3.8);
    const base = this.tileSize / 0.5;
    this.elevatorBeacon.scale.set(base * pulse, 1, base * pulse);
    const dx = Math.abs(headPos.x - this.elevatorWorldPos.x);
    const dz = Math.abs(headPos.z - this.elevatorWorldPos.z);
    return { onElevatorTile: dx < this.tileSize * 0.42 && dz < this.tileSize * 0.42 };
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
