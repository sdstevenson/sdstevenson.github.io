/* The calendar in the tug story: when each aircraft is towed in, when it leaves, and how far the moves have come. The times are an example. */
import { feet } from './tug-parts.js?v=20261226-35';

const TOW_MINUTES = 20, FIRST_TOW = 16 * 60;                  // minutes after midnight, today
const TODAY = [15.75 * 60, 17.75 * 60], TOMORROW = [6 * 60, 18 * 60];   // the hours each half of the calendar covers
/** When each aircraft leaves, in the order they are towed in. Null: after tomorrow. */
const LEAVES = [null, 16 * 60, 11 * 60, 8 * 60], LATER = 'Monday';

const SHORT_STAY = 30;         // percent of the calendar; a shorter bar has its label beside it

const clock = minutes => `${(Math.floor(minutes / 60) + 11) % 12 + 1}:${String(Math.floor(minutes % 60)).padStart(2, '0')} ${minutes < 720 ? 'AM' : 'PM'}`;
const share = (minutes, [from, to]) => (minutes - from) / (to - from) * 50;
const percent = value => `${value.toFixed(2)}%`;

/** Fills a [data-calendar] element. With the attribute set to "pick", a click on a row starts that move. Returns a function that redraws it. */
export function mountCalendar(root, sim) {
    const pick = root.dataset.calendar === 'pick', tag = pick ? 'button' : 'div';
    const rows = sim.moves.map((m, k) => {
        const tow = FIRST_TOW + k * TOW_MINUTES, from = share(tow, TODAY), towed = share(tow + TOW_MINUTES, TODAY), leaves = LEAVES[k];
        const to = leaves === null ? 100 : 50 + share(leaves, TOMORROW), out = leaves === null ? LATER : clock(leaves).replace(':00', '');
        const label = `Move ${k + 1}: ${m.type.name}, towed in at ${clock(tow)}, leaves ${leaves === null ? LATER : `tomorrow at ${out}`}, ${feet(m.tightest)} at the closest`;
        return `<li><${tag} ${pick ? `type="button" aria-label="${label}"` : ''} class="storycal_row"><i>${k + 1}</i><b>${m.type.name}</b>
            <span class="storycal_track"><span class="storycal_stay${leaves === null ? ' is-open' : to - from < SHORT_STAY ? ' is-short' : ''}" style="left:${percent(from)};width:${percent(to - from)}"><em>Out ${out}</em></span>
            <span class="storycal_tow" style="left:${percent(from)};width:${percent(towed - from)}"><s></s></span></span></${tag}></li>`;
    });
    root.classList.add('storycal');
    root.innerHTML = `<div class="storycal_head"><strong data-c="count"></strong><span data-c="clock"></span></div>
        <div class="storycal_days" aria-hidden="true"><span>Today</span><span>Tomorrow</span></div>
        <ol>${rows.join('')}</ol><span class="storycal_now" aria-hidden="true"><u></u></span>`;
    const part = name => root.querySelector(`[data-c="${name}"]`), items = [...root.querySelectorAll('.storycal_row')], now = root.querySelector('.storycal_now u');
    const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    if (pick) items.forEach((item, k) => item.addEventListener('click', () => sim.choose(k)));
    return () => {
        const { k, s, phase } = sim.state, done = phase === 'done', progress = done ? 1 : s / sim.move().length;
        const minutes = FIRST_TOW + (k + progress) * TOW_MINUTES;
        set(part('count'), `${pick ? '' : 'Example: '}${done ? sim.moves.length : k} of ${sim.moves.length} towed in`);
        set(part('clock'), clock(minutes));
        now.style.left = percent(share(minutes, TODAY));
        items.forEach((item, i) => {
            const parked = i < k || done, active = i === k && !done;
            item.classList.toggle('is-parked', parked);
            item.classList.toggle('is-active', active);
            if (pick) item.setAttribute('aria-pressed', String(active));
            set(item.firstElementChild, parked ? '\u2713' : String(i + 1));
            item.style.setProperty('--done', percent(active ? progress * 100 : 0));
            item.querySelector('s').style.width = percent(parked ? 100 : active ? progress * 100 : 0);
        });
    };
}
