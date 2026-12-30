import type { ActionCard } from './types';

export function validTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function appointmentTime(deadline: ActionCard['deadline']) {
  return deadline.kind === 'appointment' && validTime(deadline.appointmentTime) ? deadline.appointmentTime : null;
}

export function calendarTiming(iso: string, time?: string | null) {
  const timed = validTime(time);
  const startDate = new Date(iso + 'T' + (timed ? time : '09:00')).getTime();
  return { startDate, endDate: startDate + 3600_000, isAllDay: !timed };
}
