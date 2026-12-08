// The tablet/desktop shell's left sidebar (docs/51): Today, Topics,
// and Settings pinned at the bottom. It is a column in the flow, not an overlay
// — the content narrows beside it, so nothing is covered and none of the overlay
// rules (docs/30) apply.
//
// Two widths: a 52px icon rail and a labelled column. Below `lg` (a portrait
// iPad, where the labels cost the shelf a card) it is always the rail; from
// `lg` up the reader picks, and the pick is remembered per device.
//
// Which item is lit and where each one goes are in base/shell-nav.ts; the
// widths, the label rules and the stored choice are in base/shell-sidebar.ts.
// This file renders them and binds the events.

import { useEffect, useRef } from "react";

import appIcon from "../../assets/app-icon.png";
import { useT } from "../../../i18n";
import { IconBooks, IconGear, IconSidebar, IconToday } from "../base/icons";
import { shellNavItems, type ShellNavId } from "../base/shell-nav";
import { rememberShellOrigin } from "../base/shell-origin";
import {
  SIDEBAR_ALERT_DOT_CLASS,
  SIDEBAR_ROW_ACTIVE,
  collapseToggleTitle,
  sidebarLabelClass,
  sidebarNameClass,
  sidebarNavClass,
  sidebarRowClass,
  sidebarWordmarkClass,
} from "../base/shell-sidebar";
import { SHEET_SIDEBAR_TOGGLE_CLASS } from "../base/shell-sheet";
import { Button } from "../ui/button";
import { useSidebarEdge } from "../base/sidebar-edge";

const SIDEBAR_ID = "shell-sidebar";

const ICONS: Record<ShellNavId, (p: { size?: number }) => JSX.Element> = {
  today: IconToday,
  topics: IconBooks,
  settings: IconGear,
};

function Row(props: {
  label: string;
  icon: (p: { size?: number }) => JSX.Element;
  collapsed: boolean;
  active?: boolean;
  title?: string;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  const Icon = props.icon;
  return (
    <Button
      type="button"
      variant="ghost"
      size={null}
      className={`${sidebarRowClass(props.collapsed)}${
        props.active ? ` ${SIDEBAR_ROW_ACTIVE}` : ""
      }`}
      // The title is the label a rail cannot show. It never fires on touch,
      // which is what aria-label is for.
      title={props.title ?? props.label}
      aria-label={props.title ?? props.label}
      aria-current={props.active ? "page" : undefined}
      onClick={props.onClick}
    >
      <Icon size={20} />
      <span className={sidebarLabelClass(props.collapsed)}>{props.label}</span>
      {props.children}
    </Button>
  );
}

export function ShellSidebarToggle({ collapsed, onToggle }: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  const title = collapseToggleTitle(collapsed);
  return (
    <Button
      type="button"
      variant="ghost"
      size="float"
      className={SHEET_SIDEBAR_TOGGLE_CLASS}
      title={title}
      aria-label={title}
      aria-controls={SIDEBAR_ID}
      aria-expanded={!collapsed}
      onClick={onToggle}
    >
      <IconSidebar size={20} />
    </Button>
  );
}

export default function AppSidebar(props: {
  // Null draws no lit row: a screen the sidebar does not name.
  active: ShellNavId | null;
  onSelect: (id: ShellNavId) => void;
  onOpenSettings: () => void;
  // Something in Settings needs looking at — today only a sync that is not
  // running (platform/sync/health). The state rides on the affordance that
  // leads to it, the same as the header's Settings button did.
  settingsAlert: boolean;
  // The reader's own choice, stored per device by App.tsx. It only decides
  // anything from `lg` up; below it the class strings resolve to the rail
  // either way.
  collapsed: boolean;
}) {
  const t = useT();
  const collapsed = props.collapsed;
  const navRef = useRef<HTMLElement | null>(null);
  useSidebarEdge(navRef);
  // The sidebar is not drawn while a book is open, so it leaves behind which
  // screen the book was opened from: the reader's way back is named for it.
  useEffect(() => rememberShellOrigin(props.active), [props.active]);
  const wordmark = (
    <>
      <img src={appIcon} alt="" width={28} height={28} className="h-7 w-7 flex-none rounded-[7px]" />
      <span className={sidebarNameClass(collapsed)}>Lumen</span>
    </>
  );

  return (
    <nav id={SIDEBAR_ID} ref={navRef} aria-label={t("shell.sidebar.sections")} className={sidebarNavClass(collapsed)}>
      <div className={sidebarWordmarkClass(collapsed)}>
        {wordmark}
      </div>

      {shellNavItems().map((item) => (
        <Row
          key={item.id}
          label={t(item.labelKey)}
          icon={ICONS[item.id]}
          collapsed={collapsed}
          active={props.active === item.id}
          onClick={() => props.onSelect(item.id)}
        />
      ))}

      <span className="flex-1" />

      <Row
        label={t("shell.nav.settings")}
        icon={ICONS.settings}
        collapsed={collapsed}
        active={props.active === "settings"}
        title={props.settingsAlert ? t("shell.nav.settingsNeedsAttention") : t("shell.nav.settings")}
        onClick={props.onOpenSettings}
      >
        {props.settingsAlert && (
          <span className={SIDEBAR_ALERT_DOT_CLASS} />
        )}
      </Row>
    </nav>
  );
}
