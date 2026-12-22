/**
 * 端末アプリへ渡すために cacheDirectory へ書いた PDF を消す薄い端末層。
 * 全データリセット（resetAll.ts）からのみ呼ぶ。書いているのは PdfViewerScreen と BulletinWebScreen。
 *
 * **cacheDirectory を丸ごと空にしてはいけない**。同じ場所を他のモジュールも使っている。
 * - ExponentAsset-*（expo-asset。読み込み済みのフォントを含む）
 * - WebView の HTTP cache（Android。動作中の WebView が開いている）
 * - http-cache（Android の fetch が使う OkHttp の cache。動作中の client が開いている）
 *
 * そのため、直下の普通のファイルのうち「名前が .pdf」か「中身が PDF」のものだけを消す。
 * 名前だけで選ばないのは、BulletinWebScreen が Content-Disposition の名前を使い、拡張子が
 * 保証されないため。どちらの画面も classifySharePayload で PDF と確かめてから書くので、
 * 中身を見れば取りこぼさない。書いた名前の記録は持たない（記録を始める前の版が残した
 * ファイルを消せない）。
 */
import { PDF_BASE64_PREFIX } from '../screens/pdfShare'

/**
 * iOS の expo-sharing は、渡したファイルの拡張子が "pdf" と一致しないとき（.PDF・拡張子なし）に
 * ここへ写しを作る。次の共有か次回起動まで残るので一緒に消す。中身は共有用の写しだけで、
 * 無ければ共有のたびに作り直される。
 */
const SHARING_STAGING_DIR = 'expo-sharing-tmp'

type FileSystemModule = typeof import('expo-file-system/legacy')

async function isPdfFile(FileSystem: FileSystemModule, uri: string, name: string): Promise<boolean> {
  // 先にディレクトリを弾く。iOS はディレクトリを読もうとするとネイティブの例外になりうる。
  const info = await FileSystem.getInfoAsync(uri)
  if (!info.exists || info.isDirectory) return false
  if (/\.pdf$/i.test(name)) return true
  // position も渡すこと。Android は両方揃わないと length を無視して全体を読む。
  const head = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
    position: 0,
    length: 5,
  })
  return head.startsWith(PDF_BASE64_PREFIX)
}

/**
 * アプリが書いた PDF を消す。
 *
 * 失敗は1件ずつ握って次へ進む。**リセット全体を失敗させない**ため（cookies.ts と同じ）。
 * 警告にファイル名は出さない（資料名・掲示の添付名が入る）。
 */
export async function clearDownloadedFiles(): Promise<void> {
  try {
    const FileSystem = await import('expo-file-system/legacy')
    const root = FileSystem.cacheDirectory
    if (!root) return

    let names: string[] = []
    try {
      names = await FileSystem.readDirectoryAsync(root)
    } catch {
      console.warn('保存済みファイルの一覧を取得できませんでした')
    }
    for (const name of names) {
      try {
        // 他のモジュールの名前には % などが入りうるのでエンコードする（両OSとも path で復号される）。
        const uri = root + encodeURIComponent(name)
        if (await isPdfFile(FileSystem, uri, name)) await FileSystem.deleteAsync(uri, { idempotent: true })
      } catch {
        console.warn('保存済みファイルを1件消去できませんでした')
      }
    }

    await FileSystem.deleteAsync(root + SHARING_STAGING_DIR, { idempotent: true })
  } catch {
    console.warn('保存済みファイルの消去に失敗しました')
  }
}
