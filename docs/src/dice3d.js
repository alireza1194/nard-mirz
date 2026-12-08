const orientations = {
  1: [0, 0],
  2: [-90, 0],
  3: [0, -90],
  4: [0, 90],
  5: [90, 0],
  6: [0, 180],
};
const dotMap = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
export class TableDice {
  constructor(board) {
    this.slots = [];
    this.values = [3, 5];
    this.inFlight = false;
    this.stage = document.createElement('div');
    this.stage.className = 'dice-stage';
    this.stage.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 2; i++) {
      const slot = document.createElement('div');
      slot.className = 'die-slot die-slot-' + i;
      const shadow = document.createElement('div');
      shadow.className = 'cube-shadow';
      const tilt = document.createElement('div');
      tilt.className = 'cube-tilt';
      const cube = document.createElement('div');
      cube.className = 'cube';
      for (let face = 1; face <= 6; face++) {
        const f = document.createElement('div');
        f.className = 'cube-face face-' + face;
        for (let j = 0; j < 9; j++) {
          const dot = document.createElement('i');
          if (!dotMap[face].includes(j)) dot.className = 'empty-pip';
          f.appendChild(dot);
        }
        cube.appendChild(f);
      }
      tilt.appendChild(cube);
      const rest = document.createElement('div');
      rest.className = 'rest-die';
      for (let j = 0; j < 9; j++) rest.appendChild(document.createElement('i'));
      slot.append(shadow, tilt, rest);
      this.stage.appendChild(slot);
      this.slots.push({ slot, shadow, tilt, cube, rest, x: 0, y: 0 });
    }
    board.appendChild(this.stage);
    this.set([3, 5]);
  }
  set(values) {
    if (this.inFlight) return;
    this.values = values;
    this.slots.forEach((item, i) => {
      const [x, y] = orientations[values[i]];
      item.x = x;
      item.y = y;
      Array.from(item.rest.children).forEach((dot, j) => {
        dot.style.visibility = dotMap[values[i]].includes(j)
          ? 'visible'
          : 'hidden';
      });
      item.cube.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`;
    });
  }
  begin() {
    if (this.inFlight) return;
    this.inFlight = true;
    this.startedAt = performance.now();
    this.stage.classList.add('tossing');
    this.slots.forEach((item, i) => {
      item.spin = item.cube.animate(
        [
          { transform: `rotateX(${item.x}deg) rotateY(${item.y}deg)` },
          {
            transform: `rotateX(${item.x + 1440 + i * 360}deg) rotateY(${item.y + 1080}deg)`,
          },
        ],
        { duration: 950 + i * 130, iterations: Infinity, easing: 'linear' },
      );
      item.bounce = item.tilt.animate(
        [
          {
            transform: 'translate3d(120px,-65px,80px) rotateZ(-25deg)',
            offset: 0,
          },
          {
            transform: 'translate3d(55px,-90px,130px) rotateZ(20deg)',
            offset: 0.28,
          },
          {
            transform: 'translate3d(-25px,0px,0px) rotateZ(-8deg)',
            offset: 0.58,
          },
          {
            transform: 'translate3d(-12px,-25px,35px) rotateZ(7deg)',
            offset: 0.74,
          },
          { transform: 'translate3d(0,0,0) rotateZ(0deg)', offset: 1 },
        ],
        { duration: 1250 + i * 170, fill: 'both', easing: 'ease-in-out' },
      );
      item.shade = item.shadow.animate(
        [
          { transform: 'translateX(110px) scale(.55)', opacity: 0.14 },
          {
            transform: 'translateX(45px) scale(.6)',
            opacity: 0.18,
            offset: 0.28,
          },
          {
            transform: 'translateX(-25px) scale(1.2)',
            opacity: 0.5,
            offset: 0.58,
          },
          { transform: 'translateX(0) scale(1)', opacity: 0.4 },
        ],
        { duration: 1250 + i * 170, fill: 'both' },
      );
    });
  }
  async land(values) {
    if (!this.inFlight) this.begin();
    await new Promise((r) =>
      setTimeout(r, Math.max(0, 1300 - (performance.now() - this.startedAt))),
    );
    const animations = this.slots.map((item, i) => {
      const transform = getComputedStyle(item.cube).transform;
      item.spin?.cancel();
      const [x, y] = orientations[values[i]],
        end = `rotateX(${x + 720}deg) rotateY(${y + 360}deg)`;
      item.cube.style.transform = end;
      const a = item.cube.animate([{ transform }, { transform: end }], {
        duration: 430 + i * 100,
        easing: 'cubic-bezier(.12,.75,.22,1)',
        fill: 'both',
      });
      return a.finished
        .catch(() => {})
        .then(() => {
          a.cancel();
          item.bounce?.cancel();
          item.shade?.cancel();
          item.x = x;
          item.y = y;
          item.cube.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`;
        });
    });
    await Promise.all(animations);
    this.values = values;
    this.inFlight = false;
    this.stage.classList.remove('tossing');
    this.set(values);
  }
  cancel() {
    this.slots.forEach((item) => {
      item.spin?.cancel();
      item.bounce?.cancel();
      item.shade?.cancel();
    });
    this.inFlight = false;
    this.stage.classList.remove('tossing');
    this.set(this.values);
  }
}
