// The math half of CoverText, split off with KaTeX and its CSS so the main
// bundle carries neither (same reason as MarkdownRenderer). Display math is
// drawn inline too: a cover is one clamped line of prose.

import 'katex/dist/katex.min.css';
import type { MathPiece } from '../../../platform/std/inline-math';
import { inlineTex } from './cover-math';

export default function CoverMath({ pieces }: { pieces: readonly MathPiece[] }) {
	return pieces.map((piece, i) => {
		if (piece.kind === 'text') return piece.text;
		const html = inlineTex(piece.tex, piece.display);
		// KaTeX markup with trust off (cover-math.ts).
		return html === null ? piece.raw : <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
	});
}
