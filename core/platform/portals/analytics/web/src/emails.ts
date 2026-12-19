/** Email addresses written with commas, spaces or on lines of their own, once each. */
export function emailList(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}
