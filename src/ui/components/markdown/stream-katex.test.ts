import { expect, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import { createKatexCache } from './stream-katex';
import { remarkPlugins } from './remarkPlugins';

const math = [
	'Inline $x^2$ twice: $x^2$. A second equation: $\\sqrt{2}$.',
	'',
	'$$',
	'x^2',
	'$$',
	'',
	'```math',
	'x^2',
	'```',
	'',
	'| Atom | Formula |',
	'| --- | --- |',
	'| Scalar | $x^2$ |',
	'',
	'Malformed: $\\begin{bmatrix}$. Untrusted: $\\href{https://example.org}{x}$.',
].join('\n');

test('cached formulae keep plugin output for inline, display, fences, tables and invalid TeX', () => {
	const katex = createKatexCache();
	const components: Components & { 'rp-katex': (props: ExtraProps) => ReactNode } = {
		'rp-katex': ({ node }: ExtraProps) => (node?.data as { formula?: ReactNode } | undefined)?.formula,
	};
	const cached = (children: string) => renderToStaticMarkup(createElement(ReactMarkdown, {
		children, remarkPlugins, rehypePlugins: [katex, rehypeKatex], components,
	}));
	const baseline = (children: string) => renderToStaticMarkup(createElement(ReactMarkdown, {
		children, remarkPlugins, rehypePlugins: [rehypeKatex],
	}));

	const prefix = math.slice(0, math.indexOf('Malformed'));
	expect(cached(prefix)).toBe(baseline(prefix));
	expect(cached(math)).toBe(baseline(math));
	expect(cached(math)).not.toContain('href="https://example.org"');
});

test('reuses matching formula JSX as a document grows, keeping inline and display separate', () => {
	const katex = createKatexCache();
	const formulas = (children: string) => {
		const result: ReactNode[] = [];
		renderToStaticMarkup(createElement(ReactMarkdown, {
			children, remarkPlugins, rehypePlugins: [katex, rehypeKatex],
			components: {
				'rp-katex': ({ node }: ExtraProps) => {
					const formula = (node?.data as { formula?: ReactNode } | undefined)?.formula;
					result.push(formula);
					return formula;
				},
			} as Components & { 'rp-katex': (props: ExtraProps) => ReactNode },
		}));
		return result;
	};

	const first = formulas('$x^2$\n\n$$\nx^2\n$$');
	const next = formulas('$x^2$\n\n$$\nx^2\n$$\n\n$x^3$');
	expect(first).toHaveLength(2);
	expect(first[0]).not.toBe(first[1]);
	expect(next[0]).toBe(first[0]);
	expect(next[1]).toBe(first[1]);
	expect(next[2]).not.toBe(first[0]);
});

test('equations past the cache capacity still use the ordinary renderer', () => {
	const children = Array.from({ length: 132 }, (_, i) => `$x_${i}$`).join(' ');
	const html = renderToStaticMarkup(createElement(ReactMarkdown, {
		children, remarkPlugins, rehypePlugins: [createKatexCache(), rehypeKatex],
		components: {
			'rp-katex': ({ node }: ExtraProps) => (node?.data as { formula?: ReactNode } | undefined)?.formula,
		} as Components & { 'rp-katex': (props: ExtraProps) => ReactNode },
	}));
	expect(html.match(/class="katex"/g)).toHaveLength(132);
});
