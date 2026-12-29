// The form of the settings has the same fields for each place a backup goes to. Those of the second and later ones are in a box with data-place, which has its id.
export const boxOf = (field: Element) => field.closest<HTMLElement>("[data-place]");
export const placeOf = (field: Element) => boxOf(field)?.dataset.place;
// Another field of the same place, or of the backup itself.
export const beside = (field: Element, name: string) => (boxOf(field) ?? field.closest("[data-page]"))!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

// What is filled in in one box, or outside of all of them.
export function valuesIn(form: HTMLFormElement, box: Element | null): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of form.elements as Iterable<Element>) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue;
    if (!field.name || field.matches(":disabled") || boxOf(field) !== box) continue;
    if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio") && !field.checked) continue;
    values[field.name] = field.value;
  }
  return values;
}
