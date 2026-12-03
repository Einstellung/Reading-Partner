// The soft round back key in the left slot of Lumen's row on the phone
// (companion/phone-row.ts), the same key the shelf and the reader draw there.

import { IconChevronRight } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { PHONE_CHROME_ICON } from "./phone-chrome";

export default function PhoneBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="link"
      size="icon-touch"
      className="group flex-none rounded-full text-muted-foreground"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <span className={cn(PHONE_CHROME_ICON, "[&_svg]:rotate-180")} aria-hidden>
        <IconChevronRight size={18} />
      </span>
    </Button>
  );
}
