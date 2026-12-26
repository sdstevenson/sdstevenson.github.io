/* Makes the story stop at every step: one deliberate scroll brings in the next step, then the page holds there.
   A finger's flick stops at a step through the browser's own snapping (see tug-story.css); everything else is handled here.
   The page can always be scrolled on: after the last step, and before the first, nothing is held back. */
const NUDGE = 60;             // pixels of wheel travel before the page moves on; less than one notch of a mouse wheel
const TRAVEL = 750;           // milliseconds to get from one step to the next
const HOLD = 250;             // milliseconds the page holds after it arrives
const LONGEST_COAST = 900;    // a trackpad keeps sending wheel events after a flick; they are ignored for at most this long,
const SLOWING_COAST = 2500;   // or this long while they keep slowing down, which a turning wheel does not
const PAUSE = 140;            // milliseconds without wheel events that end a flick
const FORGET = 600;           // milliseconds after which a small nudge no longer counts
const SETTLE = 120;           // milliseconds without scrolling before a page left between two steps goes to one of them
const KEEP_GOING = 0.08;      // left between two steps, it goes on in the scrolled direction once this share of the way is done
const SWIPE = 40;             // pixels a finger moves before it counts as a swipe
const LINE = 16;              // pixels per line, for wheels that count in lines
const TYPING = 'input, textarea, select, [contenteditable]', PRESSABLE = 'a, button, summary, video, [role="button"]';

