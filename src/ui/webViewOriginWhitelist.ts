/**
 * アプリ内 WebView に渡す originWhitelist を決める。
 *
 * なぜ要るか: react-native-webview は、許可リストに合わない URL への遷移を
 * **呼び出し側の onShouldStartLoadWithRequest より前に**取り消す（iOS は iframe の遷移も
 * この判定を通る）。既定の許可リストは `http://*`・`https://*`・`about:blank` だけで、
 * `about:srcdoc` が入っていない（node_modules/react-native-webview/src/WebViewShared.tsx）。
 *
 * LETUS の課題提出のエディタ（Moodle 4.5 の TinyMCE 7）は、Safari 系では編集領域の
 * iframe を `iframe.srcdoc = …` で作り、その load を待ってから初期化する。srcdoc の遷移が
 * 取り消されると load が来ず、枠だけ出て文字を打てない（2026-12-17 の利用者報告）。
 *
 * srcdoc の中身は親ページ自身が書いた HTML で、外部へ出る遷移ではない＝許可しても
 * 「学外サイトを LETUS のクッキーで読ませない」方針（classifyLinkTarget）は崩れない。
 */
export const DEFAULT_ORIGIN_WHITELIST: readonly string[] = ['http://*', 'https://*']

const ALWAYS_ALLOWED: readonly string[] = ['about:srcdoc']

export function resolveOriginWhitelist(callerList: readonly string[] | undefined): string[] {
  const base = callerList ?? DEFAULT_ORIGIN_WHITELIST
  const merged = [...base]
  for (const origin of ALWAYS_ALLOWED) {
    if (!merged.includes(origin)) merged.push(origin)
  }
  return merged
}
