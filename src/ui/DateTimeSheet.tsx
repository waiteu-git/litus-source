import { useCallback, useRef, useState } from 'react'
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { Text } from './Text'
import { COLORS, DARK } from '../theme'
import { useUi } from './screen'
import { pickerPresentation } from './dateTimePickerPresentation'

/**
 * 日付/時刻ピッカーの唯一の生成点（ラチェット: dateTimePickerGuard.test.ts）。
 *
 * 画面側の体験は両OSで同じ「押したら選べて、選び終わったら閉じる」に揃える。
 * Android は素の DateTimePicker がダイアログとして既にそうなっているが、**開いている間の
 * 再レンダーで開き直される**ので、値と onChange を固定して渡す（AndroidDateTimeDialog）。
 * iOS は、インライン埋め込みという性質を自前モーダルで包んで同じ体験に寄せる
 * （`display` を変えるだけでは常駐する性質は消えない）。
 *
 * 呼び出し規約: `open` が false の間は何も描かない。両OSとも開くたびにマウントされるので、
 * 初期値は開いた時点のものに固定され、開き直すと必ず初期値へ戻る。
 */
export default function DateTimeSheet(props: {
  open: boolean
  /** 初期値。開いた時点の値だけが使われる（開いている間に変わっても反映しない＝毎レンダー新しい Date を渡してよい）。 */
  value: Date
  mode: 'date' | 'time'
  is24Hour?: boolean
  /** 確定。呼び出し側は **先に閉じてから** 値を反映すること（Androidの再表示ループ防止）。 */
  onConfirm: (d: Date) => void
  onCancel: () => void
  /** iOS モーダルの見出し（Android では使われない）。 */
  title?: string
}) {
  if (!props.open) return null
  if (pickerPresentation(Platform.OS) === 'modalSpinner') return <IosDateTimeSheet {...props} />
  return <AndroidDateTimeDialog {...props} />
}

/**
 * Android 専用。ネイティブダイアログに **レンダーをまたいで同一の value と onChange** を渡す。
 *
 * datetimepicker（9.1.0）の Android 版は onChange の同一性か value の時刻が変わるたびに
 * DateTimePickerAndroid.open を呼び直し、ネイティブ側は開いているダイアログを初期値へ
 * 戻す。親は 30 秒ごと（出席中は 1 秒ごと）に再レンダーされるので、そのまま渡すと
 * 選んでいる途中の日付が今日へ巻き戻っていた（ガード: dateTimePickerGuard.test.ts）。
 * 最新のコールバックは ref 越しに呼ぶので、固定しても古い onConfirm を掴まない。
 */
function AndroidDateTimeDialog({
  value,
  mode,
  is24Hour,
  onConfirm,
  onCancel,
}: {
  value: Date
  mode: 'date' | 'time'
  is24Hour?: boolean
  onConfirm: (d: Date) => void
  onCancel: () => void
}) {
  // 開くたびにマウントされるので、開いた時点の値に固定してよい。
  const [initial] = useState(value)
  const latest = useRef({ onConfirm, onCancel })
  latest.current = { onConfirm, onCancel }
  const handleChange = useCallback(
    (e: { type: string }, d?: Date) =>
      e.type === 'set' && d ? latest.current.onConfirm(d) : latest.current.onCancel(),
    [],
  )
  return <DateTimePicker value={initial} mode={mode} is24Hour={is24Hour} onChange={handleChange} />
}

/**
 * iOS 専用。spinner を自前のボトムシートに入れ、確定/キャンセルを明示する。
 * spinner は回すたびに onChange が来るので、ドラフトに溜めて「完了」でだけ確定する
 * （回している途中の値が画面へ反映され続けるのを防ぐ）。
 * 表記が英語になっていた不具合があるので locale を明示する。
 *
 * 211（積み荷④）で app.json に CFBundleLocalizations: ["ja"] を宣言したので、
 * 将来的にこの locale 指定が不要になる可能性がある。ただし実機で確認できていないため、
 * この積み荷ではあえて外さず判断を先送りにしている（外して壊れると日付ピッカーが英語に
 * 戻り、実機で日付を開かないと気づけない）。除去は実機確認の後に別途判断すること。
 * 設計: docs/design/2026-09-03-ios-bundle-localizations.md §4-Q2
 */
function IosDateTimeSheet({
  value,
  mode,
  is24Hour,
  onConfirm,
  onCancel,
  title,
}: {
  value: Date
  mode: 'date' | 'time'
  is24Hour?: boolean
  onConfirm: (d: Date) => void
  onCancel: () => void
  title?: string
}) {
  const ui = useUi()
  // 開くたびにマウントされるので、初期値をそのまま持つだけでよい（同期の useEffect は不要）。
  const [draft, setDraft] = useState(value)

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="閉じる" />
      <View style={[styles.sheet, ui.dark && { backgroundColor: DARK.card }]}>
        <View style={[styles.bar, { borderBottomColor: ui.inputBorder }]}>
          <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.action, { color: ui.labelColor }]}>キャンセル</Text>
          </Pressable>
          <Text style={[styles.title, { color: ui.valueColor }]}>
            {title ?? (mode === 'date' ? '日付を選択' : '時刻を選択')}
          </Text>
          <Pressable onPress={() => onConfirm(draft)} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.action, styles.done]}>完了</Text>
          </Pressable>
        </View>
        <DateTimePicker
          value={draft}
          mode={mode}
          is24Hour={is24Hour}
          display="spinner"
          locale="ja-JP"
          themeVariant={ui.dark ? 'dark' : 'light'}
          onChange={(_e, d) => {
            if (d) setDraft(d)
          }}
        />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  // 既存のボトムシート（AddActivityDeadlineSheet）と同じスクリム。
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }, // design-allow
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 30,
    backgroundColor: COLORS.white,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 15, fontWeight: '600' },
  action: { fontSize: 15 },
  done: { color: COLORS.emerald, fontWeight: '700' },
})
