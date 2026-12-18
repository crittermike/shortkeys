// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runVideoCommand, type VideoCommand } from '../src/utils/video-command'

afterEach(() => {
  document.body.innerHTML = ''
})

function addVideo({ width = 0, height = 0, playing = false } = {}): HTMLVideoElement {
  const video = document.createElement('video')
  vi.spyOn(video, 'getBoundingClientRect').mockReturnValue({ width, height } as DOMRect)
  Object.defineProperty(video, 'paused', { configurable: true, get: () => !playing })
  video.play = vi.fn(async () => { playing = true })
  video.pause = vi.fn(() => { playing = false })
  document.body.appendChild(video)
  return video
}

describe('runVideoCommand', () => {
  it('returns null when the page has no video', () => {
    expect(runVideoCommand('playpause')).toBeNull()
    expect(runVideoCommand('speedup')).toBeNull()
  })

  it('acts on the visible playing video instead of a hidden first one', () => {
    const hidden = addVideo({ playing: true })
    const watched = addVideo({ width: 640, height: 360, playing: true })

    expect(runVideoCommand('playpause')).toBe(true)
    expect(runVideoCommand('mute')).toBe(true)
    expect(runVideoCommand('speedup')).toBe(1.25)
    expect(runVideoCommand('skipforward')).toBe(true)

    expect(watched.pause).toHaveBeenCalled()
    expect(watched.muted).toBe(true)
    expect(watched.playbackRate).toBe(1.25)
    expect(hidden.pause).not.toHaveBeenCalled()
    expect(hidden.muted).toBe(false)
    expect(hidden.playbackRate).toBe(1)
  })

  it('prefers a playing video over a larger paused one', () => {
    const paused = addVideo({ width: 1280, height: 720 })
    const playing = addVideo({ width: 320, height: 180, playing: true })
    runVideoCommand('playpause')
    expect(playing.pause).toHaveBeenCalled()
    expect(paused.play).not.toHaveBeenCalled()
  })

  it('picks the largest visible video when none is playing', () => {
    const preview = addVideo({ width: 160, height: 90 })
    const main = addVideo({ width: 1280, height: 720 })
    runVideoCommand('playpause')
    expect(main.play).toHaveBeenCalled()
    expect(preview.play).not.toHaveBeenCalled()
  })

  it('keeps the earlier video when a later visible one is smaller', () => {
    const main = addVideo({ width: 1280, height: 720 })
    const preview = addVideo({ width: 160, height: 90 })
    runVideoCommand('playpause')
    expect(main.play).toHaveBeenCalled()
    expect(preview.play).not.toHaveBeenCalled()
  })

  it('falls back to the first video when none is visible or playing', () => {
    const first = addVideo()
    addVideo()
    expect(runVideoCommand('speeddown')).toBe(0.75)
    expect(first.playbackRate).toBe(0.75)
  })

  it('returns null and leaves the video untouched for an unknown command', () => {
    const video = addVideo({ width: 640, height: 360, playing: true })
    expect(runVideoCommand('rewind' as VideoCommand)).toBeNull()
    expect(video.play).not.toHaveBeenCalled()
    expect(video.pause).not.toHaveBeenCalled()
    expect(video.muted).toBe(false)
    expect(video.playbackRate).toBe(1)
    expect(video.currentTime).toBe(0)
  })
})
