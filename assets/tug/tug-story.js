/* The autonomous tug story: scrolling pulls the camera back from the tug to the whole hangar, then the visitor runs a move.
   Markup: [data-tug-story] with .tugstory_stage (holds the fallback image) and one .tugstory_step per step.
   data-view-step on a step names what the scene shows there, so each page picks its own steps and words. */
import { createSim } from './tug-sim.js?v=20261226-36';
import { createTugScene } from './tug-scene.js?v=20261226-36';
import { createPace, feet } from './tug-parts.js?v=20261226-36';
import { mountCalendar } from './story-calendar.js?v=20261226-36';
import { holdAtSteps } from './story-stops.js?v=20261226-36';

const DATA = new URL('./moves.json?v=20261226-36', import.meta.url);
const LABEL_ROOM = 160;     // a label closer than this to the right edge is written to the left of its line
/** What a step can show, with its place in the scene's list of views. */
const PLACES = { tug: 0, sense: 1, link: 2, cameras: 3, plan: 4, run: 5 };
const { plan: PLAN, cameras: REAL } = PLACES;   // at "cameras" the drawing gives way to the real hangar
const REAL_AFTER = 1200;    // milliseconds after the story is ready before the real hangar is fetched, if the visitor has not scrolled yet
const ramp = (value, from, to) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const LABELS = [
    { anchor: 'module', text: 'Added sensor module', from: -1, to: 1.3 },
    { anchor: 'tug', text: 'Tug', from: 1.6, to: 3.3 },
    { anchor: 'computer', text: 'Starlight computer', from: 1.6, to: 2.5 },
    { anchor: 'camera', text: 'Ceiling camera', from: 2.5, to: 3.3 }
];

/** [tone, title, detail, main button] for the simulation's current state. */
function describe(sim) {
    const { state } = sim, { type: { name } } = sim.move(), ladder = state.hazard?.kind === 'ladder';
    if (state.phase === 'done') return ['go', 'All aircraft are parked', 'Everything is where the plan put it.', 'Run it again'];
    if (state.phase === 'ready') return ['ready', `Next: ${name} to spot ${state.k + 1}`, state.skipped ? 'The ones before it are already parked. The tug won’t move until you approve.' : 'The tug won’t move until you approve.', 'Approve this tow'];
    if (state.phase === 'driving') {
        if (!sim.blocked()) return ['go', `Towing the ${name} to spot ${state.k + 1}`, 'A crew member nearby can stop it.', 'Stop'];
        return ladder
            ? ['stop', 'Wing would hit the ladder', 'Red shows where it would hit. The tug is slowing down.', 'Stop']
            : ['stop', 'Slowing down for a person', 'The tug stops by itself. You don’t have to press anything.', 'Stop'];
    }
    if (state.v > 0) return ['stop', 'Stopping', 'It will wait there until you press Resume.', 'Resume'];
    if (sim.blocked() && state.hazard.leaving) return ['stop', ladder ? 'Ladder is being moved' : 'Person is walking away', 'You can resume once the path is clear.', 'Resume'];
    if (sim.blocked()) return ladder
        ? ['stop', 'Stopped before the ladder', 'Red shows where the wing would have hit. Move the ladder to carry on.', 'Resume']
        : ['stop', 'Stopped for a person', 'It won’t move again until they’re out of the way.', 'Resume'];
    return state.heldBy === 'you'
        ? ['ready', 'You stopped the tug', 'It will stay there until you press Resume.', 'Resume']
        : ['ready', 'The path is clear', 'Press Resume when you’re ready.', 'Resume'];
}

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function mountControls(root, sim) {
    const f = name => root.querySelector(`[data-f="${name}"]`), set = (name, text) => setText(f(name), text);
    f('main').addEventListener('click', () => sim.main());
    const kinds = { person: ['Step in its way', 'Step aside'], ladder: ['Leave a ladder out', 'Move the ladder'] };
    // A page without these buttons has nothing step in the tug's way.
    for (const kind of Object.keys(kinds)) if (!f(kind)) delete kinds[kind];
    for (const kind of Object.keys(kinds)) f(kind).addEventListener('click', () => sim.toggle(kind));
    return () => {
        const { state } = sim, [tone, title, detail, main] = describe(sim), here = state.hazard && !state.hazard.leaving ? state.hazard.kind : '';
        root.dataset.tone = tone;
        root.dataset.phase = state.phase;
        set('title', title);
        set('detail', detail);
        set('gaplabel', here ? `Gap to ${here}` : 'Closest aircraft');
        set('gap', state.phase === 'done' ? '\u2013' : feet(here ? sim.gap() : sim.closest().gap));
        set('left', feet(state.phase === 'done' ? 0 : sim.move().length - state.s));
        set('main', main);
        f('main').disabled = state.phase === 'held' && (sim.blocked() || state.v > 0);
        for (const [kind, [put, take]] of Object.entries(kinds)) {
            set(kind, here === kind ? take : put);
            f(kind).disabled = here ? here !== kind : !sim.canAdd(kind);
        }
    };
}

