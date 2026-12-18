export type VideoCommand =
  | 'playpause' | 'mute' | 'fullscreen'
  | 'speedup' | 'speeddown' | 'speedreset'
  | 'skipforward' | 'skipback'

/**
 * Runs a video command on the video the user is watching. Injected into the page via
 * executeScript, so it must stay self-contained: no imports or outer-scope references.
 * Returns the playback rate for speed commands, true for the others, or null when the
 * page has no video.
 */
export function runVideoCommand(command: VideoCommand): number | boolean | null {
  const videos = Array.from(document.querySelectorAll('video'))
  if (!videos.length) return null
  const area = (video: HTMLVideoElement) => {
    const rect = video.getBoundingClientRect()
    return rect.width * rect.height
  }
  const largest = (list: HTMLVideoElement[]) =>
    list.reduce<HTMLVideoElement | undefined>((best, video) => (!best || area(video) > area(best) ? video : best), undefined)
  const isPlaying = (video: HTMLVideoElement) => !video.paused && !video.ended
  const visible = videos.filter(video => area(video) > 0)
  const v = largest(visible.filter(isPlaying)) ?? largest(visible) ?? videos.find(isPlaying) ?? videos[0]

  switch (command) {
    case 'playpause': v.paused ? v.play() : v.pause(); return true
    case 'mute': v.muted = !v.muted; return true
    case 'fullscreen': document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen(); return true
    case 'skipforward': v.currentTime += 10; return true
    case 'skipback': v.currentTime -= 10; return true
    case 'speedup': v.playbackRate = Math.min(v.playbackRate + 0.25, 16); return v.playbackRate
    case 'speeddown': v.playbackRate = Math.max(v.playbackRate - 0.25, 0.25); return v.playbackRate
    case 'speedreset': v.playbackRate = 1; return v.playbackRate
  }
  return null
}
