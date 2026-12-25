// Public API for @vision-spaces/engine
export * from "./types.js";
export {
  DIRS,
  buildWalkableSet,
  createRng,
  d1,
  dInf,
  inGrid,
  makeRectMask,
  roomTiles,
  tileEq,
  tileKey,
  turnOfTriple,
} from "./grid.js";
export {
  checkFloorPlan,
  checkFloorPlanLocal,
  checkWalk,
  floorPlanAdjacency,
  floorPlanVisibleSet,
  minRevisitGap,
  visibleComponent,
  windingTrajectory,
} from "./verifier.js";
export {
  buildAutomaton,
  nontrivialSccs,
  snippetKey,
  type AutomatonGraph,
  type SnippetState,
} from "./automaton.js";
export {
  buildBoundedWindingPolicy,
  buildTiltedPolicy,
  solveSparsePerronPolicy,
  type BoundedWindingPolicy,
  type SparseMarkovPolicy,
} from "./markov.js";
export {
  analyzeRooms,
  buildRoomFloorPlan,
  computeBoundedSteering,
  isDoorwayValidLocal,
  roomHeadingDelta,
  type BoundedSteeringTable,
  type OneExitDoorway,
  type PassThroughGadget,
  type RoomAnalysis,
} from "./rooms.js";
export { isAlcoveValidLocal, validAlcoveCandidates } from "./spurs.js";
export { SpaceSession, createSpaceSession } from "./session.js";
export {
  EXPLORER_PRESETS,
  G3_PERIMETER_CCW,
  G4_FIG8_ALPHA,
  G4_FIG8_BETA,
  G5_ZERO_WINDING_CYCLE,
  type ExplorerPreset,
} from "./presets.js";
