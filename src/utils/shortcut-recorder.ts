/**
 * Value the recorder should emit when recording stops, or null to emit nothing.
 * Recorded keys always win. With `restoreOnEmpty`, stopping without any key
 * (Stop, click outside or the idle timeout) restores the shortcut from before
 * recording instead of leaving it blank.
 */
export function recordingStopValue(
  previousValue: string,
  recordedKeys: readonly string[],
  restoreOnEmpty: boolean,
): string | null {
  if (recordedKeys.length > 0) return recordedKeys.join(' ')
  if (restoreOnEmpty && previousValue) return previousValue
  return null
}
