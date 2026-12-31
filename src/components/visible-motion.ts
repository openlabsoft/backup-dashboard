import { observeVisibility } from "./visible-clock";

// Watch only elements with a repeating CSS animation. A CSS pause preserves
// the animation's position and the component's own play state on return.
export function watchMotion() {
  const watching = new WeakSet<Element>();
  const finite = new Set<string>();
  document.addEventListener("animationstart", (e) => {
    const el = e.target;
    if (!(el instanceof Element) || finite.has(e.animationName)) return;
    const animation = el.getAnimations({ subtree: !!e.pseudoElement }).find((a) => a instanceof CSSAnimation && a.animationName === e.animationName && (a.effect as KeyframeEffect).target === el);
    if (!animation) return;
    if (animation.effect?.getTiming().iterations !== Infinity) {
      finite.add(e.animationName);
      return;
    }
    if (watching.has(el)) return;
    watching.add(el);
    const stop = observeVisibility(el, (shown) => el.toggleAttribute("data-motion-paused", !shown));
    const end = () => {
      stop();
      watching.delete(el);
      el.removeAttribute("data-motion-paused");
    };
    void animation.finished.then(end, end);
  });
}
