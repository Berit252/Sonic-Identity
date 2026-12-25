// Each repeat is a square in a local -50..50 coordinate system. Quarter
// circles and diagonals run to the next tile, independently of the UV atlas.
// The numbered groups follow the photographs indexed in FIELDNOTES.md.
export const FAMILIES = [
  'Fuxing / clipped corners',
  'Xiangyang / star and knot',
  'Nanchang / lobes',
  'Sinan / star cross',
  'Huashan / roundel',
  'Jianguo / diagonal trellis',
  'Ruijin / diamond star',
  'Yanqing / linked arcs',
  'Beijing / two rosettes',
  'Beijing / ogee',
  'Beijing / carnation',
  'Blackstone / honeycomb',
  'Fuxing / key border',
  'Sinan / diamond border',
  'Nanchang / folded squares',
  'Huashan / chain',
  'Xujiahui / radial leaves',
  'Yanqing / cross'
];

// Mortar white, carbon, a strong oxide, a second pigment and a middle value.
const PIGMENTS = [
  ['#f4dfae', '#242937', '#ae3824', '#528e92', '#df9c3b'],
  ['#fff1cb', '#152e3c', '#167a81', '#d45b3c', '#9aaf88'],
  ['#f5dfab', '#281e28', '#b14631', '#648db9', '#dcad53'],
  ['#f6edce', '#242129', '#255b9d', '#b05c38', '#81b4be'],
  ['#ffe8ca', '#342021', '#983844', '#487269', '#d9995a'],
  ['#eee2c7', '#1b2736', '#2b6862', '#ca9c43', '#99b8ab']
];

export function tileDesign(id) {
  // A complete set of 18 different repeats faces each side. The three
  // instances of one family always have different stencil geometries.
  const bank = id % 3;
  const family = (Math.floor(id / 3) * 7 + bank * 5 + 2) % FAMILIES.length;
  const version = (bank + family * 2 + Math.floor(family / 4)) % 3;
  const palette = [...PIGMENTS[(family + version * 5) % PIGMENTS.length]];
  if (version === 2) {
    [palette[0], palette[1], palette[2], palette[4]] = [palette[1], palette[0], palette[4], palette[2]];
  }
  if (family === 16) palette[1] = version === 2 ? '#dda945' : '#a03529';
  return { family, version, name: FAMILIES[family], palette };
}

