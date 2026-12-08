export function initial() {
  const points = Array(24).fill(0);
  for (const [i, n] of [
    [23, 2],
    [12, 5],
    [7, 3],
    [5, 5],
    [0, -2],
    [11, -5],
    [16, -3],
    [18, -5],
  ])
    points[i] = n;
  return {
    points,
    bar: [0, 0],
    off: [0, 0],
    turn: 0,
    dice: [],
    rolled: [],
    opening: true,
    winner: null,
    history: [],
    undo: [],
  };
}
export const copy = (s) => JSON.parse(JSON.stringify(s));
export function rawMoves(s, die) {
  const p = s.turn,
    sign = p === 0 ? 1 : -1,
    moves = [];
  const starts = s.bar[p]
    ? [24]
    : s.points.flatMap((n, i) => (n * sign > 0 ? [i] : []));
  for (const from of starts) {
    const to =
      from === 24
        ? p === 0
          ? 24 - die
          : die - 1
        : from + (p === 0 ? -die : die);
    if (to >= 0 && to < 24) {
      if (s.points[to] * sign >= -1) moves.push({ from, to, die });
    } else if (
      from !== 24 &&
      !s.bar[p] &&
      s.points.every((n, i) => n * sign <= 0 || (p === 0 ? i <= 5 : i >= 18))
    ) {
      const exact = p === 0 ? from + 1 : 24 - from;
      const further = s.points.some(
        (n, i) => n * sign > 0 && (p === 0 ? i > from : i < from),
      );
      if (die === exact || (die > exact && !further))
        moves.push({ from, to: 25, die });
    }
  }
  return moves;
}
export function applyMove(s, m) {
  const t = {
      ...s,
      points: [...s.points],
      bar: [...s.bar],
      off: [...s.off],
      dice: [...s.dice],
    },
    p = s.turn,
    sign = p === 0 ? 1 : -1;
  if (m.from === 24) t.bar[p]--;
  else t.points[m.from] -= sign;
  if (m.to === 25) t.off[p]++;
  else {
    if (t.points[m.to] === -sign) {
      t.points[m.to] = 0;
      t.bar[1 - p]++;
    }
    t.points[m.to] += sign;
  }
  t.dice.splice(t.dice.indexOf(m.die), 1);
  return t;
}
function sequences(s) {
  let best = [];
  for (const die of new Set(s.dice))
    for (const m of rawMoves(s, die)) {
      const next = applyMove(s, m),
        tails = sequences(next);
      if (!tails.length) best.push([m]);
      else for (const tail of tails) best.push([m, ...tail]);
    }
  if (!best.length) return [];
  const len = Math.max(...best.map((a) => a.length));
  return best.filter((a) => a.length === len);
}
export function legalMoves(s) {
  if (s.winner !== null) return [];
  let seq = sequences(s);
  if (seq[0]?.length === 1 && s.dice.length === 2 && s.dice[0] !== s.dice[1]) {
    const high = Math.max(...seq.map((a) => a[0].die));
    seq = seq.filter((a) => a[0].die === high);
  }
  return [...new Map(seq.map((a) => [JSON.stringify(a[0]), a[0]])).values()];
}
export function pip(s, p) {
  const sign = p === 0 ? 1 : -1;
  return s.points.reduce(
    (a, n, i) =>
      a + (n * sign > 0 ? Math.abs(n) * (p === 0 ? i + 1 : 24 - i) : 0),
    s.bar[p] * 25,
  );
}
