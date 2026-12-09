// Settings: a page of the content area, with the sidebar still beside it and
// the Settings row at its foot lit (docs/51). What each of the three tabs holds
// is argued in settings/AccountPanel, settings/FeaturesPanel and
// settings/OptionalPanel; this file is the page, the sub-nav, and the footer.
//
// The page is the scaffold every top-level page wears (base/PageScaffold.tsx,
// docs/ui/1023): the title and the sub-nav stand still and only the panel
// scrolls. Escape and the sidebar are the way out, so there is no Done button —
// App puts the previous screen back (docs/51).
//
// SettingsPage is exported for SettingsDialog, the full-screen form the phone
// and the reader still use: neither of them has a sidebar to show a page
// beside. SettingsBody (the panels without the page) is what a test renders.
//
// The sub-nav is one Radix tab list in the scaffold's nav band: a column of
// rows beside the panel from `lg` up, a row of chips under the title below it.
// Radix's `orientation` is a prop and cannot follow a media query, so it stays
// vertical — that decides which arrow keys walk the strip, and the wide shape
// is the one with a keyboard on it.

import { useEffect, useState } from "react";

import { LICENSE_NAME, readAppVersion, UNPACKAGED_VERSION } from "../../platform/app/version";
import { type Settings } from "../../platform/app/settings";
import { type DeviceSettings } from "../../platform/app/device";
import { useT } from "../../i18n";
import { IconPlug, IconSliders, IconSparkle } from "./base/icons";
import AccountPanel from "./settings/AccountPanel";
import FeaturesPanel from "./settings/FeaturesPanel";
import OptionalPanel from "./settings/OptionalPanel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { ListRow } from "./ui/list-row";
import PageScaffold, { PAGE_NAV_LIST, type PageScaffoldProps } from "./base/PageScaffold";

export interface SettingsBodyProps {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  // This machine's own settings (docs/36), null until device.json has been read.
  // A second file with second rules, so it travels as its own pair rather than
  // being folded into Settings.
  device: DeviceSettings | null;
  onDeviceChange: (next: DeviceSettings) => void;
}

// The panels are a reading column, narrower than the page's.
const PANEL = "max-w-[660px]";

const TABS = ["account", "features", "optional"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICONS: Record<Tab, (p: { size?: number }) => JSX.Element> = {
  account: IconSparkle,
  features: IconSliders,
  optional: IconPlug,
};

export default function SettingsView(props: SettingsBodyProps) {
  return <SettingsPage {...props} className="animate-screen-in" />;
}

// The page: the scaffold inside the tab root, so the nav band's list and the
// scrolling panels are one Tabs.
export function SettingsPage({
  settings,
  onSettingsChange,
  device,
  onDeviceChange,
  ...page
}: SettingsBodyProps & Pick<PageScaffoldProps, "className" | "style" | "actions" | "bar" | "renderTitle">) {
  const t = useT();
  return (
    <Tabs defaultValue="account" orientation="vertical" className="contents">
      <PageScaffold
        {...page}
        eyebrow={t("settings.eyebrow")}
        title={t("settings.title")}
        nav={
          <TabsList className={PAGE_NAV_LIST}>
            {TABS.map((tab) => {
              const Icon = TAB_ICONS[tab];
              return (
                // ListRow outside, so its classes reach the trigger through
                // the trigger's own cn() and replace its defaults rather than
                // racing them in a concatenated string.
                <ListRow key={tab} density="section" asChild>
                  <TabsTrigger value={tab}>
                    <Icon size={17} />
                    <span className="whitespace-nowrap">{t(`settings.tab.${tab}`)}</span>
                  </TabsTrigger>
                </ListRow>
              );
            })}
          </TabsList>
        }
        contentClassName={PANEL}
      >
        <SettingsPanels
          settings={settings}
          onSettingsChange={onSettingsChange}
          device={device}
          onDeviceChange={onDeviceChange}
        />
      </PageScaffold>
    </Tabs>
  );
}

// The panels without the page, in their own tab root: what a test renders.
export function SettingsBody(props: SettingsBodyProps) {
  return (
    <Tabs defaultValue="account" orientation="vertical" className="contents">
      <SettingsPanels {...props} />
    </Tabs>
  );
}

// The three panels, and the version line under them: it belongs to
// the column it follows.
function SettingsPanels({
  settings,
  onSettingsChange,
  device,
  onDeviceChange,
}: SettingsBodyProps) {
  return (
    <>
      <TabsContent value="account">
        <AccountPanel settings={settings} onSettingsChange={onSettingsChange} />
      </TabsContent>
      <TabsContent value="features">
        <FeaturesPanel
          settings={settings}
          onSettingsChange={onSettingsChange}
          device={device}
          onDeviceChange={onDeviceChange}
        />
      </TabsContent>
      <TabsContent value="optional">
        <OptionalPanel settings={settings} onSettingsChange={onSettingsChange} />
      </TabsContent>

      <VersionLine />
    </>
  );
}

// The version of the bundle this is running in, plus the licence it ships under.
// Async because only the host knows the version; until it answers, and in a
// browser where nothing will, the label stands in.
function VersionLine() {
  const [version, setVersion] = useState(UNPACKAGED_VERSION);

  useEffect(() => {
    let live = true;
    void readAppVersion().then((v) => {
      if (live) setVersion(v);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <p className="mt-8 border-t border-border-subtle pt-4 text-xs text-faint-foreground">
      Reading Partner {version} · {LICENSE_NAME}
    </p>
  );
}
