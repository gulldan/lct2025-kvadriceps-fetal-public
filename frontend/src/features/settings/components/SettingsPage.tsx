import { CheckIcon, HandIcon, MonitorCogIcon, SlidersHorizontalIcon } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PAPER_SPEED_OPTIONS } from "../../monitoring/model";
import { useSettings } from "../../../shared/providers/settings";
import { LanguageSwitcher } from "../../../shared/components/header/LanguageSwitcher";
import { ThemeSwitcher } from "../../../shared/components/header/ThemeSwitcher";

type OverlayKey = "baseline" | "accelerations" | "decelerations" | "sqi" | "events";

type OverlayConfig = {
  key: OverlayKey;
  label: string;
  description: string;
};

const FONT_SCALE_OPTIONS = [100, 125, 150] as const;

export function SettingsPage() {
  const { t } = useTranslation();
  const {
    settings: { paperSpeed, overlays, density, touchProfile, leftHanded, fontScale },
    setPaperSpeed,
    setOverlayVisibility,
    setDensity,
    setTouchProfile,
    setLeftHanded,
    setFontScale,
  } = useSettings();

  const overlayOptions = useMemo<OverlayConfig[]>(
    () => [
      {
        key: "baseline",
        label: t("settings.layers.baseline"),
        description: t("settings.layers.baselineHint"),
      },
      {
        key: "accelerations",
        label: t("settings.layers.accelerations"),
        description: t("settings.layers.accelerationsHint"),
      },
      {
        key: "decelerations",
        label: t("settings.layers.decelerations"),
        description: t("settings.layers.decelerationsHint"),
      },
      {
        key: "sqi",
        label: t("settings.layers.sqi"),
        description: t("settings.layers.sqiHint"),
      },
      {
        key: "events",
        label: t("settings.layers.events"),
        description: t("settings.layers.eventsHint"),
      },
    ],
    [t],
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col" style={{ gap: "var(--section-gap)" }}>
      <header className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm">
        <div className="flex items-start justify-between" style={{ gap: "var(--control-gap)" }}>
          <div>
            <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">{t("settings.title")}</h1>
            <p className="mt-2 max-w-2xl text-sm text-[var(--color-text-secondary)]">{t("settings.subtitle")}</p>
          </div>
          <MonitorCogIcon className="hidden h-10 w-10 text-[var(--color-text-tertiary)] md:block" aria-hidden />
        </div>
      </header>

      <section className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="speed-settings-heading">
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <SlidersHorizontalIcon className="h-5 w-5 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="speed-settings-heading" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("settings.speed.title")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{t("settings.speed.description")}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap" style={{ gap: "var(--control-gap)" }}>
          {PAPER_SPEED_OPTIONS.map((speed) => {
            const isActive = speed === paperSpeed;
            return (
              <button
                key={speed}
                type="button"
                className={`flex min-h-[var(--touch-target-min)] min-w-[5.5rem] items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
                    : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-interactive-primary)]"
                }`}
                onClick={() => setPaperSpeed(speed)}
              >
                {speed} <span className="text-xs text-[var(--color-text-tertiary)]">cm/min</span>
                {isActive && <CheckIcon className="h-4 w-4 text-[var(--color-interactive-primary)]" aria-hidden />}
              </button>
            );
          })}
        </div>
      </section>

      <section className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="layer-settings-heading">
        <h2 id="layer-settings-heading" className="text-lg font-semibold text-[var(--color-text-primary)]">
          {t("settings.layers.title")}
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">{t("settings.layers.description")}</p>
        <div className="mt-4 grid" style={{ gap: "var(--control-gap)" }}>
          {overlayOptions.map((option) => {
            const checked = overlays[option.key];
            return (
              <label
                key={option.key}
                className={`flex items-start justify-between rounded-md border px-4 py-3 text-sm transition-colors ${
                  checked
                    ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)]"
                    : "border-[var(--color-border)] bg-[var(--color-bg-secondary)] hover:border-[var(--color-interactive-primary)]"
                }`}
              >
                <span>
                  <span className="font-medium text-[var(--color-text-primary)]">{option.label}</span>
                  <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">{option.description}</span>
                </span>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--color-interactive-primary)]"
                  checked={checked}
                  onChange={(event) => setOverlayVisibility(option.key, event.target.checked)}
                  aria-label={option.label}
                />
              </label>
            );
          })}
        </div>
      </section>

      <section className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="interaction-settings-heading">
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <HandIcon className="h-5 w-5 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="interaction-settings-heading" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("settings.interaction.title")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{t("settings.interaction.description")}</p>
          </div>
        </div>

        <div className="mt-4 grid md:grid-cols-2" style={{ gap: "var(--control-gap)" }}>
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("settings.density.title")}</h3>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{t("settings.density.description")}</p>
            <div className="mt-3 flex flex-wrap" style={{ gap: "var(--control-gap)" }}>
              {(["comfortable", "compact"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDensity(mode)}
                  className={`flex min-h-[var(--touch-target-min)] flex-1 items-center justify-center rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                    density === mode
                      ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
                      : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-interactive-primary)]"
                  }`}
                >
                  {t(`settings.density.modes.${mode}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("settings.touch.title")}</h3>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{t("settings.touch.description")}</p>
            <div className="mt-3 flex flex-wrap" style={{ gap: "var(--control-gap)" }}>
              {(["standard", "glove"] as const).map((profile) => (
                <button
                  key={profile}
                  type="button"
                  onClick={() => setTouchProfile(profile)}
                  className={`flex min-h-[var(--touch-target-min)] flex-1 items-center justify-center rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                    touchProfile === profile
                      ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
                      : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-interactive-primary)]"
                  }`}
                >
                  {t(`settings.touch.modes.${profile}`)}
                </button>
              ))}
            </div>
            {touchProfile === "glove" && (
              <p className="mt-2 rounded-md bg-[var(--color-interactive-primary)]/10 p-2 text-xs text-[var(--color-text-secondary)]">
                {t("settings.touch.gloveHint")}
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between rounded-md border border-dashed border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 px-4 py-3" style={{ gap: "var(--control-gap)" }}>
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("settings.leftHand.title")}</h3>
            <p className="text-xs text-[var(--color-text-secondary)]">{t("settings.leftHand.description")}</p>
          </div>
          <label className="flex items-center" style={{ gap: "var(--control-gap)" }}>
            <span className="text-sm font-medium text-[var(--color-text-primary)]">
              {leftHanded ? t("settings.leftHand.enabled") : t("settings.leftHand.disabled")}
            </span>
            <input
              type="checkbox"
              className="h-6 w-11 accent-[var(--color-interactive-primary)]"
              checked={leftHanded}
              onChange={(event) => setLeftHanded(event.target.checked)}
            />
          </label>
        </div>
      </section>

      <section className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="font-settings-heading">
        <h2 id="font-settings-heading" className="text-lg font-semibold text-[var(--color-text-primary)]">
          {t("settings.font.title")}
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">{t("settings.font.description")}</p>
        <div className="mt-4 flex flex-wrap" style={{ gap: "var(--control-gap)" }}>
          {FONT_SCALE_OPTIONS.map((scale) => (
            <button
              key={scale}
              type="button"
              onClick={() => setFontScale(scale)}
              className={`flex min-h-[var(--touch-target-min)] min-w-[5rem] items-center justify-center rounded-md border px-4 py-2 text-sm font-medium transition-colors ${
                fontScale === scale
                  ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
                  : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-interactive-primary)]"
              }`}
            >
              {scale}%
            </button>
          ))}
        </div>
        <p className="mt-3 rounded-md bg-[var(--color-bg-tertiary)]/60 p-3 text-xs text-[var(--color-text-secondary)]">
          {t("settings.font.preview")}
        </p>
      </section>

      <section className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="locale-settings-heading">
        <h2 id="locale-settings-heading" className="text-lg font-semibold text-[var(--color-text-primary)]">
          {t("settings.locale.title")}
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">{t("settings.locale.description")}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("settings.locale.language")}</h3>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{t("settings.locale.languageHint")}</p>
            <div className="mt-3 flex items-center justify-start">
              <LanguageSwitcher />
            </div>
          </div>
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("settings.locale.theme")}</h3>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{t("settings.locale.themeHint")}</p>
            <div className="mt-3 flex items-center justify-start">
              <ThemeSwitcher showLabel />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