export function drawRepeat(c, design, index = 0) {
  const { family, version: v, palette } = design;
  const [paper, ink, red, blue, gold] = palette;
  const quarter = Math.PI / 2;
  const turn = (n, draw, angle = 0) => {
    c.save();
    c.rotate(angle);
    for (let i = 0; i < n; i++) {
      draw(i);
      c.rotate((4 * quarter) / n);
    }
    c.restore();
  };
  const fill = (color) => {
    c.closePath();
    c.fillStyle = color;
    c.fill();
  };
  const poly = (color, ...coords) => {
    c.beginPath();
    for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1]);
    fill(color);
  };
  const rect = (color, x, y, w, h) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const square = (color, r) => rect(color, -r, -r, 2 * r, 2 * r);
  const disc = (color, r, x = 0, y = 0) => {
    c.beginPath();
    c.arc(x, y, r, 0, 4 * quarter);
    fill(color);
  };
  const diamond = (color, r) => poly(color, 0, -r, r, 0, 0, r, -r, 0);
  const star = (color, n, outer, inner, phase = 0) => {
    c.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n + phase;
      const r = i % 2 ? inner : outer;
      c.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    fill(color);
  };
  const line = (color, width, ...coords) => {
    c.beginPath();
    for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1]);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  const clover = (color, r) => {
    turn(4, () => disc(color, r * 0.515, 0, -r * 0.485));
    disc(color, r * 0.5);
  };
  const leaf = (color, h, w, y = 0) => {
    c.beginPath();
    c.moveTo(0, -y);
    c.bezierCurveTo(-w * 1.27, -y - h * 0.31, -w, -y - h * 0.62, 0, -y - h);
    c.bezierCurveTo(w, -y - h * 0.62, w * 1.27, -y - h * 0.31, 0, -y);
    fill(color);
  };
  const rosette = (color, n, r) => turn(n, () => leaf(color, r, (r * 2) / n));
  const corners = (r, color) => turn(4, () => disc(color, r, 50, 50));
  const bud = (color, r) => {
    c.save();
    c.scale(r / 20, r / 20);
    c.beginPath();
    c.moveTo(-2, -1);
    c.quadraticCurveTo(-3, -10, -11, -14);
    c.quadraticCurveTo(-8, -19, -4, -16);
    c.lineTo(0, -21);
    c.lineTo(4, -16);
    c.quadraticCurveTo(8, -19, 11, -14);
    c.quadraticCurveTo(3, -10, 2, -1);
    fill(color);
    c.restore();
  };
  const medallion = (col, r) => {
    if (v === 0) clover(col, r);
    if (v === 1) star(col, 8, r, r * 0.66);
    if (v === 2) turn(4, () => bud(col, r), quarter / 2);
  };

  c.save();
  c.beginPath();
  c.rect(-50, -50, 100, 100);
  c.clip();
  c.lineJoin = 'miter';
  square(paper, 51);
  switch (family) {
    case 0: // ochre octagons and corner keys
      square(gold, 51);
      turn(4, () => {
        poly(ink, 50, 19, 19, 50, 50, 50);
        poly(blue, 50, 25, 25, 50, 50, 50);
        if (v) poly(paper, 50, 32, 32, 50, 50, 50);
        if (v === 2) poly(red, 50, 40, 40, 50, 50, 50);
      });
      if (v === 1) {
        diamond(ink, 30);
        diamond(gold, 23);
        clover(red, 14);
      }
      if (v === 2) {
        disc(ink, 31);
        disc(paper, 26);
        rosette(red, 8, 23);
      }
      break;
    case 1: // diamond, eight blue points and four corner joints
      square(ink, 51);
      diamond(gold, 76);
      star(blue, 8, 48, 29);
      star(paper, 8, 38, 23, Math.PI / 8);
      diamond(red, 24);
      medallion(gold, 15);
      disc(ink, 3);
      if (v !== 0) corners(15, v === 1 ? red : paper);
      break;
    case 2: // four lobes alternating with eight-point corner flowers
      square(ink, 51);
      clover(paper, 54);
      clover(red, 45);
      clover(gold, 38);
      clover(ink, 33);
      diamond(red, 25);
      diamond(paper, 16);
      medallion(ink, 11);
      turn(4, () => {
        c.save();
        c.translate(50, 50);
        star(red, 8, 29, 20);
        star(paper, 8, 24, 16);
        diamond(ink, 10);
        c.restore();
      });
      break;
    case 3:
      square(red, 51);
      square(gold, 37);
      turn(4, () => {
        rect(ink, 18, 18, 11, 11);
        poly(blue, -21, -19, 0, -49, 21, -19);
        poly(paper, -17, -19, 0, -32, 17, -19);
        if (v > 0) poly(gold, 0, -37, 11, -50, -11, -50);
      });
      square(ink, 18);
      medallion(paper, 15);
      disc(gold, 3.5);
      break;
    case 4:
      square(red, 51);
      corners(21, paper);
      corners(14, red);
      disc(paper, 50);
      disc(ink, 46);
      turn(v === 1 ? 24 : 32, () => disc(paper, 2.5, 0, -43));
      disc(paper, 40);
      disc(red, 37);
      turn(
        v === 1 ? 6 : 4,
        () => {
          bud(paper, 31);
          leaf(red, 10, 3, 12);
        },
        v === 2 ? 0 : quarter / 2
      );
      disc(gold, 5);
      break;
    case 5: // Jianguo West, a flower on the intersections AND cell centres
      square(red, 51);
      diamond(paper, 42);
      medallion(red, 25);
      disc(paper, 8);
      turn(4, () => {
        poly(paper, 50, 8, 8, 50, 50, 50);
        poly(ink, -10, -50, 0, -40, 10, -50);
        c.save();
        c.translate(50, 50);
        medallion(red, 25);
        disc(paper, 8);
        c.restore();
      });
      break;
    case 6:
      square(gold, 51);
      diamond(paper, 50);
      star(red, 8, 40, 22, Math.PI / 8);
      diamond(ink, 25);
      diamond(red, 20);
      if (v) medallion(paper, 14);
      turn(4, () => {
        poly(ink, 34, 50, 50, 34, 50, 50);
        rect(v === 2 ? red : blue, 36, 36, 14, 14);
        poly(red, -9, -50, 0, -41, 9, -50);
      });
      break;
    case 7:
      square(blue, 51);
      corners(37, ink);
      corners(31, paper);
      corners(27, red);
      square(ink, 38);
      square(paper, 34);
      square(blue, 30);
      corners(34, ink);
      corners(30, paper);
      corners(26, blue);
      turn(4, () => {
        rect(ink, 44, 20, 6, 30);
        rect(ink, 20, 44, 30, 6);
        rect(gold, 47, 22, 3, 28);
        rect(gold, 22, 47, 28, 3);
      });
      medallion(ink, 24);
      disc(gold, 5);
      break;
    case 8: {
      const flip = (index + v) % 2;
      square(flip ? paper : blue, 51);
      turn(4, () => poly(flip ? red : gold, -24, -24, 0, -50, 24, -24));
      square(flip ? paper : ink, 24);
      star(flip ? blue : paper, 8 + v * 2, 18, 12);
      if (v) disc(flip ? paper : red, 6);
      break;
    }
    case 9:
      square(blue, 51);
      clover(paper, 51);
      clover(blue, 44);
      turn(
        4,
        () => {
          c.save();
          c.translate(50, 50);
          star(gold, 8, 32, 24);
          medallion(red, 14);
          c.restore();
          leaf(ink, 27, 10, 5);
          leaf(paper, 18, 5, 7);
        },
        0
      );
      disc(red, 7);
      break;
    case 10:
      turn(
        4,
        () => {
          bud(red, v === 1 ? 33 : 39);
          if (v === 2) leaf(paper, 12, 3, 17);
          c.save();
          c.translate(50, 50);
          c.rotate(-quarter / 2);
          leaf(blue, 28, 6, 4);
          c.restore();
        },
        0
      );
      if (v === 1) {
        rosette(ink, 4, 21);
        corners(13, red);
      }
      if (v === 2) turn(4, () => leaf(gold, 29, 6, 8), quarter / 2);
      break;
    case 11: {
      // small ceramic tesserae, separate grout and sixfold flower
      square(ink, 51);
      const pitch = 100 / [8, 10, 12][v];
      for (let j = -8; j <= 8; j++)
        for (let i = -7; i <= 7; i++) {
          const x = (i + (j % 2) * 0.5) * pitch,
            y = j * pitch * 0.866;
          const d = Math.hypot(x, y) / pitch;
          let hue = paper;
          if (d > 0.5 && d < 1.24) hue = red;
          if (v === 0 && Math.max(Math.abs(y), Math.abs(y) * 0.5 + Math.abs(x) * 0.866) > 37) hue = blue;
          if (v === 1 && Math.abs(j) % 4 === 0 && i % 2 === 0) hue = blue;
          if (v === 2 && Math.abs(d - 3) < 0.45) hue = gold;
          c.save();
          c.translate(x, y);
          star(hue, 3, pitch * 0.53, pitch * 0.53, Math.PI / 6);
          c.restore();
        }
      break;
    }
    case 12:
      square(gold, 51);
      line(ink, 12, -51, -34, 30, -34, 30, 12, -8, 12, -8, -10);
      line(ink, 12, 51, 34, -30, 34, -30, -12);
      if (v === 1) line(red, 5, -51, 47, 51, 47);
      if (v === 2) {
        rect(red, 39, -23, 11, 43);
        rect(red, -50, -23, 11, 43);
      }
      if (v === 1) disc(blue, 9, -8, -9);
      break;
    case 13:
      diamond(ink, 50);
      diamond(gold, 43);
      turn(4, () => {
        if (v === 0) bud(ink, 34);
        if (v === 1) {
          leaf(red, 31, 12);
          leaf(paper, 22, 4);
        }
        if (v === 2) {
          disc(red, 11, 0, -21);
          disc(ink, 5, 0, -21);
        }
      });
      corners(12, red);
      disc(ink, 6);
      break;
    case 14:
      square(red, 51);
      turn(4, () => {
        poly(blue, -50, -50, -4, -50, -29, -25);
        poly(gold, -50, -50, -50, 0, -27, -26);
        poly(ink, -29, -27, 29, -27, 0, -2);
        poly(paper, -29, -27, -29, 29, -3, 0);
      });
      square(v === 0 ? blue : ink, 16);
      if (v) medallion(paper, 13);
      break;
    case 15:
      disc(ink, 46);
      disc(gold, 42);
      disc(paper, 33);
      turn(4, () => {
        c.save();
        c.translate(50, 50);
        disc(ink, 29);
        disc(gold, 25);
        disc(red, 16);
        c.restore();
        if (v === 2) rect(red, -4, -48, 8, 16);
      });
      rosette(red, 4 + 2 * v, 30);
      disc(ink, 7);
      break;
    case 16:
      turn(
        4,
        () => {
          bud(ink, 42);
          c.save();
          c.rotate(quarter / 2);
          leaf(ink, 41, 9, 6);
          leaf(paper, 24, 4, 12);
          if (v === 1) disc(ink, 6, 0, -55);
          if (v === 2) {
            disc(ink, 10, 0, -55);
            disc(paper, 6, 0, -55);
          }
          c.restore();
        },
        v === 1 ? quarter / 2 : 0
      );
      disc(paper, 9);
      disc(ink, 5);
      break;
    case 17:
      square(ink, 51);
      corners(44, paper);
      corners(39, blue);
      turn(4, () => {
        rect(gold, -9, -50, 18, 51);
        rect(ink, -5, -50, 10, 51);
        if (v === 1) {
          disc(paper, 8, 0, -32);
          disc(red, 5, 0, -32);
        }
        if (v === 2) poly(red, -12, -35, 0, -49, 12, -35, 0, -23);
      });
      diamond(paper, 26);
      medallion(red, 17);
      break;
  }
  c.restore();
}
