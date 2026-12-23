import type { Event } from "./store";

/** Downloads locally stored analytics events as JSON or CSV (admin/developer tool). */
export function exportAnalytics(events: Event[], csv = false) {
  const data = csv
    ? "name,id,at,seconds\n" +
      events
        .map((event) =>
          [event.name, event.id, event.at, event.seconds ?? ""]
            .map((value) => '"' + String(value).replaceAll('"', '""') + '"')
            .join(","),
        )
        .join("\n")
    : JSON.stringify(events, null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([data], { type: csv ? "text/csv" : "application/json" }),
  );
  link.download = "curious-events." + (csv ? "csv" : "json");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
