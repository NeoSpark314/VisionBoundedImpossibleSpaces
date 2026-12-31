/** One line of Quest's runtime log, or undefined when it is about another process or refresh rate. */
export function parseVrApi(line, pid, hz) {
  const match = line.match(/^\s*(\d+\.\d+)\s+(\d+)\s+\d+\s+I\s+VrApi\s*:\s*FPS=(\d+)\/(\d+),/);
  if (!match || Number(match[2]) !== pid || Number(match[4]) !== hz) return;
  const field = pattern => {
    const n = Number(line.match(pattern)?.[1] ?? NaN);
    return Number.isFinite(n) ? n : null;
  };
  const appMs = field(/,App=([\d.]+)ms,/);
  if (!(appMs > 0)) return;
  return { end: Math.round(Number(match[1]) * 1000), fps: Number(match[3]), appMs,
    warpMs: field(/,TW=([\d.]+)ms,/), cpuMHz: field(/,(\d+)\/\d+MHz,/), gpuMHz: field(/,\d+\/(\d+)MHz,/),
    stale: field(/,Stale=(\d+),/) };
}

/**
 * Consecutive readings about a second apart, as windows with a start and an end on the headset's clock.
 * Without its predecessor nobody knows what time a reading covers, so gaps drop out.
 */
export function readWindows(lines, pid, hz) {
  const rows = lines.map(line => parseVrApi(line, pid, hz)).filter(Boolean);
  return rows.flatMap((row, i) => {
    const start = rows[i - 1]?.end;
    const span = row.end - start;
    return span >= 750 && span <= 1250 ? [{ ...row, start }] : [];
  });
}

export const within = (windows, from, to) => windows.filter(w => w.start >= from && w.end <= to);
