// A fixed-seed landscape drawn once at high resolution.
export function paint(canvas) {
  const c = canvas.getContext("2d");
  let seed = 916;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function circle(x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function gradient(start, end, colors) {
    const g = c.createLinearGradient(0, start, 0, end);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  c.fillStyle = gradient(0, 840, [
    "#100e28",
    "#28225a",
    "#6846ab",
    "#bd86e5",
    "#ffc7bc",
  ]);
  c.fillRect(0, 0, 1000, 1300);
  for (let i = 0; i < 580; i++) {
    const x = rand() * 1000,
      y = rand() * 660,
      r = rand() ** 3 * 1.7 + 0.3;
    circle(x, y, r, "#fff9");
    if (r > 1.92) {
      c.fillStyle = "#fff7";
      c.fillRect(x - 5, y, 10, 1);
      c.fillRect(x, y - 5, 1, 10);
    }
  }
  const halo = c.createRadialGradient(510, 520, 185, 510, 520, 465);
  halo.addColorStop(0, "#ffbeed66");
  halo.addColorStop(1, "#feaaff00");
  circle(510, 520, 465, halo);
  circle(510, 520, 193, gradient(325, 706, ["#fff6ed", "#ffd6cc", "#ffacbd"]));
  for (let i = 0; i < 30; i++) {
    const x = rand() * 1250 - 150,
      y = 420 + rand() * 245;
    c.fillStyle = "#ffd9f429";
    c.beginPath();
    c.ellipse(x, y, rand() * 220, rand() * 5, -0.02, 0, 7);
    c.fill();
  }
  function mountains(points, color, rough, base = 840) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, base);
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1],
        [u, v] = points[i];
      for (let j = x; j < u; j += 3)
        c.lineTo(
          j,
          y +
            ((v - y) * (j - x)) / (u - x) +
            Math.sin(j * 0.071) * rough +
            rand() * rough,
        );
    }
    c.lineTo(1000, base);
    c.fill();
  }
  mountains(
    [
      [0, 560],
      [120, 520],
      [300, 655],
      [430, 590],
      [570, 675],
      [780, 560],
      [1000, 635],
    ],
    "#80579d",
    5,
  );
  mountains(
    [
      [0, 480],
      [170, 610],
      [230, 589],
      [415, 709],
      [540, 675],
      [625, 701],
      [820, 612],
      [920, 505],
      [1000, 568],
    ],
    "#543679",
    6,
  );
  mountains(
    [
      [0, 595],
      [100, 650],
      [160, 645],
      [360, 724],
      [550, 782],
      [780, 670],
      [850, 680],
      [1000, 580],
    ],
    "#35265e",
    4,
  );
  c.fillStyle = gradient(795, 1120, [
    "#bb83ca",
    "#624a92",
    "#1b173a",
    "#0e0e22",
  ]);
  c.fillRect(0, 795, 1000, 505);
  for (let i = 0; i < 1150; i++) {
    const y = 795 + rand() * 265,
      x = rand() * 1000;
    c.fillStyle = Math.abs(x - 510) < rand() * 165 ? "#ffd9cf80" : "#241d5233";
    c.fillRect(x, y, rand() * 58, rand() * 3);
  }
  function pine(x, y, h, color) {
    c.fillStyle = color;
    c.fillRect(x - h * 0.014, y - h * 0.86, h * 0.028, h * 0.86);
    for (let i = 0; i < 15; i++) {
      const v = y - h + i * h * 0.055,
        w = h * (i + 1) * 0.012;
      for (const d of [-1, 1]) {
        c.beginPath();
        c.moveTo(x, v);
        c.lineTo(x + d * w * (0.7 + rand() * 0.45), v + h * 0.16);
        c.lineTo(x, v + h * 0.12);
        c.fill();
      }
    }
  }
  for (const side of [0, 1]) {
    c.save();
    if (side) {
      c.translate(1000, 0);
      c.scale(-1, 1);
    }
    for (let i = 0; i < 3; i++) {
      const w = [460, 365, 300][i] - (side ? i * 26 : 0),
        color = ["#271b47", "#181434", "#0d0d20"][i];
      for (let x = 0; x < w; x += 2) {
        const y = 810 + i * 80 - (w - x) * (side ? 0.33 : 0.24) + rand() * 5;
        c.fillStyle = color;
        c.fillRect(x, y, 3, 810 + 80 * i - y + (w - x) * 0.18 + rand() * 5);
        if (rand() < 0.4)
          pine(x, y + 5, (w - x) * rand() * (0.19 + i * 0.16) + 7, color);
      }
    }
    pine(90, 1060, side ? 460 : 375, "#0d0d20");
    pine(174, 1090, side ? 290 : 250, "#0d0d20");
    c.restore();
  }
  const bat = new Path2D(
    "M0 5Q26 4 41 23L45 13L50 18L55 13L59 23Q74 4 100 5Q87 13 87 30Q69 23 67 40Q56 38 50 56Q44 38 33 40Q31 23 13 30Q13 13 0 5Z",
  );
  for (const [x, y, s, a] of [
    [225, 410, 0.45, -0.4],
    [308, 463, 0.65, 0.3],
    [431, 493, 1.26, -0.17],
    [579, 423, 0.65, -0.42],
    [657, 359, 0.4, 0.12],
    [739, 321, 0.25, -0.28],
    [782, 260, 0.18, 0.1],
  ]) {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.scale(s, s);
    c.fillStyle = "#191333";
    c.fill(bat);
    c.restore();
  }
  c.fillStyle = gradient(910, 1260, ["#0c0c1a00", "#0c0c1aec", "#0c0c1a"]);
  c.fillRect(0, 910, 1000, 390);
}
