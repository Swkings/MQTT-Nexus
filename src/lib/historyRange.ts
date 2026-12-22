// datetime-local omits seconds when they are zero. Interpret both forms in
// the browser's local zone and reject normalized dates or skipped DST hours.
function localSecond(input: string) {
  if (!input) return undefined;
  const parts = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/.exec(input);
  const date = new Date(input);
  if (!parts || date.getFullYear() !== Number(parts[1]) || date.getMonth() + 1 !== Number(parts[2]) ||
      date.getDate() !== Number(parts[3]) || date.getHours() !== Number(parts[4]) ||
      date.getMinutes() !== Number(parts[5]) || date.getSeconds() !== Number(parts[6] ?? 0)) {
    throw new Error('Enter a valid local date and time.');
  }
  return date.getTime();
}

export function historyRange(start: string, end: string) {
  const from = localSecond(start);
  const lastSecond = localSecond(end);
  if (from !== undefined && lastSecond !== undefined && from > lastSecond) {
    throw new Error('Start time must be before or equal to end time.');
  }
  return { from, to: lastSecond === undefined ? undefined : lastSecond + 999 };
}
