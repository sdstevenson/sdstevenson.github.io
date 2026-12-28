/* What the tug page's two 3D scenes draw with: colors, line and body materials, the tug and people. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';

export const INK = { ground: 0x071424, line: 0x9fbdd0, faint: 0x35546b, bright: 0xffffff, link: 0x6ee7c8, view: 0x5aa9ff, stop: 0xff5a5a, person: 0xffc27a };
export const MODULE = 0.98;                    // the tug's sensor module, meters from the nose wheel
export const LASER_HEIGHT = 0.42;              // low enough to pass under wings and find wheels and legs
/** Whether the text sits under the picture instead of beside it. The same rule is in tug-story.css and in the <picture> of the pages. */
const BELOW = matchMedia('(max-width: 639px), (max-width: 1099px) and (max-aspect-ratio: 1/1)');
export const textBelow = () => BELOW.matches;
/** How far the picture is moved aside for the text, as a share of the screen: beside it on a wide one, above it on a phone. */
export const ASIDE = { wide: 0.12, narrow: 0.14 };

/** Where a tow is watched from: high up on the left. Angles in radians: up from the floor, and around from straight in front of the door. */
export const WATCH = { up: 0.78, around: -0.54, whole: 52 };      // whole: meters away to see the whole hangar

export function towView(x, z, aspect, distance, up = WATCH.up, around = WATCH.around) {
    const target = new THREE.Vector3(x, 1, z), fit = aspect < 1.25 ? 1.25 / aspect : 1;
    return { target, from: new THREE.Vector3().setFromSphericalCoords(distance * fit, Math.PI / 2 - up, around).add(target) };
}

const ICONS = { pause: 'M7 5h3v14H7zM14 5h3v14h-3z', play: 'M8 5l11 7-11 7z', again: 'M12 5V2L7 6.5 12 11V8a5 5 0 1 1-5 5H4a8 8 0 1 0 8-8z' };
const ACTIONS = { pause: 'Pause', play: 'Play', again: 'Play again' };
/** Shows on a round button what a press will do: pause, play or again. */
export function showAction(button, action) {
    if (button.dataset.action === action) return;
    button.dataset.action = action;
    button.setAttribute('aria-label', ACTIONS[action]);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICONS[action]}"/></svg>`;
}

export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const lineMaterial = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
export const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
/** Ground-colored body that hides the lines behind it, with a rim of light where it curves away. */
export function bodyMaterial(color, rim, fill = 0.02) {
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vP;')
            .replace('#include <fog_vertex>', '#include <fog_vertex>\nvN = normalMatrix * normal; vP = mvPosition.xyz;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vP;')
            .replace('#include <color_fragment>', `float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vP))), 3.2) * ${rim.toFixed(2)};
                diffuseColor.rgb = mix(${glsl(INK.ground)}, diffuse, ${fill.toFixed(2)} + rim);`);
    };
    material.customProgramCacheKey = () => `rim${rim}-${fill}`;
    return material;
}
const AROUND = 16;      // copies of the aircraft, each moved a little to another side, that together make its outline
/** One unbroken line of an even width around everything drawn with `inside` (a body material), and nothing within it. */
export function createContour(geometry, look) {
    const contour = new THREE.InstancedMesh(geometry, look, AROUND);
    for (let i = 0; i < AROUND; i++) contour.setMatrixAt(i, new THREE.Matrix4());
    contour.frustumCulled = false;
    contour.renderOrder = 1;
    return contour;
}
export function contourMaterial(inside, color, opacity, screen, width = 1.6) {
    // The body marks its place in the picture; the contour is only drawn outside that, and only once.
    Object.assign(inside, { stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp });
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp });
    material.onBeforeCompile = shader => {
        shader.uniforms.screen = screen;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 screen;')
            .replace('#include <project_vertex>', `#include <project_vertex>
                float side = float(gl_InstanceID) * ${(2 * Math.PI / AROUND).toFixed(5)};
                gl_Position.xy += vec2(cos(side), sin(side)) * ${(2 * width).toFixed(2)} / screen * gl_Position.w;`);
    };
    return material;
}
function glsl(hex) { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; }
/** A solid drawn as its hard edges. */
export function drawn(geometry, body, line, angle = 25, edges = new THREE.EdgesGeometry(geometry, angle)) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, body), new THREE.LineSegments(edges, line));
    return group;
}

