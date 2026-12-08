// A topic's articles, as rows. Opening one is the same tap that opens a book and
// removing one is the same affordance a card offers; what is missing is the
// cover, because a web article has none (docs/67).
//
// What each row says is in article-row.ts. This file only draws it.

import { useT } from "../../../i18n";
import { Button } from "../ui/button";
import { ListRow, ListRowGroup } from "../ui/list-row";
import { cn } from "../lib/utils";
import { ROW, ROW_LIST, ROW_NAME } from "./cardStyles";

// A topic's articles (article-row.ts ArticleRow) and the articles kept out of the
// retired briefing are drawn the same way; all a row needs is its title and its line.
export default function ArticleRows<R extends { title: string; line: string }>(props: {
  rows: R[];
  rowKey: (row: R) => string;
  // Set when cards are drawn above these rows, which is the only time the list
  // needs room over it.
  underCards?: boolean;
  onOpen: (row: R) => void;
  // A topic's own articles move to another topic; a kept article does not.
  canMove?: (row: R) => boolean;
  onMove?: (row: R) => void;
  // What the destructive button says: Remove unless given.
  removeLabel?: string;
  onRemove: (row: R) => void;
}) {
  const t = useT();
  if (props.rows.length === 0) return null;
  return (
    <ListRowGroup density="comfortable" className={cn(ROW_LIST, props.underCards && "mt-stack")}>
      {props.rows.map((row) => (
        <li key={props.rowKey(row)} className={ROW}>
          <ListRow density="comfortable" className={ROW_NAME} onClick={() => props.onOpen(row)}>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate">{row.title}</span>
              {row.line !== "" && <span className="text-xs text-muted-foreground">{row.line}</span>}
            </span>
          </ListRow>
          <div className="flex gap-1">
            {props.onMove && (props.canMove?.(row) ?? true) && (
              <Button variant="outline" size="sm" onClick={() => props.onMove?.(row)}>
                {t("library.move.action")}
              </Button>
            )}
            <Button variant="destructive-outline" size="sm" onClick={() => props.onRemove(row)}>
              {props.removeLabel ?? t("library.card.remove")}
            </Button>
          </div>
        </li>
      ))}
    </ListRowGroup>
  );
}
