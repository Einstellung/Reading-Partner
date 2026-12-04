// Settings: a page of the content area, with the sidebar still beside it and
// the Settings row at its foot lit (docs/51). What each of the four tabs holds
// is argued in settings/AccountPanel, settings/FeaturesPanel,
// settings/OptionalPanel and settings/ExperimentsPanel; this file is the page, the
// sub-nav, and the footer.
//
// The page is a screen like Today and the briefing: `absolute inset-0` over the
// column beside the sidebar, one scroller, nothing fixed. Escape and the
// sidebar are the way out, so there is no Done button — App puts the previous
// screen back (docs/51).
//
// SettingsBody is exported for SettingsDialog, the full-screen form the phone
// and the reader still use: neither of them has a sidebar to show a page
// beside.
//
// Two shapes of the sub-nav. The page is set in home's column (PAGE_COLUMN), so
// its left edge and axis do not move from Today to the topics to settings, and
// its four sections are the same underline tabs a topic's are. The dialog keeps
// its own: a 200px column of rows from `lg` up, a scrollable row of chips below
// it. Radix's `orientation` is a prop and cannot follow a media query, so it
// stays vertical — that decides which arrow keys walk the strip, and the wide
// shape is the one with a keyboard on it.

import { useEffect, useState } from "react";

import { LICENSE_NAME, readAppVersion, UNPACKAGED_VERSION } from "../../platform/app/version";
import { type Settings } from "../../platform/app/settings";
import { type DeviceSettings } from "../../platform/app/device";
import { useT } from "../../i18n";
import AccountPanel from "./settings/AccountPanel";
import FeaturesPanel from "./settings/FeaturesPanel";
import OptionalPanel from "./settings/OptionalPanel";
import ExperimentsPanel from "./settings/ExperimentsPanel";
import { currentPlatform } from "../../platform/app/platform";
import { experimentsFor } from "../../platform/experiments/registry";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import {
  PAGE_COLUMN,
  PAGE_TAB,
  PAGE_TAB_ROW,
  PAGE_TAB_RULE,
} from "./shelf/cardStyles";

export interface SettingsBodyProps {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  // This machine's own settings (docs/36), null until device.json has been read.
  // A second file with second rules, so it travels as its own pair rather than
  // being folded into Settings.
  device: DeviceSettings | null;
  onDeviceChange: (next: DeviceSettings) => void;
}

// Home's column and its 32px top and bottom.
const PAGE = `${PAGE_COLUMN} py-8`;

// The sub-nav. Wide: a 200px column of rows. Narrow: a row of chips that
// scrolls sideways rather than wrapping, so the cards keep the top of the page.
// The list's own pill fill and padding come off in both shapes.
const SUBNAV =
  "shrink-0 justify-start gap-1 overflow-x-auto rounded-none bg-transparent p-0 " +
  "lg:w-[200px] lg:flex-col lg:items-stretch lg:overflow-visible";

// A row of that column, or a chip of that strip. `flex-none` displaces the
// primitive's `flex-1`, which in a column would divide the sub-nav's height
// between the four of them and in the strip would stretch the chips instead of
// letting them scroll. The active one takes the neutral chip fill the sidebar
// and the reader's panels use, so every list of destinations in the app reads
// alike.
const SUBNAV_ROW =
  "min-h-11 flex-none justify-start rounded-md px-3 text-[14px] font-normal text-muted-foreground " +
  "data-[state=active]:bg-secondary data-[state=active]:font-medium " +
  "data-[state=active]:text-secondary-foreground data-[state=active]:shadow-none";

// The page's tabs: the topic's underline tabs, with the primitive's pill fill
// and its active white block taken off.
const PAGE_TABS = `${PAGE_TAB_ROW} h-auto w-full justify-start rounded-none bg-transparent p-0`;
const PAGE_TAB_TRIGGER =
  `${PAGE_TAB} min-h-0 py-0 coarse:min-h-0 data-[state=active]:border-accent-line ` +
  "data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none";

// Experiments is the fifth, and only where this platform has an entry for it
// (platform/experiments/registry.ts).
const BASE_TABS = ["account", "features", "optional"] as const;
type Tab = (typeof BASE_TABS)[number] | "experiments";
function settingsTabs(platform: string): readonly Tab[] {
  return experimentsFor(platform).length > 0 ? [...BASE_TABS, "experiments"] : BASE_TABS;
}

export default function SettingsView(props: SettingsBodyProps) {
  const t = useT();
  return (
    <div className="absolute inset-0 overflow-y-auto bg-background">
      <div className={PAGE}>
        {/* Named for screen readers only: Lumen's row is the page's one visible
            header, and the sidebar shows which page this is. */}
        <h1 className="sr-only">{t("settings.title")}</h1>
        <SettingsBody {...props} nav="page" />
      </div>
    </div>
  );
}

// The sub-nav and the cards, in both forms of the page: `nav="page"` on the
// page, the default in the dialog. The version line sits
// under the cards rather than under the whole thing: it belongs to the column
// it follows.
export function SettingsBody({
  settings,
  onSettingsChange,
  device,
  onDeviceChange,
  nav = "dialog",
}: SettingsBodyProps & { nav?: "page" | "dialog" }) {
  const t = useT();
  const tabs = settingsTabs(currentPlatform());
  const page = nav === "page";
  const list = (
    <TabsList className={page ? PAGE_TABS : SUBNAV}>
      {tabs.map((tab) => (
        <TabsTrigger key={tab} value={tab} className={page ? PAGE_TAB_TRIGGER : SUBNAV_ROW}>
          {t(`settings.tab.${tab}`)}
        </TabsTrigger>
      ))}
    </TabsList>
  );
  return (
    <Tabs
      defaultValue="account"
      orientation="vertical"
      className={
        page
          ? "flex-col items-stretch gap-6"
          : "flex-col items-stretch gap-4 lg:flex-row lg:items-start lg:gap-8"
      }
    >
      {page ? <div className={PAGE_TAB_RULE}>{list}</div> : list}

      <div className={page ? "min-w-0" : "min-w-0 max-w-[720px] flex-1"}>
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
        {tabs.includes("experiments") && (
          <TabsContent value="experiments">
            <ExperimentsPanel />
          </TabsContent>
        )}

        <VersionLine />
      </div>
    </Tabs>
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
    <p className="m-0 pt-4 text-xs text-faint-foreground">
      Reading Partner {version} · {LICENSE_NAME}
    </p>
  );
}
