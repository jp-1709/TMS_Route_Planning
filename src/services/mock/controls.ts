/** Demo switches for showing error, slow and conflict behaviour. Only the mock reads them. */
export const mockControls = {
  /** Every request fails until switched off. */
  offline: false,
  slow: false,
  /** The next save finds that somebody else changed the record first. */
  conflictNext: false,
}
