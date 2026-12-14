// Taskbar-style clock: "21:04" and "Sunday, 14 December".

export function formatClock(date, locale = 'en-GB') {
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
  const parts = new Intl.DateTimeFormat(locale, {
    weekday: 'long', day: 'numeric', month: 'long',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
  return { time, date: `${get('weekday')}, ${get('day')} ${get('month')}` };
}

export function startClock(el) {
  const tick = () => {
    const c = formatClock(new Date());
    el.textContent = `${c.time}  ${c.date}`;
    el.dataset.time = c.time;
    el.dataset.date = c.date;
  };
  tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}
