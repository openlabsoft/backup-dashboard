// What goes when old backups are deleted on the page for the disks: exactly what was chosen there, without exceptions. The page counts with it and the server deletes by it.
export type Rule = { n: number } | { before: string }; // n: the newest ones that stay; before: older ones go
export const goes = (at: string, nth: number, rule: Rule) => ("n" in rule ? nth >= rule.n : Date.parse(at) < Date.parse(rule.before)); // nth: from the newest, which is 0
export const yearsAgo = (years: number) => { const day = new Date(); day.setFullYear(day.getFullYear() - years); return day.toISOString(); };
