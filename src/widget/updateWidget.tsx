/**
 * データ更新時（時間割/課題/出席の収集完了直後）にホーム画面のウィジェットを即時再描画させる配線。
 * updatePeriodMillis（最短30分）だけに頼らず、収集フックから fire-and-forget で呼ぶ。
 * Android 専用・ネイティブモジュール未搭載環境（Expo Go 等）や未配置時も安全に無視する。
 *
 * react-native-android-widget と描画層（LitusWidget）は Platform ガードの内側で遅延ロードする。
 * 下の Platform.OS チェックは「呼び出し」しか守らず、トップレベル静的 import はモジュール読み込み
 * 時点で無条件に走るため、iOS / Expo Go(iOS) では本モジュールを読んだだけで落ちていた。
 * notifyWidgetDataChanged は収集エンジンと画面あわせて7ファイルから import されており、
 * 実質アプリ全体が道連れになる。遅延ロードの方式は expo-notifications と同じ
 * （src/notifications/notifier.ts）。
 */
import { Platform } from 'react-native'
import { WIDGET_MAIN, WIDGET_COMPACT, WIDGET_SMALL, WIDGET_LARGE } from './constants'
import { loadWidgetModel } from './widgetData'
import { isDemoNamespace } from '../storage/asyncStorage'

let inFlight = false
/** 描画中に次の更新が来た。描画中の分は古いデータを読んでいることがあるので、終わったらもう一度描く。 */
let pending = false

/** 配置済みウィジェットを最新データで描き直す。失敗は握りつぶす（表示更新は必須機能ではない）。 */
export function notifyWidgetDataChanged(): void {
  if (Platform.OS !== 'android') return
  // デモ中はウィジェットを更新しない。ストア層はデモ名前空間を向いているため、
  // 更新すると実ホーム画面のウィジェットが架空データに書き換わり、デモ終了後も
  // 次の実収集まで残る。
  if (isDemoNamespace()) return
  if (inFlight) {
    // 捨てると、全データリセットの直前に始まった描画が消去前の時間割を残したままになる。
    pending = true
    return
  }
  inFlight = true
  ;(async () => {
    try {
      const { requestWidgetUpdate } = await import('react-native-android-widget')
      const { TodayWidget, NextWidget, SmallWidget, LargeWidget } = await import('./LitusWidget')
      const model = await loadWidgetModel(new Date())
      await requestWidgetUpdate({
        widgetName: WIDGET_MAIN,
        renderWidget: () => <TodayWidget model={model} />,
      })
      await requestWidgetUpdate({
        widgetName: WIDGET_COMPACT,
        renderWidget: () => <NextWidget model={model} />,
      })
      await requestWidgetUpdate({
        widgetName: WIDGET_SMALL,
        renderWidget: () => <SmallWidget model={model} />,
      })
      await requestWidgetUpdate({
        widgetName: WIDGET_LARGE,
        renderWidget: () => <LargeWidget model={model} />,
      })
    } catch {
      // ネイティブモジュール未搭載/ウィジェット未配置などは無視。
    } finally {
      inFlight = false
      if (pending) {
        pending = false
        notifyWidgetDataChanged()
      }
    }
  })()
}
