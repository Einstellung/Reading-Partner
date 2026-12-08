import { useT } from "../../../i18n";
import { currentPlatform } from "../../../platform/app/platform";
import { experimentsFor, type Experiment } from "../../../platform/experiments/registry";
import { setExperiment } from "../../../platform/experiments/state";
import { useCompanionName } from "../base/use-companion-name";
import { useExperiment } from "../common/use-experiment";
import { Switch } from "../ui/switch";
import { CARD_GROUP, ROW_HINT, ROW_TITLE } from "./cardStyles";

export default function ExperimentsPanel() {
  const t = useT();
  const list = experimentsFor(currentPlatform());
  return (
    <>
      <p className="mt-0 mb-6 px-1 text-[13px] leading-relaxed text-muted-foreground">
        {t("settings.experiments.intro")}
      </p>
      <div className={CARD_GROUP}>
        {list.map((e) => (
          <ExperimentRow key={e.id} experiment={e} />
        ))}
      </div>
    </>
  );
}

function ExperimentRow({ experiment }: { experiment: Experiment }) {
  const t = useT() as (key: string, args?: Record<string, string>) => string;
  const on = useExperiment(experiment.id);
  const name = t(experiment.name, { name: useCompanionName() });
  return (
    <label className="flex cursor-pointer flex-row-reverse items-center justify-between gap-4 px-5 py-4">
      <Switch
        checked={on}
        onCheckedChange={(v) => {
          setExperiment(experiment.id, v === true).catch((err) =>
            console.warn("failed to persist experiment", err),
          );
        }}
      />
      <div className="min-w-0 flex-1 space-y-0.5">
        <span className={ROW_TITLE}>{name}</span>
        <p className={ROW_HINT}>{t(experiment.summary)}</p>
      </div>
    </label>
  );
}
