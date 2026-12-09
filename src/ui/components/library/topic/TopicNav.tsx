// A topic's sections (docs/51): Materials, Retell, Rehearsal, AI observations.
// They are the topic page's nav (base/PageScaffold.tsx, docs/ui/1023): a column
// of rows beside the section from `lg` up, a row of chips under the topic's name
// below it, and in both shapes outside the scroller, so they never move.
//
// Plain buttons rather than shadcn's Tabs: the panel a section shows is the
// page's scrolling content, not a sibling of the list in the DOM.
//
// Pure and controlled: which section is showing belongs to the host
// (LibraryScreen), which is also where it is remembered.

import { IconBooks, IconObservations, IconRehearse, IconRetell } from "../../base/icons";
import { useT } from "../../../../i18n";
import PageNav from "../../common/PageNav";
import { TOPIC_SECTIONS, type TopicSection } from "../../base/topic-nav";

const ICONS: Record<TopicSection, (p: { size?: number }) => JSX.Element> = {
  materials: IconBooks,
  retell: IconRetell,
  rehearsal: IconRehearse,
  observations: IconObservations,
};

type SectionLabelKey =
  | "library.section.materials"
  | "library.section.retell"
  | "library.section.rehearsal"
  | "library.section.observations";

const SECTION_LABEL_KEY: Record<TopicSection, SectionLabelKey> = {
  materials: "library.section.materials",
  retell: "library.section.retell",
  rehearsal: "library.section.rehearsal",
  observations: "library.section.observations",
};

export default function TopicNav(props: {
  section: TopicSection;
  onSelect: (section: TopicSection) => void;
}) {
  const t = useT();
  return (
    <PageNav
      label={t("library.section.navLabel")}
      items={TOPIC_SECTIONS.map(({ id }) => ({ id, label: t(SECTION_LABEL_KEY[id]), icon: ICONS[id] }))}
      active={props.section}
      onSelect={props.onSelect}
    />
  );
}
