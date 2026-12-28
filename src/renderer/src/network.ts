// The links and their labels must stay centered on the same points as the painted orbits.
export const network = [
  ['helm', 0.5, 0.45],
  ['radar', 0.263, 0.143],
  ['forge', 0.737, 0.143],
  ['pulse', 0.16, 0.45],
  ['sentinel', 0.84, 0.45],
  ['signal', 0.263, 0.757],
  ['beacon', 0.737, 0.757],
] as const;

export function drawNetwork(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  working: readonly string[],
) {
  let seed = 127;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const container = c.canvas.parentElement!;

  const { PI, sin, cos, min } = Math;
  const u = w / 2,
    v = h * network[0][2],
    r = min(w * 0.134, h * 0.16, 129);
  container.style.setProperty('--core', r + 'px');
  function bloom(x: number, y: number, radius: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    c.fillStyle = g;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  function point(x: number, y: number, size: number, color: string | CanvasGradient) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, size, 0, 2 * PI);
    c.fill();
  }
  bloom(u, v, r * 3.1, '#0e505d70');
  c.lineWidth = 0.7;
  c.strokeStyle = '#6ba3b943';
  for (const scale of [1.39, 1.72, 2.46, 3.1]) {
    c.beginPath();
    c.setLineDash(scale === 1.72 || scale === 3.1 ? [1.2, 5] : []);
    c.arc(u, v, r * scale, 0, PI * 2);
    c.stroke();
  }
  c.setLineDash([]);
  for (let i = 0; i < 120; i++) {
    const a = (PI * i) / 60,
      l = i % 5 === 0 ? 7 : 3;
    c.beginPath();
    c.moveTo(u + r * 1.39 * cos(a), v + r * 1.39 * sin(a));
    c.lineTo(u + (r * 1.39 + l) * cos(a), v + (r * 1.39 + l) * sin(a));
    c.stroke();
  }
  for (let i = 0; i < 520; i++) {
    const x = random() * w,
      y = random() * h;
    point(x, y, random() ** 4 * 0.9 + 0.22, random() > 0.8 ? '#a3f3fd96' : '#84ced841');
  }
  const routes: {
    wave: (t: number, k?: number) => [number, number];
    active: boolean;
    tone: string;
    x: number;
    y: number;
  }[] = [];
  for (const [name, px, py] of network.slice(1)) {
    const x = px * w,
      y = py * h,
      dx = x - u,
      dy = y - v,
      active = working.includes(name);
    const tone = getComputedStyle(c.canvas)
      .getPropertyValue('--' + name.toLowerCase())
      .trim();
    bloom(x, y, 68, tone + '22');
    const flow = c.createLinearGradient(u, v, x, y);
    flow.addColorStop(0, '#69e8c4');
    flow.addColorStop(1, tone);
    // Leave the labels clear as each line bends into its destination.
    const wave = (t: number, k = 0): [number, number] => [
      u + dx * (dy ? t * (0.71 + 0.29 * t) : t),
      v + dy * (1 - (1 - t) ** 2.34) + (dy || r * 0.85) * k * sin(PI * t),
    ];
    routes.push({ wave, active, tone, x, y });
    c.strokeStyle = flow;
    for (let i = -8; i <= 8; i++) {
      c.beginPath();
      c.globalAlpha = i === 0 ? 0.85 : active ? 0.17 : 0.095;
      c.lineWidth = i === 0 ? 1.2 : 0.6;
      for (let j = 0; j <= 80; j++) {
        c.lineTo(...wave(j / 80, i * 0.024));
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  c.save();
  c.translate(u, v);
  c.scale(r / 100, r / 100);
  bloom(0, 0, 156, '#1cbead7a');
  const sea = c.createRadialGradient(-27, -32, 6, 0, 0, 102);
  sea.addColorStop(0, '#21717c');
  sea.addColorStop(0.5, '#093948');
  sea.addColorStop(0.86, '#0a293b');
  sea.addColorStop(1, '#10757d');
  point(0, 0, 99, sea);
  c.restore();

  // Cache the navigation chart at its rendered resolution. Only the signals
  // and the curved surface of Helm move between frames.
  const background = document.createElement('canvas');
  background.width = c.canvas.width;
  background.height = c.canvas.height;
  background.getContext('2d')!.drawImage(c.canvas, 0, 0);
  const particles: { x: number; y: number; z: number; size: number; alpha: number }[] = [];
  const rows = r < 64 ? 66 : 90;
  for (let i = 0; i < rows; i++) {
    const lat = PI * (i / (rows - 1) - 0.5);
    for (let j = 0; j <= 144; j++) {
      const long = (PI * j) / 144,
        a = long + 0.35 * sin(3 * lat + long);
      const x = cos(lat) * cos(a),
        y = sin(lat),
        z = cos(lat) * sin(a);
      particles.push({
        x,
        y,
        z,
        size: 0.64 + 0.68 * random(),
        alpha: 0.52 + 0.47 * random(),
      });
    }
  }
  const orbitRadius =
    parseFloat(getComputedStyle(container.querySelector('.crew + .crew')!).width) / 2 + 6;
  return (seconds: number) => {
    c.clearRect(0, 0, w, h);
    c.drawImage(background, 0, 0, w, h);
    routes.forEach(({ wave, active, tone, x, y }, index) => {
      const direction = active ? 1 : -1;
      const speed = active ? 0.26 : 0.145;
      const phase = (seconds * speed + index * 0.381 + 0.27) % 1;
      const t = 0.32 + 0.54 * (active ? phase : 1 - phase);
      const [a, b] = wave(t);
      c.globalAlpha = min(1, phase * 8, (1 - phase) * 8);
      bloom(a, b, active ? 14 : 10, tone + 'b0');
      c.strokeStyle = tone;
      for (let j = 0; j < 10; j++) {
        c.lineWidth = 2 - j * 0.17;
        c.beginPath();
        c.moveTo(...wave(t - j * 0.012 * direction));
        c.lineTo(...wave(t - (j + 1) * 0.012 * direction));
        c.stroke();
      }
      point(a, b, active ? 2.6 : 2.1, tone);
      point(a, b, 1.35, '#f5ffff');
      c.globalAlpha = 1;
      if (active) {
        const theta = seconds * 1.2 + index;
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(x, y, orbitRadius, theta - 1.1, theta);
        c.stroke();
        point(x + orbitRadius * cos(theta), y + orbitRadius * sin(theta), 1.8, tone);
      }
    });
    c.save();
    c.translate(u, v);
    c.scale(r / 100, r / 100);
    c.globalCompositeOperation = 'lighter';
    // Rotate the projected surface, leaving the icon and hit area fixed.
    const shift = 0.8 + 0.93 * sin(seconds * 0.66),
      tilt = 0.16 * sin(seconds * 0.48);
    const ct = cos(tilt),
      st = sin(tilt);
    for (const { x, y, z, size, alpha } of particles) {
      const curve =
        0.43 * sin(4 * x + 2.3 * y + shift) + 0.12 * cos(7 * y - 3 * x - seconds * 0.88);
      const y1 = y * cos(curve) - z * sin(curve),
        depth = z * cos(curve) + y * sin(curve);
      const d = size * (1.26 - 0.32 * depth);
      c.globalAlpha = (0.26 + 0.61 * Math.max(0, depth)) * alpha;
      c.fillStyle = y1 > 0.45 ? '#469ffe' : x < -0.3 ? '#52e7ff' : '#55ffce';
      c.fillRect(99 * (x * ct - y1 * st) - d / 2, 99 * (x * st + y1 * ct) - d / 2, d, d);
    }
    c.globalAlpha = 1;
    c.lineWidth = 1;
    c.strokeStyle = '#68fbd99e';
    c.beginPath();
    c.arc(0, 0, 99, 0, PI * 2);
    c.stroke();
    bloom(0, 0, 45, '#0b333a');
    c.restore();
  };
}
