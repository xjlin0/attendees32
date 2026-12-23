/** Click a member to pause or unpause the participation, double click to edit its note. */

export const PAUSED_CATEGORY = '27'; // has to be a string, like the data attribute

export function nextCategory(current?: string, previous?: string, editingNote = false): string | undefined {
  if (editingNote) return current;
  return current === PAUSED_CATEGORY ? previous : PAUSED_CATEGORY;
}

export function countMessage(root: ParentNode = document): string {
  const families = root.querySelectorAll('div.family-name').length;
  const total = root.querySelectorAll('div.member[data-attendee-id]').length;
  const paused = root.querySelectorAll('div.member.paused[data-attendee-id]').length;
  return `Total: ${total} live attendees in ${families} families, including ${paused} paused attendees and ${total - paused} active attendees.`;
}

function showMember(member: HTMLElement) {
  const paused = member.dataset.category === PAUSED_CATEGORY;
  const count = member.querySelector<HTMLElement>('span.count')!;
  member.style.textDecoration = paused ? 'line-through' : '';
  member.style.color = paused ? 'SlateGrey' : 'black';
  count.style.display = paused ? 'None' : 'inline';
  member.classList.toggle('paused', paused);
}

export async function patchMember(target: EventTarget | null, endpoint: string, editingNote: boolean) {
  if (!(target instanceof HTMLElement) || !target.matches('div.member') || !target.id) return;
  target.style.backgroundColor = 'Green';
  let message: string | null = null;
  if (editingNote) {
    message = window.prompt('Please enter the participation note, click cancel to abort.', target.title);
    if (message === null) {
      target.style.backgroundColor = '';
      return;
    }
  }

  const currentCategory = target.dataset.category;
  const body: Record<string, unknown> = {
    category: nextCategory(currentCategory, target.dataset.previousCategory, editingNote),
  };
  if (message) body.infos = { note: message };

  try {
    const response = await fetch(`${endpoint}${target.id}/`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        'X-Target-Attendee-Id': target.dataset.attendeeId!,
        'X-CSRFToken': document.querySelector<HTMLInputElement>('input[name="csrfmiddlewaretoken"]')!.value,
      },
    });
    const result = await response.json();
    target.dataset.previousCategory = currentCategory;
    target.dataset.category = result.category;
    target.title = result.infos && result.infos.note ? result.infos.note : '';
    showMember(target);
    target.style.backgroundColor = '';
  } catch {
    window.alert(`Updating AttendingMeet ${target.id} error: `);
    target.style.backgroundColor = 'Red';
  }
}

/** Single and double clicks anywhere in the body: Paged.js moves the members around after load. */
export function listen(body: HTMLElement) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  body.addEventListener('click', (event) => {
    if (event.detail < 2) {
      // Wait, to tell a single click from the first half of a double click.
      const { target } = event;
      timer = setTimeout(() => patchMember(target, body.dataset.url!, false), 400);
    }
  });
  body.addEventListener('dblclick', (event) => {
    clearTimeout(timer);
    patchMember(event.target, body.dataset.url!, true);
  });
}

/** Paged.js empties the body while it lays the pages out; start once the report is back. */
export function runWhenReportExists() {
  if (!document.querySelector('div.attendingmeet-report-container')) {
    setTimeout(runWhenReportExists, 100);
    return;
  }
  listen(document.body);
  setTimeout(() => window.alert(countMessage()), 400);
}
