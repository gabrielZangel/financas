import { brl } from './money.js';
import { addDays } from './schedule.js';

const esc = s => String(s).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');

// Evento de dia inteiro com alarme às 9h, repetindo todo mês se for mensal.
export function toIcs(p) {
  const d = p.dueDate.replace(/-/g, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Financas//PT-BR', 'BEGIN:VEVENT',
    `UID:${p.id}@financas`,
    `DTSTAMP:${d}T000000`,
    `DTSTART;VALUE=DATE:${d}`,
    `DTEND;VALUE=DATE:${addDays(p.dueDate, 1).replace(/-/g, '')}`,
    `SUMMARY:${esc(`${p.description} - ${brl(p.amount)}`)}`,
    ...(p.monthly ? ['RRULE:FREQ=MONTHLY'] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(p.description)}`, 'TRIGGER:PT9H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
