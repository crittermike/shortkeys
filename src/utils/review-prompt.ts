/**
 * Review prompt state management.
 *
 * Tracks whether the user has been prompted to leave a review,
 * and whether they dismissed the prompt. Stored in browser.storage.local
 * (per-device, not synced — each device should prompt independently).
 */

import { browser } from 'wxt/browser'
import { IS_FIREFOX } from './firefox-consent'

const REVIEW_KEY = '__shortkeys_review_prompt'

export const CHROME_REVIEW_URL =
  'https://chrome.google.com/webstore/detail/shortkeys-custom-keyboard/logpjaacgmcbpdkdchjiaagddngobkck/reviews'

export const FIREFOX_REVIEW_URL = 'https://addons.mozilla.org/firefox/addon/shortkeys/reviews/'

export function getReviewUrl(isFirefox: boolean): string {
  return isFirefox ? FIREFOX_REVIEW_URL : CHROME_REVIEW_URL
}

export const REVIEW_URL = getReviewUrl(IS_FIREFOX)

export interface ReviewPromptState {
  /** User explicitly dismissed the prompt */
  dismissed: boolean
  /** Whether the milestone notification has been shown */
  notificationShown: boolean
  /** Local calendar date (YYYY-MM-DD) of first install */
  installDate: string
}

function localDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function defaultState(): ReviewPromptState {
  return {
    dismissed: false,
    notificationShown: false,
    // Local date, to match the local-midnight parse in daysSinceInstall.
    installDate: localDateString(new Date()),
  }
}

export async function loadReviewPromptState(): Promise<ReviewPromptState> {
  try {
    const data = await browser.storage.local.get(REVIEW_KEY)
    if (data[REVIEW_KEY]) return JSON.parse(data[REVIEW_KEY] as string)
  } catch {
    // Ignore — return default
  }
  return defaultState()
}

export async function saveReviewPromptState(state: ReviewPromptState): Promise<void> {
  await browser.storage.local.set({ [REVIEW_KEY]: JSON.stringify(state) })
}

/** Call once on first install to record the install date. */
export async function initReviewPromptState(): Promise<void> {
  try {
    const data = await browser.storage.local.get(REVIEW_KEY)
    if (data[REVIEW_KEY]) return // Already initialised
  } catch {
    // Ignore
  }
  await saveReviewPromptState(defaultState())
}

/** Number of local calendar days since install. */
export function daysSinceInstall(state: ReviewPromptState): number {
  const install = new Date(state.installDate + 'T00:00:00')
  const now = new Date()
  // Compare local Y/M/D as UTC dates so DST shifts never shorten a day.
  const installDay = Date.UTC(install.getFullYear(), install.getMonth(), install.getDate())
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.floor((today - installDay) / 86_400_000)
}
