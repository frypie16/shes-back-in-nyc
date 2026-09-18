/**
 * Slot keys are "yyyy-mm-dd|HH:MM" internally. A colon and a pipe in a URL
 * path are legal but ugly and easy to mangle, so routes carry the time as
 * four digits and convert at the edge.
 */

export function awardPath(hostToken: string, slotKey: string): string {
  const [date, time] = slotKey.split('|');
  return `/t/${hostToken}/award/${date}/${time.replace(':', '')}`;
}

export function slotKeyFromPath(date: string, hhmm: string): string {
  return `${date}|${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`;
}

/** Copy to clipboard, falling back to a hidden textarea on older browsers. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}
