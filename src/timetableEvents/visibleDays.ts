// 時間割の「表示する曜日列」と「グリッドの時限行」を決める純粋ロジック（React Native非依存・vitest対象）。
// 平日は常に出す。土日は「毎週の授業」「毎週の個人予定」に加えて、**表示中の週**のその日に日付つきの
// 予定（補講・試験・その他）がある時だけ出す（2026-11-04 本人裁定。土曜の補講が列ごと隠れていた）。
import { makeupOccurrences, type ClassEvent, type MakeupOccurrence } from './classEvent'
import { todayKey as ymdOf } from './eventSelectors'
import type { DayKey } from './weekDates'

const DAY_ORDER: readonly DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** 日付つきの1件（'YYYY-MM-DD' と時限）。 */
export type DatedOccurrence = { date: string; periods: number[] }

/**
 * 列の判定に使う日付つきの予定。直接イベント（休講・教室変更・試験・その他）はその日付、
 * 補講は makeupOccurrences（休講内包＋単独・重複は畳む）の日付で数える。単独補講はオカレンス側へ寄せる（二重に数えない）。
 */
export function datedOccurrences(events: ClassEvent[]): DatedOccurrence[] {
  const out: DatedOccurrence[] = []
  for (const e of events) if (e.type !== 'makeup') out.push({ date: e.date, periods: e.periods })
  for (const m of makeupOccurrences(events)) out.push({ date: m.date, periods: m.periods })
  return out
}

/**
 * 表示する曜日（DAY_ORDER 順）。土日は授業・個人予定・表示週の日付つき予定のいずれかがあれば出す。
 * ⚠ 日付は weekDates の**実日付**で照合する（既定週は日曜だけ翌週になるため、月曜〜日曜の範囲で引かない）。
 */
export function visibleDays(input: {
  slots: readonly { day: string }[]
  personalEvents: readonly { day: DayKey }[]
  dated: readonly DatedOccurrence[]
  weekDates: Record<DayKey, Date>
}): DayKey[] {
  const datedDays = new Set(input.dated.map((o) => o.date))
  const shown = (d: DayKey) =>
    input.slots.some((s) => s.day === d) ||
    input.personalEvents.some((e) => e.day === d) ||
    datedDays.has(ymdOf(input.weekDates[d]))
  return DAY_ORDER.filter((d) => (d === 'sat' || d === 'sun' ? shown(d) : true))
}

/** 表示週（weekDates の各実日付）に落ちる補講オカレンス。グリッドの描画と時限行の算出で使う。 */
export function weekMakeups(events: ClassEvent[], weekDates: Record<DayKey, Date>): MakeupOccurrence[] {
  const keys = new Set(DAY_ORDER.map((d) => ymdOf(weekDates[d])))
  return makeupOccurrences(events).filter((m) => keys.has(m.date))
}

/** グリッドの最大時限。最低6限・授業と表示週の補講の最大時限まで伸ばす。 */
export function gridMaxPeriod(slots: readonly { period: number }[], makeups: readonly { periods: number[] }[]): number {
  let max = 6
  for (const s of slots) if (s.period > max) max = s.period
  for (const m of makeups) for (const p of m.periods) if (p > max) max = p
  return max
}

/**
 * 曜日タブの選択の是正（TimetableScreen の effect の判定部分）。変更不要なら null。
 * - 選択中の曜日が days に在る: 自動選択中で今日が新たに出たなら今日へ追従。週を送っても列が残る限り選択は保つ。
 * - 選択中の曜日が消えた: 今日（無ければ月曜）へ戻し、自動選択扱いに戻す。
 */
export function reconcileSelDay(input: {
  days: readonly string[]
  selDay: DayKey
  todayKey: DayKey
  auto: boolean
}): { selDay: DayKey; auto: boolean } | null {
  const { days, selDay, todayKey, auto } = input
  if (days.includes(selDay)) {
    return auto && selDay !== todayKey && days.includes(todayKey) ? { selDay: todayKey, auto: true } : null
  }
  return { selDay: days.includes(todayKey) ? todayKey : 'mon', auto: true }
}
