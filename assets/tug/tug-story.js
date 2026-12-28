/* The autonomous tug story: scrolling pulls the camera back from the tug to the whole hangar, then the visitor runs a move.
   Markup: [data-tug-story] with .tugstory_stage (holds the fallback image) and one .tugstory_step per step.
   data-view-step on a step names what the scene shows there, so each page picks its own steps and words. */
import { createSim } from './tug-sim.js?v=20261228-59';
import { createTugScene } from './tug-scene.js?v=20261228-59';
import { createPace, showAction } from './tug-parts.js?v=20261228-59';
import { holdAtSteps } from './story-stops.js?v=20261228-59';

const DATA = new URL('./moves.json?v=20261228-59', import.meta.url);
const LABEL_ROOM = 160;     // a label closer than this to the right edge is written to the left of its line
/** What a step can show, with its place in the scene's list of views. */
const PLACES = { tug: 0, sense: 1, link: 2, cameras: 3, plan: 4, run: 5 };
const { plan: PLAN, cameras: REAL } = PLACES;   // at "cameras" the drawing gives way to the recording
const REAL_AFTER = 1200;    // milliseconds after the story is ready before the real hangar is fetched, if the visitor has not scrolled yet
const CATCH_UP = { far: 3, near: 5 };      // how quickly the picture follows the page, per second; slower on the long way from the tug to the whole hangar
const ramp = (value, from, to) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
/** Written in the picture. The first belongs to the "sense" step and the rest to the "link" step; a story without that step leaves them out. */
const LABELS = [
    { step: 'sense', anchor: 'module', text: 'Added sensor module', from: 0.4, to: 1.3 },
    { step: 'link', anchor: 'tug', text: 'Tug', from: 1.6, to: 2.4 },
    { step: 'link', anchor: 'computer', text: 'Starlight computer', from: 1.6, to: 2.4 },
    { step: 'link', anchor: 'camera', text: 'Ceiling cameras', from: 1.6, to: 2.4, kind: 'is-roomy' }
];

