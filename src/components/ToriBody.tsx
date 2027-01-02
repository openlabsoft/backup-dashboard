import type { Mood, Tool } from "./fairy";
import styles from "./Tori.module.css";

export default function Body({ mood, tool = "" }: { mood: Mood; tool?: Tool }) {
  const shut = mood === "sleep";
  return (
    <svg className={styles.body} viewBox="0 0 120 132" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id="tori-nut" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ffdca3" /><stop offset="1" stopColor="#eeb067" /></linearGradient>
        <linearGradient id="tori-cap" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#2f9c8a" /><stop offset="1" stopColor="#0c6b5e" /></linearGradient>
      </defs>
      <g className={styles.wings} fill="#a9e4d9" fillOpacity="0.7" stroke="#5fbfae" strokeWidth="1.5">
        <g><path d="M36 74C14 50 2 56 5 70c2 11 16 15 31 12z" /><path d="M36 82C20 82 10 90 14 98c5 7 17 1 24-10z" /></g>
        <g><path d="M84 74c22-24 34-18 31-4-2 11-16 15-31 12z" /><path d="M84 82c16 0 26 8 22 16-5 7-17 1-24-10z" /></g>
      </g>
      <path d="M49 116v7M71 116v7" stroke="#b9793a" strokeWidth="6" />
      <path d="M28 58c-3 32 6 51 21 58q11 6 22 0c15-7 24-26 21-58z" fill="url(#tori-nut)" />
      <path d="M35 72c0 16 4 28 11 36" stroke="#fff" strokeOpacity="0.55" strokeWidth="4" />
      <path d="M60 22c-2-6 0-12 5-15" stroke="#7a5230" strokeWidth="5" />
      <path d="M65 9c6-8 17-8 22-3-5 7-15 9-22 3z" fill="#8ccf7a" />
      <path d="M22 58c-2-24 16-38 38-38s40 14 38 38c0 5-4 7-8 7H30c-4 0-8-2-8-7z" fill="url(#tori-cap)" />
      <path d="M34 39q6 6 12 0t12 0 12 0 12 0M27 51q6 6 11 0t11 0 11 0 11 0 11 0 11 0" stroke="#bfeee4" strokeOpacity="0.45" strokeWidth="2" />
      <ellipse cx="39" cy="91" rx="5" ry="3.2" fill="#f58f86" fillOpacity="0.65" /><ellipse cx="81" cy="91" rx="5" ry="3.2" fill="#f58f86" fillOpacity="0.65" />
      {shut || mood === "party" || mood === "relief"
        ? <path d={shut || mood === "relief" ? "M42 82q5 4 10 0M68 82q5 4 10 0" : "M42 84q5-7 10 0M68 84q5-7 10 0"} stroke="#3b2a1c" strokeWidth="3" />
        : <g className={styles.eyes}><g className={styles.look}><ellipse cx="47" cy="81" rx="4.8" ry="6.2" fill="#3b2a1c" /><ellipse cx="73" cy="81" rx="4.8" ry="6.2" fill="#3b2a1c" /><circle cx="48.8" cy="78.6" r="1.8" fill="#fff" /><circle cx="74.8" cy="78.6" r="1.8" fill="#fff" /></g></g>}
      {mood === "worry" && <path d="M40 72l10-3M80 72l-10-3" stroke="#3b2a1c" strokeWidth="2.6" />}
      {mood === "worry" ? <path d="M55 97q5-5 10 0" stroke="#3b2a1c" strokeWidth="2.6" />
        : mood === "party" ? <path d="M53 91h14c0 10-14 10-14 0z" fill="#a8443a" stroke="#3b2a1c" strokeWidth="2.2" />
        : shut ? <ellipse cx="60" cy="94" rx="3" ry="2.4" fill="#a8443a" />
        : <path d="M54 92q6 6 12 0" stroke="#3b2a1c" strokeWidth="2.6" />}
      {tool === "box"
        ? <g className={styles.box}><rect x="41" y="98" width="38" height="24" rx="4" fill="#c98d4f" /><path d="M41 106h38M60 98v24" stroke="#fff" strokeOpacity="0.55" strokeWidth="2.5" /><path d="M31 96q2 12 12 13M89 96q-2 12-12 13" stroke="#e2a259" strokeWidth="6" /></g>
        : tool === "can" ? <><g className={styles.can}><path d="M-8 82h26v22h-26z" fill="#5a9fd4" /><path d="M-8 86l-15-9" stroke="#5a9fd4" strokeWidth="5" /><path d="M-28 82l8-11" stroke="#3f7fb3" strokeWidth="4" /><path d="M18 84c12-2 12 16 0 15" stroke="#3f7fb3" strokeWidth="4" /></g><path d="M31 92q-6 4-9 1M88 92q3 8-3 13" stroke="#e2a259" strokeWidth="6" /></>
        : tool === "cloth" ? <><path d="M31 90q-6-8-3-18M89 90q6-8 3-18" stroke="#e2a259" strokeWidth="6" /><path d="M12 60q12-6 26 0l-2 16q-12-5-23 1z" fill="#ffe9a8" stroke="#eccb6a" strokeWidth="1.5" /></>
        : tool === "snack" ? <><g className={styles.nut}><path d="M53 92c0 9 4 13 7 14 3-1 7-5 7-14z" fill="#b9793a" /><path d="M51 92c0-6 4-8 9-8s9 2 9 8z" fill="#7a5230" /></g><path d="M31 92q4 12 20 8M89 92q-4 12-20 8" stroke="#e2a259" strokeWidth="6" /></>
        : mood === "party" || tool === "juggle" || tool === "dance" ? <path d="M31 88q-12-6-13-17M89 88q12-6 13-17" stroke="#e2a259" strokeWidth="6" />
        : <path d="M32 92q-3 8 3 13M88 92q3 8-3 13" stroke="#e2a259" strokeWidth="6" />}
    </svg>
  );
}
