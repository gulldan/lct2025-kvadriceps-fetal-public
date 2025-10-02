import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";

import "./NameRandomizer.css";

const RUSSIAN_BOY_NAMES = [
  "Александр",
  "Михаил",
  "Даниил",
  "Матвей",
  "Андрей",
  "Максим",
  "Илья",
  "Егор",
  "Лев",
  "Иван",
  "Кирилл",
  "Роман",
  "Фёдор",
  "Степан",
  "Ярослав",
  "Демид",
  "Григорий",
  "Тимофей",
  "Пётр",
  "Савелий",
  "Глубокослав",
];

const RUSSIAN_GIRL_NAMES = [
  "Анна",
  "Мария",
  "София",
  "Елизавета",
  "Варвара",
  "Алиса",
  "Полина",
  "Ксения",
  "Виктория",
  "Дарья",
  "Ева",
  "Вероника",
  "Злата",
  "Арина",
  "Ольга",
  "Таисия",
  "Диана",
  "Ульяна",
  "Мирослава",
  "Алёна",
  "Сбыслава",
];

const REEL_COUNT = 3;
const REEL_DURATIONS = [1400, 2000, 2600];
const REEL_INTERVALS = [70, 90, 110];
const SPECIAL_NAMES = new Set(["Глубокослав", "Сбыслава"]);

interface NameRandomizerProps {
  open: boolean;
  onClose: () => void;
}

