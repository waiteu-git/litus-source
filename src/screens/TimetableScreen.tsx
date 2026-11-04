import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { Alert, Animated, AppState, PanResponder, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '../ui/Text'
import Ionicons from '@expo/vector-icons/Ionicons'
import ScreenHint from '../tutorial/ScreenHint'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { loadAllTimetables, loadTimetable } from '../storage/timetableStore'
import type { TimetableCollection } from '../collect/timetableMessage'
import type { DayOfWeek } from '../parsers/timetable'
import type { TimetableStackParamList } from '../navigation/types'
import { loadCourseMap } from '../storage/courseMapStore'
import { loadCourseNews } from '../storage/courseNewsStore'
import { isTimetableStale, loadTimetableRefreshedAt } from '../storage/refreshMetaStore'
import { pickCurrentSemester } from '../collect/semester'
import { dateToYmd } from '../timetableEvents/eventDateValue'
import { loadKillSwitchCache } from '../storage/killSwitchStore'
import type { AcademicCalendar } from '../health/academicCalendar'
import { loadCollectionHealth } from '../storage/collectionHealthStore'
import type { StoredHealth } from '../storage/collectionHealthSerialize'
import HealthBanner from '../ui/HealthBanner'
import FreshnessLabel from '../ui/FreshnessLabel'
import { evaluateAccess } from '../health/accessGate'
import { isOnlineNow } from '../health/connectivity'
import { syncSkipMessage } from '../health/syncSkipNotice'
import { decideClassSync } from '../sync/classSyncConfirm'
import { useClassView } from '../collect/classViewArbiter'
import { useSyncSkipNotice } from '../ui/useSyncSkipNotice'
import { useSync } from '../sync/SyncProvider'
import TimetableSyncEngine from '../collect/TimetableSyncEngine'
import CourseUpdateEngine from '../collect/CourseUpdateEngine'
import { currentPeriodNumber } from '../attendance/classPeriod'
import { useAttendanceEngine } from '../attendance/AttendanceEngineProvider'
import { NowPulse } from '../ui/NowPulse'
import { loadWeeklyPatterns } from '../storage/weeklyPatternStore'
import type { WeeklyPatternMap } from '../storage/weeklyPatternSerialize'
import { isClassOnDate } from '../timetableEvents/weeklyPattern'
import { loadTimetableOverrides, loadCurrentQuarter, saveCurrentQuarter } from '../storage/timetableOverridesStore'
import { applyQuarterOverrides, resolveCurrentQuarter, isQuarterSlot, isDimmedForCurrentQuarter, type TimetableOverrides } from '../timetableEvents/quarter'
import type { Quarter } from '../parsers/timetable'
import { Chip, ScreenBg, ScreenHeader, Segmented, useUi, useTabBarClearance } from '../ui/screen'
import { useDemo } from '../demo/DemoProvider'
import { COLORS } from '../theme'
import { useDisplaySettings } from '../displaySettings'
import { loadClassEvents } from '../storage/classEventsStore'
import type { ClassEvent } from '../timetableEvents/classEvent'
import { pickCellEvent } from '../timetableEvents/eventSelectors'
import { cellBadgeText, shortDate } from '../timetableEvents/eventLabels'
import { useClassEventsVersion } from '../timetableEvents/classEventsVersion'
import { useAttendanceVersion } from '../attendance/attendanceVersion'
import { loadAttendanceStats } from '../storage/attendanceStatsStore'
import { loadAttendanceOverrides } from '../storage/attendanceOverridesStore'
import { computeAttendanceRisk } from '../attendance/attendanceRisk'
import { resolveTermDates, deriveExcludedDates } from '../attendance/attendanceTerm'
import { loadPersonalEvents } from '../storage/personalEventsStore'
import type { PersonalEvent, PersonalDayKey } from '../timetableEvents/personalEvent'
import { personalEventAt, hasZeroPeriod, personalEventsOfDay } from '../timetableEvents/personalEventSelectors'
import { buildTimetableListRows } from '../timetableEvents/timetableListRows'
import { gridMaxPeriod, reconcileSelDay, visibleDays, weekMakeups } from '../timetableEvents/visibleDays'
import { loadBulletinDigest } from '../storage/bulletinDigestStore'
import { courseUnreadCounts } from '../timetableEvents/courseUnread'
import { swipeTargetDay, type SwipeDirection } from '../timetableEvents/daySwipe'
import { shouldShowTodayPill } from '../timetableEvents/todayPill'
import { weekDatesFrom, dayHeadLabel, weekRangeLabelFrom, dayTabA11yLabel } from '../timetableEvents/weekDates'
import { viewedWeekMonday, currentWeekOffset, clampOffset, weekOrdinal } from '../timetableEvents/weekNav'
import { deriveTermBounds } from '../timetableEvents/termBounds'
import { shouldShowThisWeekChip } from '../timetableEvents/thisWeekPill'
import { RADIUS, SHADOW, DIM_OPACITY } from '../ui/scale'
import { DUR, EASE, SHIFT } from '../ui/motion'
import { reducedShift } from '../ui/reducedMotion'
import { useReducedMotion } from '../ui/useReducedMotion'
import { Badge } from '../ui/Badge'

const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
type DayKey = (typeof DAY_ORDER)[number]
const DAY_LABEL: Record<DayKey, string> = { mon: '月', tue: '火', wed: '水', thu: '木', fri: '金', sat: '土', sun: '日' }
const TODAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

type ClassEntry = TimetableCollection['slots'][number]['classes'][number]

export default function TimetableScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<TimetableStackParamList>>()
  const ui = useUi()
  const clearance = useTabBarClearance()
  const { timetableView } = useDisplaySettings()
  // 授業中（出席WebViewが稼働／CLASSセッションを専有中）フラグ。手動更新の授業中ガードに使う。
  const { running } = useAttendanceEngine()
  // 出席タブが前面か（授業中の確認override判定に使う。前面なら据え置き＝確認を出さない）。
  const { attendanceFocused } = useClassView()
  const [allCollections, setAllCollections] = useState<TimetableCollection[] | null>(null)
  const [calendar, setCalendar] = useState<AcademicCalendar | null>(null)
  const [updatedCodes, setUpdatedCodes] = useState<Set<string>>(new Set())
  const [events, setEvents] = useState<ClassEvent[]>([])
  const [personalEvents, setPersonalEvents] = useState<PersonalEvent[]>([])
  const [patterns, setPatterns] = useState<WeeklyPatternMap>({})
  // 半期(1Q/2Q)指定 override と「今が前半/後半か」の手動指定（未指定なら日付から既定値）。
  const [overrides, setOverrides] = useState<TimetableOverrides>({})
  const [currentQuarterPref, setCurrentQuarterPref] = useState<Quarter | null>(null)
  const { version: eventsVersion } = useClassEventsVersion()
  // 出欠収集の完了を、開きっぱなしの科目詳細へ伝播させる（同期中に開いて滞在するケースの取りこぼし防止）。
  const { bump: bumpAttendance } = useAttendanceVersion()
  const [selCol, setSelCol] = useState(0)
  // 現在時刻（当該コマ強調用）。分単位で十分なので30秒ごとに更新。
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])
  // 表示中の週（既定0＝日曜なら来週・平日なら今週）。フォーカス/フォアグラウンド復帰で0へ戻す。
  const [weekOffset, setWeekOffset] = useState(0)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setWeekOffset(0)
        setNow(new Date())
      }
    })
    return () => sub.remove()
  }, [])
  const todayKey = TODAY_KEYS[now.getDay()]
  const [selDay, setSelDay] = useState<DayKey>(TODAY_KEYS[new Date().getDay()])
  // selDay が自動選択（今日）由来か、ユーザーが手動でタブを選んだ結果かを追跡する。
  // 土日は col/personalEvents の非同期ロード前後で `days` に出たり消えたりするため、
  // 自動選択中に今日が有効になった/無効になったタイミングで selDay を追従・是正する。
  const selDayAutoRef = useRef(true)
  // 時間割の裏取得中フラグ。true の間だけ headless エンジンをマウントして収集する。
  const [syncing, setSyncing] = useState(false)
  const { active: demo } = useDemo()
  const demoRef = useRef(false)
  demoRef.current = demo
  // LETUSコース更新チェック中フラグ。引っ張り更新で起動（LETUS側＝CLASS収集と競合しないので並走）。
  // 鮮度TTL内のコースはエンジン側でスキップされるため、引っ張るたびに全コースを巡回はしない。
  const [courseChecking, setCourseChecking] = useState(false)
  const courseCheckingRef = useRef(false)
  // 時間割収集の最終ヘルス（層1の正直表示バナー用）。
  const [health, setHealth] = useState<StoredHealth | null>(null)
  // 時間割の鮮度時刻（キャッシュ閲覧保証：常設ラベルでいつ取得した情報かを伝える）。
  const [refreshedAt, setRefreshedAt] = useState(0)
  // 多重起動防止（非同期スロットル判定中の再入も弾く）。setSyncing更新関数の中で副作用を起こさない。
  const syncingRef = useRef(false)
  // 出欠危険/警告に該当する科目コード集合（グリッドの赤バッジ用）。
  const [dangerCodes, setDangerCodes] = useState<Set<string>>(new Set())
  // 週送りクランプ用: 全科目の出欠各回の実日付（学期起点/最終週の導出に使う）。
  const [termDates, setTermDates] = useState<Date[]>([])
  // 未読掲示のある科目コード集合（グリッド/リストの未読ドット用・保存済み掲示digestから算出）。
  const [unreadCodes, setUnreadCodes] = useState<Set<string>>(new Set())
  // 手動更新をガードでスキップした理由の一時表示（リリースでも出す）。
  const { message: syncNotice, show: showSyncNotice, clear: clearSyncNotice } = useSyncSkipNotice()
  // 出欠収集は SyncProvider が単独所有する（この画面はマウントせず runner を呼ぶだけ）。
  const { runAttendanceStatsSync, lastAttendanceStatsAt } = useSync()

  const reloadAttendance = () => {
    ;(async () => {
      const data = await loadAttendanceStats()
      const ov = await loadAttendanceOverrides()
      const pats = await loadWeeklyPatterns()
      const now = new Date()
      const danger = new Set<string>()
      for (const c of data?.courses ?? []) {
        if (!c.courseCode) continue
        // 実施パターンの休み週（隔週の非実施週）の×を除外して危険度を判定（科目詳細の計算と一致させる）。
        const excludeDates = deriveExcludedDates(pats[c.courseCode] ?? {}, resolveTermDates(c.sessions, now))
        const total = ov[c.courseCode]?.total
        const r = computeAttendanceRisk(c, {
          ...(total != null ? { totalOverride: total } : {}),
          ...(excludeDates.length ? { excludeDates } : {}),
        })
        if (r.trackable && (r.level === 'danger' || r.level === 'warning')) danger.add(c.courseCode)
      }
      setDangerCodes(danger)
      const allDates: Date[] = []
      for (const c of data?.courses ?? []) {
        for (const r of resolveTermDates(c.sessions, now)) allDates.push(r.full)
      }
      setTermDates(allDates)
    })().catch(() => undefined)
  }

  useEffect(() => {
    reloadAttendance()
  }, [])

  // ●（コース更新ドット）は courseNews（LETUS新着累積・見るまで残る）駆動。科目詳細の「更新状況」
  // カードの表示条件と一致し、コースを開いて markCourseSeen されれば●も消える。
  // 旧実装の courseSnapshot 駆動は added が次回巡回で揮発し、科目詳細に表示のない removed でも
  // 点灯して説明不能になるため廃止（v84）。
  const reloadUpdatedDots = (isActive: () => boolean = () => true) => {
    ;(async () => {
      const map = await loadCourseMap()
      const newsMap = await loadCourseNews()
      const set = new Set<string>()
      for (const [code, course] of Object.entries(map)) {
        if ((newsMap[course.url]?.items.length ?? 0) > 0) set.add(code)
      }
      if (isActive()) setUpdatedCodes(set)
    })().catch(() => undefined)
  }

  // 引っ張り更新時のLETUSコース更新チェック。CLASS側（時間割/出欠）の可否と独立に走らせる
  // （CLASSメンテ帯や授業中でもLETUSは確認できる）。多重起動のみガード。
  const startCourseCheck = () => {
    if (courseCheckingRef.current) return
    if (demoRef.current) return // デモ中は起動しない（onFinished が来ず回り続ける）
    courseCheckingRef.current = true
    setCourseChecking(true)
  }

  // 時間割の裏取得を開始する。force=false ならスロットル（前回更新から時間が経っている時だけ）。
  // override=true は授業中確認ダイアログの「更新する」から呼ぶ（出席検知を一時停止して更新）。
  // この同期runが授業中のoverrideで始まったか。時間割の完走後に出欠を続けて取るとき、同じ許可を
  // 引き継ぐために要る（引き継がないと「確認して時間割は更新できたのに出欠だけ黙ってブロック」＝
  // ユーザー報告の『授業時間中の強制同期で出欠が取れない』がそのまま残る）。
  const syncOverrideRef = useRef(false)
  const startSync = useCallback((force: boolean, override = false) => {
    if (syncingRef.current) return // 実行中/開始判定中は多重起動しない
    // デモ中は起動しない。GuardedWebView が null を返すため onFinished が来ず、
    // 引っ張り更新のスピナーが回りっぱなしになる。
    if (demoRef.current) return
    // CLASS定時メンテナンス帯/オフラインは収集不能。手動(force=引っ張り)時はスキップ理由を短時間表示する。
    // 授業中(running)は既定で控える（背景の出席WebViewをアンマウントしてプリエンプトするため）が、
    // 出席タブ非表示なら確認のうえ override で更新できる（classViewArbiter が安全に直列化する）。
    const decision = decideClassSync({
      access: evaluateAccess('class', { now: new Date(), isOnline: isOnlineNow() }),
      running,
      attendanceFocused,
      override,
    })
    if (decision.kind === 'confirm') {
      // 自動スロットル（非force）は据え置き（無音スキップ）。引っ張り更新のときだけ確認を出す。
      if (force) {
        Alert.alert(
          '授業中です',
          '出席の自動確認が一時的に止まりますが、時間割を更新しますか？',
          [
            { text: 'キャンセル', style: 'cancel' },
            { text: '更新する', onPress: () => startSync(true, true) },
          ],
        )
      }
      return
    }
    if (decision.kind === 'blocked') {
      if (force) showSyncNotice(syncSkipMessage('class', decision.reason))
      return
    }
    const begin = () => {
      // 収集開始時は残っているスキップ通知（と自動消去タイマー）を確実に片付ける（HomeScreenと同契約）。
      clearSyncNotice()
      syncOverrideRef.current = override
      syncingRef.current = true
      setSyncing(true)
    }
    if (force) {
      begin()
      return
    }
    loadTimetableRefreshedAt()
      .then((at) => {
        if (!syncingRef.current && isTimetableStale(at)) begin()
      })
      .catch(() => undefined)
  }, [showSyncNotice, clearSyncNotice, running, attendanceFocused])

  useEffect(() => {
    loadClassEvents().then(setEvents).catch(() => undefined)
  }, [eventsVersion])

  // 出欠が**取れた**ら画面へ反映する。収集の所有権は SyncProvider にあるので、結果は鮮度時刻の
  // 変化で受け取る（誰が起動したか＝時間割の引っ張り更新／ホームの同期／起動時、を問わない）。
  // 鮮度時刻は成功時にしか動かないため、失敗run では無駄な再読込が起きない。
  const lastStatsAtRef = useRef(0)
  useEffect(() => {
    if (lastAttendanceStatsAt === 0 || lastAttendanceStatsAt === lastStatsAtRef.current) return
    lastStatsAtRef.current = lastAttendanceStatsAt
    reloadAttendance()
    // マウント済みの科目詳細にも保存結果を反映（版数bump→出欠読込effectが再走）。
    bumpAttendance()
    // reloadAttendance は毎レンダー再生成されるが、発火条件は鮮度時刻の変化のみ（意図的に依存へ入れない）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAttendanceStatsAt])

  useFocusEffect(
    useCallback(() => {
      let active = true
      setWeekOffset(0)
      // 🔴 表示は**全学期**を読む（絞り込みは render 時に「表示中の週」で行う）。
      loadAllTimetables().then((c) => {
        if (active) setAllCollections(c)
      })
      // 学期の境界を決める学年暦。取れなければ null＝従来どおり（最新1学期）。
      loadKillSwitchCache()
        .then((ks) => { if (active) setCalendar(ks?.status.calendar ?? null) })
        .catch(() => undefined)
      loadClassEvents().then((e) => { if (active) setEvents(e) }).catch(() => undefined)
      loadPersonalEvents().then((list) => {
        if (active) setPersonalEvents(list)
      }).catch(() => undefined)
      loadWeeklyPatterns().then((m) => { if (active) setPatterns(m) }).catch(() => undefined)
      loadTimetableOverrides().then((o) => { if (active) setOverrides(o) }).catch(() => undefined)
      loadCurrentQuarter().then((q) => { if (active) setCurrentQuarterPref(q) }).catch(() => undefined)
      loadCollectionHealth().then((m) => { if (active) setHealth(m.timetable ?? null) }).catch(() => undefined)
      reloadAttendance()
      loadTimetableRefreshedAt().then((at) => { if (active) setRefreshedAt(at) }).catch(() => undefined)
      reloadUpdatedDots(() => active)
      ;(async () => {
        const digest = await loadBulletinDigest()
        const cols = await loadTimetable()
        const codes = new Set<string>()
        for (const c of cols ?? []) for (const s of c.slots) for (const cl of s.classes) if (cl.courseCode) codes.add(cl.courseCode)
        const counts = courseUnreadCounts(digest, codes)
        if (active) setUnreadCodes(new Set(counts.keys()))
      })().catch(() => undefined)
      // フォーカスでの自動裏取得はしない（出席以外でCLASSを不用意に開かない）。更新は引き下げで明示的に。
      return () => {
        active = false
      }
    }, []),
  )

  // 表示中の週の月曜（アンカー日）。学期の選択にも使うので col より前に出す。
  const viewedMonday = viewedWeekMonday(now, weekOffset)
  // 🔴 **表示中の週**で学期を絞る（2026-08-28 ユーザー要望「戻ると前期・進めると後期」）。
  // ⚠ 読み込み時ではなく**ここ（render時）で絞る**＝スワイプで週が変わっても effect は
  // 再実行されないため、読み込み時に絞ると「最初に開いた週の学期で固定」になる。
  // 境界は遠隔配信の学年暦から導く（前後の学期の中点）。暦が無ければ従来どおり最新1つ。
  const collections = useMemo(
    () => (allCollections ? pickCurrentSemester(allCollections, viewedMonday, calendar) : null),
    // ⚠ 依存は**日付の文字列**にする。viewedMonday は毎レンダー新しい Date で、しかも
    // ticking する now に依存するため、Date を直接入れると useMemo が毎秒無効化される。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCollections, dateToYmd(viewedMonday), calendar],
  )
  const col = collections && collections.length > 0 ? collections[Math.min(selCol, collections.length - 1)] : null
  // 半期指定 override を表示直前にマージ（保存済みcollectionには焼き込まない）。
  const colQ = useMemo(
    () => (col ? { ...col, slots: applyQuarterOverrides(col.slots, overrides) } : null),
    [col, overrides],
  )
  const currentQuarter = resolveCurrentQuarter(currentQuarterPref, now)
  const hasStacked = !!colQ?.slots.some(isQuarterSlot)
  // 今この瞬間が属する時限（当該コマ強調用）。どの時限でもなければ null。
  const curPeriod = currentPeriodNumber(col?.periodTimes ?? null, now)
  // 各曜日の実日付。weekOffset=0 は既定週（日曜のみ来週）。
  const wd = weekDatesFrom(viewedMonday)
  // 今日を含む週を見ているか（今日ハイライト・現在コマ強調のゲート）。
  const isCurrentWeek = weekOffset === currentWeekOffset(now)
  // 週送りの学期内クランプ範囲・第N週・「今週へ戻る」ピルの表示可否。
  const bounds = deriveTermBounds(termDates, now)
  const curOffset = currentWeekOffset(now)
  const clampedOffset = clampOffset(weekOffset, bounds)
  const atMin = weekOffset <= bounds.min
  const atMax = weekOffset >= bounds.max
  const ordinal = weekOrdinal(viewedMonday, bounds.termStartMonday)
  const showThisWeek = shouldShowThisWeekChip({ weekOffset, currentOffset: curOffset })
  const goWeek = (delta: number) => setWeekOffset((o) => clampOffset(o + delta, bounds))
  // クランプで丸められたら state も是正（学期外に居座らせない）。
  useEffect(() => {
    if (clampedOffset !== weekOffset) setWeekOffset(clampedOffset)
  }, [clampedOffset, weekOffset])
  // 表示週の補講（グリッドの描画・時限行・列の判定で共用）。
  const wkMakeups = weekMakeups(events, wd)
  // 土日の列は授業・個人予定に加えて、表示週のその日に補講があれば出す。
  // 試験・その他は授業のコマにしか描けないので列の判定に入れない（入れると中身の無い列が出る）。
  const days: DayKey[] = visibleDays({
    slots: col?.slots ?? [],
    personalEvents,
    dated: wkMakeups,
    weekDates: wd,
  })

  // selDay は常に days の要素でなければならない（土日は非同期ロード前後で days に出入りするため）。
  // - 現在の selDay が days から外れた場合: 今日が有効ならそこへ、無ければ 'mon' へ是正する（自動選択扱い）。
  // - selDay が有効なままの場合: 自動選択中（ユーザーがタブを手動選択していない）かつ今日が
  //   新たに有効になったなら、今日へ追従する（例: 日曜の個人予定ロード完了後に 'sun' へ戻る）。
  //   ユーザーが手動で別タブを選んだ後は追従しない。
  useEffect(() => {
    // 判定は reconcileSelDay（列が残る週送りでは選択を保つ・消えた時だけ戻す）。
    const next = reconcileSelDay({ days, selDay, todayKey, auto: selDayAutoRef.current })
    if (!next) return
    selDayAutoRef.current = next.auto
    setSelDay(next.selDay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.join(','), todayKey])

  // リスト表示のコンテンツ領域を左右スワイプで曜日移動する。
  // 縦ScrollView＋pull-to-refreshと共存させるため、capture段のmove判定で
  // 「横方向が明確に優勢なドラッグ」だけを奪う（タップ・縦スクロールは素通し）。
  // days/selDay はレンダーごとに変わるので ref 経由で最新値を参照する。
  // Reduce Motion も同じ ref で読む（PanResponder は初回に1回だけ作られる＝E0 禁止事項3・M10）。
  const reduce = useReducedMotion()
  const swipeStateRef = useRef({ days, selDay, enabled: false, reduce: false })
  swipeStateRef.current = { days, selDay, enabled: timetableView === 'list' && !!col, reduce }
  const swipeShift = useRef(new Animated.Value(0)).current
  const swipeOpacity = useRef(new Animated.Value(1)).current
  const swipePan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        swipeStateRef.current.enabled && Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
      onPanResponderTerminationRequest: () => true,
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) < 40) return
        const dir: SwipeDirection = g.dx < 0 ? 'next' : 'prev'
        const { days: ds, selDay: cur, reduce: rm } = swipeStateRef.current
        const target = swipeTargetDay(ds, cur, dir)
        if (!target) return
        selDayAutoRef.current = false // スワイプもタブ手動選択と同じ扱い（今日への自動追従を止める）
        setSelDay(target)
        // 移動方向から新しい曜日が滑り込む控えめなフィードバック（既存モーショントークンと同トーン）。
        // Reduce Motion では変位0＝fade だけ（E0 M10）。
        swipeShift.setValue(reducedShift(rm, dir === 'next' ? SHIFT.medium : -SHIFT.medium))
        swipeOpacity.setValue(0.3)
        Animated.parallel([
          Animated.timing(swipeShift, { toValue: 0, duration: DUR.base, easing: EASE.enter, useNativeDriver: true }),
          Animated.timing(swipeOpacity, { toValue: 1, duration: DUR.base, easing: EASE.enter, useNativeDriver: true }),
        ]).start()
      },
    }),
  ).current

  const daySlots = colQ ? colQ.slots.filter((s) => s.day === selDay).sort((a, b) => a.period - b.period) : []
  // 選択曜日に落ちる補講オカレンス（表示週の selDay 当日に実施されるもののみ・休講内包＋単独）。
  const p2 = (n: number) => String(n).padStart(2, '0')
  const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
  const selDayKey = ymd(wd[selDay])
  const dayMakeups = wkMakeups.filter((m) => m.date === selDayKey)
  const startTime = (period: number) => col?.periodTimes?.periods.find((p) => p.period === period)?.start ?? ''
  const endTime = (period: number) => col?.periodTimes?.periods.find((p) => p.period === period)?.end ?? ''

  // グリッド表示用: 授業と表示週の補講がある最大時限まで（最低6限は確保）。
  const maxPeriod = col ? gridMaxPeriod(col.slots, wkMakeups) : 0
  const periods = useMemo(() => {
    if (!col) return []
    const base = Array.from({ length: maxPeriod }, (_, i) => i + 1)
    return hasZeroPeriod(personalEvents) ? [0, ...base] : base
  }, [col, maxPeriod, personalEvents])

  function slotAt(day: DayKey, period: number) {
    return colQ?.slots.find((s) => s.day === day && s.period === period) ?? null
  }

  function openSubject(cl: ClassEntry, day: DayOfWeek, period: number) {
    navigation.navigate('SubjectDetail', {
      courseCode: cl.courseCode,
      name: cl.name,
      day: DAY_LABEL[day],
      dayKey: day,
      period,
      room: cl.room,
      teachers: cl.teachers,
      isRemote: cl.isRemote,
    })
  }

  const refresh = (
    <RefreshControl
      refreshing={syncing}
      onRefresh={() => {
        // CLASS側（時間割→出欠）と、LETUS側（コース更新チェック）を並走で起動する。
        startSync(true)
        startCourseCheck()
      }}
      tintColor={ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight)}
      colors={[ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight)]}
    />
  )

  const cellBg = ui.colors.gridCellEmptyBg
  const cellFilledBg = ui.colors.gridCellFilledBg
  const cellTodayBg = ui.colors.gridCellTodayBg
  const cellNowBg = ui.colors.gridCellNowBg
  const cellTextColor = ui.colors.gridCellText

  // 「今日へ戻る」: リストで今日以外を見ているとき、今日へ一発で戻し自動追従も戻す。今日が表示週になければ出さない。
  const showTodayPill = isCurrentWeek && shouldShowTodayPill({ view: timetableView, selDay, todayKey, days })
  const campus = col?.periodTimes?.campus ?? ''
  const returnToToday = () => {
    selDayAutoRef.current = true
    setSelDay(todayKey)
  }

  return (
    <ScreenBg>
      <ScreenHeader
        title="時間割"
        icon="calendar-outline"
        right={
          syncing ? (
            <Chip label="更新中…" />
          ) : (
            <>
              <Chip label="コース" icon="book-outline" onPress={() => navigation.navigate('LetusCourses')} />
              <Chip label="個人予定" icon="add-outline" onPress={() => navigation.navigate('PersonalEventForm', {})} />
            </>
          )
        }
      />

      {col && campus ? (
        <Text style={[styles.heroSub, { color: ui.labelColor }]} numberOfLines={1}>
          {campus}
        </Text>
      ) : null}

      {collections && collections.length > 1 ? (
        <Segmented
          options={collections.map((_, i) => ({ key: String(i), label: `時間割${i + 1}` }))}
          value={String(selCol)}
          onChange={(k) => setSelCol(Number(k))}
        />
      ) : null}

      {col ? (
        <>
          <View style={[styles.weekBar, { backgroundColor: ui.softBoxBg, borderColor: ui.dividerColor }]}>
            <Pressable
              onPress={() => goWeek(-1)}
              disabled={atMin}
              style={({ pressed }) => [styles.weekArrow, atMin && { opacity: 0.3 }, pressed && !atMin && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel="前の週へ"
            >
              <Ionicons name="chevron-back" size={18} color={ui.valueColor} />
            </Pressable>
            <Text style={[styles.weekLabel, { color: ui.valueColor }]} numberOfLines={1}>
              {weekRangeLabelFrom(viewedMonday, days)}
            </Text>
            {ordinal != null ? (
              <View style={[styles.weekOrdinal, { backgroundColor: ui.pillBg }]}>
                <Text style={[styles.weekOrdinalText, { color: ui.pillText }]}>第{ordinal}週</Text>
              </View>
            ) : null}
            <Pressable
              onPress={() => goWeek(1)}
              disabled={atMax}
              style={({ pressed }) => [styles.weekArrow, atMax && { opacity: 0.3 }, pressed && !atMax && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel="次の週へ"
            >
              <Ionicons name="chevron-forward" size={18} color={ui.valueColor} />
            </Pressable>
          </View>
          {showThisWeek ? (
            <Pressable
              onPress={() => setWeekOffset(curOffset)}
              style={({ pressed }) => [styles.thisWeekChip, { backgroundColor: ui.pillBg }, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="今週へ戻る"
            >
              <Ionicons name="today-outline" size={13} color={ui.pillText} />
              <Text style={[styles.thisWeekText, { color: ui.pillText }]}>今週へ戻る</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}

      {hasStacked ? (
        <View style={styles.quarterRow}>
          <Segmented
            options={[
              { key: 'auto', label: '自動' },
              { key: 'first', label: '前半' },
              { key: 'second', label: '後半' },
            ]}
            value={currentQuarterPref ?? 'auto'}
            onChange={(k) => {
              const next = k === 'auto' ? null : (k as Quarter)
              setCurrentQuarterPref(next)
              saveCurrentQuarter(next).catch(() => undefined)
            }}
          />
        </View>
      ) : null}

      {timetableView === 'list' && col ? (
        <View style={styles.dayBar}>
          {days.map((d) => {
            const on = d === selDay
            const isToday = isCurrentWeek && d === todayKey
            return (
              <Pressable
                key={d}
                onPress={() => {
                  selDayAutoRef.current = false
                  setSelDay(d)
                }}
                // 読み上げ（E0 A2）: Segmented と同じ役割＋選択状態に、曜日と日付の名前（今日なら「、今日」）。
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={dayTabA11yLabel(wd[d], DAY_LABEL[d], isToday)}
                style={({ pressed }) => [
                  styles.dtab,
                  on && { backgroundColor: ui.pillBg },
                  pressed && !on && { opacity: 0.6 },
                ]}
              >
                <Text style={[styles.dtabDow, { color: on ? ui.pillText : ui.labelColor }]}>{DAY_LABEL[d]}</Text>
                <Text style={[styles.dtabDate, { color: on ? ui.pillText : ui.valueColor }]}>{wd[d].getDate()}</Text>
                {isToday ? (
                  <View style={[styles.dtabDot, { backgroundColor: on ? ui.pillText : ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight) }]} />
                ) : null}
              </Pressable>
            )
          })}
        </View>
      ) : null}

      <View style={styles.swipeArea} {...swipePan.panHandlers}>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: clearance }]} refreshControl={refresh}>
        <ScreenHint hintKey="timetable" />
        <HealthBanner health={health?.health} source="class" />
        <FreshnessLabel at={refreshedAt} />
        {syncNotice ? (
          <Text style={[styles.syncNotice, { color: ui.labelColor }]}>{syncNotice}</Text>
        ) : null}
        {!col ? (
          <View style={[ui.card, { marginTop: 16 }]}>
            <Text style={{ color: ui.valueColor }}>
              {syncing ? '時間割を取り込んでいます…' : 'まだ収集していません。下に引っ張って更新できます。'}
            </Text>
          </View>
        ) : timetableView === 'grid' ? (
          <View style={[ui.card, styles.gridCard]}>
            <View style={styles.gridRow}>
              <View style={styles.gridPerCol} />
              {days.map((d) => {
                const isToday = isCurrentWeek && d === todayKey
                return (
                  <View key={d} style={styles.gridDayHead}>
                    <Text style={{ fontSize: 11, fontWeight: isToday ? '700' : '500', color: isToday ? cellTextColor : ui.labelColor }}>
                      {DAY_LABEL[d]}
                    </Text>
                    <View style={[styles.dhDate, isToday && { backgroundColor: ui.pick(COLORS.emeraldDark, COLORS.emeraldDark, COLORS.emeraldLight) }]}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: isToday ? ui.pick(COLORS.white, COLORS.white, COLORS.ink) : cellTextColor }}>
                        {wd[d].getDate()}
                      </Text>
                    </View>
                  </View>
                )
              })}
            </View>
            {periods.map((p) => (
              <View key={p} style={styles.gridRow}>
                <View style={styles.gridPerCol}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: ui.valueColor }}>{p}</Text>
                </View>
                {days.map((d) => {
                  const slot = slotAt(d, p)
                  const classes = slot?.classes ?? []
                  const pev = personalEventAt(personalEvents, d as PersonalDayKey, p)
                  // このセル（表示週のその日×時限）に落ちる補講。リスト表示の dayMakeups と同じ wkMakeups から引く。
                  const cellKey = ymd(wd[d])
                  const mks = wkMakeups.filter((m) => m.date === cellKey && m.periods.includes(p))
                  const today = isCurrentWeek && d === todayKey
                  const isNow = isCurrentWeek && today && classes.length > 0 && p === curPeriod
                  // ステータスドットはセル単位（積みコマは科目群を集約）。単一科目なら現状と同一。
                  const stacked = classes.length >= 2
                  // イベント/隔週/半期の判定は科目ごとに1回だけ計算し、集約・描画で使い回す。
                  const perClass = classes.map((cl) => {
                    const gev = pickCellEvent(events, cl.name, p, wd[d])
                    const gOff = !isClassOnDate(patterns[cl.courseCode], wd[d])
                    return {
                      cl,
                      gev,
                      dim: gev?.type === 'cancel' || gOff,
                      qDim: isDimmedForCurrentQuarter(cl.quarter, currentQuarter, stacked),
                    }
                  })
                  const anyUpdated = classes.some((c) => updatedCodes.has(c.courseCode))
                  const anyDanger = classes.some((c) => dangerCodes.has(c.courseCode))
                  const anyUnread = classes.some((c) => unreadCodes.has(c.courseCode))
                  // 補講が授業・個人予定と重なるセルは、イベントの点で知らせる（名前は空きセルにだけ出す）。
                  const anyEvent = perClass.some((pc) => !!pc.gev) || ((classes.length > 0 || !!pev) && mks.length > 0)
                  // 単一科目セルは従来通りセル全体を薄表示（旧単一Pressable時代と同一の見た目）。
                  // 積みコマは科目ごとに薄くする（下）ため、セル全体は薄くしない（二重掛け回避）。
                  const cellDim = !stacked && perClass.some((pc) => pc.dim)
                  return (
                    <View
                      key={d}
                      style={[
                        styles.gridCell,
                        { backgroundColor: isNow ? cellNowBg : classes.length || mks.length ? (today ? cellTodayBg : cellFilledBg) : cellBg },
                        isNow ? styles.gridCellNow : today && classes.length ? styles.gridCellToday : null,
                        !classes.length && pev ? [styles.personalCell, { backgroundColor: ui.colors.gridCellPersonalBg }] : null,
                        cellDim ? styles.offCell : null,
                      ]}
                    >
                      {classes.length > 0 ? (
                        perClass.map(({ cl, dim, qDim }, ci) => (
                          <Pressable
                            key={`${ci}-${cl.courseCode || cl.name}`}
                            onPress={() => openSubject(cl, d as DayOfWeek, p)}
                            style={[
                              styles.gridClass,
                              ci > 0 ? [styles.gridClassStacked, { borderTopColor: ui.dividerColor }] : null,
                              stacked && (dim || qDim) ? styles.offCell : null,
                            ]}
                          >
                            <Text
                              numberOfLines={classes.length > 1 ? 2 : 3}
                              style={[styles.gridCellText, { color: cellTextColor }, dim && styles.canceledName]}
                            >
                              {cl.name}
                            </Text>
                          </Pressable>
                        ))
                      ) : pev ? (
                        <Pressable style={styles.gridFill} onPress={() => navigation.navigate('PersonalEventForm', { editId: pev.id })}>
                          <Text numberOfLines={3} style={[styles.gridCellText, styles.personalCellText, ui.dark && { color: COLORS.emeraldLight }]}>
                            {pev.title}
                          </Text>
                        </Pressable>
                      ) : mks.length > 0 ? (
                        // 空きコマの補講は、リスト表示と同じ「補講」バッジ＋科目名で出す。タップは空きコマと同じく
                        // 個人予定の追加を開く（補講を描いたせいでそのコマに予定を足せなくならないように）。
                        <Pressable
                          style={styles.gridFill}
                          onPress={() => navigation.navigate('PersonalEventForm', { day: d as PersonalDayKey, period: p })}
                        >
                          <View style={[styles.badge, { backgroundColor: ui.pillBg }]}><Text style={[styles.badgeText, { color: ui.pillText }]}>補講</Text></View>
                          <Text numberOfLines={2} style={[styles.gridCellText, { color: cellTextColor }]}>
                            {mks.map((m) => m.courseName).join('・')}
                          </Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          style={styles.gridFill}
                          onPress={() => navigation.navigate('PersonalEventForm', { day: d as PersonalDayKey, period: p })}
                        />
                      )}
                      {anyUpdated ? <View style={[styles.gridDot, { backgroundColor: ui.colors.updateDot }]} /> : null}
                      {anyDanger ? <View style={[styles.gridDanger, { backgroundColor: ui.colors.danger }]} /> : null}
                      {anyUnread ? <View style={[styles.gridUnreadDot, { backgroundColor: ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight) }]} /> : null}
                      {anyEvent ? <View style={[styles.gridEvDot, { backgroundColor: ui.colors.info }]} /> : null}
                      {classes.length > 0 && pev ? <View style={[styles.personalDot, { backgroundColor: ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight) }]} /> : null}
                      {isNow ? (
                        <View style={styles.nowDot}>
                          <NowPulse size={7} />
                        </View>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            ))}
            <Text style={[styles.gridHint, { color: ui.labelColor }]}>タップで科目詳細 ・ ●は更新あり</Text>
          </View>
        ) : (
          <Animated.View style={{ opacity: swipeOpacity, transform: [{ translateX: swipeShift }] }}>
          {(() => {
            const personal = personalEventsOfDay(personalEvents, selDay as PersonalDayKey)
            // 授業と個人予定を時限順に統合（0限は1限の上・重なりは授業行に内包）。純ロジックはtimetableListRows。
            const listRows = buildTimetableListRows(daySlots, personal)
            // isEmptyは実際に描画される行で判定する（periods空の個人予定は listRows で除外されるため、
            // personal.length で数えると空の枠だけ描いてしまう）。
            const isEmpty = listRows.length === 0 && dayMakeups.length === 0
            // 全行を1つのフラット面に集約（個別カード化しない・行間はヘアライン）。
            const rows: { key: string; node: ReactElement }[] = []
            for (const lr of listRows) {
              if (lr.kind === 'class') {
                const rowNow = isCurrentWeek && selDay === todayKey && lr.period === curPeriod
                rows.push({
                  key: `c-${lr.period}`,
                  node: (
                    <>
                      {lr.slots.flatMap((s) =>
                        s.classes.map((cl) => {
                          const ev = pickCellEvent(events, cl.name, s.period, wd[selDay])
                          const canceled = ev?.type === 'cancel'
                          const off = !isClassOnDate(patterns[cl.courseCode], wd[selDay])
                          const strike = canceled || off
                          // 積みコマで現在の半期と異なる指定の科目は薄く（取消線は休講/隔週休みに予約・§8統一）。
                          const qDim = isDimmedForCurrentQuarter(cl.quarter, currentQuarter, s.classes.length >= 2)
                          const mainColor = rowNow ? ui.pillText : ui.valueColor
                          return (
                            <Pressable
                              key={`${s.period}-${cl.courseCode || cl.name}`}
                              onPress={() => openSubject(cl, s.day, s.period)}
                              style={({ pressed }) => [
                                styles.cls,
                                rowNow && { backgroundColor: ui.pillBg, borderLeftWidth: 3, borderLeftColor: ui.pick(COLORS.cta, COLORS.emerald, COLORS.emeraldLight) },
                                qDim ? styles.offCell : null,
                                pressed && { opacity: 0.7 },
                              ]}
                            >
                              <View style={styles.clsPeriod}>
                                <Text style={[styles.cpNum, { color: mainColor }]}>{s.period}</Text>
                                <Text style={[styles.cpTime, { color: ui.labelColor }]}>{startTime(s.period)}</Text>
                                <Text style={[styles.cpTime, { color: ui.labelColor }]}>{endTime(s.period)}</Text>
                              </View>
                              <View style={styles.clsMain}>
                                {rowNow ? (
                                  <Badge variant="live" label="実施中" size="sm" />
                                ) : canceled ? (
                                  <View style={[styles.badge, { backgroundColor: ui.colors.dangerBg }]}><Text style={[styles.badgeText, { color: ui.colors.danger }]}>休講</Text></View>
                                ) : ev ? (
                                  <View style={[styles.badge, { backgroundColor: ui.colors.infoBg }]}><Text style={[styles.badgeText, { color: ui.colors.info }]} numberOfLines={1}>{cellBadgeText(ev)}</Text></View>
                                ) : off ? (
                                  <View style={[styles.badge, { backgroundColor: ui.softBoxBg }]}><Text style={[styles.badgeText, { color: ui.labelColor }]}>休み週</Text></View>
                                ) : null}
                                <Text style={[styles.cName, { color: mainColor }, strike && styles.strike]} numberOfLines={2}>
                                  {cl.name}
                                  {updatedCodes.has(cl.courseCode) ? '  ●' : ''}
                                  {unreadCodes.has(cl.courseCode) ? '  ◍' : ''}
                                </Text>
                                <Text style={[styles.cRoom, { color: rowNow ? ui.pillText : ui.labelColor }, strike && styles.strike]} numberOfLines={1}>
                                  {cl.room}
                                  {cl.isRemote ? ' ・ 遠隔' : ''}
                                  {cl.teachers[0] ? ` ・ ${cl.teachers[0]}` : ''}
                                </Text>
                              </View>
                              {dangerCodes.has(cl.courseCode) ? <View style={[styles.clsDanger, { backgroundColor: ui.colors.danger }]} /> : null}
                              <Ionicons name="chevron-forward" size={15} color={ui.chevron} />
                            </Pressable>
                          )
                        }),
                      )}
                      {lr.personal.length > 0 ? (
                        // 授業と重なる個人予定は授業行の枠を拡張して内側に表示（区切り線なし＝1つのコマとして読ませる）。
                        <View style={[styles.personalNest, { backgroundColor: ui.softBoxBg }]}>
                          {lr.personal.map((pe) => (
                            <Pressable
                              key={pe.id}
                              onPress={() => navigation.navigate('PersonalEventForm', { editId: pe.id })}
                              style={({ pressed }) => [styles.personalNestRow, pressed && { opacity: 0.7 }]}
                            >
                              <Ionicons name="person-outline" size={13} color={ui.pick(COLORS.emerald, COLORS.emerald, COLORS.emeraldLight)} />
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={[styles.personalNestTitle, { color: ui.valueColor }]} numberOfLines={1}>{pe.title}</Text>
                                {(() => {
                                  // 複数コマにまたがる個人予定はアンカー時限の授業行に内包されるため、
                                  // どの時限にまたがるかをサブ行に出す（単一コマは授業行の時限で自明なので出さない）。
                                  const sub = [pe.periods.length > 1 ? `${pe.periods.join('・')}限` : null, pe.note, pe.place]
                                    .filter(Boolean)
                                    .join(' ・ ')
                                  return sub ? (
                                    <Text style={[styles.personalNestSub, { color: ui.labelColor }]} numberOfLines={1}>{sub}</Text>
                                  ) : null
                                })()}
                              </View>
                              <Ionicons name="chevron-forward" size={13} color={ui.chevron} />
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </>
                  ),
                })
              } else {
                rows.push({
                  key: `p-${lr.period}`,
                  node: (
                    <>
                      {lr.events.map((pe) => (
                        <Pressable key={pe.id} onPress={() => navigation.navigate('PersonalEventForm', { editId: pe.id })} style={({ pressed }) => [styles.cls, pressed && { opacity: 0.7 }]}>
                          <View style={styles.clsPeriod}>
                            <Text style={[styles.cpNum, { color: ui.valueColor }]}>{pe.periods.join('・')}</Text>
                            <Text style={[styles.cpTime, { color: ui.labelColor }]}>限</Text>
                          </View>
                          <View style={styles.clsMain}>
                            <View style={[styles.badge, { backgroundColor: ui.softBoxBg }]}><Text style={[styles.badgeText, { color: ui.labelColor }]}>個人</Text></View>
                            <Text style={[styles.cName, { color: ui.valueColor }]} numberOfLines={2}>{pe.title}</Text>
                            {pe.note || pe.place ? <Text style={[styles.cRoom, { color: ui.labelColor }]} numberOfLines={1}>{[pe.note, pe.place].filter(Boolean).join(' ・ ')}</Text> : null}
                          </View>
                          <Ionicons name="chevron-forward" size={15} color={ui.chevron} />
                        </Pressable>
                      ))}
                    </>
                  ),
                })
              }
            }
            dayMakeups.forEach((m, i) => {
              rows.push({
                key: `m-${i}`,
                node: (
                  <View style={styles.cls}>
                    <View style={styles.clsPeriod}>
                      <Text style={[styles.cpNum, { color: ui.pick(COLORS.cta, COLORS.emerald, COLORS.emeraldLight) }]}>補</Text>
                      <Text style={[styles.cpTime, { color: ui.labelColor }]}>{shortDate(m.date)}</Text>
                    </View>
                    <View style={styles.clsMain}>
                      <View style={[styles.badge, { backgroundColor: ui.pillBg }]}><Text style={[styles.badgeText, { color: ui.pillText }]}>補講</Text></View>
                      <Text style={[styles.cName, { color: ui.valueColor }]} numberOfLines={2}>{m.courseName}</Text>
                      <Text style={[styles.cRoom, { color: ui.labelColor }]} numberOfLines={1}>{m.periods.join('・')}限{m.room ? ` ・ ${m.room}` : ''}</Text>
                    </View>
                  </View>
                ),
              })
            })
            return (
              <>
                <View style={styles.panelHead}>
                  <Text style={[styles.phDate, { color: ui.valueColor }]}>{dayHeadLabel(wd[selDay], DAY_LABEL[selDay])}</Text>
                  {isCurrentWeek && selDay === todayKey ? (
                    <View style={[styles.phTodayPill, { backgroundColor: ui.pillBg }]}>
                      <Text style={[styles.phTodayText, { color: ui.pillText }]}>今日</Text>
                    </View>
                  ) : null}
                  <Text style={[styles.phCount, { color: ui.labelColor }]}>{daySlots.length}コマ</Text>
                </View>
                {isEmpty ? (
                  <View style={[styles.emptyDay, { borderColor: ui.dividerColor }]}>
                    <Ionicons name="calendar-clear-outline" size={30} color={ui.chevron} />
                    <Text style={[styles.emptyDayText, { color: ui.labelColor }]}>{DAY_LABEL[selDay]}曜日は授業がありません</Text>
                  </View>
                ) : (
                  <View style={[styles.dayList, { backgroundColor: ui.colors.cardBg, borderColor: isCurrentWeek && selDay === todayKey ? ui.colors.priorityBorder : ui.colors.cardBorder }]}>
                    {rows.map((r, i) => (
                      <View key={r.key} style={i > 0 ? { borderTopWidth: 1, borderTopColor: ui.dividerColor } : undefined}>
                        {r.node}
                      </View>
                    ))}
                  </View>
                )}
                <Text style={[styles.hint, { color: ui.labelColor }]}>左右にスワイプで曜日を移動</Text>
              </>
            )
          })()}
          </Animated.View>
        )}
      </ScrollView>
      </View>

      {col && showTodayPill ? (
        <Pressable
          onPress={returnToToday}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: ui.pick(COLORS.cta, COLORS.emerald, COLORS.emeraldLight), bottom: clearance + 16 },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="today-outline" size={16} color={ui.pick(COLORS.white, COLORS.white, COLORS.ink)} />
          <Text style={[styles.fabText, { color: ui.pick(COLORS.white, COLORS.white, COLORS.ink) }]}>今日</Text>
        </Pressable>
      ) : null}

      {syncing ? (
        <TimetableSyncEngine
          onFinished={() => {
            syncingRef.current = false
            setSyncing(false)
            loadAllTimetables().then(setAllCollections).catch(() => undefined)
            // 鮮度ラベルもここで読み直す。useFocusEffect でしか読んでいなかったため、画面に留まったまま
            // 更新すると「HH:mm時点の情報」が古いまま残り、**更新が効いていないように見えた**
            // （2026-08-28にユーザーと本部の双方が実際に誤読した）。成功時にしか動かない値なので、
            // 完了直後に読み直すのが唯一の正しい反映点。
            loadTimetableRefreshedAt().then(setRefreshedAt).catch(() => undefined)
            loadCollectionHealth().then((m) => setHealth(m.timetable ?? null)).catch(() => undefined)
            // 出欠を続けて取る。エンジンの実マウントは SyncProvider が単独所有するので、ここは
            // runner を呼ぶだけ（画面が自前でマウントすると Provider と二重に走る）。
            // source='user'＝引っ張り更新起点なので鮮度TTLは見ない。授業中のoverrideは引き継ぐ。
            runAttendanceStatsSync({ source: 'user', overrideAttending: syncOverrideRef.current })
          }}
        />
      ) : null}
      {courseChecking ? (
        <CourseUpdateEngine
          onFinished={() => {
            courseCheckingRef.current = false
            setCourseChecking(false)
            reloadUpdatedDots() // 新着があれば●を即時反映
          }}
        />
      ) : null}
    </ScreenBg>
  )
}

const styles = StyleSheet.create({
  swipeArea: { flex: 1 },
  list: { paddingTop: 12, paddingBottom: 12 },
  syncNotice: { fontSize: 11, marginBottom: 8, marginLeft: 2 },
  heroSub: { fontSize: 11, fontWeight: '500', marginTop: 2, marginBottom: 2 },
  // 週ナビバー（前後週・週レンジ・第N週）＋今週へ戻るピル
  weekBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, paddingHorizontal: 6, paddingVertical: 6, borderWidth: 1, borderRadius: RADIUS.md },
  weekArrow: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.pill },
  weekLabel: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '600' },
  weekOrdinal: { borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 1 },
  weekOrdinalText: { fontSize: 11, fontWeight: '700' },
  thisWeekChip: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6, borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 5 },
  thisWeekText: { fontSize: 12, fontWeight: '700' },
  // 現在半期トグル（積みコマ有時のみ表示。Segmented は自前で marginTop を持つため薄く）
  quarterRow: { marginTop: 4 },
  // 曜日バー（曜日＋日付を1ブロックに）
  dayBar: { flexDirection: 'row', gap: 4, marginTop: 8, marginBottom: 2 },
  dtab: { flex: 1, minWidth: 0, alignItems: 'center', paddingTop: 7, paddingBottom: 10, borderRadius: RADIUS.md, position: 'relative' },
  dtabDow: { fontSize: 11, lineHeight: 13, fontWeight: '600' },
  dtabDate: { fontSize: 16, lineHeight: 20, fontWeight: '700', marginTop: 1 },
  dtabDot: { position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2 },
  // 日ヘッダ
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 10, paddingHorizontal: 2 },
  phDate: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  phTodayPill: { borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 1 },
  phTodayText: { fontSize: 11, fontWeight: '700' },
  phCount: { fontSize: 11, marginLeft: 'auto' },
  // 授業リスト（フラット面＋ヘアライン区切り）
  dayList: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  cls: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  clsPeriod: { width: 46, alignItems: 'center' },
  cpNum: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  cpTime: { fontSize: 11, lineHeight: 15 },
  clsMain: { flex: 1, minWidth: 0, gap: 2 },
  cName: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
  cRoom: { fontSize: 11, lineHeight: 15 },
  strike: { textDecorationLine: 'line-through' },
  clsDanger: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.danger },
  badge: { alignSelf: 'flex-start', borderRadius: RADIUS.pill, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  // 空状態
  emptyDay: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 16, borderWidth: 1, borderStyle: 'dashed', borderRadius: RADIUS.md },
  emptyDayText: { fontSize: 14, fontWeight: '500' },
  hint: { fontSize: 11, textAlign: 'center', marginTop: 14 },
  // 「今日」FAB
  fab: { position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: RADIUS.pill, paddingHorizontal: 16, paddingVertical: 10, ...SHADOW.fab },
  fabText: { fontSize: 13, fontWeight: '700' },
  canceledName: { textDecorationLine: 'line-through' },
  // グリッド表示（設定送り・維持）
  gridCard: { padding: 8 },
  gridRow: { flexDirection: 'row', gap: 5, marginBottom: 5 },
  gridPerCol: { width: 22, alignItems: 'center', justifyContent: 'center' },
  gridDayHead: { flex: 1, alignItems: 'center', paddingVertical: 5, borderRadius: 8 },
  gridCell: { flex: 1, minHeight: 74, borderRadius: 11, padding: 6, justifyContent: 'center' },
  gridClass: { flex: 1, justifyContent: 'center' },
  gridClassStacked: { marginTop: 4, borderTopWidth: 1 },
  gridFill: { flex: 1, justifyContent: 'center' },
  gridCellToday: { borderWidth: 1.5, borderColor: COLORS.emerald },
  gridCellNow: { borderWidth: 2.5, borderColor: COLORS.cta },
  nowDot: { position: 'absolute', top: 6, left: 6 },
  gridCellText: { fontSize: 11, fontWeight: '600', lineHeight: 14 },
  gridDot: { position: 'absolute', top: 6, right: 6, width: 7, height: 7, borderRadius: 4 },
  gridDanger: { position: 'absolute', top: 3, left: 3, width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.danger },
  gridUnreadDot: { position: 'absolute', bottom: 6, left: 6, width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.emerald },
  gridEvDot: { position: 'absolute', bottom: 6, right: 6, width: 7, height: 7, borderRadius: 4 },
  gridHint: { fontSize: 11, textAlign: 'center', marginTop: 6 },
  offCell: { opacity: DIM_OPACITY },
  personalCell: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.emerald },
  personalCellText: { color: COLORS.emeraldDark, fontStyle: 'italic' },
  // 授業行に内包する個人予定ボックス（授業main列の下に食い込ませる＝同一コマとして見せる）。
  personalNest: { marginLeft: 58, marginRight: 14, marginTop: -2, marginBottom: 10, borderRadius: RADIUS.sm, paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  personalNestRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  personalNestTitle: { fontSize: 13, lineHeight: 17, fontWeight: '500' },
  personalNestSub: { fontSize: 11, lineHeight: 15, marginTop: 1 },
  personalDot: { position: 'absolute', bottom: 3, left: 3, width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.emerald },
  dhDate: { marginTop: 3, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
})
