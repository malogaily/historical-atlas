// Bottom sheets for phones. On a narrow screen the list panel and the info card sit at the
// bottom of the map. A handle at the top of each can be dragged or tapped: up shows more, down
// shows less, and down from the lowest step closes the sheet. On wider screens nothing changes.
//
// Steps, lowest first: the card has peek (title only), half and full; the panel has half and full.
// The step is kept in data-sheet on the element, and CSS sizes the sheet from it.

const PHONE = matchMedia('(max-width: 600px)');
const DRAG = 48; // px of travel that counts as a swipe

export function makeSheet(el, { steps, start = steps[0], onClose }) {
  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  handle.setAttribute('aria-hidden', 'true');
  el.prepend(handle);
  el.dataset.sheet = start;

  const set = (step) => { el.dataset.sheet = step; };
  const move = (by) => {
    const i = steps.indexOf(el.dataset.sheet) + by;
    if (i < 0) { onClose?.(); return; }
    set(steps[Math.min(i, steps.length - 1)]);
  };

  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    if (!PHONE.matches) return;
    drag = { y: e.clientY, id: e.pointerId };
    handle.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    // The sheet follows the finger downwards; upwards it only stretches a little.
    const dy = e.clientY - drag.y;
    el.style.transform = `translateY(${dy > 0 ? dy : dy / 4}px)`;
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y;
    drag = null;
    el.classList.remove('is-dragging');
    el.style.transform = '';
    if (e.type === 'pointercancel') return;
    if (dy > DRAG) move(-1);
    else if (dy < -DRAG) move(1);
    else if (Math.abs(dy) < 8) {
      // A tap: open the next step up, or back down from the top.
      const i = steps.indexOf(el.dataset.sheet);
      set(i === steps.length - 1 ? steps[Math.max(0, i - 1)] : steps[i + 1]);
    }
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);

  return { reset: () => set(start), set };
}
