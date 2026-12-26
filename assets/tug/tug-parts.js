/* What the tug page's two 3D scenes draw with: colors, line and body materials, the tug and people. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';

export const INK = { ground: 0x071424, line: 0x9fbdd0, faint: 0x35546b, bright: 0xffffff, link: 0x6ee7c8, view: 0x5aa9ff, stop: 0xff5a5a, near: 0xffc04d, person: 0xffc27a };
export const MODULE = 0.98;                    // the tug's sensor module, meters from the nose wheel
export const LASER_HEIGHT = 0.42;              // low enough to pass under wings and find wheels and legs
/** The one way a tow is watched, in the recording and in the simulation: from in front of the tug, moving along with it. */
const FOLLOW_FROM = [0.75, 0.55, 1], FOLLOW_DISTANCE = 13;
/** How far the picture is moved aside for the text, as a share of the screen: beside it on a wide one, above it on a phone. */
export const ASIDE = { wide: 0.12, narrow: 0.14 };
export function followView(x, z, aspect) {
    const target = new THREE.Vector3(x, 1, z), fit = aspect < 1.25 ? 1.25 / aspect : 1;
    return { target, from: new THREE.Vector3(...FOLLOW_FROM).setLength(FOLLOW_DISTANCE * fit).add(target) };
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
export function bodyMaterial(color, rim) {
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vP;')
            .replace('#include <fog_vertex>', '#include <fog_vertex>\nvN = normalMatrix * normal; vP = mvPosition.xyz;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vP;')
            .replace('#include <color_fragment>', `float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vP))), 3.2) * ${rim.toFixed(2)};
                diffuseColor.rgb = mix(${glsl(INK.ground)}, diffuse, 0.02 + rim);`);
    };
    material.customProgramCacheKey = () => `rim${rim}`;
    return material;
}
function glsl(hex) { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; }
/** A solid drawn as its hard edges. */
export function drawn(geometry, body, line, angle = 25) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, body), new THREE.LineSegments(new THREE.EdgesGeometry(geometry, angle), line));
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

/** A made-up low tug of a realistic size, on purpose unlike any make: nose wheel at the origin, front pointing away from the aircraft (+z). */
export function createTug(tugBody = bodyMaterial(INK.line, 0.3), dark = bodyMaterial(INK.line, 0.12)) {
    const tugLine = lineMaterial(INK.bright), detail = lineMaterial(INK.line, 0.7), lamp = lineMaterial(INK.link), lampBody = bodyMaterial(INK.link, 1);
    const tug = new THREE.Group();
    const add = (geometry, x, y, z, line = tugLine, body = tugBody) => {
        const item = drawn(geometry, body, line);
        item.position.set(x, y, z);
        tug.add(item);
        return item;
    };
    /** A rounded part of the body between two heights, with its upper and lower edge drawn. */
    const block = (d, from, to, line = tugLine, body = tugBody) => {
        const bevel = Math.min(0.03, (to - from) / 3), shape = deck(d - bevel);
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: to - from - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 12 }).rotateX(Math.PI / 2);
        const item = new THREE.Mesh(geometry, body);
        item.position.y = to - bevel;
        tug.add(item);
        for (const [grow, y] of [[-bevel, to], [0, to - bevel], [0, from + bevel]]) {
            const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(deck(d + grow).getPoints(12).map(p => v3(p.x, y, p.y))), line);
            tug.add(edge);
        }
    };
    block(0, 0.12, 0.3);
    block(0.008, 0.19, 0.215, lamp, lampBody);     // a light all the way around shows what the tug is doing
    block(-0.07, 0.29, 0.35, detail);
    // The fork around the nose wheel, with the plate the wheel rests on.
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.07, 0.09, 0.62), s * 0.25, 0.17, 0.1, detail);
    for (const z of [-0.19, 0.2]) add(new THREE.BoxGeometry(0.44, 0.05, 0.05), 0, 0.15, z, detail, dark);
    for (const { x, z, radius, width } of [DRIVE, STEER]) for (const s of [-1, 1]) {
        add(tire(radius, width), s * x, radius, z, detail, dark);
        const hub = add(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 0.8, 28), s * x, radius, z);
        hub.rotation.z = Math.PI / 2;
        for (let i = 0; i < 5; i++) {
            const a = i / 5 * Math.PI * 2, r = radius * 0.32;
            add(new THREE.CylinderGeometry(radius * 0.07, radius * 0.07, width * 0.9, 10), s * x, radius + Math.cos(a) * r, z + Math.sin(a) * r, detail, dark).rotation.z = Math.PI / 2;
        }
    }
    // Mudguards over the drive wheels.
    const { x, z, radius, width } = DRIVE, inner = radius + 0.025, outer = inner + 0.02, guard = new THREE.Shape();
    guard.absarc(0, 0, outer, 0.15, Math.PI - 0.5, false);
    guard.absarc(0, 0, inner, Math.PI - 0.5, 0.15, true);
    for (const s of [-1, 1]) add(new THREE.ExtrudeGeometry(guard, { depth: width + 0.02, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -(width + 0.02) / 2).rotateY(-Math.PI / 2), s * x, radius, z);
    // On top: stop button, sensor module and its laser.
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 20), 0, 0.37, 0.52, lineMaterial(INK.stop), bodyMaterial(INK.stop, 1));
    add(new THREE.BoxGeometry(0.24, 0.1, 0.2), 0, 0.36, MODULE, lineMaterial(INK.link));
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 28), 0, LASER_HEIGHT + 0.02, MODULE, lineMaterial(INK.link), bodyMaterial(INK.link, 0.9));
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

const FT = 3.28084;
/** How close is close: under 1 m it is drawn in amber, under the 2 ft every plan keeps in red. */
export const gapColor = gap => gap < 0.55 ? INK.stop : gap < 1 ? INK.near : INK.link;
export const feet = meters => `${(meters * FT).toFixed(meters * FT < 10 ? 1 : 0)} ft`;
/** A measured gap: a line between two points with a dot on each end. */
export function createGapLine(scene) {
    const geometry = new THREE.BufferGeometry().setFromPoints([v3(0, 0, 0), v3(0, 0, 0)]);
    const line = new THREE.Line(geometry, lineMaterial(INK.link)), dots = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, transparent: true, depthTest: false, fog: false }));
    line.material.depthTest = false;
    line.renderOrder = dots.renderOrder = 5;
    line.frustumCulled = dots.frustumCulled = false;
    scene.add(line, dots);
    const middle = v3(0, 0, 0);
    return { middle, set(visible, gap, a, b, opacity = 1) {
        line.visible = dots.visible = visible;
        if (!visible) return;
        geometry.attributes.position.setXYZ(0, a.x, a.y, a.z);
        geometry.attributes.position.setXYZ(1, b.x, b.y, b.z);
        geometry.attributes.position.needsUpdate = true;
        middle.copy(a).lerp(b, 0.5);
        for (const { material } of [line, dots]) { material.color.setHex(gapColor(gap)); material.opacity = opacity; }
    } };
}
/** The safety zone around an aircraft, as a closed line on the floor in aircraft coordinates. */
export function createZone(outline, color, opacity) {
    const zone = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline.map(([u, n]) => v3(u, 0.08, n))), lineMaterial(color, opacity));
    return zone;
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
