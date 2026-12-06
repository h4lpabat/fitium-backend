/**
 * The gym operates in America/Bogota (UTC-5, no daylight saving time).
 * Business dates (membership start/end) are calendar days, not instants.
 */
const BUSINESS_UTC_OFFSET_HOURS = -5;
const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

/**
 * Returns the business calendar day of `instant` as `Date.UTC(y, m, d)`,
 * the convention used by `Membership` dates.
 */
export function toBusinessCalendarDate(instant: Date): Date {
  const businessTime = new Date(
    instant.getTime() + BUSINESS_UTC_OFFSET_HOURS * MILLISECONDS_PER_HOUR,
  );

  return new Date(
    Date.UTC(
      businessTime.getUTCFullYear(),
      businessTime.getUTCMonth(),
      businessTime.getUTCDate(),
    ),
  );
}
