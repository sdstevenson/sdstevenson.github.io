/* A real hangar in 3D: the recorded pictures of its six ceiling cameras wrapped over the floor and the aircraft, with the
   self-driving tug, the cameras' views and the collision check drawn on top. The view follows the tug by itself.
   createRealHangar(host, panel, onLost) -> { load(), show(amount, atRest) }
   host is the element it draws in. panel holds the [data-play] button.
   onLost(true) says that the browser took the graphics memory away, onLost(false) that it is back. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';
import { GLTFLoader } from '../hangar3d/lib/three/examples/jsm/loaders/GLTFLoader.js';
import { applyAircraftPose } from '../hangar3d/js/HangarGeometry.js';
import { ASIDE, INK, MODULE, bodyMaterial, createGapLine, createPace, createTug, createZone, drawn, feet, followView, lighten, lineMaterial, showAction, v3 } from './tug-parts.js?v=20261227-37';
import { ahead } from './tug-sim.js?v=20261227-37';
import { OCCLUDER_LAYER, createCameraWrap } from './camera-wrap.js?v=20261227-37';

const file = path => new URL(path, import.meta.url).href;
const PAINT = ['#c4511d', '#3d5f80', '#e9e9e6', '#4d6570', '#b3121d'];     // four parked aircraft, then the moving one
const WING = '#ece7dc', WING_FROM = 0.75;       // beyond this distance from the center line an aircraft is wing-colored
const NOSE_GEAR = 3.18;                         // meters from the SR22's center to its nose wheel
const EAVES = 7.6, RIDGE = 9.25, WALL_HEIGHT = 3.4, DOOR = { from: 0.3, to: 20, height: 7 };
const APRON = 0.5, LIFT = 0.02;
const WING_HEIGHT = 1;                           // meters
const GAP_SHOWN = 3;                             // meters; aircraft farther away than this are not measured on screen
const WIDE = 1100;                               // pixels; from here on the text sits beside the picture

const OVERLAY = `<span class="tugstory_label" data-label="tug" aria-hidden="true"><b>Drawn-in tug, June 2027</b></span>
    <span class="tugstory_label is-hit" data-label="hit" aria-hidden="true"><b>Wing would hit if the tow went straight</b></span>
    <span class="tugstory_label is-measure" data-label="gap" aria-hidden="true"><b></b></span>`;

export async function createRealHangar(host, panel, onLost) {
    const response = await fetch(file('real/hangar.json?v=20261227-37'));
    if (!response.ok) throw new Error('Hangar data could not be loaded.');
    const data = await response.json(), [x0, z0, x1, z1] = data.room, mid = (x0 + x1) / 2;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    // The distance maps need this; without it the still picture stays.
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('No float render targets.');
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(INK.ground);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7885, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-8, 20, 14);
    scene.add(sun);
    const wrap = createCameraWrap(renderer, scene, data.cameras, file('real/mask.png'));

    host.innerHTML = OVERLAY;
    host.prepend(renderer.domElement);

    // ---- the recording ----
    // Its first picture is a file of its own: phones load no video ahead, and in low power mode they do not play one by themselves.
    const first = await new THREE.TextureLoader().loadAsync(file('real/cameras.jpg'));
    first.generateMipmaps = false;
    first.minFilter = THREE.LinearFilter;
    wrap.uniforms.wrapPicture.value = first;
    wrap.eyes.forEach(eye => { eye.w = 1; });
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', className: 'realhangar_video' });
    video.setAttribute('aria-hidden', 'true');
    const picture = new THREE.VideoTexture(video);
    picture.colorSpace = THREE.NoColorSpace;
    picture.generateMipmaps = false;
    video.addEventListener('timeupdate', () => { if (video.currentTime > 0 && picture.version > 0) wrap.uniforms.wrapPicture.value = picture; });

    // ---- floor, walls and the building's frame ----
    const surface = (width, height, place, kind = 'surface') => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), wrap.install(new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }), kind));
        place(mesh);
        scene.add(mesh);
    };
    const width = x1 - x0, depth = z1 - z0, center = z0 + depth / 2;
    surface(width, depth + APRON, m => { m.rotation.x = -Math.PI / 2; m.position.set(mid, LIFT, center + APRON / 2); }, 'floor');
    surface(depth, WALL_HEIGHT, m => { m.rotation.y = Math.PI / 2; m.position.set(x0, WALL_HEIGHT / 2, center); });
    surface(depth, WALL_HEIGHT, m => { m.rotation.y = -Math.PI / 2; m.position.set(x1, WALL_HEIGHT / 2, center); });
    const lines = (pairs, color, opacity) => {
        const drawing = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs), lineMaterial(color, opacity));
        scene.add(drawing);
        return drawing;
    };
    const frame = [], grid = [];
    for (let i = 0; i < 5; i++) {
        const z = z0 + depth * i / 4, ribs = [v3(x0, 0, z), v3(x0, EAVES, z), v3(mid, RIDGE, z), v3(x1, EAVES, z), v3(x1, 0, z)];
        for (let j = 1; j < ribs.length; j++) frame.push(ribs[j - 1], ribs[j]);
    }
    for (const [x, y] of [[x0, 0], [x0, EAVES], [mid, RIDGE], [x1, EAVES], [x1, 0]]) frame.push(v3(x, y, z0), v3(x, y, z1));
    frame.push(v3(DOOR.from, 0, z1), v3(DOOR.from, DOOR.height, z1), v3(DOOR.from, DOOR.height, z1), v3(DOOR.to, DOOR.height, z1), v3(DOOR.to, DOOR.height, z1), v3(DOOR.to, 0, z1));
    for (let x = Math.ceil(x0) - 8; x <= x1 + 8; x += 2) grid.push(v3(x, 0, z0 - 8), v3(x, 0, z1 + 8));
    for (let z = Math.ceil(z0) - 8; z <= z1 + 8; z += 2) grid.push(v3(x0 - 8, 0, z), v3(x1 + 8, 0, z));
    lines(frame, INK.line, 0.4);
    lines(grid, INK.faint, 0.25);

    // ---- aircraft: painted by the cameras, plain colors where no camera looks ----
    const gltf = await new GLTFLoader().loadAsync(file('../hangar3d/models/cirrus_sr22.glb'));
    let shape;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(node => { if (node.isMesh) shape = node.geometry.clone().applyMatrix4(node.matrixWorld); });
    const aircraft = PAINT.map(paint => {
        const geometry = shape.clone(), at = geometry.attributes.position, colors = new Float32Array(at.count * 3), body = new THREE.Color(paint), wing = new THREE.Color(WING);
        for (let i = 0; i < at.count; i++) (Math.abs(at.getX(i)) > WING_FROM ? wing : body).toArray(colors, i * 3);
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        const mesh = new THREE.Mesh(geometry, wrap.install(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide }), 'aircraft'));
        mesh.layers.enable(OCCLUDER_LAYER);
        scene.add(mesh);
        return mesh;
    });
    data.parked.forEach(([x, y, theta], i) => applyAircraftPose(aircraft[i], { x, y, theta }));
    const mover = aircraft[aircraft.length - 1];

    // ---- ceiling cameras, and what each one sees ----
    const boxBody = bodyMaterial(INK.view, 0.9), boxLine = lineMaterial(INK.bright);
    const eyes = data.cameras.map(({ at }) => v3(...at));
    const views = new THREE.Group();
    scene.add(views);
    eyes.forEach((eye, i) => {
        const box = drawn(new THREE.BoxGeometry(0.45, 0.3, 0.45), boxBody, boxLine);
        box.position.copy(eye);
        scene.add(box);
        // The corners of the middle of the camera's picture, followed down to the floor.
        const inverse = new THREE.Matrix3().setFromMatrix4(wrap.uniforms.wrapView.value[i]);
        const e = wrap.uniforms.wrapView.value[i].elements;
        inverse.set(e[0], e[4], e[8], e[1], e[5], e[9], e[3], e[7], e[11]).invert();
        const foot = [[0.2, 0.17], [0.8, 0.17], [0.8, 0.83], [0.2, 0.83]].map(([u, v]) => {
            const ray = v3(u, v, 1).applyMatrix3(inverse), p = eye.clone().addScaledVector(ray, (eye.y - 0.05) / -ray.y);
            return p.set(THREE.MathUtils.clamp(p.x, x0, x1), p.y, THREE.MathUtils.clamp(p.z, z0, z1));
        });
        const faces = [], edges = [];
        foot.forEach((p, k) => { const next = foot[(k + 1) % 4]; faces.push(eye, p, next); edges.push(eye, p, p, next); });
        const haze = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(faces), new THREE.ShaderMaterial({
            uniforms: { color: { value: new THREE.Color(INK.view) }, top: { value: eye.y } },
            vertexShader: 'varying float h; uniform float top; void main() { h = position.y / top; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'varying float h; uniform vec3 color; void main() { gl_FragColor = vec4(color, 0.006 + 0.06 * h * h); }',
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        views.add(haze, new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), lineMaterial(INK.view, 0.16)));
    });
    const paintOf = color => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const { tug } = createTug(paintOf(0xe4e6e2), paintOf(0x23292f));
    scene.add(tug);

    // ---- the collision check: gaps to the nearest aircraft, and where the wing would touch if the aircraft kept rolling straight on ----
    const gapLine = createGapLine(scene);
    // The predicted contact is a red silhouette of the aircraft at wing height.
    const ghostLook = new THREE.MeshBasicMaterial({ color: INK.stop, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    const silhouette = new THREE.ShapeGeometry(new THREE.Shape(data.outline.map(([u, n]) => new THREE.Vector2(u, n)))).rotateX(Math.PI / 2);
    const ghost = new THREE.Group(), ghostEdge = createZone(data.outline, INK.stop, 0.9);
    ghost.add(new THREE.Mesh(silhouette, ghostLook), ghostEdge);
    const mark = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: INK.stop, transparent: true, depthTest: false }));
    mark.renderOrder = 6;
    scene.add(ghost, mark);
    let rollOn = data.hit[0][0], closest = null;     // closest: [gap, x, y, x, y, height], ends on the two aircraft
    function placeCheck(dt) {
        const at = Math.max(0, shown), [x, y, theta] = data.moving[at], [roll, hx, hy, height] = data.hit[at];
        closest = data.near[at].filter(([gap]) => gap < GAP_SHOWN).sort((a, b) => a[0] - b[0])[0] ?? null;
        gapLine.set(!!closest, closest?.[0], closest && v3(closest[1], closest[5], closest[2]), closest && v3(closest[3], closest[5], closest[4]));
        // It moves tail first, so straight on is away from the nose.
        rollOn += (roll - rollOn) * Math.min(1, dt * 4);
        applyAircraftPose(ghost, { ...ahead({ x, y }, theta, -rollOn), theta });
        ghost.position.y = WING_HEIGHT;
        mark.position.lerp(v3(hx, height, hy), mark.position.lengthSq() ? Math.min(1, dt * 4) : 1);
    }

    // ---- where the moving aircraft is in the picture that is shown ----
    let shown = -1, mediaTime = 0;
    const track = video.requestVideoFrameCallback ? (_now, { mediaTime: t }) => { mediaTime = t; video.requestVideoFrameCallback(track); } : null;
    if (track) video.requestVideoFrameCallback(track);
    function placeMover() {
        const at = Math.min(data.moving.length - 1, Math.max(0, Math.round((track ? mediaTime : video.currentTime) * data.fps)));
        if (at === shown) return;
        shown = at;
        const [x, y, theta] = data.moving[at], nose = ahead({ x, y }, theta, NOSE_GEAR);
        applyAircraftPose(mover, { x, y, theta });
        tug.position.set(nose.x, 0, nose.y);
        const { target, from } = followView(nose.x, nose.y, camera.aspect);
        camera.position.copy(from);
        camera.lookAt(target);
        tug.rotation.y = Math.PI + data.tug[at];     // the way the real tug points in the pictures
        scene.updateMatrixWorld();
        const front = tug.localToWorld(v3(0, 0, 1)).sub(tug.position);
        wrap.uniforms.wrapTug.value.set(tug.position.x, tug.position.z, front.x, front.z);
        wrap.updateDepth();
    }

    // ---- what is shown ----
    const play = panel.querySelector('[data-play]');
    let wanted = !still, settled = false;
    const showPlay = () => showAction(play, wanted ? 'pause' : video.ended ? 'again' : 'play');
    play.addEventListener('click', () => { wanted = !wanted; if (wanted) video.play().catch(() => { wanted = false; showPlay(); }); else video.pause(); showPlay(); });
    // It plays once by itself, then rests until Play is pressed.
    video.addEventListener('ended', () => { wanted = false; showPlay(); });
    showPlay();

    // The warning about the wing comes first: another label that would cover it is left out.
    const places = { hit: () => mark.position.clone(), tug: () => tug.localToWorld(v3(0, 0.6, MODULE)), gap: () => gapLine.middle.clone() };
    const labels = Object.entries(places).map(([name, at]) => ({ name, at, node: host.querySelector(`[data-label="${name}"]`) }));
    const gapLabel = labels[2].node;
    let last = 0, visible = false, raf = 0;
    const pace = createPace();
    function draw(now) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (pace.isSlow(dt)) { lighten(renderer); resize(); }
        placeMover();
        placeCheck(dt);
        if (closest) gapLabel.firstElementChild.textContent = `${feet(closest[0])} gap`;
        // On a wide screen no label runs under the text on the left.
        const left = host.clientWidth < WIDE ? -0.98 : -0.2;
        let hit = null;
        for (const { name, node, at } of labels) {
            const p = at().project(camera);
            let on = p.z < 1 && p.x > left && p.x < 0.98 && Math.abs(p.y) < 0.95 && (name !== 'gap' || !!closest);
            const wide = node.firstElementChild.offsetWidth, middle = name === 'hit' ? wide / 2 + 8 : 0;     // this one is centered on its point
            const x = Math.min(host.clientWidth - middle, Math.max(middle, (p.x + 1) / 2 * host.clientWidth));
            node.classList.toggle('is-left', !middle && x + wide + 16 > host.clientWidth);
            const y = (1 - p.y) / 2 * host.clientHeight;
            if (name === 'hit') hit = on ? { x, y, reach: wide / 2 } : null;
            else if (hit && on) on = Math.abs(y - hit.y) > 60 || x > hit.x + hit.reach || x + wide < hit.x - hit.reach;
            node.classList.toggle('is-shown', on);
            if (on) node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        }
        renderer.render(scene, camera);
        raf = visible ? requestAnimationFrame(draw) : 0;
    }
    function resize() {
        const w = host.clientWidth, h = host.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // The text sits on the left, or below on a phone, so the picture is moved the other way.
        const narrow = w < WIDE;
        camera.setViewOffset(w, h, narrow ? 0 : -w * ASIDE.wide, narrow ? h * ASIDE.narrow : 0, w, h);
        camera.updateProjectionMatrix();
        shown = -1;      // the view depends on the shape of the screen
    }
    resize();
    // Everything is made ready while it is still hidden, so the first pictures of the fade do not stutter.
    placeMover();
    placeCheck(1);
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    host.append(video);
    new ResizeObserver(() => { resize(); placeMover(); if (visible) renderer.render(scene, camera); }).observe(host);
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextlost', () => onLost(true));
    canvas.addEventListener('webglcontextrestored', () => { renderer.setClearColor(INK.ground); shown = -1; onLost(false); });
    return {
        /** Starts to fetch the recording. */
        load() { if (!video.src) video.src = file('real/cameras.mp4'); },
        /** amount: 0 hidden, 1 fully shown. The recording waits until the page is atRest. */
        show(amount, atRest) {
            const on = amount > 0.01;
            host.style.opacity = amount.toFixed(3);
            host.classList.toggle('is-shown', amount > 0.9);
            const rest = amount === 1 && atRest;
            if (rest !== settled) {
                settled = rest;
                if (rest && wanted) video.play().catch(() => { wanted = false; showPlay(); }); else video.pause();
            }
            if (on === visible) return;
            visible = on;
            if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(draw); }
        }
    };
}
