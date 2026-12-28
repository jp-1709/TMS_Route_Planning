/** Where generated files and printed pages go. A host with a restricted frame can replace these. */
export interface OutputHost {
  save(blob: Blob, filename: string): Promise<void>
  /** Prints an HTML document. Null when the host cannot print. */
  print: ((html: string) => Promise<void>) | null
}

const browserHost: OutputHost = {
  async save(blob, filename) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  },
  async print(html) {
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    frame.srcdoc = html
    await new Promise((resolve) => {
      frame.onload = resolve
      document.body.append(frame)
    })
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 60_000)
  },
}

let host = browserHost
export const setOutputHost = (h: OutputHost) => {
  host = h
}
export const output = () => host
