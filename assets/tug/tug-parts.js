/* What the tug page's two 3D scenes draw with: colors, line and body materials, the tug and people. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';

export const INK = { ground: 0x071424, line: 0x9fbdd0, faint: 0x35546b, bright: 0xffffff, link: 0x6ee7c8, view: 0x5aa9ff, stop: 0xff5a5a, near: 0xffc04d, person: 0xffc27a };
export const MODULE = 0.98;                    // the tug's sensor module, meters from the nose wheel
export const LASER_HEIGHT = 0.42;              // low enough to pass under wings and find wheels and legs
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

const HALF_WIDTH = 0.45, FRONT = 1.35, BACK = -0.3, SLOT = 0.19, SLOT_END = 0.3;     // meters; the slot takes the nose wheel
/** The tug's outline seen from above, grown or shrunk by d: a rounded plate with a slot for the nose wheel. */
function plate(d = 0) {
    const w = HALF_WIDTH + d, front = FRONT + d, back = BACK - d, slot = SLOT - d, end = SLOT_END + d, r = 0.4 + d, c = 0.1, shape = new THREE.Shape();
    shape.moveTo(slot, back); shape.lineTo(w - c, back); shape.quadraticCurveTo(w, back, w, back + c);
    shape.lineTo(w, front - r); shape.quadraticCurveTo(w, front, w - r, front);
    shape.lineTo(r - w, front); shape.quadraticCurveTo(-w, front, -w, front - r);
    shape.lineTo(-w, back + c); shape.quadraticCurveTo(-w, back, c - w, back); shape.lineTo(-slot, back);
    shape.lineTo(-slot, end); shape.lineTo(slot, end); shape.closePath();
    return shape;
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
    /** A layer of the body, from one height to another. */
    const layer = (d, from, to, line, body) => add(new THREE.ExtrudeGeometry(plate(d), { depth: to - from, bevelEnabled: false, curveSegments: 10 }).rotateX(Math.PI / 2), 0, to, 0, line, body);
    layer(-0.04, 0.05, 0.12, detail, dark);
    layer(0, 0.12, 0.19);
    layer(-0.012, 0.19, 0.215, lamp, lampBody);     // a light all the way around shows what the tug is doing
    layer(0, 0.215, 0.28);
    // The arms that hold the nose wheel, and the drive wheels under the plate.
    for (const z of [-0.2, 0.2]) add(new THREE.BoxGeometry(0.36, 0.06, 0.06), 0, 0.12, z, detail, dark);
    for (const x of [-0.34, 0.34]) for (const z of [0.05, 1]) add(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 20), x, 0.09, z, detail, dark).rotation.z = Math.PI / 2;
    // On top: stop button, sensor module and its laser.
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 20), 0, 0.3, 0.55, lineMaterial(INK.stop), bodyMaterial(INK.stop, 1));
    add(new THREE.BoxGeometry(0.24, 0.1, 0.2), 0, 0.33, MODULE, lineMaterial(INK.link));
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 28), 0, LASER_HEIGHT, MODULE, lineMaterial(INK.link), bodyMaterial(INK.link, 0.9));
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
