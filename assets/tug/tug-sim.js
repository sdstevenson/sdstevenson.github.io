/* The rules of the tug simulation, with no drawing: which tow is next, how the tug speeds up and brakes, and when it stops for
   a person or a ladder. Plan meters: x across the hangar, y toward the door, theta the aircraft's heading (see hangar3d/js/HangarGeometry.js). */
const STEP = 0.05;                    // meters between samples of a path
const CRUISE = 1.6, ACCEL = 0.8, BRAKE = 1.2;   // m/s, m/s^2
const TIGHT = 2.5, SLOWEST = 0.45;    // closer than this many meters to another aircraft it slows down, to this share of its speed at most
const CREEP = 0.35;                   // m/s, the slowest it closes in on the point where it stops
const APPEAR_SECONDS = 0.7;
const PREVIEW_SPEED = 9;              // how much faster than real time the whole plan is played
const TUG_FRONT = 0.9, TUG_REAR = 0, TUG_R = 0.45;     // the tug's middle line, from the nose wheel it carries to the front, and half its width
const MAX_STEER = 1, STEER_WINDOW = 14;
/** gap: meters kept from it. ahead: how far along the path it is put, nearest and farthest try. */
export const HAZARDS = {
    person: { gap: 2, radius: 0.3, ahead: [5.5, 5.5] },
    ladder: { gap: 1, radius: 0.35, ahead: [5, 11] }
};

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
/** The point d meters toward the nose from c. */
export const ahead = (c, theta, d) => ({ x: c.x - Math.sin(theta) * d, y: c.y - Math.cos(theta) * d });
/** A point in aircraft coordinates (across, toward the nose) on the floor plan. */
export const onPlan = (c, [u, n]) => ({ x: c.x - Math.cos(c.theta) * u - Math.sin(c.theta) * n, y: c.y + Math.sin(c.theta) * u - Math.cos(c.theta) * n });

function segmentDistance(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** Distance from p to an aircraft's outline seen from above; 0 inside it. */
function outlineDistance(p, c, outline) {
    let best = Infinity, inside = false, a = onPlan(c, outline[outline.length - 1]);
    for (const corner of outline) {
        const b = onPlan(c, corner);
        best = Math.min(best, segmentDistance(p, a, b));
        if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
        a = b;
    }
    return inside ? 0 : best;
}

function samplePath(p) {
    const cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const length = cum[cum.length - 1], n = Math.max(2, Math.ceil(length / STEP) + 1), center = [];
    for (let j = 0, i = 1; j < n; j++) {
        const at = length * j / (n - 1);
        while (i < p.length - 1 && cum[i] < at) i++;
        const f = Math.min(1, (at - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)), a = p[i - 1], b = p[i];
        center.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, theta: a[2] + wrap(b[2] - a[2]) * f, from: i - 1, f });
    }
    return { length, center };
}

/** The tug carries the nose wheel and points the way that wheel rolls. */
function tugPoses(center, noseGear) {
    const nose = center.map(c => ahead(c, c.theta, noseGear)), last = nose.length - 1;
    return nose.map((p, i) => {
        const a = nose[Math.max(0, i - STEER_WINDOW)], b = nose[Math.min(last, i + STEER_WINDOW)], theta = center[i].theta;
        let steer = wrap(Math.atan2(a.x - b.x, a.y - b.y) - theta);
        if (Math.abs(steer) > Math.PI / 2) steer = wrap(steer + Math.PI);
        return { ...p, theta: theta + Math.max(-MAX_STEER, Math.min(MAX_STEER, steer)) };
    });
}

