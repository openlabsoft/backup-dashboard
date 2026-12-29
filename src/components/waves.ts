import { Color, DirectionalLight, Fog, HemisphereLight, InstancedMesh, Matrix4, MeshStandardMaterial, PerspectiveCamera, Plane, PointLight, Raycaster, Scene, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { stage } from "./stage";

const SIDE = 46, GAP = 1.12; // blocks along one side, their distance

// The background of the theme "블록 물결": a sea of blocks that rolls, and swells under the mouse. Returns what ends it.
export function start(canvas: HTMLCanvasElement) {
  const scene = new Scene();
  scene.background = new Color("#0a1026");
  scene.fog = new Fog("#0a1026", 22, 50);
  const camera = new PerspectiveCamera(42, 1, 0.1, 100);

  const box = new RoundedBoxGeometry(1, 4, 1, 3, 0.14);
  const skin = new MeshStandardMaterial({ roughness: 0.32, metalness: 0.35 });
  const blocks = new InstancedMesh(box, skin, SIDE * SIDE);
  const low = new Color("#2b3a9a"), high = new Color("#27d3c6"), top = new Color("#ff7ac0"), mix = new Color();
  scene.add(blocks, new HemisphereLight("#9fc3ff", "#1a1040", 1.1));
  const sun = new DirectionalLight("#ffffff", 2.2);
  sun.position.set(-8, 14, 6);
  const pink = new PointLight("#ff5fae", 260, 40), blue = new PointLight("#3fd0ff", 260, 40);
  scene.add(sun, pink, blue);

  const ray = new Raycaster(), ground = new Plane(new Vector3(0, 1, 0), 0), spot = new Vector3(0, 0, 0), aim = new Vector3(0, 0, 0);
  const lean = new Vector2();
  const place = new Matrix4();
  let swell = 0;

  return stage(canvas, scene, camera, (t, mouse, over) => {
    if (over) {
      ray.setFromCamera(mouse, camera);
      if (ray.ray.intersectPlane(ground, aim)) spot.lerp(aim, 0.12);
      lean.lerp(mouse, 0.05);
    }
    swell += (Number(over) - swell) * 0.06;
    camera.position.set(lean.x * 1.6, 13 - lean.y * 0.8, 21);
    camera.lookAt(lean.x * 0.5, 0, 0);
    pink.position.set(Math.sin(t * 0.3) * 13, 6, Math.cos(t * 0.24) * 9);
    blue.position.set(Math.cos(t * 0.27) * -14, 6, Math.sin(t * 0.33) * 9);
    for (let i = 0; i < SIDE; i++) {
      for (let j = 0; j < SIDE; j++) {
        const x = (i - SIDE / 2 + 0.5) * GAP, z = (j - SIDE / 2 + 0.5) * GAP;
        const near = Math.hypot(x - spot.x, z - spot.z);
        const y = Math.sin(x * 0.32 + t * 0.8) * 0.7 + Math.cos(z * 0.38 - t * 0.65) * 0.6 + Math.sin((x + z) * 0.17 + t * 0.4) * 0.6 + swell * 2.1 * Math.exp(-near * near * 0.05) * (1 + 0.25 * Math.sin(near * 1.3 - t * 4));
        const n = i * SIDE + j;
        blocks.setMatrixAt(n, place.makeTranslation(x, y - 2, z));
        const h = Math.min(1, Math.max(0, (y + 1.6) / 3.4));
        blocks.setColorAt(n, h < 0.72 ? mix.lerpColors(low, high, h / 0.72) : mix.lerpColors(high, top, (h - 0.72) / 0.28));
      }
    }
    blocks.instanceMatrix.needsUpdate = true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
  }, () => { box.dispose(); skin.dispose(); blocks.dispose(); });
}
