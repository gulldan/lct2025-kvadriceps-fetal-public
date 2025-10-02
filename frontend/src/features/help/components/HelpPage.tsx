import {
  ActivityIcon,
  BellRingIcon,
  InfoIcon,
  ListTreeIcon,
  MountainIcon,
  PrinterIcon,
  ScanLineIcon,
  TagIcon,
  TimerIcon,
  WifiOffIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

interface HelpPageProps {
  version: string;
  commitHash: string;
}

interface LegendItem {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

interface QuickActionItem {
  id: string;
  title: string;
  steps: string[];
  icon: LucideIcon;
}

interface StandardsGroup {
  id: string;
  title: string;
  items: { id: string; label: string; href: string }[];
}

export function HelpPage({ version, commitHash }: HelpPageProps) {
  const { t, i18n } = useTranslation();

  const legendItems = useMemo<LegendItem[]>(
    () => [
      {
        id: "signalLoss",
        icon: WifiOffIcon,
        title: t("help.legend.items.signalLoss.title"),
        description: t("help.legend.items.signalLoss.description"),
      },
      {
        id: "movement",
        icon: ActivityIcon,
        title: t("help.legend.items.movement.title"),
        description: t("help.legend.items.movement.description"),
      },
      {
        id: "noise",
        icon: ScanLineIcon,
        title: t("help.legend.items.noise.title"),
        description: t("help.legend.items.noise.description"),
      },
      {
        id: "contractions",
        icon: MountainIcon,
        title: t("help.legend.items.contractions.title"),
        description: t("help.legend.items.contractions.description"),
      },
      {
        id: "tachysystole",
        icon: TimerIcon,
        title: t("help.legend.items.tachysystole.title"),
        description: t("help.legend.items.tachysystole.description"),
      },
      {
        id: "events",
        icon: ListTreeIcon,
        title: t("help.legend.items.events.title"),
        description: t("help.legend.items.events.description"),
      },
    ],
    [i18n.language, t],
  );

  const [activeLegendId, setActiveLegendId] = useState(() => legendItems[0]?.id ?? "");

  useEffect(() => {
    if (!legendItems.some((item) => item.id === activeLegendId) && legendItems.length > 0) {
      setActiveLegendId(legendItems[0]?.id ?? "");
    }
  }, [legendItems, activeLegendId]);

  const activeLegend = legendItems.find((item) => item.id === activeLegendId) ?? legendItems[0];

  const quickActions = useMemo<QuickActionItem[]>(
    () => [
      {
        id: "print",
        icon: PrinterIcon,
        title: t("help.quickActions.items.print.title"),
        steps: toList(t("help.quickActions.items.print.steps", { returnObjects: true })),
      },
      {
        id: "acknowledge",
        icon: BellRingIcon,
        title: t("help.quickActions.items.acknowledge.title"),
        steps: toList(t("help.quickActions.items.acknowledge.steps", { returnObjects: true })),
      },
      {
        id: "mark",
        icon: TagIcon,
        title: t("help.quickActions.items.mark.title"),
        steps: toList(t("help.quickActions.items.mark.steps", { returnObjects: true })),
      },
    ],
    [i18n.language, t],
  );

  const buildItems = useMemo(
    () => [
      t("help.system.build.ui", { version }),
      t("help.system.build.analytics"),
      t("help.system.build.profile"),
      t("help.system.build.build", { commit: commitHash }),
    ],
    [commitHash, i18n.language, t, version],
  );

  const standardsGroups = useMemo<StandardsGroup[]>(
    () => [
      {
        id: "clinical",
        title: t("help.system.standards.groups.clinical.title"),
        items: [
          {
            id: "figo",
            label: t("help.system.standards.groups.clinical.items.figo"),
            href: "https://www.figo.org/sites/default/files/2020-12/2015%20FIGO%20guidelines%20Intrapartum%20Fetal%20Monitoring.pdf",
          },
          {
            id: "nice",
            label: t("help.system.standards.groups.clinical.items.nice"),
            href: "https://www.nice.org.uk/guidance/cg190",
          },
          {
            id: "acog",
            label: t("help.system.standards.groups.clinical.items.acog"),
            href: "https://www.acog.org/clinical/clinical-guidance/practice-bulletin/articles/2010/07/intrapartum-fetal-heart-rate-monitoring",
          },
        ],
      },
      {
        id: "regulatory",
        title: t("help.system.standards.groups.regulatory.title"),
        items: [
          {
            id: "iec60601",
            label: t("help.system.standards.groups.regulatory.items.iec60601"),
            href: "https://webstore.iec.ch/publication/2612",
          },
          {
            id: "iec62366",
            label: t("help.system.standards.groups.regulatory.items.iec62366"),
            href: "https://webstore.iec.ch/publication/7341",
          },
          {
            id: "iec62304",
            label: t("help.system.standards.groups.regulatory.items.iec62304"),
            href: "https://webstore.iec.ch/publication/2272",
          },
          {
            id: "iso14971",
            label: t("help.system.standards.groups.regulatory.items.iso14971"),
            href: "https://www.iso.org/standard/72704.html",
          },
        ],
      },
      {
        id: "interoperability",
        title: t("help.system.standards.groups.interoperability.title"),
        items: [
          {
            id: "hl7",
            label: t("help.system.standards.groups.interoperability.items.hl7"),
            href: "https://hl7.org/fhir/R4/",
          },
          {
            id: "ihe",
            label: t("help.system.standards.groups.interoperability.items.ihe"),
            href: "https://profiles.ihe.net/",
          },
        ],
      },
    ],
    [i18n.language, t],
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col" style={{ gap: "var(--section-gap)" }}>
      <header className="panel rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-md">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div>
            <h1 className="text-3xl font-semibold text-[var(--color-text-primary)]">{t("help.title")}</h1>
            <p className="mt-2 text-base text-[var(--color-text-secondary)]">{t("help.subtitle")}</p>
          </div>
          <InfoIcon className="h-12 w-12 flex-none text-[var(--color-text-tertiary)]" aria-hidden />
        </div>
      </header>

      <section
        className="panel rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm"
        aria-labelledby="legend-heading"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="legend-heading" className="text-xl font-semibold text-[var(--color-text-primary)]">
              {t("help.legend.title")}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("help.legend.subtitle")}</p>
          </div>
        </div>

        <div
          className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          role="list"
          aria-label={t("help.legend.title")}
        >
          {legendItems.map((item) => (
            <LegendTile
              key={item.id}
              item={item}
              isActive={item.id === activeLegend?.id}
              onSelect={() => setActiveLegendId(item.id)}
            />
          ))}
        </div>

        {activeLegend ? (
          <article
            className="mt-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-6"
            aria-live="polite"
          >
            <h3 className="text-lg font-semibold text-[var(--color-text-primary)]">{activeLegend.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {activeLegend.description}
            </p>
          </article>
        ) : null}
      </section>

      <section
        className="panel rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm"
        aria-labelledby="quick-actions-heading"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="quick-actions-heading" className="text-xl font-semibold text-[var(--color-text-primary)]">
              {t("help.quickActions.title")}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("help.quickActions.subtitle")}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          {quickActions.map((action) => (
            <article
              key={action.id}
              className="flex flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-5"
              aria-labelledby={`${action.id}-title`}
            >
              <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
                <action.icon className="h-6 w-6 text-[var(--color-text-tertiary)]" aria-hidden />
                <h3 id={`${action.id}-title`} className="text-lg font-semibold text-[var(--color-text-primary)]">
                  {action.title}
                </h3>
              </div>
              <ol className="mt-4 space-y-2 text-sm text-[var(--color-text-secondary)]">
                {action.steps.map((step, index) => (
                  <li key={`${action.id}-step-${index}`} className="flex" style={{ gap: "0.75rem" }}>
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[var(--color-bg-tertiary)] text-xs font-semibold text-[var(--color-text-secondary)]">
                      {index + 1}
                    </span>
                    <span className="leading-snug">{step}</span>
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      </section>

      <section
        className="panel rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm"
        aria-labelledby="system-heading"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="system-heading" className="text-xl font-semibold text-[var(--color-text-primary)]">
              {t("help.system.title")}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("help.system.subtitle")}</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <article className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-tertiary)]">
              {t("help.system.build.title")}
            </h3>
            <ul className="mt-4 space-y-3 text-sm text-[var(--color-text-primary)]">
              {buildItems.map((item, index) => (
                <li key={`build-${index}`} className="rounded-xl bg-[var(--color-bg-secondary)] px-3 py-2 shadow-sm">
                  {item}
                </li>
              ))}
            </ul>
          </article>

          <article className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-tertiary)]">
              {t("help.system.standards.title")}
            </h3>
            <div className="mt-4 space-y-6">
              {standardsGroups.map((group) => (
                <section key={group.id} aria-labelledby={`${group.id}-heading`}>
                  <h4
                    id={`${group.id}-heading`}
                    className="text-base font-semibold text-[var(--color-text-primary)]"
                  >
                    {group.title}
                  </h4>
                  <ul className="mt-3 space-y-2 text-sm leading-snug text-[var(--color-text-secondary)]">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--color-interactive-primary)] underline-offset-4 hover:underline focus-visible:underline"
                        >
                          {item.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}

function toList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((entry) => `${entry}`);
  }
  return [];
}

interface LegendTileProps {
  item: LegendItem;
  isActive: boolean;
  onSelect: () => void;
}

function LegendTile({ item, isActive, onSelect }: LegendTileProps) {
  const { icon: Icon, title } = item;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex min-h-[var(--touch-target-min)] flex-col items-start justify-center rounded-2xl border p-5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] ${
        isActive
          ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)]/60"
          : "border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/30 hover:bg-[var(--color-bg-tertiary)]/50"
      }`}
      aria-pressed={isActive}
      aria-label={title}
    >
      <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
        <Icon className="h-6 w-6 text-[var(--color-text-tertiary)]" aria-hidden />
        <span className="text-base font-semibold text-[var(--color-text-primary)]">{title}</span>
      </div>
    </button>
  );
}