export function createSim(data) {
    const typeOf = tail => data.types[data.planes[tail]];
    const moves = data.moves.map(m => {
        const type = typeOf(m.t), path = samplePath(m.p);
        return { tail: m.t, out: m.out, type, ...path, tug: tugPoses(path.center, type.g), near: m.near };
    });
    const parked = data.parked.map(({ t, p: [x, y, theta] }) => ({ tail: t, type: typeOf(t), x, y, theta }));

    // phase: ready (waiting for approval) | driving | held (stopped until a person resumes it) | done
    // hazard: the person or ladder in the way; contactAt: where on the path the aircraft would touch it, stopAt: where it stops instead
    const S = { k: 0, s: 0, v: 0, phase: 'ready', heldBy: '', preview: false, hazard: null, stopAt: Infinity, contactAt: Infinity };
    const move = () => moves[S.k];
    const perMeter = () => (move().center.length - 1) / move().length;
    const sample = () => Math.round(S.s * perMeter());
    const clear = { hazard: null, stopAt: Infinity, contactAt: Infinity };
    const select = k => Object.assign(S, { k, s: 0, v: 0, phase: 'ready', heldBy: '' }, clear);

    function gapAt(i, p, radius) {
        const m = move(), tug = m.tug[i];
        return Math.max(0, Math.min(outlineDistance(p, m.center[i], m.type.o), segmentDistance(p, ahead(tug, tug.theta, TUG_FRONT), ahead(tug, tug.theta, -TUG_REAR)) - TUG_R) - radius);
    }

    /** Where a hazard goes for a given spot on the path: a person in front of the tail, a ladder where a wing will pass. */
    function spot(kind, at) {
        const { center, type } = move(), c = center[at], before = center[Math.max(0, at - 5)], len = Math.hypot(c.x - before.x, c.y - before.y) || 1;
        const dir = { x: (c.x - before.x) / len, y: (c.y - before.y) / len }, side = { x: -dir.y, y: dir.x };
        if (kind === 'person') return { x: c.x + dir.x * type.l / 2, y: c.y + dir.y * type.l / 2, side };
        const tip = type.o.reduce((a, b) => b[0] > a[0] ? b : a);
        const options = [1, -1].map(s => onPlan(c, [s * (tip[0] - 0.9), tip[1]]));
        const room = p => Math.min(...others().map(o => outlineDistance(p, o, o.type.o)));
        return { ...options.sort((a, b) => room(b) - room(a))[0], side };
    }
    const others = () => [...parked, ...moves.slice(0, S.k).map(m => ({ type: m.type, ...m.center[m.center.length - 1] }))];

    function add(kind) {
        const { gap, radius, ahead: [from, to] } = HAZARDS[kind], { center } = move(), i = sample();
        for (let d = from; d <= to; d += 1) {
            const at = i + Math.round(d * perMeter());
            if (at >= center.length) return;
            const p = spot(kind, at);
            if (gapAt(i, p, radius) < gap + 1) continue;
            let stop = Infinity, contact = Infinity;
            for (let j = i; j < center.length && contact === Infinity; j++) {
                const g = gapAt(j, p, radius);
                if (stop === Infinity && g < gap) stop = j / perMeter();
                if (g < 0.02) contact = j / perMeter();
            }
            if (stop === Infinity) continue;
            Object.assign(S, { hazard: { kind, ...p, shown: 0, leaving: false }, stopAt: stop, contactAt: contact });
            return;
        }
    }

    function step(dt) {
        const h = S.hazard;
        if (h) {
            h.shown = Math.min(1, Math.max(0, h.shown + (h.leaving ? -dt : dt) / APPEAR_SECONDS));
            if (h.leaving && h.shown === 0) Object.assign(S, clear);
        }
        if (S.phase !== 'driving' && S.v === 0) return;
        const { length } = move(), end = Math.min(length, S.stopAt);
        // For something in the way it slows evenly from the moment it sees it, so nobody has to wonder whether it will stop.
        const target = S.stopAt < Infinity
            ? Math.max(Math.min(S.v, CREEP), S.v - S.v * S.v / (2 * Math.max(0.02, end - S.s)) * dt, Math.min(CREEP, S.v + ACCEL * dt))
            : Math.min(CRUISE * Math.max(SLOWEST, Math.min(1, sim.closest().gap / TIGHT)), S.v + ACCEL * dt);
        S.v = S.phase === 'driving'
            ? Math.min(Math.max(target, S.v - BRAKE * dt), Math.sqrt(2 * BRAKE * Math.max(0, end - S.s)))
            : Math.max(0, S.v - BRAKE * dt);
        S.s = Math.min(end, S.s + S.v * dt);
        if (end - S.s > 0.02) return;
        S.s = end;
        S.v = 0;
        if (end < length) Object.assign(S, { phase: 'held', heldBy: S.hazard.kind });
        else if (S.k < moves.length - 1) { select(S.k + 1); if (S.preview && S.k < moves.length - 1) S.phase = 'driving'; }
        else S.phase = 'done';
    }

    const sim = {
        moves, parked, state: S, move, sample,
        blocked: () => !!S.hazard && S.stopAt < Infinity,
        canAdd: kind => !S.preview && !S.hazard && (S.phase === 'driving' || S.phase === 'held') && move().length - S.s > HAZARDS[kind].ahead[0] + 2,
        gap: () => S.hazard ? gapAt(sample(), S.hazard, HAZARDS[S.hazard.kind].radius) : null,
        /** The closest other aircraft: { gap, from, to, height } with from on the towed aircraft and to on the other one. */
        closest() {
            const { center, near } = move(), { from, f } = center[sample()], [gap, ax, ay, bx, by, height] = near[f < 0.5 ? from : from + 1];
            return { gap, from: { x: ax, y: ay }, to: { x: bx, y: by }, height };
        },
        /** The pose in which the aircraft would touch what is in its way, had it not stopped. */
        contact: () => sim.blocked() && S.contactAt < Infinity ? move().center[Math.min(move().center.length - 1, Math.round(S.contactAt * perMeter()))] : null,
        /** Goes to the start of move k, with the moves before it done. */
        begin(k) { S.preview = false; select(k); },
        /** Whether the plan has been played: everything is in but the last aircraft, which waits for approval. */
        planned: () => S.preview && S.phase === 'ready',
        /** Plays the plan quickly up to its last move, pauses it or goes on. The finished plan stays until begin. */
        preview() {
            if (S.preview && !sim.planned()) { S.phase = S.phase === 'driving' ? 'held' : 'driving'; return; }
            select(0);
            Object.assign(S, { preview: true, phase: 'driving' });
        },
        /** Approve, stop, resume or start over, whichever the current phase allows. */
        main() {
            if (S.phase === 'ready') S.phase = 'driving';
            else if (S.phase === 'driving') Object.assign(S, { phase: 'held', heldBy: 'you' });
            else if (S.phase === 'done') { select(S.k); S.phase = 'driving'; }
            else if (!sim.blocked()) S.phase = 'driving';
        },
        /** Puts a person or a ladder in the way, or takes away the one that is there. */
        toggle(kind) {
            if (S.hazard) {
                // Once the tug has begun to stop it stops fully and waits, even if the way is cleared at once.
                if (S.phase === 'driving' && sim.blocked()) Object.assign(S, { phase: 'held', heldBy: S.hazard.kind });
                S.hazard.leaving = true;
            } else if (sim.canAdd(kind)) add(kind);
        },
        advance(dt) {
            for (let i = S.preview ? PREVIEW_SPEED : 1; i > 0; i--) step(dt);
        }
    };
    return sim;
}