const DRIVE = { x: 0.42, z: 0, radius: 0.19, width: 0.13 }, STEER = { x: 0.35, z: 1.08, radius: 0.12, width: 0.08 };     // meters
/** The body's outline seen from above, grown by d: rounded, and narrower at the front. */
function deck(d = 0) {
    const back = 0.3 - d, front = 1.32 + d, wide = 0.35 + d, slim = 0.27 + d, r = 0.13 + d, shape = new THREE.Shape();
    shape.moveTo(-wide + 0.05, back); shape.lineTo(wide - 0.05, back); shape.quadraticCurveTo(wide, back, wide, back + 0.05);
    shape.lineTo(wide, 0.72); shape.bezierCurveTo(wide, 0.86, slim, 0.8, slim, 0.94);
    shape.lineTo(slim, front - r); shape.quadraticCurveTo(slim, front, slim - r, front);
    shape.lineTo(r - slim, front); shape.quadraticCurveTo(-slim, front, -slim, front - r);
    shape.lineTo(-slim, 0.94); shape.bezierCurveTo(-slim, 0.8, -wide, 0.86, -wide, 0.72);
    shape.lineTo(-wide, back + 0.05); shape.quadraticCurveTo(-wide, back, -wide + 0.05, back);
    return shape;
}
/** A tire with rounded shoulders, standing on the floor and rolling along z. */
function tire(radius, width) {
    const half = width / 2, shoulder = width * 0.28;
    const profile = [[radius * 0.55, -half], [radius - shoulder, -half], [radius, shoulder - half], [radius, half - shoulder], [radius - shoulder, half], [radius * 0.55, half]];
    return new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 36).rotateZ(Math.PI / 2);
}

/** What a solid tug is made of. The surroundings give its paint and metal something to reflect: a dark room with two long lamps. */
export function tugPaint(renderer) {
    const room = new THREE.Scene(), generator = new THREE.PMREMGenerator(renderer);
    room.background = new THREE.Color(0x1a2733);
    for (const [x, y, z, w, d, strength] of [[-3, 5, 2, 1.6, 9, 14], [4, 5, 0, 1.6, 9, 9], [0, 1.5, 8, 7, 0.8, 5]]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(strength) }));
        lamp.position.set(x, y, z);
        room.add(lamp);
    }
    const envMap = generator.fromScene(room, 0.03).texture;
    generator.dispose();
    const solid = (color, roughness, metalness = 0, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, envMap, side: THREE.DoubleSide, ...more });
    const light = color => new THREE.MeshBasicMaterial({ color, toneMapped: false });
    return { body: solid(0xb3bcc3, 0.42, 0, { clearcoat: 0.8, clearcoatRoughness: 0.2 }), trim: solid(0x2a3138, 0.6), rubber: solid(0x15181b, 0.92), metal: solid(0xb4bcc2, 0.3, 1), module: solid(0x10161c, 0.35, 0.2, { clearcoat: 1 }),
        stop: solid(0xd3261f, 0.35, 0, { clearcoat: 1 }), lamp: light(INK.link), head: light(0xf3f8ff), edge: 0.16 };
}
/** The same tug as a line drawing. */
const DRAWN = () => ({ body: bodyMaterial(INK.line, 0.3), trim: bodyMaterial(INK.line, 0.3), rubber: bodyMaterial(INK.line, 0.12), metal: bodyMaterial(INK.line, 0.3), module: bodyMaterial(INK.line, 0.3),
    stop: bodyMaterial(INK.stop, 1), lamp: bodyMaterial(INK.link, 1), head: bodyMaterial(INK.line, 0.3), edge: 1 });

