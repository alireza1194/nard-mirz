import {
  W,
  H,
  L,
  HALF,
  BAR,
  T,
  B,
  P,
  RADIUS,
  LENGTH,
  pointPosition,
  stackPosition,
  boardHit,
} from './geometry.js';
export { pointPosition };
const images = {};
let backing,
  lastTheme = '';
export function loadMaterials(onReady) {
  for (const name of ['board-mirz', 'checkers-classic']) {
    const image = new Image();
    image.onload = () => {
      images[name] = image;
      backing = null;
      onReady();
    };
    image.src =
      (document.body.dataset.assets ||
        new URL('../assets/', import.meta.url).href) +
      name +
      '.webp';
  }
}
function background(theme) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  c.fillStyle = '#1e261c';
  c.fillRect(0, 0, W, H);
  if (images['board-mirz']) {
    if (theme === 'rosewood') c.filter = 'brightness(.78) saturate(.82)';
    c.drawImage(images['board-mirz'], 0, 0, W, H);
    c.filter = 'none';
  } else {
    c.fillStyle = '#d6c6a0';
    c.font = '20px Tahoma';
    c.textAlign = 'center';
    c.fillText('در حال آماده‌شدن تخته…', W / 2, H / 2);
  }
  return canvas;
}
function checker(c, x, y, r, black, selected = false) {
  c.save();
  if (selected) {
    c.strokeStyle = '#e5d8a7';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(x, y, r + 5, 0, Math.PI * 2);
    c.stroke();
  }
  const sprite = images['checkers-classic'];
  if (sprite) {
    const cell = sprite.width / 2,
      size = r * 2.9;
    c.drawImage(
      sprite,
      black ? cell : 0,
      0,
      cell,
      sprite.height,
      x - size / 2,
      y - size / 2,
      size,
      size,
    );
  } else {
    c.fillStyle = black ? '#11120f' : '#e8dfb6';
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
function destination(c, s, index, selected, dieValues, pulse) {
  if (index === 25) {
    c.fillStyle = '#c8d8a83d';
    c.fillRect(
      s.turn === 0 ? W * 0.924 : W * 0.029,
      s.turn === 0 ? H * 0.55 : T,
      W * 0.052,
      H * 0.39,
    );
    return;
  }
  const point = pointPosition(index),
    count = Math.abs(s.points[index]);
  const y =
    point.y +
    (point.top ? 1 : -1) * Math.min(RADIUS + 4 + count * 65, LENGTH + 18);
  if (selected >= 0) {
    c.fillStyle = '#bdcda522';
    c.beginPath();
    c.moveTo(point.x - P / 2 + 6, point.y);
    c.lineTo(point.x + P / 2 - 6, point.y);
    c.lineTo(point.x, point.y + (point.top ? LENGTH : -LENGTH));
    c.closePath();
    c.fill();
    c.fillStyle = '#183027d9';
    c.strokeStyle = '#c1dab1';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(point.x, y, RADIUS, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#eff2d8';
    c.textAlign = 'center';
    c.font = '600 22px Georgia';
    c.fillText(dieValues.join(' / '), point.x, y + 8);
  } else {
    c.fillStyle = `rgba(202,220,171,${pulse})`;
    c.beginPath();
    c.arc(point.x, y, 6, 0, Math.PI * 2);
    c.fill();
  }
}
export function drawBoard(canvas, s, selected, moves, theme = 'walnut') {
  const css = canvas.getBoundingClientRect().width,
    dpr = Math.min(window.devicePixelRatio || 1, 2),
    scale = Math.max(1, (css * dpr) / W);
  if (canvas.width !== Math.round(W * scale)) {
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
  }
  const c = canvas.getContext('2d');
  c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  c.clearRect(0, 0, W, H);
  if (!backing || lastTheme !== theme) {
    backing = background(theme);
    lastTheme = theme;
  }
  c.drawImage(backing, 0, 0);
  for (let index = 0; index < 24; index++) {
    const count = Math.abs(s.points[index]);
    for (let ordinal = 0; ordinal < count; ordinal++) {
      const { x, y } = stackPosition(index, count, ordinal);
      checker(
        c,
        x,
        y,
        RADIUS,
        s.points[index] < 0,
        selected === index && ordinal === count - 1,
      );
    }
  }
  for (let player = 0; player < 2; player++) {
    for (let ordinal = 0; ordinal < s.bar[player]; ordinal++)
      checker(
        c,
        L + HALF + BAR / 2,
        H * 0.5 + (player ? -1 : 1) * (32 + ordinal * 51),
        27,
        player === 1,
        selected === 24 && s.turn === player && ordinal === s.bar[player] - 1,
      );
    for (let ordinal = 0; ordinal < s.off[player]; ordinal++) {
      const x = player === 0 ? W * 0.95 : W * 0.05,
        y = player === 0 ? B - 17 - ordinal * 19 : T + 17 + ordinal * 19;
      c.fillStyle = player === 0 ? '#e8dbad' : '#151711';
      c.strokeStyle = player === 0 ? '#fff2c3' : '#52564a';
      c.lineWidth = 1;
      c.beginPath();
      c.roundRect(x - 26, y - 6, 52, 12, 4);
      c.fill();
      c.stroke();
    }
  }
  const pulse = 0.65 + Math.sin(performance.now() / 350) * 0.12;
  if (selected < 0) {
    for (const from of new Set(moves.map((m) => m.from))) {
      c.strokeStyle = `rgba(237,221,175,${pulse})`;
      c.lineWidth = 2;
      c.setLineDash([4, 5]);
      if (from === 24) c.strokeRect(L + HALF + 5, H * 0.35, BAR - 10, H * 0.3);
      else {
        const { x, y } = stackPosition(from, Math.abs(s.points[from]));
        c.beginPath();
        c.arc(x, y, RADIUS + 5, 0, Math.PI * 2);
        c.stroke();
      }
      c.setLineDash([]);
    }
  }
  const shown = selected < 0 ? moves : moves.filter((m) => m.from === selected);
  for (const to of new Set(shown.map((m) => m.to)))
    destination(
      c,
      s,
      to,
      selected,
      [...new Set(shown.filter((m) => m.to === to).map((m) => m.die))],
      pulse,
    );
}
export function hitPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return boardHit(
    ((event.clientX - rect.left) / rect.width) * W,
    ((event.clientY - rect.top) / rect.height) * H,
  );
}
