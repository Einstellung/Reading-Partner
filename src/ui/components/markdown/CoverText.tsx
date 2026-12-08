// A cover line (a box card's, Lumen's bubble on the home page): plain text with
// the TeX spans in it drawn as math. A line without math is the string itself;
// one with math shows the string until KaTeX's chunk has loaded.

import { lazy, Suspense, useMemo } from 'react';
import { splitMath } from '../../../platform/std/inline-math';

const CoverMath = lazy(() => import('./CoverMath'));

export function CoverText({ text }: { text: string }) {
	const pieces = useMemo(() => splitMath(text), [text]);
	if (!pieces.some((p) => p.kind === 'math')) return text;
	return (
		<Suspense fallback={text}>
			<CoverMath pieces={pieces} />
		</Suspense>
	);
}
