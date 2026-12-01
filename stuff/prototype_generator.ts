// --- Core Math & Constants ---
export const PAD = 1; // 1-tile padding to prevent unrelated walls from merging
export const WINDOW = 6; // Max difference in age before two tiles can safely physically overlap

export const DIRS = [
  { x: 0, y: -1 }, // 0: UP
  { x: 1, y: 0 },  // 1: RIGHT
  { x: 0, y: 1 },  // 2: DOWN
  { x: -1, y: 0 }  // 3: LEFT
];

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type TileNode = { x: number; y: number; age: number };

export interface Segment {
  id: number;
  type: 'corridor' | 'room';
  rect: Rect;
  startAge: number;
  endAge: number;
  exitPoint: Point;
  exitDir: number;
  path: TileNode[];
  tiles: TileNode[];
}

// --- Collision Math ---

function rectsIntersect(r1: Rect, r2: Rect, pad: number): boolean {
  return !(
    r2.x > r1.x + r1.w - 1 + pad ||
    r2.x + r2.w - 1 < r1.x - pad ||
    r2.y > r1.y + r1.h - 1 + pad ||
    r2.y + r2.h - 1 < r1.y - pad
  );
}

function timeIntersect(s1: Segment, s2: Segment, window: number): boolean {
  // Calculates the distance between two time ranges. 
  // If the distance is less than the window, they exist in the same timeframe.
  const dist = Math.max(0, Math.max(s1.startAge, s2.startAge) - Math.min(s1.endAge, s2.endAge));
  return dist <= window;
}

function collides(newSeg: Segment, existingSegs: Segment[], gridSize: number): boolean {
  // 1. Check Absolute Grid Bounds
  if (
    newSeg.rect.x < 0 || newSeg.rect.y < 0 ||
    newSeg.rect.x + newSeg.rect.w > gridSize ||
    newSeg.rect.y + newSeg.rect.h > gridSize
  ) return true;

  // 2. Check Chronological Intersection
  for (let i = 0; i < existingSegs.length; i++) {
    // Skip checking collision against the immediate parent segment!
    // They are physically attached, so their padded bounding boxes will naturally overlap.
    if (i === existingSegs.length - 1) continue;

    const seg = existingSegs[i];
    if (rectsIntersect(newSeg.rect, seg.rect, PAD) && timeIntersect(newSeg, seg, WINDOW)) {
      return true; // Invalid placement
    }
  }
  return false;
}

// --- Generator (Abridged for Spec, see implementation for createRoom/createCorridor) ---

export function generateMaze(gridSize: number, maxDepth: number): Segment[] {
  let attempts = 0;
  let longestMaze: Segment[] = [];
  const MAX_ATTEMPTS = 8000;

  // Depth-First Search (DFS) for Backtracking
  function dfs(currentSegs: Segment[], depth: number): Segment[] | null {
    if (currentSegs.length > longestMaze.length) longestMaze = [...currentSegs];
    if (attempts++ > MAX_ATTEMPTS) return null; // Safety timeout
    if (depth >= maxDepth) return currentSegs;  // Success

    const prev = currentSegs[currentSegs.length - 1];
    let options: Segment[] = generateRandomOptions(prev, depth, gridSize);

    for (const opt of options) {
      if (!collides(opt, currentSegs, gridSize)) {
        const result = dfs([...currentSegs, opt], depth + 1);
        if (result) return result; // Route succeeded
      }
    }
    return null; // Route dead-ended, rewind state and try next option
  }

  // Init Root
  const root = createCorridor({ x: Math.floor(gridSize / 2), y: gridSize - 1 }, 0, 3, 0, 0);
  let finalMaze = dfs([root], 1);
  
  return finalMaze || longestMaze; 
}
