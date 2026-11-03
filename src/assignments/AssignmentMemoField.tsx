import { StyleSheet, View } from 'react-native'
import { Text, TextInput } from '../ui/Text'
import { useUi } from '../ui/screen'
import { DARK } from '../theme'
import { MEMO_MAX_LENGTH } from '../storage/assignmentMemoSerialize'

/**
 * 課題の自分用メモの入力欄（見出し・複数行の入力・字数）。保存の仕方は呼び出し側が決める
 * （詳細画面＝専用の保存ボタン、手動課題の編集＝フォームの保存に同乗）。
 * メモは端末の中だけに置く（大学へは送らない）。文言は仮置き。
 */
export default function AssignmentMemoField({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const ui = useUi()
  const phColor = ui.dark ? DARK.label : ui.subMuted
  return (
    <View style={styles.wrap}>
      <View style={styles.headRow}>
        <Text style={[styles.label, { color: ui.labelColor }]}>メモ</Text>
        <Text style={[styles.count, { color: ui.labelColor }]}>
          {value.length}/{MEMO_MAX_LENGTH}
        </Text>
      </View>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: ui.inputBg, borderColor: ui.colors.inputBorder, color: ui.valueColor },
        ]}
        value={value}
        onChangeText={onChange}
        placeholder="メモを書く"
        placeholderTextColor={phColor}
        multiline
        maxLength={MEMO_MAX_LENGTH}
        textAlignVertical="top"
        accessibilityLabel="メモ"
        accessibilityHint="この端末の中だけに保存されます"
      />
      <Text style={[styles.hint, { color: ui.labelColor }]}>この端末の中だけに保存されます（大学には送られません）</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 13, fontWeight: '600' },
  count: { fontSize: 11 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    minHeight: 96,
  },
  hint: { fontSize: 11 },
})
