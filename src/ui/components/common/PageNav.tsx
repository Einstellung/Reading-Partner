// A page's sections as buttons in the scaffold's nav band (base/PageScaffold):
// chips under the title below `lg`, a column of rows beside the content from
// `lg`. Buttons with aria-current rather than tabs: the panel a section shows is
// the page's content, not a sibling of the list. A page whose panels are Radix
// tabs (Settings) builds the same list from TabsList and ListRow instead.

import { PAGE_NAV_LIST } from "../base/page-scaffold";
import { ListRow } from "../ui/list-row";

export interface PageNavItem<Id extends string> {
  id: Id;
  label: string;
  icon?: (p: { size?: number }) => JSX.Element;
}

export default function PageNav<Id extends string>(props: {
  label: string;
  items: readonly PageNavItem<Id>[];
  active: Id;
  onSelect: (id: Id) => void;
}) {
  return (
    <nav aria-label={props.label} className={PAGE_NAV_LIST}>
      {props.items.map(({ id, label, icon: Icon }) => {
        const active = props.active === id;
        return (
          <ListRow
            key={id}
            density="section"
            selected={active}
            aria-current={active ? "page" : undefined}
            onClick={() => props.onSelect(id)}
          >
            {Icon && <Icon size={17} />}
            <span className="whitespace-nowrap">{label}</span>
          </ListRow>
        );
      })}
    </nav>
  );
}