export function holdAtSteps(root, stage, steps, still) {
    const page = document.documentElement;
    const pinned = () => parseFloat(getComputedStyle(stage).top) || 0;
    /** Where the page is, counted in steps, and how far each step is from here in pixels. */
    function where() {
        const top = pinned(), away = steps.map(step => step.getBoundingClientRect().top - top);
        const i = away.findLastIndex(d => d <= 1);
        return { away, at: i < 0 ? -1 : i === away.length - 1 ? i + (away[i] < -1 ? 0.5 : 0) : i - (Math.abs(away[i]) <= 1 ? 0 : away[i] / (away[i + 1] - away[i])) };
    }

    let trip = 0, tripEnds = 0, lastWheel = 0, lastSpeed = 0, usualSpeed = 0, pushed = 0, coasting = false, touching = false, idle = 0, lastY = scrollY, heading = 1, swipeFrom = 0, swipeAt = 0, left = null;
    const jump = y => scrollTo({ top: y, behavior: 'instant' });
    function stop() { cancelAnimationFrame(trip); trip = 0; page.style.scrollSnapType = ''; }
    function go(i) {
        const from = scrollY, distance = where().away[i], began = performance.now();
        stop();
        pushed = 0;
        coasting = true;
        tripEnds = began + (still ? 0 : TRAVEL);
        if (still) { jump(from + distance); return; }
        page.style.scrollSnapType = 'none';      // the browser's own snapping would pull at every frame of the way
        const move = now => {
            const t = Math.min(1, Math.max(0, (now - began) / TRAVEL));
            jump(from + distance * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2));
            if (t < 1) trip = requestAnimationFrame(move);
            else { returnable(); stop(); }
        };
        trip = requestAnimationFrame(move);
    }
    /** The step a scroll in this direction leads to, or null when the page should simply scroll. */
    function next(direction, reach = 0) {
        const { away, at } = where(), end = steps.length - 1;
        if (at > end) return direction < 0 && away[end] > -reach ? end : null;      // coming back up from below the story
        if (at < 0) return direction > 0 && away[0] < reach ? 0 : null;
        const to = direction > 0 ? Math.floor(at + 1.001) : Math.ceil(at - 1.001);
        return to < 0 || to > end ? null : to;
    }

    addEventListener('wheel', event => {
        if (event.ctrlKey || event.defaultPrevented || !root.contains(event.target) || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        const now = performance.now(), delta = event.deltaY * (event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? innerHeight : 1), size = Math.abs(delta), quiet = event.timeStamp - lastWheel;      // when it happened, not when a busy page got to it
        // Speed, not size: a busy browser joins several small events into one large one.
        const speed = size / Math.max(quiet, 8), to = next(Math.sign(delta), size), stronger = speed > lastSpeed * 1.8 + 1;
        usualSpeed += (speed - usualSpeed) * 0.1;
        const longest = speed < usualSpeed * 0.92 ? SLOWING_COAST : LONGEST_COAST;
        lastWheel = event.timeStamp;
        lastSpeed = speed;
        if (trip || (coasting && now < tripEnds + HOLD)) { event.preventDefault(); return; }
        // What is left of the same flick does not count as a new scroll.
        if (coasting && quiet < PAUSE && !stronger && now < tripEnds + longest) { event.preventDefault(); return; }
        coasting = false;
        if (to === null) return;
        event.preventDefault();
        if (quiet > FORGET || Math.sign(pushed) !== Math.sign(delta)) pushed = 0;
        pushed += delta;
        if (Math.abs(pushed) >= NUDGE) go(to);
    }, { passive: false, capture: true });     // before the real hangar, which keeps wheel events to itself

    addEventListener('keydown', event => {
        const { key, target } = event;
        if (event.defaultPrevented || document.body.style.overflow === 'hidden' || event.ctrlKey || event.metaKey || event.altKey || !(root.contains(target) || target === document.body) || target.closest?.(TYPING) || (key === ' ' && target.closest?.(PRESSABLE))) return;
        const direction = key === 'ArrowDown' || key === 'PageDown' || (key === ' ' && !event.shiftKey) ? 1 : key === 'ArrowUp' || key === 'PageUp' || key === ' ' ? -1 : 0;
        const to = direction ? next(direction) : null;
        if (to === null) return;
        event.preventDefault();
        if (!trip && performance.now() > tripEnds + (event.repeat ? HOLD : 0)) go(to);
    });

    // Tabbing to a button brings its whole step, not just the button.
    root.addEventListener('focusin', event => {
        const i = steps.findIndex(step => step.contains(event.target));
        if (i < 0 || !event.target.matches(':focus-visible')) return;
        requestAnimationFrame(() => { if (Math.abs(where().away[i]) > 2) go(i); });
    });

    // A finger or the scroll bar always wins over a movement that is under way.
    addEventListener('touchstart', event => {
        touching = true;
        stop();
        swipeFrom = event.touches[0].clientY;
        swipeAt = where().at;
    }, { passive: true });
    // The browser would go back to the step a short swipe started from, because that one is nearest. So that step does not hold until the page is at another.
    addEventListener('touchmove', event => {
        const moved = event.touches[0].clientY - swipeFrom;
        if (Math.abs(moved) <= SWIPE) return;
        const step = (moved < 0 ? steps[Math.floor(swipeAt)] : steps[swipeAt]) ?? null;
        if (step === left) return;
        returnable();
        left = step;
        if (left) left.style.scrollSnapAlign = 'none';
    }, { passive: true });
    for (const type of ['touchend', 'touchcancel']) addEventListener(type, event => { touching = event.touches.length > 0; settleSoon(); }, { passive: true });
    function returnable() { if (left) left.style.scrollSnapAlign = ''; left = null; }
    addEventListener('pointerdown', stop);
    function settleSoon() { clearTimeout(idle); idle = setTimeout(settle, SETTLE); }
    function settle() {
        const { away, at } = where();
        if (!touching && Number.isInteger(at) && steps[at] !== left) returnable();
        if (trip || touching || at <= 0 || at >= steps.length - 1 || Number.isInteger(at)) return;
        const i = Math.floor(at), done = at - i;
        const to = heading > 0 ? (done > KEEP_GOING ? i + 1 : i) : (done < 1 - KEEP_GOING ? i : i + 1);
        if (Math.abs(away[to]) > 2) go(to);
    }
    addEventListener('scroll', () => {
        if (scrollY !== lastY) heading = Math.sign(scrollY - lastY);
        lastY = scrollY;
        if (!trip) settleSoon();
    }, { passive: true });
}
