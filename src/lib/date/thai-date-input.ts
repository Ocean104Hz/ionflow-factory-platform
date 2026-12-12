/** Split native date/datetime-local strings without converting timezone or year. */
export function splitThaiDateInput(value: string, dateTime: boolean): { date: string; time: string } {
  if (!dateTime) return { date: value, time: "" };
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(value);
  return match ? { date: match[1], time: match[2] } : { date: "", time: "" };
}

/** Empty/incomplete pairs stay empty; never invent a pickup time or timezone. */
export function joinThaiDateInput(date: string, time: string, dateTime: boolean): string {
  return dateTime ? (date && time ? `${date}T${time}` : "") : date;
}
