import { BookmarkIcon, PauseIcon, PlayIcon, PrinterIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PAPER_SPEED_OPTIONS, type PaperSpeed } from "../model";

interface MonitorControlsProps {
  paperSpeed: PaperSpeed;
  onPaperSpeedChange: (speed: PaperSpeed) => void;
}

export function MonitorControls({ paperSpeed, onPaperSpeedChange }: MonitorControlsProps) {
  const { t } = useTranslation();
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMarked, setIsMarked] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  const handleMark = () => {
    setIsMarked(true);
    setTimeout(() => setIsMarked(false), 2000);
  };

  const handlePrint = () => {
    setIsPrinting(true);
    setTimeout(() => setIsPrinting(false), 2000);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-lg font-bold text-[var(--color-text-primary)]">{t("controls.title")}</h3>
      </div>

      <div className="flex flex-col gap-3">
        <div>
          <label className="mb-1 block text-sm font-medium text-[var(--color-text-secondary)]">
            {t("controls.paperSpeed")}
          </label>
          <div className="flex gap-2">
            {PAPER_SPEED_OPTIONS.map((speed) => (
              <button
                key={speed}
                className={`flex-1 min-h-[var(--touch-target-min)] rounded-md border px-3 py-2 ${
                  paperSpeed === speed
                    ? "border-[var(--color-border)] bg-[var(--color-bg-tertiary)] font-medium text-[var(--color-text-primary)]"
                    : "border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)]"
                }`}
                onClick={() => onPaperSpeedChange(speed)}
              >
                {speed}
              </button>
            ))}
          </div>
          <div className="mt-1 text-xs text-[var(--color-text-tertiary)]">{t("controls.speedNote")}</div>
        </div>

        <div className="mt-2 flex gap-2">
          <button
            className={`flex flex-1 items-center justify-center rounded-md border border-[var(--color-border)] px-3 py-2 min-h-[var(--touch-target-min)] ${
              isPlaying
                ? "bg-green-100 text-green-800 border-green-500"
                : "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
            }`}
            onClick={() => setIsPlaying(true)}
          >
            <PlayIcon className="mr-1 h-5 w-5" />
            {t("controls.start")}
          </button>
          <button
            className={`flex flex-1 items-center justify-center rounded-md border border-[var(--color-border)] px-3 py-2 min-h-[var(--touch-target-min)] ${
              !isPlaying
                ? "bg-yellow-100 text-yellow-800 border-yellow-500"
                : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
            }`}
            onClick={() => setIsPlaying(false)}
          >
            <PauseIcon className="mr-1 h-5 w-5" />
            {t("controls.pause")}
          </button>
        </div>

        <div className="mt-2 flex gap-2">
          <button
            className={`flex flex-1 items-center justify-center rounded-md border border-[var(--color-border)] px-3 py-2 min-h-[var(--touch-target-min)] ${
              isMarked
                ? "bg-blue-100 text-blue-800 border-blue-500"
                : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
            }`}
            onClick={handleMark}
          >
            <BookmarkIcon className="mr-1 h-5 w-5" />
            {t("controls.mark")}
          </button>
          <button
            className={`flex flex-1 items-center justify-center rounded-md border border-[var(--color-border)] px-3 py-2 min-h-[var(--touch-target-min)] ${
              isPrinting
                ? "bg-purple-100 text-purple-800 border-purple-500"
                : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]"
            }`}
            onClick={handlePrint}
          >
            <PrinterIcon className="mr-1 h-5 w-5" />
            {t("controls.print")}
          </button>
        </div>

        {isMarked && (
          <div className="mt-2 rounded-md border border-blue-500 bg-blue-100 p-2 text-center text-xs text-blue-800">
            {t("controls.eventMarked")}
          </div>
        )}
        {isPrinting && (
          <div className="mt-2 rounded-md border border-purple-500 bg-purple-100 p-2 text-center text-xs text-purple-800">
            {t("controls.printingTrace")}
          </div>
        )}
        {!isPlaying && (
          <div className="mt-2 rounded-md border border-yellow-500 bg-yellow-100 p-2 text-center text-xs text-yellow-800">
            {t("controls.monitoringPaused")}
          </div>
        )}
      </div>
    </div>
  );
}