const tugEdges = [];      // every tug is built of the same parts in the same order, so their edges are found once
/** A made-up low tug of a realistic size, on purpose unlike any make: nose wheel at the origin, front pointing away from the aircraft (+z). */
export function createTug(paint = DRAWN()) {
    const { body, trim, rubber, metal, edge } = paint;
    const tugLine = lineMaterial(INK.bright, edge), detail = lineMaterial(INK.line, 0.7 * edge), lamp = lineMaterial(INK.link), lampBody = paint.lamp, green = lineMaterial(INK.link, edge < 1 ? 0.5 : 1);
    const tug = new THREE.Group();
    let part = 0;
    const add = (geometry, x, y, z, material = body, line = detail) => {
        const item = drawn(geometry, material, line, 25, tugEdges[part++] ??= new THREE.EdgesGeometry(geometry, 25));
        item.position.set(x, y, z);
        tug.add(item);
        return item;
    };
    const across = item => { item.rotation.z = Math.PI / 2; return item; };
    /** A rounded part of the body between two heights, with its upper and lower edge drawn. */
    const block = (d, from, to, material = body, line = tugLine) => {
        const bevel = Math.min(0.03, (to - from) / 3), shape = deck(d - bevel);
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: to - from - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 20 }).rotateX(Math.PI / 2);
        const item = new THREE.Mesh(geometry, material);
        item.position.y = to - bevel;
        tug.add(item);
        for (const [grow, y] of [[-bevel, to], [0, to - bevel], [0, from + bevel]]) {
            tug.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(deck(d + grow).getPoints(20).map(p => v3(p.x, y, p.y))), line));
        }
    };
    block(0.006, 0.1, 0.19, trim, detail);         // bumper
    block(0, 0.18, 0.31);
    block(0.008, 0.19, 0.208, lampBody, lamp);     // a light all the way around shows what the tug is doing
    block(-0.07, 0.29, 0.35, body, detail);
    // Battery cover with its louvers and a grab handle, and the head lamps.
    add(new THREE.BoxGeometry(0.36, 0.012, 0.26), 0, 0.352, 0.7, trim);
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.28, 0.012, 0.016), 0, 0.362, 0.62 + i * 0.038, metal);
    for (const s of [-1, 1]) {
        across(add(new THREE.CapsuleGeometry(0.026, 0.05, 6, 16), s * 0.16, 0.245, 1.318, paint.head));
        add(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10), s * 0.12, 0.37, 1.18, metal);
    }
    across(add(new THREE.CylinderGeometry(0.01, 0.01, 0.26, 12), 0, 0.395, 1.18, metal));
    // The fork around the nose wheel, with the rollers that hold it and the strap's winch.
    for (const s of [-1, 1]) {
        add(new THREE.BoxGeometry(0.07, 0.09, 0.62), s * 0.25, 0.17, 0.1, trim);
        for (const z of [-0.12, 0.1, 0.32]) across(add(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6), s * 0.292, 0.17, z, metal));
    }
    for (const z of [-0.19, 0.2]) across(add(new THREE.CylinderGeometry(0.03, 0.03, 0.44, 20), 0, 0.15, z, metal));
    across(add(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 24), 0, 0.37, 0.36, metal));
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.02, 0.1, 0.12), s * 0.12, 0.36, 0.36, trim);
    for (const { x, z, radius, width } of [DRIVE, STEER]) for (const s of [-1, 1]) {
        add(tire(radius, width), s * x, radius, z, rubber);
        // Tread grooves.
        for (const o of [-0.17, 0, 0.17]) {
            const groove = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.001, 0.004, 6, 48).rotateY(Math.PI / 2), trim);
            groove.position.set(s * x + o * width, radius, z);
            tug.add(groove);
        }
        across(add(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.8, 36), s * x, radius, z, metal, tugLine));
        across(add(new THREE.CylinderGeometry(radius * 0.2, radius * 0.24, width * 1.02, 24), s * x, radius, z, trim));
        for (let i = 0; i < 5; i++) {
            const a = i / 5 * Math.PI * 2, r = radius * 0.36;
            across(add(new THREE.CylinderGeometry(radius * 0.06, radius * 0.06, width * 0.92, 6), s * x, radius + Math.cos(a) * r, z + Math.sin(a) * r, trim));
        }
    }
    // Mudguards over the drive wheels.
    const { x, z, radius, width } = DRIVE, inner = radius + 0.025, outer = inner + 0.02, guard = new THREE.Shape();
    guard.absarc(0, 0, outer, 0.15, Math.PI - 0.5, false);
    guard.absarc(0, 0, inner, Math.PI - 0.5, 0.15, true);
    for (const s of [-1, 1]) add(new THREE.ExtrudeGeometry(guard, { depth: width + 0.02, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, -(width + 0.02) / 2).rotateY(-Math.PI / 2), s * x, radius, z, body, tugLine);
    // Stop button on its collar.
    add(new THREE.CylinderGeometry(0.06, 0.066, 0.02, 28), 0.2, 0.36, 0.5, trim);
    add(new THREE.CylinderGeometry(0.045, 0.036, 0.04, 28), 0.2, 0.39, 0.5, paint.stop, lineMaterial(INK.stop, edge));
    // The added sensor module: a box with two lenses on a plate, its laser on top and its cable to the tug.
    add(new THREE.BoxGeometry(0.3, 0.014, 0.24), 0, 0.356, MODULE, metal);
    add(new THREE.BoxGeometry(0.22, 0.075, 0.17), 0, 0.4, MODULE, paint.module, green);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 24).rotateX(Math.PI / 2), s * 0.06, 0.4, MODULE + 0.088, metal, green);
    add(new THREE.CylinderGeometry(0.052, 0.056, 0.02, 32), 0, LASER_HEIGHT + 0.026, MODULE, metal);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.028, 32), 0, LASER_HEIGHT + 0.05, MODULE, lampBody, lamp);
    add(new THREE.CylinderGeometry(0.044, 0.052, 0.022, 32), 0, LASER_HEIGHT + 0.075, MODULE, paint.module);
    const cable = new THREE.CatmullRomCurve3([v3(-0.1, 0.39, MODULE - 0.08), v3(-0.16, 0.375, MODULE - 0.14), v3(-0.2, 0.365, 0.72), v3(-0.19, 0.345, 0.6)]);
    tug.add(new THREE.Mesh(new THREE.TubeGeometry(cable, 24, 0.008, 8), rubber));
    return { tug, lamp, lampBody };
}