async function mount(root) {
    const response = await fetch(DATA);
    if (!response.ok) throw new Error('Tow data could not be loaded.');
    const data = await response.json(), sim = createSim(data);
    const stage = root.querySelector('.tugstory_stage'), steps = [...root.querySelectorAll('.tugstory_step')], places = steps.map(step => PLACES[step.dataset.viewStep]);
    const view = document.createElement('div');
    view.className = 'tugstory_view';
    view.setAttribute('aria-hidden', 'true');
    stage.append(view);
    const scene = createTugScene(view, data, sim);
    const addLabel = (label, kind = '') => {
        const node = document.createElement('span');
        node.className = `tugstory_label ${kind}`;
        node.innerHTML = `<b>${label.text}</b>`;
        view.append(node);
        return { when: () => true, ...label, node };
    };
    const labels = [
        ...LABELS.map(label => addLabel(label)),
        ...sim.moves.map((m, k) => addLabel({ anchor: `move${k}`, text: String(k + 1), from: 3.6, to: 9, when: () => sim.state.phase !== 'done' && !sim.state.hazard && (k === sim.state.k ? sim.state.s < 0.6 * sim.move().length : k > sim.state.k && q < 4.25 && sim.state.phase === 'ready') }, 'is-number')),
        addLabel({ anchor: 'gap', text: '', from: 4.5, to: 9, when: scene.isCloseBy, live: () => `${feet(sim.closest().gap)} gap` }, 'is-measure'),
        addLabel({ anchor: 'contact', text: 'Would hit here', from: 4.5, to: 9, when: () => !!sim.contact() && sim.state.hazard.kind === 'ladder' }, 'is-hit'),
        addLabel({ anchor: 'contact', text: 'Person', from: 4.5, to: 9, when: () => sim.state.hazard?.kind === 'person' })
    ];
    await scene.ready;
    const renderControls = mountControls(root.querySelector('.tugstory_controls'), sim), calendars = [...root.querySelectorAll('[data-calendar]')].map(node => ({ step: node.closest('.tugstory_step').firstElementChild, render: mountCalendar(node, sim) }));
    calendars.forEach(({ render }) => render());
    const play = root.querySelector('[data-f="play"]');
    play.addEventListener('click', () => sim.preview());
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Until the real hangar is ready the drawn one stays. A phone that cannot show it in 3D gets a picture of it.
    const realView = Object.assign(document.createElement('div'), { className: 'realhangar_view' }), realPanel = root.querySelector('[data-real-panel]');
    view.after(realView);
    const realStill = Object.assign(document.createElement('img'), { className: 'realhangar_still', alt: '' });
    let real = null, asked = false, arrived = 0;
    const showStill = lost => {
        if (lost) realStill.src = new URL('./real/still.jpg?v=20261226-36', import.meta.url).href;
        for (const node of [realView, realPanel]) node.classList.toggle('is-still', lost);
    };
    /** Fades from the drawn hangar into the real one and back. Returns whether the drawing is fully covered. */
    function drawReal(q, now, dt) {
        if (!asked && realPanel && (q > 0.05 || now > liveAt + REAL_AFTER)) {
            asked = true;
            import('./real-hangar.js?v=20261226-36').then(module => module.createRealHangar(realView, realPanel, showStill)).then(made => { real = made; realView.append(realStill); })
                .catch(error => {
                    console.warn('3D hangar unavailable:', error);
                    realView.replaceChildren(realStill);
                    showStill(true);
                    real = { load() {}, show(amount) { realView.style.opacity = amount.toFixed(3); } };
                }).then(() => realPanel.classList.add('is-live'));
        }
        if (!real) return false;
        // The recording is 2.5 MB, so it is only fetched once the visitor starts scrolling.
        if (q > 0.3) real.load();
        arrived = Math.min(1, arrived + dt / 0.6);
        const amount = arrived * ramp(q, REAL - 0.5, REAL - 0.2) * (1 - ramp(q, REAL + 0.2, REAL + 0.5));
        real.show(amount, ramp(q, REAL - 0.5, REAL));
        return amount === 1;
    }

    /** What the scene shows for the step at the top of the stage, with the camera resting around each one. */
    function storyPosition() {
        const top = stage.getBoundingClientRect().top;
        let q = 0;
        steps.forEach((step, i) => {
            const text = step.firstElementChild;
            const box = step.getBoundingClientRect(), f = Math.min(1, Math.max(0, (top - box.top) / box.height));
            // A text fades as it leaves its place, so it never slides over the picture.
            const off = (box.top - top) / box.height, seen = (i && off > 0 ? 1 - ramp(off, 0.25, 0.6) : 1) * (i < steps.length - 1 && off < 0 ? 1 - ramp(-off, 0.12, 0.38) : 1);
            text.style.opacity = seen.toFixed(2);
            text.style.visibility = seen < 0.02 ? 'hidden' : '';
            if (i < steps.length - 1) q += Math.min(1, Math.max(0, (f - 0.15) / 0.7));
        });
        const i = Math.min(steps.length - 2, Math.floor(still ? Math.round(q) : q)), f = still ? Math.round(q) - i : q - i;
        return places[i] + (places[i + 1] - places[i]) * f * f * (3 - 2 * f);
    }

    let q = storyPosition(), last = 0, visible = true, raf = 0, played = false, liveAt = Infinity;
    const pace = createPace();
    function frame(now) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        const goal = storyPosition();
        q = still ? goal : q + (goal - q) * (1 - Math.exp(-dt * 7));
        if (q > PLAN + 0.6 || q < PLAN - 0.8) sim.endPreview();
        // The plan plays once by itself, for visitors who only scroll.
        else if (!played && !still && Math.abs(q - PLAN) < 0.05) { played = true; sim.preview(); }
        // Nothing drives while the view is still travelling.
        if (Math.abs(goal - q) < 0.02) sim.advance(dt);
        renderControls();
        for (const { step, render } of calendars) if (!step.style.visibility) render();
        setText(play, !sim.state.preview ? 'Play the whole plan' : sim.state.phase === 'done' ? 'Play again' : sim.state.phase === 'driving' ? 'Pause' : 'Play');
        const covered = drawReal(q, now, dt);
        if (!covered) {
            if (pace.isSlow(dt)) scene.lighten();
            scene.draw(q);
        }
        for (const { node, anchor, from, to, when, live } of labels) {
            const at = scene.anchor(anchor), shown = !covered && q > from && q < to && at.visible && when();
            node.classList.toggle('is-shown', shown);
            node.classList.toggle('is-left', at.x + LABEL_ROOM > view.clientWidth);
            if (shown && live) setText(node.firstElementChild, live());
            if (shown) node.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        }
        raf = visible ? requestAnimationFrame(frame) : 0;
    }
    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) real?.show(0, 1);
        if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }).observe(root);
    // Drawn at once, because a resized canvas is empty until then.
    new ResizeObserver(() => { scene.resize(); scene.draw(q); }).observe(view);
    scene.resize();
    root.classList.add('is-live');
    holdAtSteps(root, stage, steps, still);
    liveAt = performance.now();
    // A phone may take the graphics memory away while the page is in the background.
    const canvas = view.querySelector('canvas');
    canvas.addEventListener('webglcontextlost', () => root.classList.remove('is-live'));
    canvas.addEventListener('webglcontextrestored', () => root.classList.add('is-live'));
}

const root = document.querySelector('[data-tug-story]');
if (root) mount(root).catch(error => console.warn('Tug simulation unavailable:', error));
