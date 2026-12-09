// Every top-level page: Today, Topics, one topic, Settings, and their phone
// forms (docs/ui/1023-栅格与节奏.md). The bands and their classes are in
// page-scaffold.ts; this file puts the caller's pieces in them.
//
// `nav` is the list element itself — a <PageNav> of buttons (common/PageNav),
// or a Radix tab list wearing PAGE_NAV_LIST with ListRow triggers — so a page
// whose panels are tabs keeps its tab semantics. A page with tabs wraps the
// whole scaffold in its Tabs root.

import { forwardRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "../lib/utils";
import { PAGE_EYEBROW, PAGE_HEAD, PAGE_SUB, PAGE_TITLE } from "./page-layout";
import { PAGE_NAV_LIST, pageScaffoldClasses } from "./page-scaffold";

export interface PageScaffoldProps {
  title: ReactNode;
  /** The title for screen readers only, and no header band: Today, whose hero is its head. */
  titleHidden?: boolean;
  eyebrow?: ReactNode;
  sub?: ReactNode;
  /** The page's own buttons, at the right of the title block. */
  actions?: ReactNode;
  /** The section nav: <PageNav> or a list wearing PAGE_NAV_LIST. */
  nav?: ReactNode;
  /** False for content that fills the page and scrolls inside itself. */
  scroll?: boolean;
  /** Draws the <h1> another way, e.g. as a dialog's title. Gets the classes and the title. */
  renderTitle?: (props: { className: string; children: ReactNode }) => ReactNode;
  /** Over the title, inside the fixed header: the phone's row with its back key. */
  bar?: ReactNode;
  /** On the root: an entrance animation, a top inset for a page that is its own window. */
  className?: string;
  style?: CSSProperties;
  /** Remounts the content's column (and replays its entrance) when it changes. */
  contentKey?: string;
  contentClassName?: string;
  children: ReactNode;
}

const PageScaffold = forwardRef<HTMLDivElement, PageScaffoldProps>(function PageScaffold(
  { title, titleHidden = false, eyebrow, sub, actions, nav, scroll = true, renderTitle, bar, className, style, contentKey, contentClassName, children },
  scrollRef,
) {
  const c = pageScaffoldClasses({ nav: nav != null && nav !== false, scroll, head: !titleHidden });
  const titleClass = cn(PAGE_TITLE, eyebrow == null && "mt-0");
  return (
    <div data-page-scaffold="" className={cn(c.root, className)} style={style}>
      {bar}
      {titleHidden ? (
        <h1 className="sr-only">{title}</h1>
      ) : (
        <header className={c.header}>
          <div className={PAGE_HEAD}>
            <div className="min-w-0 flex-1">
              {eyebrow != null && <span className={PAGE_EYEBROW}>{eyebrow}</span>}
              {renderTitle ? renderTitle({ className: titleClass, children: title }) : <h1 className={titleClass}>{title}</h1>}
              {sub != null && <div className={PAGE_SUB}>{sub}</div>}
            </div>
            {actions != null && <div className="flex flex-none items-center gap-2">{actions}</div>}
          </div>
        </header>
      )}
      <div className={c.body}>
        {nav != null && nav !== false && (
          <div data-page-nav="" className={c.navBand}>
            <div className={c.navFrame}>{nav}</div>
          </div>
        )}
        <div ref={scrollRef} data-page-scroll={scroll ? "" : undefined} className={c.content}>
          <div className={c.frame}>
            <div key={contentKey} className={c.column}>
              <div className={cn(c.measure, contentClassName)}>{children}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default PageScaffold;

export { PAGE_NAV_LIST };
