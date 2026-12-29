/**
 * Test setup for every file.
 *
 * Node's `BroadcastChannel` reaches every worker thread in the process, so
 * test files running side by side would hear each other's new-look windows
 * (OL-114, #317). Replace it with one that stays inside this test file, like a
 * browser keeps it inside one origin.
 */
class FileLocalBroadcastChannel extends EventTarget {
  private static readonly open = new Map<string, Set<FileLocalBroadcastChannel>>()
  onmessage: ((event: MessageEvent) => void) | null = null
  onmessageerror: ((event: MessageEvent) => void) | null = null
  private closed = false

  constructor(readonly name: string) {
    super()
    const peers = FileLocalBroadcastChannel.open.get(name) ?? new Set()
    peers.add(this)
    FileLocalBroadcastChannel.open.set(name, peers)
  }

  postMessage(message: unknown): void {
    if (this.closed) throw new DOMException('BroadcastChannel is closed', 'InvalidStateError')
    const data: unknown = structuredClone(message)
    for (const peer of FileLocalBroadcastChannel.open.get(this.name) ?? []) {
      if (peer === this) continue
      // Delivered later, as a browser does.
      setTimeout(() => peer.deliver(data), 0)
    }
  }

  close(): void {
    this.closed = true
    FileLocalBroadcastChannel.open.get(this.name)?.delete(this)
  }

  private deliver(data: unknown): void {
    if (this.closed) return
    const event = new MessageEvent('message', { data })
    this.onmessage?.(event)
    this.dispatchEvent(event)
  }
}

globalThis.BroadcastChannel = FileLocalBroadcastChannel as unknown as typeof BroadcastChannel
