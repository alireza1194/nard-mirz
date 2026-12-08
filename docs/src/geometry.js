// Native photograph dimensions: display scale is identical horizontally and vertically.
export const W = 1448,
  H = 1086,
  L = 132,
  HALF = 562,
  R = 754,
  BAR = R - L - HALF,
  T = H * 0.044,
  B = H * 0.958,
  P = HALF / 6,
  RADIUS = 33,
  STEP = 65,
  LENGTH = H * 0.31;
export function pointPosition(index) {
  const physical = (index + 12) % 24;
  const col = physical >= 12 ? physical - 12 : 11 - physical;
  return {
    x: (col < 6 ? L + col * P : R + (col - 6) * P) + P / 2,
    y: physical >= 12 ? T : B,
    top: physical >= 12,
    col,
  };
}
export function stackPosition(index, count, ordinal = count - 1) {
  const p = pointPosition(index),
    step = Math.min(STEP, 275 / Math.max(1, count - 1));
  return { ...p, y: p.y + (p.top ? 1 : -1) * (RADIUS + 3 + ordinal * step) };
}
export function boardHit(x, y) {
  if (y < T || y > B) return -1;
  if (x > L + HALF && x < R) return 24;
  if ((x > W * 0.029 && x < W * 0.074) || (x > W * 0.924 && x < W * 0.977))
    return 25;
  let col;
  if (x >= L && x < L + HALF) col = Math.floor((x - L) / P);
  else if (x >= R && x < R + HALF) col = 6 + Math.floor((x - R) / P);
  else return -1;
  const physical = y < H / 2 ? 12 + col : 11 - col;
  return (physical + 12) % 24;
}
