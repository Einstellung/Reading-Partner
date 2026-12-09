// The back key in the left slot of Lumen's row on the phone
// (companion/phone-row.ts), the same key the shelf and the reader draw there:
// one control in a capsule (base/chrome.ts).

import { BAR_CONTROL, BAR_GROUP_TOUCH, BAR_ICON } from "../base/chrome";
import { IconChevronLeft } from "../base/icons";
import { Button } from "../ui/button";

export default function PhoneBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <span className={BAR_GROUP_TOUCH}>
      <Button variant="ghost" size="icon-touch" className={BAR_CONTROL} aria-label={label} title={label} onClick={onClick}>
        <IconChevronLeft size={BAR_ICON} />
      </Button>
    </span>
  );
}
