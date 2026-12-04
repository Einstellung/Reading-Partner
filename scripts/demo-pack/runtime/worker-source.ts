// Chrome will not start an ES module worker from a blob: URL on a file:// page
// (an opaque origin), while a classic one starts. The workers here are single
// bundled files whose only module syntax is a trailing export list or
// `import.meta.url` (emscripten glue), so most can run classic: the export list
// cut off, and import.meta.url read as the worker's own URL, which is what it
// is in a module worker's top-level script.

/** `source` as a classic script, or null when it needs to stay a module. */
export function toClassic(source: string): string | null {
  const withUrl = source.replace(/\bimport\.meta\.url\b/g, "self.location.href");
  if (/\bimport\.meta\b/.test(withUrl)) return null;
  const body = withUrl.replace(/;?\s*export\s*\{[^{}]*\}\s*;?\s*(\/\/[^\n]*\s*)*$/, ";\n");
  // Any other import or export statement at the start of a statement.
  if (/(^|[;}\n])\s*export\s*(\{|\*|default\b|const\b|let\b|var\b|function\b|class\b|async\b)/.test(body)) return null;
  if (/(^|[;}\n])\s*import\s*(\{|\*|["'`]|[\w$]+\s*(,|from\b))/.test(body)) return null;
  return body;
}