/** A step ladder, taller than a low wing. */
export function createLadder(color) {
    const root = new THREE.Group(), pairs = [], top = 2.1;
    for (const x of [-0.25, 0.25]) pairs.push(v3(x, 0, -0.45), v3(x * 0.7, top, 0), v3(x, 0, 0.45), v3(x * 0.7, top, 0));
    for (let i = 1; i <= 6; i++) { const f = i / 6, x = 0.25 * (1 - 0.3 * f); pairs.push(v3(-x, top * f, -0.45 * (1 - f)), v3(x, top * f, -0.45 * (1 - f))); }
    root.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs), lineMaterial(color)));
    for (let i = 0; i < pairs.length; i += 2) {
        const dir = pairs[i + 1].clone().sub(pairs[i]), rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, dir.length(), 8), bodyMaterial(color, 1));
        rail.position.copy(pairs[i]).addScaledVector(dir, 0.5);
        rail.quaternion.setFromUnitVectors(v3(0, 1, 0), dir.normalize());
        root.add(rail);
    }
    return root;
}

/** An aircraft's outline as a closed line on the floor, in aircraft coordinates. */
export function createOutline(outline, color, opacity) {
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline.map(([u, n]) => v3(u, 0.08, n))), lineMaterial(color, opacity));
}

/** A standing figure facing along z, in meters. */
export function createPerson(color) {
    const root = new THREE.Group(), body = bodyMaterial(color, 1);
    const limb = (a, b, r) => {
        const dir = b.clone().sub(a), mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, dir.length(), 4, 10), body);
        mesh.position.copy(a).addScaledVector(dir, 0.5);
        mesh.quaternion.setFromUnitVectors(v3(0, 1, 0), dir.normalize());
        root.add(mesh);
    };
    limb(v3(0, 0.85, 0), v3(0, 1.35, 0), 0.13);
    for (const s of [-1, 1]) { limb(v3(s * 0.08, 0.85, 0), v3(s * 0.15, 0.08, 0), 0.06); limb(v3(s * 0.17, 1.4, 0), v3(s * 0.3, 0.9, 0.05), 0.045); }
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), body);
    head.position.y = 1.72;
    root.add(head);
    return { root, body };
}

const SLOW_FRAME = 0.028, FRAMES_JUDGED = 40;    // seconds, frames
/** Notices when drawing cannot keep up. isSlow(dt) is called for every frame and is true once each time it falls behind. */
export function createPace() {
    let total = 0, count = 0;
    return {
        isSlow(dt) {
            if (dt <= 0) return false;
            total += dt;
            if (++count < FRAMES_JUDGED) return false;
            const slow = total / count > SLOW_FRAME;
            total = count = 0;
            return slow;
        }
    };
}
/** Draws with fewer pixels, down to one for each CSS pixel. */
export function lighten(renderer) { renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.75)); }
