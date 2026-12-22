import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 端末アプリへ渡すために cacheDirectory へ書いた PDF の消去。
 *
 * 守っているのは2つ。
 * - アプリが書いたファイルは、名前に関わらず消える
 * - 他のモジュールの置き場（読み込み済みフォント・WebView の HTTP cache など）は触らない
 */

const CACHE = 'file:///data/user/0/dev.waiteu.litus/cache/'
const PDF_HEAD = 'JVBERi0='

type Entry = { dir?: boolean; head?: string }

function mockFileSystem(entries: Record<string, Entry>, cacheDirectory: string | null = CACHE) {
  const nameOf = (uri: string) => decodeURIComponent(uri.slice(CACHE.length))
  const fs = {
    cacheDirectory,
    EncodingType: { Base64: 'base64', UTF8: 'utf8' },
    readDirectoryAsync: vi.fn(async () => Object.keys(entries)),
    getInfoAsync: vi.fn(async (uri: string) => {
      const e = entries[nameOf(uri)]
      return { exists: !!e, isDirectory: !!e?.dir }
    }),
    readAsStringAsync: vi.fn(async (uri: string, _options?: unknown) => {
      const e = entries[nameOf(uri)]
      // 実物の iOS はディレクトリを FileHandle で読むと例外で落ちうる。読む前に必ず弾くこと。
      if (e?.dir) throw new Error('directory must not be read')
      return e?.head ?? ''
    }),
    deleteAsync: vi.fn(async (_uri: string, _options?: unknown) => {}),
  }
  vi.doMock('expo-file-system/legacy', () => fs)
  const deleted = () => fs.deleteAsync.mock.calls.map(([uri]) => nameOf(uri))
  return { fs, deleted }
}

async function run() {
  const { clearDownloadedFiles } = await import('./downloadedFiles')
  return clearDownloadedFiles()
}

beforeEach(() => {
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.doUnmock('expo-file-system/legacy')
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('clearDownloadedFiles', () => {
  it('アプリが書いた PDF を消す（日本語名・大文字拡張子を含む）', async () => {
    const { fs, deleted } = mockFileSystem({ 'document.pdf': {}, '第1回_講義資料.pdf': {}, 'A.PDF': {} })
    await run()
    expect(deleted()).toEqual(['document.pdf', '第1回_講義資料.pdf', 'A.PDF', 'expo-sharing-tmp'])
    for (const [, options] of fs.deleteAsync.mock.calls) expect(options).toEqual({ idempotent: true })
  })

  it('拡張子が .pdf でなくても、中身が PDF なら消す', async () => {
    // BulletinWebScreen は Content-Disposition の名前をそのまま使うので、拡張子は保証されない。
    const { fs, deleted } = mockFileSystem({ お知らせ: { head: PDF_HEAD }, 'notice.dat': { head: PDF_HEAD } })
    await run()
    expect(deleted()).toEqual(['お知らせ', 'notice.dat', 'expo-sharing-tmp'])
    // Android は position と length が揃わないと全体を読む。
    expect(fs.readAsStringAsync.mock.calls[0][1]).toEqual({ encoding: 'base64', position: 0, length: 5 })
  })

  it('他のモジュールのファイルとディレクトリは残す', async () => {
    const { fs, deleted } = mockFileSystem({
      WebView: { dir: true },
      'http-cache': { dir: true },
      'folder.pdf': { dir: true },
      'ExponentAsset-0123.ttf': { head: 'AAEAAAA=' },
      'icon.png': { head: 'iVBORw0=' },
    })
    await run()
    expect(deleted()).toEqual(['expo-sharing-tmp'])
    expect(fs.readAsStringAsync).toHaveBeenCalledTimes(2)
  })

  it('1件の失敗で残りを止めない', async () => {
    const { fs, deleted } = mockFileSystem({ 'a.pdf': {}, 'b.pdf': {} })
    fs.deleteAsync.mockRejectedValueOnce(new Error('busy'))
    await expect(run()).resolves.toBeUndefined()
    expect(deleted()).toEqual(['a.pdf', 'b.pdf', 'expo-sharing-tmp'])
  })

  it('一覧の取得に失敗しても expo-sharing の写しは消し、reject しない', async () => {
    const { fs, deleted } = mockFileSystem({ 'a.pdf': {} })
    fs.readDirectoryAsync.mockRejectedValueOnce(new Error('unreadable'))
    await expect(run()).resolves.toBeUndefined()
    expect(deleted()).toEqual(['expo-sharing-tmp'])
  })

  it('cacheDirectory が無い環境では何もしない', async () => {
    const { fs } = mockFileSystem({ 'a.pdf': {} }, null)
    await expect(run()).resolves.toBeUndefined()
    expect(fs.readDirectoryAsync).not.toHaveBeenCalled()
    expect(fs.deleteAsync).not.toHaveBeenCalled()
  })

  it('モジュールのロードに失敗しても no-op で成功する', async () => {
    vi.doMock('expo-file-system/legacy', () => {
      throw new Error('native module missing')
    })
    await expect(run()).resolves.toBeUndefined()
  })
})

describe('ファイルを書く場所のラチェット', () => {
  it('expo-file-system を使うのは既知のファイルだけ', () => {
    // 書く場所を増やしたら、clearDownloadedFiles で消えることを確かめてからここに足す。
    // 忘れると「すべてのデータをリセット」でファイルが残る。
    const src = join(__dirname, '..')
    const users = (readdirSync(src, { recursive: true }) as string[])
      .map((f) => f.replace(/\\/g, '/'))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /['"]expo-file-system(\/[^'"]*)?['"]/.test(readFileSync(join(src, f), 'utf8')))
      .sort()
    expect(users).toEqual([
      'screens/BulletinWebScreen.tsx',
      'screens/PdfViewerScreen.tsx',
      'storage/downloadedFiles.ts',
    ])
  })
})
