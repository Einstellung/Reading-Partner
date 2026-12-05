// Owned by the frame job (docs/reading/1007): one explanatory visual in the
// chat — the live frame, its budget slot, the snapshot placeholder. Stub.

import type { VisualBody } from '../../../visuals/contract';

export default function VisualPart({ body }: { body: VisualBody }) {
	return <figure data-visual={body.id}>{body.spec.caption}</figure>;
}
