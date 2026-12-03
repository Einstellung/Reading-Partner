// The phone's back key: the soft round key in the left slot of Lumen's row
// (companion/phone-row.ts) on every screen the reader leaves — the shelf, one
// topic, Settings. Home holds the gear in the same slot.

import { IconChevronRight } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { PHONE_CHROME_ICON } from "./phone-chrome";

export default function PhoneBackButton(props: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="link"
      size="icon-touch"
      className="group flex-none rounded-full text-muted-foreground"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      <span className={cn(PHONE_CHROME_ICON, "[&_svg]:rotate-180")} aria-hidden>
        <IconChevronRight size={18} />
      </span>
    </Button>
  );
}
