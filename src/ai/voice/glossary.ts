// Proper names of the open book or surface (docs/15), passed as hot-word
// contextualStrings on-device or joined into a bounded glossary string.

const GLOSSARY_MAX_CHARS = 300;

export interface GlossarySource {
  title?: string | null;
  outline?: { title: string }[];
}

// The current book's proper names, one term at a time: the title plus
// outline/chapter headings, de-duplicated and capped so what is built from them
// stays small. Empty when no book is open.
export function glossaryTerms(source: GlossarySource): string[] {
  const terms: string[] = [];
  const push = (t: string | undefined | null) => {
    const v = t?.trim();
    if (v && !terms.includes(v)) terms.push(v);
  };
  push(source.title);
  for (const item of source.outline ?? []) push(item.title);

  const kept: string[] = [];
  let length = 0;
  for (const t of terms) {
    const next = length ? length + 2 + t.length : t.length;
    if (next > GLOSSARY_MAX_CHARS) break;
    kept.push(t);
    length = next;
  }
  return kept;
}

// A compact glossary of the current book's proper names. Empty string when no
// book is open.
export function buildGlossary(source: GlossarySource): string {
  return glossaryTerms(source).join("; ");
}
