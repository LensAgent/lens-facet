/**
 * Distance in px from the scroll bottom within which Chat stays glued to
 * incoming messages and live output. Past this threshold the user is reading
 * history and the view must not jump.
 */
export const STICK_TO_BOTTOM_THRESHOLD_PX = 80

export function isNearBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold = STICK_TO_BOTTOM_THRESHOLD_PX
): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold
}
