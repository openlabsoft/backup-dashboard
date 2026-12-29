import { type PerspectiveCamera, type Scene, Vector2, WebGLRenderer } from "three";
import { play } from "./play";

// What the 3D themes share. `move` gets the seconds, the mouse (-1 to 1) and whether it is over the page.
export function stage(canvas: HTMLCanvasElement, scene: Scene, camera: PerspectiveCamera, move: (seconds: number, mouse: Vector2, over: boolean) => void, dispose: () => void) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const at = new Vector2();
  return play(() => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }, (seconds, mouse) => {
    move(seconds, at.set(mouse.x, mouse.y), mouse.over);
    renderer.render(scene, camera);
  }, () => { dispose(); renderer.dispose(); });
}
