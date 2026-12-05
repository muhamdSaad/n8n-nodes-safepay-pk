// Offset (ms) of a time zone from UTC at a given moment
function zoneOffset(time: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: 'numeric',
		minute: 'numeric',
		second: 'numeric',
	}).formatToParts(new Date(time));
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
	const asUtc = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second'),
	);
	return asUtc - Math.floor(time / 1000) * 1000;
}

/**
 * Converts a date to Unix seconds. A date that carries its own offset (Z or +05:00)
 * is used as it is. A date without one is read as a wall-clock time in `timeZone`.
 * Returns NaN when the date or time zone is invalid.
 */
export function toUnixSeconds(value: string, timeZone: string): number {
	const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
	const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
	if (hasOffset || !match || !timeZone) {
		const time = new Date(value).getTime();
		return Number.isNaN(time) ? NaN : Math.floor(time / 1000);
	}

	try {
		const [, year, month, day, hour = '0', minute = '0', second = '0'] = match;
		const wallClock = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
		// Two passes settle the offset around daylight saving changes
		let utc = wallClock - zoneOffset(wallClock, timeZone);
		utc = wallClock - zoneOffset(utc, timeZone);
		return Math.floor(utc / 1000);
	} catch {
		return NaN;
	}
}
