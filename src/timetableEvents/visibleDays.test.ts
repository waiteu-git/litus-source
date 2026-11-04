import { describe, expect, test } from 'vitest'
import type { ClassEvent } from './classEvent'
import { weekDatesFrom } from './weekDates'
import { defaultWeekMonday } from './weekNav'
import { gridMaxPeriod, reconcileSelDay, visibleDays, weekMakeups } from './visibleDays'

// 2026-11-02 は月曜。表示週＝11/2(月)〜11/8(日)。
const MON = new Date(2026, 10, 2)
const WD = weekDatesFrom(MON)
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri']

const ev = (over: Partial<ClassEvent>): ClassEvent => ({
  id: over.id ?? 'e1',
  courseName: '線形代数',
  courseCode: 'C1',
  type: 'other',
  date: '2026-11-04',
  periods: [1],
  room: null,
  note: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  ...over,
})

const standaloneMakeup = (date: string, periods = [2]) => ev({ id: 'mk', type: 'makeup', date, periods })
const cancelWithMakeup = (date: string, periods = [3]) =>
  ev({ id: 'cx', type: 'cancel', date: '2026-10-28', periods: [3], makeupStatus: 'has', makeup: { date, periods, room: null } })

const days = (events: ClassEvent[], extra: { slots?: { day: string }[]; personal?: { day: 'sat' | 'sun' | 'mon' }[]; wd?: typeof WD } = {}) =>
  visibleDays({
    slots: extra.slots ?? [{ day: 'mon' }],
    personalEvents: extra.personal ?? [],
    dated: weekMakeups(events, extra.wd ?? WD),
    weekDates: extra.wd ?? WD,
  })

describe('visibleDays', () => {
  test('平日は常に出る・土日は条件が無ければ出ない', () => {
    expect(days([])).toEqual(WEEKDAYS)
  })

  test('表示週の土曜に単独補講があれば、土曜の授業が無くても土曜列が出る', () => {
    expect(days([standaloneMakeup('2026-11-07')])).toEqual([...WEEKDAYS, 'sat'])
  })

  test('休講に内包された補講でも土曜列が出る', () => {
    expect(days([cancelWithMakeup('2026-11-07')])).toEqual([...WEEKDAYS, 'sat'])
  })

  test('補講が翌週の土曜なら出ない（負の対照）', () => {
    expect(days([standaloneMakeup('2026-11-14')])).toEqual(WEEKDAYS)
    expect(days([cancelWithMakeup('2026-11-14')])).toEqual(WEEKDAYS)
  })

  test('休講の元の日付が土曜でなく、補講だけが土曜なら補講側の日付で判定する', () => {
    // 休講(10/31 土)は前週＝表示週の土曜とは別の日。補講(11/7 土)で出る。
    const e = ev({ id: 'cx2', type: 'cancel', date: '2026-10-31', makeupStatus: 'has', makeup: { date: '2026-11-07', periods: [1], room: null } })
    expect(days([e])).toEqual([...WEEKDAYS, 'sat'])
  })

  test('試験・その他だけでは土曜列を出さない（授業のコマにしか描けず、中身の無い列になる）', () => {
    expect(days([ev({ type: 'final', date: '2026-11-07' })])).toEqual(WEEKDAYS)
    expect(days([ev({ type: 'other', date: '2026-11-07' })])).toEqual(WEEKDAYS)
  })

  test('既定週（日曜は翌週）の日曜補講は wd.sun の実日付で判定する', () => {
    // 今日＝2026-11-08(日)。既定週は翌週 11/9(月)〜11/15(日)。
    const wd = weekDatesFrom(defaultWeekMonday(new Date(2026, 10, 8, 10)))
    expect(days([standaloneMakeup('2026-11-15')], { wd })).toEqual([...WEEKDAYS, 'sun'])
    // 今日(11/8)の補講は表示週に無い＝出さない。
    expect(days([standaloneMakeup('2026-11-08')], { wd })).toEqual(WEEKDAYS)
  })

  test('既存の条件（土曜の授業・土曜の個人予定・日曜の個人予定）は従来どおり', () => {
    expect(days([], { slots: [{ day: 'mon' }, { day: 'sat' }] })).toEqual([...WEEKDAYS, 'sat'])
    expect(days([], { personal: [{ day: 'sat' }] })).toEqual([...WEEKDAYS, 'sat'])
    expect(days([], { personal: [{ day: 'sun' }] })).toEqual([...WEEKDAYS, 'sun'])
  })
})

describe('weekMakeups / gridMaxPeriod', () => {
  test('表示週の補講だけを返す（翌週は除く）', () => {
    const list = weekMakeups([standaloneMakeup('2026-11-07'), cancelWithMakeup('2026-11-14')], WD)
    expect(list.map((m) => m.date)).toEqual(['2026-11-07'])
  })

  test('既定の最大は6限・授業の最大時限まで伸びる', () => {
    expect(gridMaxPeriod([{ period: 2 }], [])).toBe(6)
    expect(gridMaxPeriod([{ period: 7 }], [])).toBe(7)
  })

  test('表示週の7限の補講で行が7限まで伸びる', () => {
    const list = weekMakeups([standaloneMakeup('2026-11-07', [7])], WD)
    expect(gridMaxPeriod([{ period: 5 }], list)).toBe(7)
  })
})

describe('reconcileSelDay', () => {
  const withSat = [...WEEKDAYS, 'sat'] as const

  test('選択中の土曜が次の週にも在れば選択を保つ', () => {
    expect(reconcileSelDay({ days: withSat, selDay: 'sat', todayKey: 'wed', auto: false })).toBeNull()
  })

  test('選択中の土曜が消えたら今日へ戻す（自動選択扱いに戻る）', () => {
    expect(reconcileSelDay({ days: WEEKDAYS, selDay: 'sat', todayKey: 'wed', auto: false })).toEqual({ selDay: 'wed', auto: true })
  })

  test('今日も無ければ月曜へ', () => {
    expect(reconcileSelDay({ days: WEEKDAYS, selDay: 'sat', todayKey: 'sun', auto: false })).toEqual({ selDay: 'mon', auto: true })
  })

  test('自動選択中に今日が新たに出たら今日へ追従する', () => {
    expect(reconcileSelDay({ days: [...WEEKDAYS, 'sun'], selDay: 'mon', todayKey: 'sun', auto: true })).toEqual({ selDay: 'sun', auto: true })
  })
})
