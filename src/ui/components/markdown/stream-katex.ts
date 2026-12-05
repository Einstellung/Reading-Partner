import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import rehypeKatex from 'rehype-katex';

type Transform = ReturnType<typeof rehypeKatex>;
type Root = Parameters<Transform>[0];
type Element = Extract<Root['children'][number], { type: 'element' }>;

const CACHE_LIMIT = 128;

function mathCode(element: Element) {
	if (element.tagName === 'code') return element;
	if (element.tagName === 'pre' && element.children.length === 1) {
		const code = element.children[0];
		if (code.type === 'element' && code.tagName === 'code') return code;
	}
	return null;
}

function formulaKey(element: Element): string | null {
	const code = mathCode(element);
	const text = code?.children[0];
	if (code?.children.length !== 1 || text?.type !== 'text') return null;

	const classes = code.properties.className;
	if (!Array.isArray(classes)) return null;
	if (element.tagName === 'pre' ? !classes.includes('language-math') :
		!classes.includes('math-inline') && !classes.includes('math-display') && !classes.includes('language-math')) {
		return null;
	}
	return JSON.stringify([element.tagName, classes, text.value]);
}

/**
 * Render unchanged formulae once per reply. React Markdown still parses the
 * whole document, so reference definitions and incomplete blocks work as usual.
 * Only the usual plain-text math nodes get replaced by reference-stable JSX.
 */
export function createKatexCache() {
	const cache = new Map<string, ReturnType<typeof toJsxRuntime>>();
	// This JSX bypasses React Markdown's URL handling. Keep KaTeX's trust off:
	// it must never emit links, images or HTML attributes supplied by TeX.
	const katex = rehypeKatex({ trust: false });
	return () => (tree: Root, file: Parameters<Transform>[1]): void => {
		function visit(parent: Root | Element) {
			for (let index = 0; index < parent.children.length; index++) {
				const child = parent.children[index];
				if (child.type !== 'element') continue;
				const key = formulaKey(child);
				if (key === null) {
					// Leave all other shapes to the ordinary rehype-katex pass.
					if (child.tagName !== 'pre') visit(child);
					continue;
				}
				let formula = cache.get(key);
				if (!formula && cache.size < CACHE_LIMIT) {
					const math: Root = { type: 'root', children: [child] };
					katex(math, file);
					formula = toJsxRuntime(math, { Fragment, jsx, jsxs, ignoreInvalidStyle: true });
					cache.set(key, formula);
				}
				if (formula) {
					const placeholder: Element & { data: { formula: typeof formula } } = {
						type: 'element', tagName: 'rp-katex', properties: {},
						children: [], data: { formula },
					};
					parent.children[index] = placeholder;
				}
			}
		}
		visit(tree);
	};
}