/** [tone, title, main button] for the simulation's current state. */
function describe(sim) {
    const { state } = sim, ladder = state.hazard?.kind === 'ladder', blocked = sim.blocked();
    // The parking plan still plays while the last step comes into view.
    if (state.preview || state.phase === 'ready') return ['ready', 'Waiting for your OK', 'Press to approve'];
    if (state.phase === 'done') return ['go', 'Parked', 'Run it again'];
    if (state.phase === 'driving') return blocked ? ['stop', ladder ? 'Slowing down for the ladder' : 'Slowing down for a person', 'Stop'] : ['go', 'The tug is driving', 'Stop'];
    if (state.v > 0) return ['stop', 'Stopping', 'Resume'];
    if (blocked && !state.hazard.leaving) return ['stop', ladder ? 'Stopped before the ladder' : 'Stopped for a person', 'Resume'];
    if (state.heldBy === 'you') return ['ready', 'You stopped it', 'Resume'];
    return ['ready', blocked ? 'Path is clearing' : 'Stopped. The path is clear', 'Resume'];
}

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function mountControls(root, sim) {
    const f = name => root.querySelector(`[data-f="${name}"]`), set = (name, text) => setText(f(name), text);
    f('main').addEventListener('click', () => { if (!sim.state.preview) sim.main(); });
    const kinds = { person: ['Step in its way', 'Step aside'], ladder: ['Leave a ladder out', 'Move the ladder'] };
    // A page without these buttons has nothing step in the tug's way.
    for (const kind of Object.keys(kinds)) if (!f(kind)) delete kinds[kind];
    for (const kind of Object.keys(kinds)) f(kind).addEventListener('click', () => sim.toggle(kind));
    return () => {
        const { state } = sim, [tone, title, main] = describe(sim), here = state.hazard && !state.hazard.leaving ? state.hazard.kind : '';
        root.dataset.tone = tone;
        root.dataset.phase = state.phase;
        set('title', title);
        set('main', main);
        f('main').disabled = !state.preview && state.phase === 'held' && (sim.blocked() || state.v > 0);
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
    const scene = await createTugScene(view, data, sim, places);
    const addLabel = (label, kind = '') => {
        const node = document.createElement('span');
        node.className = `tugstory_label ${kind}`;
        node.innerHTML = `<b>${label.text}</b>`;
        view.append(node);
        return { when: () => true, ...label, node };
    };
    const isPlanned = k => sim.state.preview && (k < sim.state.k || sim.planned());
    const labels = [
        ...LABELS.filter(({ step }) => places.includes(PLACES[step])).map(label => addLabel(label, label.kind)),
        ...sim.moves.map((_, k) => addLabel({ anchor: `spot${k}`, text: 'Planned spot', from: 4.5, to: 9, when: () => k === sim.state.k && sim.state.phase === 'ready' })),
        // In the plan every filled spot says when its aircraft flies, and at the end so does the one still waiting to be filled.
        ...sim.moves.map(({ out }, k) => addLabel({ anchor: `spot${k}`, text: `${out}<small>departure</small>`, from: 3.7, to: 4.3, when: () => isPlanned(k) }, 'is-time')),
        addLabel({ anchor: 'contact', text: 'Would hit here', from: 4.5, to: 9, when: () => !!sim.contact() && sim.state.hazard.kind === 'ladder' }, 'is-hit'),
        addLabel({ anchor: 'contact', text: 'Person', from: 4.5, to: 9, when: () => sim.state.hazard?.kind === 'person' })
    ];
    await scene.ready;
    // A story without the plan or the last tow has no buttons for them.
    const controls = root.querySelector('.tugstory_controls'), renderControls = controls ? mountControls(controls, sim) : () => {};
    const play = root.querySelector('[data-f="play"]');
    play?.addEventListener('click', () => sim.preview());
    // The day's flights, first one first; each is marked once its spot is shown. The last aircraft in is the first one out.
    const flights = sim.moves.map(({ out }, k) => ({ k, node: Object.assign(document.createElement('li'), { textContent: out }) })).reverse();
    root.querySelector('[data-f="flights"]')?.append(...flights.map(({ node }) => node));
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Until the real hangar is ready the drawn one stays. A phone that cannot show it in 3D gets a picture of it.
    const realView = Object.assign(document.createElement('div'), { className: 'realhangar_view' }), realPanel = root.querySelector('[data-real-panel]');
    view.after(realView);
    const realStill = Object.assign(document.createElement('img'), { className: 'realhangar_still', alt: '' });
    let real = null, asked = false, arrived = 0;
    const showStill = lost => {
        if (lost) realStill.src = new URL('./real/still.jpg?v=20261228-59', import.meta.url).href;
        for (const node of [realView, realPanel]) node.classList.toggle('is-still', lost);
    };
    /** Fades from the drawn hangar into the real one and back. Returns whether the drawing is fully covered. */
    function drawReal(q, now, dt) {
        if (!asked && realPanel && (q > 0.05 || now > liveAt + REAL_AFTER)) {
            asked = true;
            import('./real-hangar.js?v=20261228-59').then(module => module.createRealHangar(realView, realPanel, showStill)).then(made => { real = made; realView.append(realStill); })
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
        const amount = arrived * ramp(q, REAL - 0.8, REAL - 0.2) * (1 - ramp(q, REAL + 0.2, REAL + 0.5));
        real.show(amount, Math.abs(q - REAL) < 0.03, amount > 0 && Math.abs(q - REAL) > 0.001 ? scene.view(q) : null);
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
            // Not hidden, so the Tab key still finds its buttons; story-stops.js then brings the step.
            text.style.pointerEvents = seen < 0.02 ? 'none' : '';
            if (i < steps.length - 1) q += Math.min(1, Math.max(0, (f - 0.15) / 0.7));
        });
        const i = Math.min(steps.length - 2, Math.floor(still ? Math.round(q) : q)), f = still ? Math.round(q) - i : q - i;
        return places[i] + (places[i + 1] - places[i]) * f * f * (3 - 2 * f);
    }

    let q = storyPosition(), speed = 0, last = 0, visible = true, raf = 0, played = false, running = false, liveAt = Infinity;
    const pace = createPace(), pullBack = places.includes(PLACES.sense) ? PLACES.sense : PLACES.tug;      // the step the long way out starts from
    function frame(now) {
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));      // a first frame can be stamped before it was asked for
        last = now;
        const goal = storyPosition();
        if (still) q = goal;
        else {
            const rate = q > pullBack && q < REAL ? CATCH_UP.far : CATCH_UP.near;
            const off = q - goal, push = (speed + rate * off) * dt, fade = Math.exp(-rate * dt);      // a damped spring: starts and stops softly
            q = goal + (off + push) * fade;
            speed = (speed - rate * push) * fade;
        }
        // The plan leaves the last aircraft outside; the last step tows it in once it is approved.
        if (running !== q > PLAN + 0.6 || (played && q < PLAN - 0.8)) {
            running = q > PLAN + 0.6;
            played = false;
            sim.begin(running ? sim.moves.length - 1 : 0);
        }
        // The plan plays by itself once the visitor gets to it.
        else if (!played && !still && Math.abs(q - PLAN) < 0.05) { played = true; sim.preview(); }
        // Nothing drives while the view is still travelling.
        if (Math.abs(goal - q) < 0.02) sim.advance(dt);
        renderControls();
        if (play) showAction(play, sim.planned() ? 'again' : sim.state.preview && sim.state.phase === 'driving' ? 'pause' : 'play');
        for (const { k, node } of flights) node.classList.toggle('is-planned', isPlanned(k));
        if (real?.now) scene.record(real.now());
        const covered = drawReal(q, now, dt);
        if (!covered) {
            if (pace.isSlow(dt)) scene.lighten();
            scene.draw(q);
        }
        for (const { node, anchor, from, to, when } of labels) {
            const at = scene.anchor(anchor), shown = !covered && q > from && q < to && at.visible && when();
            node.classList.toggle('is-shown', shown);
            node.classList.toggle('is-left', at.x + LABEL_ROOM > view.clientWidth);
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
