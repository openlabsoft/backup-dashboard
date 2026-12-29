import { AdditiveBlending, BufferGeometry, CanvasTexture, Color, DirectionalLight, Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, PerspectiveCamera, PointLight, Points, PointsMaterial, Scene, SphereGeometry, TorusGeometry } from "three";
import { stage } from "./stage";

// A soft round spot, for stars and clouds.
function spot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, "rgba(255,255,255,1)");
  light.addColorStop(0.25, "rgba(255,255,255,0.55)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = light;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

// The background of the theme "우주": stars that drift by, clouds of colour, and shining balls that turn in the light.
export function start(canvas: HTMLCanvasElement) {
  const scene = new Scene();
  scene.background = new Color("#070617");
  const camera = new PerspectiveCamera(32, 1, 0.1, 200);
  const map = spot();
  const trash: { dispose: () => void }[] = [map];

  const cloud = (count: number, size: number, opacity: number, colours: string[], at: () => [number, number, number]) => {
    const places: number[] = [], paint: number[] = [];
    for (let i = 0; i < count; i++) {
      places.push(...at());
      const c = new Color(colours[Math.floor(Math.random() * colours.length)]);
      paint.push(c.r, c.g, c.b);
    }
    const shape = new BufferGeometry();
    shape.setAttribute("position", new Float32BufferAttribute(places, 3));
    shape.setAttribute("color", new Float32BufferAttribute(paint, 3));
    const skin = new PointsMaterial({ map, size, opacity, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending });
    trash.push(shape, skin);
    const points = new Points(shape, skin);
    scene.add(points);
    return points;
  };
  const wide = (n: number) => (Math.random() - 0.5) * n;
  const stars = cloud(2600, 0.42, 1, ["#ffffff", "#cfe0ff", "#ffe3c4", "#b9a8ff"], () => [wide(150), wide(90), -10 - Math.random() * 90]);
  const near = cloud(260, 0.2, 0.9, ["#ffffff", "#8fe9ff"], () => [wide(60), wide(36), wide(20) - 4]);
  const mist = cloud(90, 34, 0.075, ["#5b3bd6", "#1f7fd1", "#c63f9e", "#12a3a0"], () => { const a = wide(110); return [a, a * 0.35 + wide(24), -60 + wide(16)]; });

  const balls = new Group();
  scene.add(balls);
  const ball = (radius: number, colour: string, x: number, y: number, z: number, ring = false) => {
    const shape = new SphereGeometry(radius, 64, 48);
    const skin = new MeshPhysicalMaterial({ color: colour, roughness: 0.22, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 1, iridescenceIOR: 1.6, sheen: 0.4 });
    trash.push(shape, skin);
    const mesh = new Mesh(shape, skin);
    mesh.position.set(x, y, z);
    if (ring) {
      const band = new TorusGeometry(radius * 1.75, radius * 0.16, 2, 120), gloss = new MeshPhysicalMaterial({ color: "#e9c9ff", roughness: 0.35, metalness: 0.5, transparent: true, opacity: 0.8 });
      trash.push(band, gloss);
      const hoop = new Mesh(band, gloss);
      hoop.rotation.set(1.25, 0.35, 0);
      mesh.add(hoop);
    }
    balls.add(mesh);
    return mesh;
  };
  const all = [ball(3.4, "#7a5cff", 16, 5.6, -8, true), ball(2.2, "#1fb6d9", -16.5, -5.4, -6), ball(1.2, "#ff6fae", -14, 7, -10), ball(0.8, "#ffc46b", 14.5, -7.5, -5)];
  const homes = all.map((one) => one.position.clone());

  const sun = new DirectionalLight("#fff1dd", 3.4);
  sun.position.set(-9, 10, 12);
  const violet = new PointLight("#9b6bff", 500, 60), aqua = new PointLight("#37e2ff", 420, 60);
  scene.add(sun, violet, aqua);
  let x = 0, y = 0;

  return stage(canvas, scene, camera, (t, mouse, over) => {
    x += ((over ? mouse.x : 0) - x) * 0.05;
    y += ((over ? mouse.y : 0) - y) * 0.05;
    camera.position.set(x * 2.4, y * 1.5, 36);
    camera.lookAt(0, 0, -10);
    // The balls stay beside the cards however wide the window is.
    const side = Math.min(1.15, Math.max(0.45, camera.aspect / 1.75));
    all.forEach((one, i) => {
      one.position.set(homes[i].x * side, homes[i].y + Math.sin(t * 0.45 + i * 1.9) * 0.7, homes[i].z);
      one.rotation.y = t * (0.12 + i * 0.05);
    });
    stars.rotation.z = t * 0.004;
    near.position.set(Math.sin(t * 0.06) * 4, Math.cos(t * 0.05) * 2.4, 0);
    mist.rotation.z = Math.sin(t * 0.03) * 0.12;
    violet.position.set(Math.sin(t * 0.3) * 20, 8, 6);
    aqua.position.set(Math.cos(t * 0.22) * -20, -8, 8);
  }, () => trash.forEach((one) => one.dispose()));
}