export function NameRandomizer({ open, onClose }: NameRandomizerProps) {
  const { t } = useTranslation();
  const [reelValues, setReelValues] = useState<string[]>(() => Array(REEL_COUNT).fill(""));
  const [isSpinning, setIsSpinning] = useState(false);
  const [spinningReels, setSpinningReels] = useState<boolean[]>(() => Array(REEL_COUNT).fill(false));
  const [specialName, setSpecialName] = useState<string | null>(null);
  const intervalsRef = useRef<number[]>([]);
  const timeoutsRef = useRef<number[]>([]);

  const allNames = useMemo(() => [...new Set([...RUSSIAN_BOY_NAMES, ...RUSSIAN_GIRL_NAMES])], []);

  const clearTimers = useCallback(() => {
    intervalsRef.current.forEach((interval) => window.clearInterval(interval));
    timeoutsRef.current.forEach((timeout) => window.clearTimeout(timeout));
    intervalsRef.current = [];
    timeoutsRef.current = [];
    setSpinningReels(Array(REEL_COUNT).fill(false));
    setSpecialName(null);
  }, []);

  const getRandomName = useCallback(
    () => allNames[Math.floor(Math.random() * allNames.length)],
    [allNames],
  );

  const spin = useCallback(() => {
    clearTimers();
    setIsSpinning(true);
    setReelValues(Array(REEL_COUNT).fill(""));
    setSpinningReels(Array(REEL_COUNT).fill(true));
    setSpecialName(null);

    REEL_DURATIONS.forEach((duration, reelIndex) => {
      const interval = window.setInterval(() => {
        setReelValues((prev) => {
          const next = [...prev];
          next[reelIndex] = getRandomName();
          return next;
        });
      }, REEL_INTERVALS[reelIndex]);

      intervalsRef.current.push(interval);

      const timeout = window.setTimeout(() => {
        window.clearInterval(interval);
        const finalName = getRandomName();
        setSpinningReels((prev) => {
          const next = [...prev];
          next[reelIndex] = false;
          return next;
        });
        setReelValues((prev) => {
          const next = [...prev];
          next[reelIndex] = finalName;

          if (reelIndex === REEL_COUNT - 1) {
            setIsSpinning(false);
            const rolledSpecialName = next.find((value) => SPECIAL_NAMES.has(value));
            setSpecialName(rolledSpecialName ?? null);
          }

          return next;
        });
      }, duration);

      timeoutsRef.current.push(timeout);
    });
  }, [clearTimers, getRandomName]);

  useEffect(() => {
    if (open) {
      spin();
    } else {
      clearTimers();
      setIsSpinning(false);
      setSpinningReels(Array(REEL_COUNT).fill(false));
      setReelValues(Array(REEL_COUNT).fill(""));
      setSpecialName(null);
    }

    return () => {
      clearTimers();
    };
  }, [clearTimers, open, spin]);

  const isJackpot = reelValues.every((value) => value && value === reelValues[0]);
  const isSpecialWin = Boolean(specialName);
  const isAnyReelSpinning = spinningReels.some(Boolean);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-8"
      role="dialog"
      aria-modal
      aria-label={t("patientView.nameRandomizer.title")}
      onClick={onClose}
    >
      <div
        className={`slot-machine-card relative w-full max-w-lg overflow-hidden rounded-3xl bg-[var(--color-bg-secondary)] p-6 shadow-2xl ${
          isSpecialWin ? "slot-machine-card--special" : ""
        } ${isAnyReelSpinning ? "slot-machine-card--spinning" : ""}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="absolute right-4 top-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[var(--color-bg-tertiary)] px-3 py-1 text-sm font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-interactive-primary)] hover:text-white"
          >
            {t("patientView.nameRandomizer.close")}
          </button>
        </div>
        <div className="text-center">
          <h3 className="mb-1 text-2xl font-semibold text-[var(--color-text-primary)]">
            {t("patientView.nameRandomizer.title")}
          </h3>
          <p className="mb-6 text-sm text-[var(--color-text-secondary)]">
            {t("patientView.nameRandomizer.subtitle")}
          </p>
        </div>

        <div className="slot-machine-window relative mx-auto mb-6 flex h-32 max-w-md items-center justify-center rounded-2xl bg-gradient-to-br from-pink-100/80 via-white to-blue-100/80 p-4 shadow-inner">
          <div className="absolute inset-0 rounded-2xl border-2 border-white/70" aria-hidden />
          <div className="flex w-full justify-around gap-3">
            {reelValues.map((value, index) => {
              const reelStyle = {
                "--slot-spin-speed": `${0.28 + index * 0.04}s`,
              } as CSSProperties;

              return (
                <div
                  key={`reel-${index}`}
                  className={`slot-reel relative flex h-24 w-full flex-1 items-center justify-center text-center text-lg font-semibold text-[var(--color-interactive-primary)] ${
                    spinningReels[index] ? "slot-reel--spinning" : "slot-reel--settled"
                  } ${SPECIAL_NAMES.has(value) ? "slot-reel--special" : ""}`}
                  style={reelStyle}
                >
                  <div className="slot-reel__drum">
                    <div aria-hidden className="slot-reel__band" />
                    <div aria-hidden className="slot-reel__shine" />
                    <div aria-hidden className="slot-reel__veil" />
                    {!spinningReels[index] && value ? (
                      <span className="slot-reel__text slot-reel__text--visible" aria-live="polite">
                        {value}
                      </span>
                    ) : (
                      <span className="slot-reel__text" aria-hidden>
                        {value}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={spin}
            disabled={isSpinning}
            className="min-h-[var(--touch-target-min)] w-full rounded-2xl bg-[var(--color-interactive-primary)] px-6 py-3 text-base font-semibold text-white shadow transition hover:bg-[var(--color-interactive-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--color-interactive-primary)]/70"
          >
            {isSpinning ? t("patientView.nameRandomizer.spinning") : t("patientView.nameRandomizer.spin")}
          </button>
          {isJackpot ? (
            <div className="rounded-2xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-800 shadow-sm">
              {t("patientView.nameRandomizer.jackpot")}
            </div>
          ) : isSpecialWin && specialName ? (
            <div className="slot-special-banner flex items-center gap-2 rounded-2xl bg-orange-100 px-4 py-2 text-sm font-semibold text-orange-800 shadow-sm">
              <span aria-hidden className="slot-special-banner__icon">✨</span>
              <span>{t("patientView.nameRandomizer.special", { name: specialName })}</span>
            </div>
          ) : (
            <p className="text-xs text-[var(--color-text-tertiary)]">{t("patientView.nameRandomizer.hint")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
