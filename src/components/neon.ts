import { AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, Color, DoubleSide, EdgesGeometry, Float32BufferAttribute, Fog, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, RepeatWrapping, Scene, SRGBColorSpace } from "three";
import { stage } from "./stage";

const LONG = 170, SPEED = 5; // length of the street before it starts over, how fast it goes by
const PINK = "#ff2fa0", AQUA = "#19e6ff", VIOLET = "#a45bff", GOLD = "#ffd34a";
const SIGNS = ["백업", "토리", "도토리", "저장 중", "24시", "안전", "복원", "야간"];

const paint = (width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
};

// A wall with some lights on.
const wall = (tone: string) => paint(128, 256, (g) => {
  g.fillStyle = "#0b0620";
  g.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 16; y++) {
    const lit = Math.random();
    g.fillStyle = lit > 0.72 ? tone : lit > 0.62 ? "#ffe2a8" : "#170d38";
    g.globalAlpha = lit > 0.62 ? 0.35 + Math.random() * 0.65 : 1;
    g.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
    g.globalAlpha = 1;
  }
});

// A sign of glowing tubes.
const sign = (words: string, tone: string) => paint(128, 384, (g) => {
  const letters = [...words.replace(" ", "")];
  g.strokeStyle = tone;
  g.shadowColor = tone;
  g.shadowBlur = 16;
  g.lineWidth = 6;
  g.fillStyle = "rgba(12,4,30,0.85)";
  g.fillRect(14, 14, 100, 356);
  g.strokeRect(14, 14, 100, 356);
  g.font = "800 76px Pretendard, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  letters.forEach((letter, i) => {
    const y = 192 + (i - (letters.length - 1) / 2) * 104;
    g.fillStyle = tone;
    g.fillText(letter, 64, y);
    g.shadowBlur = 5;
    g.fillStyle = "#ffffff";
    g.globalAlpha = 0.65;
    g.fillText(letter, 64, y);
    g.globalAlpha = 1;
    g.shadowBlur = 16;
  });
});

