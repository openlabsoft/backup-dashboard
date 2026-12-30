import { isValidElement } from "react";
import * as react from "react/jsx-runtime";
import { language, tr } from "./index";

// React's own, except that the Korean on its way to the page is translated. In vite.config.mts this stands in for it.
export const Fragment = react.Fragment;
const SHOWN = ["aria-label", "placeholder", "alt"];
type Props = Record<string, unknown> & { children?: unknown };

const isText = (c: unknown) => typeof c === "string" || typeof c === "number";
// Text and what is filled in between arrive as separate children but are one sentence. Every child keeps its place, so that nothing after it starts anew.
function whole(children: unknown[]) {
  const out = [...children];
  for (let i = 0; i < out.length; i++) {
    if (!isText(out[i])) continue;
    let all = String(out[i]), last = i;
    for (let n = i + 1; n < out.length && (isText(out[n]) || out[n] === null || out[n] === undefined || typeof out[n] === "boolean"); n++) if (isText(out[n])) { all += String(out[n]); last = n; }
    out[i] = tr(all);
    for (let n = i + 1; n <= last; n++) out[n] = null;
    i = last;
  }
  return out;
}

function translated(type: unknown, props: Props): Props {
  if (typeof type !== "string" && type !== react.Fragment) return props;
  // Only host attributes produce browser tooltips. Component titles and document.title are content.
  if (typeof type === "string" && "title" in props) {
    const { title, ...rest } = props;
    if (typeof title === "string" && title) {
      const text = tr(title);
      const key = !rest["aria-label"] && !rest["aria-labelledby"] && !rest.children ? "aria-label" : "aria-description";
      if (text !== rest["aria-label"] && text !== rest.children && text !== rest[key]) {
        rest[key] = [rest[key], text].filter(Boolean).join(", ");
      }
    }
    props = rest;
  }
  if (language === "ko") return props;
  const { children } = props;
  const next = { ...props };
  if (typeof children === "string") next.children = tr(children);
  else if (Array.isArray(children) && !isValidElement(children)) next.children = whole(children);
  for (const name of SHOWN) if (typeof next[name] === "string") next[name] = tr(next[name]);
  return next;
}

export const jsx: typeof react.jsx = (type, props, key) => react.jsx(type, translated(type, props as Props), key);
export const jsxs: typeof react.jsxs = (type, props, key) => react.jsxs(type, translated(type, props as Props), key);
