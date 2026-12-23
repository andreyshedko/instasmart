import { useMemo } from "react";
import { readingStats } from "./analytics";
import { useStore } from "./store";

function formatRetentionDate(day: number) {
  return new Intl.DateTimeFormat("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day * 86400000));
}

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
        <p className="retention-title">Возвращение в приложение после первого запуска</p>
        <ul className="retention-list">
          {stats.retention.map((r) => (
            <li key={r.offset}>
              <span>
                {r.offset === 1
                  ? "На следующий день"
                  : r.offset === 7
                    ? "Через неделю"
                    : "Через месяц"}
                <small> (D{r.offset})</small>
              </span>
              <strong>
                {r.value === null
                  ? r.day === null
                    ? "пока нет данных"
                    : "проверим " + formatRetentionDate(r.day)
                  : r.value
                    ? "вы вернулись"
                    : "возврата не было"}
              </strong>
            </li>
          ))}
        </ul>
        <p className="retention-hint">
          Возврат засчитывается, если открыть приложение в этот календарный день.
          Если дата ещё не наступила, приложение честно пишет, когда сможет
          проверить возврат.
        </p>
      </details>
    </>
  );
}
