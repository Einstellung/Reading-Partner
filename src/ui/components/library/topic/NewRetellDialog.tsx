// Starting a retell: which of the topic's materials it is about.
//
// It opens with the marked ones already ticked (docs/31: 新建时不从零勾选) so the
// common case is one press. A material with no book id yet — added to the topic
// but never opened — is not offered: there is nothing on disk under it to
// retell from.

import { useState } from "react";
import { useT } from "../../../../i18n";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { defaultMaterialSelection, type MaterialCandidate } from "../../../../reading/retell";

export default function NewRetellDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: MaterialCandidate[];
  onConfirm: (bookIds: string[]) => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState<string[]>(() =>
    defaultMaterialSelection(props.candidates),
  );
  const toggle = (bookId: string) =>
    setPicked((cur) =>
      cur.includes(bookId) ? cur.filter((id) => id !== bookId) : [...cur, bookId],
    );

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="w-[min(30rem,100%)]">
        <DialogHeader>
          <DialogTitle className="leading-normal">{t("library.retell.newRetellButton")}</DialogTitle>
          <DialogDescription>{t("library.retell.pickDescription")}</DialogDescription>
        </DialogHeader>

        {props.candidates.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t("library.retell.noCandidates")}</p>
        ) : (
          <ul className="m-0 flex max-h-[50vh] list-none flex-col divide-y divide-border-subtle overflow-y-auto rounded-xl border border-border-soft bg-card p-0">
            {props.candidates.map((c) => {
              const checked = picked.includes(c.bookId);
              const id = `retell-candidate-${c.bookId}`;
              return (
                <li key={c.bookId}>
                  <label
                    htmlFor={id}
                    className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors duration-fast ease-standard can-hover:hover:bg-muted-faint coarse:min-h-[44px]"
                  >
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={() => toggle(c.bookId)}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">{c.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("library.count.marks", { count: c.marks })}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)}>
            {t("library.retell.cancel")}
          </Button>
          <Button
            type="button"
            disabled={picked.length === 0}
            onClick={() => {
              props.onConfirm(picked);
              props.onOpenChange(false);
            }}
          >
            {t("library.retell.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
