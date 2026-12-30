// A restore drill that was asked for on another tab: which backup, and which of its files. The tab of the drills takes it over when it opens, and goes on to its own question.
type Wish = { job: string; file: string }; // file: when that backup was made, or empty for the newest
let asked: Wish | null = null;
export const wish = (next: Wish) => { asked = next; };
export const wished = () => asked;
export const granted = () => { asked = null; };
