import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionTracker } from "./session";

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
  const calls: Array<[string, string, number | undefined]> = [];
  const track = (name: string, id: string, seconds?: number) =>
    calls.push([name, id, seconds]);
  return { calls, track };
}

describe("Сессии", () => {
  it("завершает сессию с длительностью в секундах", () => {
    const { calls, track } = setup();
    const tracker = createSessionTracker(track);
    tracker.start();
    vi.advanceTimersByTime(60_000);
    tracker.end();
    expect(calls).toEqual([
      ["session_started", "", undefined],
      ["session_ended", "", 60],
    ]);
  });
  it("короткий уход в фон не разрывает сессию", () => {
    const { calls, track } = setup();
    const tracker = createSessionTracker(track, 5_000);
    tracker.start();
    vi.advanceTimersByTime(10_000);
    tracker.onVisibility(true);
    vi.advanceTimersByTime(2_000);
    tracker.onVisibility(false);
    expect(calls).toHaveLength(1);
    vi.advanceTimersByTime(5_000);
    tracker.end();
    expect(calls.at(-1)).toEqual(["session_ended", "", 17]);
  });
  it("долгая неактивность завершает сессию и при возврате начинает новую", () => {
    const { calls, track } = setup();
    const tracker = createSessionTracker(track, 5_000);
    tracker.start();
    vi.advanceTimersByTime(10_000);
    tracker.onVisibility(true);
    vi.advanceTimersByTime(6_000);
    expect(calls.at(-1)).toEqual(["session_ended", "", 10]);
    tracker.onVisibility(false);
    expect(calls.at(-1)?.[0]).toBe("session_started");
    expect(calls.filter((c) => c[0] === "session_started")).toHaveLength(2);
    tracker.end();
  });
  it("повторный start или end не дублирует события", () => {
    const { calls, track } = setup();
    const tracker = createSessionTracker(track);
    tracker.start();
    tracker.start();
    tracker.end();
    tracker.end();
    expect(calls.map((c) => c[0])).toEqual(["session_started", "session_ended"]);
  });
});
