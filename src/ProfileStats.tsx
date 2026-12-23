import { useMemo } from "react";
import { readingStats } from "./analytics";
import { useStore } from "./store";

export function ProfileStats() {
  const events = useStore((s) => s.events);
  const archivedSeconds = useStore((s) => s.archivedSeconds ?? 0);
  const saved = useStore((s) => s.saved.length);
  const stats = useMemo(
    () => readingStats(events, Date.now(), archivedSeconds),
    [events, archivedSeconds],
  );
  return (
    <>
      <div className="stats profile-stats">
        {[
          [stats.uniqueRead, "прочитано"],
          [saved, "сохранено"],
          [Math.floor(stats.seconds / 60), "минут чтения"],
          [stats.categories.length, "тем открыто"],
        ].map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            {label}
          </div>
        ))}
      </div>
      <h2>Чтение за неделю</h2>
      <div className="week-chart">
        {stats.week.map(({ day, reads }) => (
          <div key={day}>
            <strong>{reads}</strong>
            <i
              style={{
                height: Math.max(
                  2,
                  (38 * reads) / Math.max(1, ...stats.week.map((d) => d.reads)),
                ),
              }}
            />
            <span>
              {new Intl.DateTimeFormat("ru", {
                weekday: "short",
                timeZone: "UTC",
              }).format(new Date(day * 86400000))}
            </span>
          </div>
        ))}
      </div>
      {stats.categories.length > 0 && (
        <p>
          Чаще всего открываете:{" "}
          {stats.categories
            .slice(0, 3)
            .map(([name, n]) => name + " (" + n + ")")
            .join(", ")}
          .
        </p>
      )}
      <details className="profile-details">
        <summary>Статистика этого устройства</summary>
        <p>
          Открытий за сессию:{" "}
          {stats.sessions ? (stats.views / stats.sessions).toFixed(1) : "0"}.
          Дочитано:{" "}
          {stats.views ? Math.round((stats.reads / stats.views) * 100) : 0}%
          открытий.
        </p>
        <p>
          Событий сохранения: {stats.saves}. Действий «Поделиться»:{" "}
          {stats.shares}.
        </p>
        <p>
          Средняя длительность сессии:{" "}
          {stats.averageSessionSeconds === null
            ? "пока нет завершённых сессий"
            : Math.max(1, Math.round(stats.averageSessionSeconds / 60)) + " мин."}
        </p>
        <p>
          Доля сохранений:{" "}
          {stats.views ? Math.round((stats.saves / stats.views) * 100) : 0}%
          открытий. Доля распространений:{" "}
          {stats.views ? Math.round((stats.shares / stats.views) * 100) : 0}%.
        </p>
        <p>
          Возврат после первого запуска:{" "}
          {stats.retention
            .map(
              (r) =>
                "D" +
                r.offset +
                " — " +
                (r.value === null ? "рано считать" : r.value ? "да" : "нет"),
            )
            .join(", ")}
          .
        </p>
      </details>
    </>
  );
}
