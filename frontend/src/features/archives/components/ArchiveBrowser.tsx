import { CalendarRangeIcon, DatabaseIcon, DownloadIcon, SearchIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { searchArchiveRecords, type ArchiveRecord } from "../../../shared/api/bff";

interface ArchiveBrowserProps {
  defaultPatientId?: string;
  loading?: boolean;
}

export function ArchiveBrowser({ defaultPatientId = "", loading = false }: ArchiveBrowserProps) {
  const { t } = useTranslation();
  const [patientId, setPatientId] = useState(defaultPatientId);
  const [range, setRange] = useState({ from: "", to: "" });
  const [records, setRecords] = useState<ArchiveRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    setPatientId(defaultPatientId);
  }, [defaultPatientId]);

  const performSearch = useCallback(
    async (criteria?: { patientId?: string; from?: string; to?: string }) => {
      const effectivePatientId = criteria?.patientId ?? patientId;
      const effectiveFrom = criteria?.from ?? range.from;
      const effectiveTo = criteria?.to ?? range.to;

      if (!effectivePatientId) {
        setRecords([]);
        return;
      }

      setSearching(true);
      setError(null);
      try {
        const results = await searchArchiveRecords({
          patientId: effectivePatientId,
          from: effectiveFrom || undefined,
          to: effectiveTo || undefined,
        });
        setRecords(results);
      } catch (searchError) {
        console.error("Failed to load archive records", searchError);
        setError(t("archives.error"));
      } finally {
        setSearching(false);
      }
    },
    [patientId, range.from, range.to, t],
  );

  useEffect(() => {
    if (!defaultPatientId || loading) {
      return;
    }
    setInitialized(true);
    void performSearch({ patientId: defaultPatientId });
  }, [defaultPatientId, loading, performSearch]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInitialized(true);
    void performSearch();
  };

  const resultsSummary = useMemo(() => {
    if (searching) {
      return t("archives.resultsLoading");
    }
    if (error) {
      return error;
    }
    if (!initialized) {
      return t("archives.resultsHint");
    }
    if (records.length === 0) {
      return t("archives.resultsEmpty");
    }
    return t("archives.resultsCount", { count: records.length });
  }, [searching, error, initialized, records.length, t]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col" style={{ gap: "var(--section-gap)" }}>
      <header className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-md">
        <div className="flex items-start justify-between" style={{ gap: "var(--control-gap)" }}>
          <div>
            <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">{t("archives.title")}</h1>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("archives.subtitle")}</p>
          </div>
          <DatabaseIcon className="hidden h-10 w-10 text-[var(--color-text-tertiary)] md:block" aria-hidden />
        </div>
      </header>

      <section className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="archive-search">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
            <SearchIcon className="h-5 w-5 text-[var(--color-text-tertiary)]" aria-hidden />
            <div>
              <h2 id="archive-search" className="text-lg font-semibold text-[var(--color-text-primary)]">
                {t("archives.searchTitle")}
              </h2>
              <p className="text-sm text-[var(--color-text-secondary)]">{t("archives.searchHint")}</p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              {t("archives.patientId")}
              <input
                value={patientId}
                onChange={(event) => setPatientId(event.target.value)}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-interactive-primary)] focus:outline-none"
                placeholder="PAT-001"
                inputMode="text"
                disabled={loading || searching}
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              {t("archives.externalId")}
              <input
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-interactive-primary)] focus:outline-none"
                placeholder="MIS-12345"
                disabled={loading || searching}
              />
            </label>
          </div>

          <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
            <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
              <CalendarRangeIcon className="h-5 w-5 text-[var(--color-text-tertiary)]" aria-hidden />
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("archives.rangeTitle")}</h3>
                <p className="text-xs text-[var(--color-text-secondary)]">{t("archives.rangeHint")}</p>
              </div>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm font-medium text-[var(--color-text-primary)]">
                {t("archives.from")}
                <input
                  type="date"
                  value={range.from}
                  onChange={(event) => setRange((previous) => ({ ...previous, from: event.target.value }))}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-interactive-primary)] focus:outline-none"
                  disabled={loading || searching}
                />
              </label>
              <label className="flex flex-col gap-2 text-sm font-medium text-[var(--color-text-primary)]">
                {t("archives.to")}
                <input
                  type="date"
                  value={range.to}
                  onChange={(event) => setRange((previous) => ({ ...previous, to: event.target.value }))}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 px-3 py-2 text-base text-[var(--color-text-primary)] focus:border-[var(--color-interactive-primary)] focus:outline-none"
                  disabled={loading || searching}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between" style={{ gap: "var(--control-gap)" }}>
            <p className="text-xs text-[var(--color-text-secondary)]">{t("archives.note")}</p>
            <button
              type="submit"
              disabled={loading || searching}
              className="inline-flex min-h-[var(--touch-target-min)] items-center gap-2 rounded-lg bg-[var(--color-interactive-primary)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-interactive-hover)] disabled:cursor-not-allowed disabled:opacity-70"
            >
              <DownloadIcon className="h-4 w-4" aria-hidden />
              {searching ? t("archives.loading") : t("archives.load")}
            </button>
          </div>
        </form>
      </section>
      <section
        className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm"
        aria-labelledby="archive-results"
      >
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <DatabaseIcon className="h-5 w-5 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="archive-results" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("archives.resultsTitle")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{resultsSummary}</p>
          </div>
        </div>
        {records.length > 0 && (
          <ul className="mt-4 space-y-3">
            {records.map((record) => (
              <li
                key={record.id}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4"
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {formatRecordTimestamp(record.startedAt)}
                  </span>
                  <span className="text-xs uppercase tracking-wide text-[var(--color-text-tertiary)]">
                    {t("archives.recordStarted")}
                  </span>
                  <span className="text-sm text-[var(--color-text-secondary)]">
                    {buildRecordDetails(record, t)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function formatRecordTimestamp(value?: number): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  return `${date.toLocaleDateString()} · ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function buildRecordDetails(record: ArchiveRecord, translate: (key: string, options?: Record<string, unknown>) => string): string {
  const parts: string[] = [];
  if (record.location) {
    parts.push(`${translate("archives.recordLocation")}: ${record.location}`);
  }
  if (record.doctor) {
    parts.push(`${translate("archives.recordDoctor")}: ${record.doctor}`);
  }
  return parts.join(" · ") || "—";
}