// The background of the theme "네온": a street at night in the rain that goes by, and its picture on the wet road.
export function start(canvas: HTMLCanvasElement) {
  const scene = new Scene();
  scene.background = new Color("#14042c");
  scene.fog = new Fog("#2a0a52", 18, 105);
  const camera = new PerspectiveCamera(58, 1, 0.1, 220);
  const trash: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(one: T) => { trash.push(one); return one; };

  const walls = [AQUA, PINK, VIOLET, GOLD].map((tone) => keep(wall(tone)));
  const edges = [AQUA, PINK, VIOLET].map((color) => keep(new LineBasicMaterial({ color })));
  const signs = SIGNS.map((words, i) => keep(new MeshBasicMaterial({ map: keep(sign(words, [PINK, AQUA, GOLD, VIOLET][i % 4])), transparent: true, side: DoubleSide })));
  const street: { up: Group; down: Group; from: number }[] = [];
  const stands = (x: number, z: number, fill: (house: Group) => void) => {
    const up = new Group(), down = new Group();
    fill(up);
    up.children.forEach((child) => down.add(child.clone()));
    down.scale.y = -1;
    up.position.x = down.position.x = x;
    scene.add(up, down);
    street.push({ up, down, from: z });
  };
  for (const side of [-1, 1]) {
    for (let z = 0; z < LONG; z += 8.5) {
      for (const row of [0, 1]) {
        const wide = 6 + Math.random() * 2, tall = (row ? 24 : 9) + Math.random() * 20;
        stands(side * (13 + row * 10 + Math.random() * 2), z + row * 4, (house) => {
          const map = keep(walls[Math.floor(Math.random() * walls.length)].clone());
          map.wrapS = map.wrapT = RepeatWrapping;
          map.repeat.set(1, tall / 14);
          const shape = keep(new BoxGeometry(wide, tall, 7));
          const body = new Mesh(shape, keep(new MeshBasicMaterial({ map })));
          const rim = new LineSegments(keep(new EdgesGeometry(shape)), edges[Math.floor(Math.random() * edges.length)]);
          body.position.y = rim.position.y = tall / 2;
          house.add(body, rim);
          if (!row && Math.random() > 0.3) {
            const board = new Mesh(keep(new PlaneGeometry(2.3, 6.9)), signs[Math.floor(Math.random() * signs.length)]);
            board.position.set(-side * (wide / 2 + 1.3), 5.4 + Math.random() * 3.4, 3.6);
            house.add(board);
          }
        });
      }
    }
  }

  // The wet road lets the houses below it shine through.
  const road = new Mesh(keep(new PlaneGeometry(200, 400)), keep(new MeshBasicMaterial({ color: "#0b0420", transparent: true, opacity: 0.8 })));
  road.rotation.x = -Math.PI / 2;
  road.renderOrder = 1;
  scene.add(road);

  const glow = keep(paint(256, 256, (g) => {
    const light = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    light.addColorStop(0, "rgba(255,90,180,0.95)");
    light.addColorStop(0.35, "rgba(190,60,230,0.45)");
    light.addColorStop(1, "rgba(60,20,160,0)");
    g.fillStyle = light;
    g.fillRect(0, 0, 256, 256);
  }));
  const far = new Mesh(keep(new PlaneGeometry(150, 90)), keep(new MeshBasicMaterial({ map: glow, transparent: true, fog: false, depthWrite: false, blending: AdditiveBlending })));
  far.position.set(0, 10, -125);
  scene.add(far);

  // Lights that rush along the road, and the rain.
  const streaks = (count: number, color: string, opacity: number, length: [number, number, number], at: () => [number, number, number]) => {
    const points: number[] = [];
    for (let i = 0; i < count; i++) {
      const [x, y, z] = at();
      points.push(x, y, z, x + length[0], y + length[1], z + length[2]);
    }
    const shape = keep(new BufferGeometry());
    shape.setAttribute("position", new Float32BufferAttribute(points, 3));
    const lines = new LineSegments(shape, keep(new LineBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })));
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    const twin = lines.clone();
    scene.add(lines, twin);
    return [lines, twin];
  };
  const any = (n: number) => (Math.random() - 0.5) * n;
  const coming = streaks(26, "#fff0c8", 0.95, [0, 0, 5], () => [-3 - Math.random() * 4.5, 0.35 + Math.random() * 0.3, -Math.random() * LONG]);
  const going = streaks(26, "#ff2f55", 0.95, [0, 0, 5], () => [3 + Math.random() * 4.5, 0.35 + Math.random() * 0.3, -Math.random() * LONG]);
  const rain = streaks(700, "#9fd8ff", 0.28, [0.06, 0.9, 0], () => [any(60), Math.random() * 30, 6 - Math.random() * 50]);
  const run = (pair: LineSegments[], way: number) => { pair[0].position.z = way; pair[1].position.z = way - LONG; };

  let x = 0, y = 0;
  return stage(canvas, scene, camera, (t, mouse, over) => {
    x += ((over ? mouse.x : 0) - x) * 0.05;
    y += ((over ? mouse.y : 0) - y) * 0.05;
    camera.position.set(x * 1.8, 5 + y * 1.2, 12);
    camera.lookAt(x * 4, 6.5 + y * 2, -40);
    street.forEach(({ up, down, from }) => { up.position.z = down.position.z = 14 - ((from - t * SPEED) % LONG + LONG) % LONG; });
    run(coming, (t * 34) % LONG);
    run(going, LONG - ((t * 16) % LONG));
    rain[0].position.y = -((t * 26) % 30);
    rain[1].position.y = rain[0].position.y + 30;
    signs.forEach((one, i) => { one.opacity = Math.sin(t * 1.7 + i * 5) > 0.985 || Math.sin(t * 23 + i) * Math.sin(t * 0.9 + i * 2) > 0.93 ? 0.25 : 1; }); // now and then one flickers
  }, () => trash.forEach((one) => one.dispose()));
}
