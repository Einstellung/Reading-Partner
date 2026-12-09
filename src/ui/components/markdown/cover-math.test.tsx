import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { splitMath } from '../../../platform/std/inline-math';
import CoverMath from './CoverMath';
import { CoverText } from './CoverText';
import { inlineTex } from './cover-math';

// KaTeX's errorColor, what a formula it could not parse would be painted in.
const ERROR_COLOR = '#cc0000';

test('inlineTex renders a formula and refuses a broken one', () => {
	expect(inlineTex('\\lambda')).toContain('class="katex"');
	expect(inlineTex('\\frac{1}{')).toBeNull();
	expect(inlineTex('\\notacommand')).toBeNull();
	// Display math in a cover stays inline when valid inline, or falls back to display mode for align*/equation.
	expect(inlineTex('x^2')).not.toContain('katex-display');
	expect(inlineTex('\\begin{align*} a &= b \\\\ c &= d \\end{align*}', true)).toContain('class="katex-display"');
	expect(inlineTex('\\text{注意力}')).toContain('class="katex"');
});

test('a cover draws its closed formulas including brackets and leaves an unclosed one as text', () => {
	const cover = '只是按一个标量 $\\lambda$ 缩放，$$x^2$$、\\(v\\) 和 \\[a^2 + b^2\\]，即满足 $Av = \\lambd…';
	const html = renderToStaticMarkup(createElement(CoverMath, { pieces: splitMath(cover) }));
	expect(html.match(/class="katex"/g)?.length).toBe(4);
	expect(html).not.toContain('katex-display');
	expect(html).toContain('即满足 $Av = \\lambd…');
	expect(html).not.toContain(ERROR_COLOR);
});

test('a formula KaTeX cannot parse is shown as written', () => {
	const html = renderToStaticMarkup(createElement(CoverMath, { pieces: splitMath('a $\\frac{1}{$ b') }));
	expect(html).toBe('a $\\frac{1}{$ b');
});

test('a cover without math is the string itself', () => {
	expect(renderToStaticMarkup(createElement(CoverText, { text: 'costs $5 and $10' }))).toBe('costs $5 and $10');
});
