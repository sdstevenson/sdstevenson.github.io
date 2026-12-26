/* A real hangar in 3D: the recorded pictures of its six ceiling cameras wrapped over the floor and the aircraft, with the
   planned tug, the cameras' views, the tug's data link and the collision check drawn on top. Visitors turn and zoom it.
   createRealHangar(host, panel, onLost) -> { load(), show(amount, pull) }
   host is the element it draws in. panel holds the controls: [data-view] buttons and [data-play].
   onLost(true) says that the browser took the graphics memory away, onLost(false) that it is back. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';
import { GLTFLoader } from '../hangar3d/lib/three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from '../hangar3d/lib/three/examples/jsm/controls/OrbitControls.js';
import { applyAircraftPose } from '../hangar3d/js/HangarGeometry.js';
import { INK, MODULE, bodyMaterial, createGapLine, createPace, createTug, createZone, drawn, feet, lighten, lineMaterial, v3 } from './tug-parts.js?v=20261226-33';
import { ahead } from './tug-sim.js?v=20261226-33';
import { OCCLUDER_LAYER, createCameraWrap } from './camera-wrap.js?v=20261226-33';

const file = path => new URL(path, import.meta.url).href;
const PAINT = ['#c4511d', '#3d5f80', '#e9e9e6', '#4d6570', '#b3121d'];     // four parked aircraft, then the moving one
const WING = '#ece7dc', WING_FROM = 0.75;       // beyond this distance from the center line an aircraft is wing-colored
const NOSE_GEAR = 3.18;                         // meters from the SR22's center to its nose wheel
const EAVES = 7.6, RIDGE = 9.25, WALL_HEIGHT = 3.4, DOOR = { from: 0.3, to: 20, height: 7 };
const APRON = 0.5, LIFT = 0.02, LINK_POINTS = 40;
const WING_HEIGHT = 1;                           // meters
const GAP_SHOWN = 3;                             // meters; aircraft farther away than this are not measured on screen
const WIDE = 1100;                               // pixels; from here on the text sits beside the picture
const ZOOM_IN = 0.8;                             // how much closer the view is when it first appears
const ZOOM_STEP = 0.72, MOVE_SECONDS = 1.1;

const OVERLAY = `<span class="tugstory_label" data-label="tug" aria-hidden="true"><b>Simulated tug</b></span>
    <span class="tugstory_label is-hit" data-label="hit" aria-hidden="true"><b>Would touch if it went straight</b></span>
    <span class="tugstory_label" data-label="camera" aria-hidden="true"><b>Ceiling camera</b></span>
    <span class="tugstory_label" data-label="computer" aria-hidden="true"><b>Starlight computer</b></span>
    <div class="realhangar_zoom"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">&minus;</button></div>`;

export async function createRealHangar(host, panel, onLost) {
    const response = await fetch(file('real/hangar.json?v=20261226-33'));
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
    const frame = [], webbing = [], grid = [];
    for (let i = 0; i < 5; i++) {
        const z = z0 + depth * i / 4, ribs = [v3(x0, 0, z), v3(x0, EAVES, z), v3(mid, RIDGE, z), v3(x1, EAVES, z), v3(x1, 0, z)];
        for (let j = 1; j < ribs.length; j++) frame.push(ribs[j - 1], ribs[j]);
        const top = x => EAVES + (RIDGE - EAVES) * (1 - Math.abs(x - mid) / (mid - x0));
        for (let j = 0; j < 10; j++) {
            const a = x0 + width * j / 10, b = x0 + width * (j + 1) / 10, c = (a + b) / 2;
            webbing.push(v3(a, EAVES, z), v3(b, EAVES, z), v3(a, EAVES, z), v3(c, top(c), z), v3(c, top(c), z), v3(b, EAVES, z));
        }
    }
    for (const [x, y] of [[x0, 0], [x0, EAVES], [mid, RIDGE], [x1, EAVES], [x1, 0]]) frame.push(v3(x, y, z0), v3(x, y, z1));
    frame.push(v3(DOOR.from, 0, z1), v3(DOOR.from, DOOR.height, z1), v3(DOOR.from, DOOR.height, z1), v3(DOOR.to, DOOR.height, z1), v3(DOOR.to, DOOR.height, z1), v3(DOOR.to, 0, z1));
    for (let x = Math.ceil(x0) - 8; x <= x1 + 8; x += 2) grid.push(v3(x, 0, z0 - 8), v3(x, 0, z1 + 8));
    for (let z = Math.ceil(z0) - 8; z <= z1 + 8; z += 2) grid.push(v3(x0 - 8, 0, z), v3(x1 + 8, 0, z));
    lines(frame, INK.line, 0.6);
    lines(webbing, INK.faint, 0.5);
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

    // ---- ceiling cameras, what each one sees, and the tug's data link ----
    const boxBody = bodyMaterial(INK.view, 0.9), boxLine = lineMaterial(INK.bright);
    const eyes = data.cameras.map(({ at }) => v3(...at));
    const views = new THREE.Group(), computer = v3(x0 + 0.4, 1.5, 2);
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
    const computerBox = drawn(new THREE.BoxGeometry(0.5, 1.5, 1.1), bodyMaterial(INK.link, 0.4), lineMaterial(INK.link));
    computerBox.position.copy(computer);
    scene.add(computerBox);
    const paintOf = color => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const { tug } = createTug(paintOf(0xe4e6e2), paintOf(0x23292f)), tugLink = createLink(v3(0, 0, 0), 4);
    scene.add(tug);

    function createLink(from, lift) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: LINK_POINTS + 1 }, () => from)), lineMaterial(INK.link, 0.6));
        line.frustumCulled = false;
        scene.add(line);
        let path;
        const place = at => {
            path = new THREE.QuadraticBezierCurve3(at.clone(), at.clone().lerp(computer, 0.5).setY(Math.max(at.y, computer.y) + lift), computer.clone());
            path.getPoints(LINK_POINTS).forEach((p, i) => line.geometry.attributes.position.setXYZ(i, p.x, p.y, p.z));
            line.geometry.attributes.position.needsUpdate = true;
        };
        place(from);
        return { place };
    }

    // ---- the collision check: gaps to the nearest aircraft, and where the wing would touch if the aircraft kept rolling straight on ----
    const zoneAround = ([x, y, theta], color, opacity) => { const zone = createZone(data.zone, color, opacity); applyAircraftPose(zone, { x, y, theta }); scene.add(zone); return zone; };
    const parkedZones = data.parked.map(pose => zoneAround(pose, INK.link, 0.55)), moverZone = zoneAround(data.moving[0], INK.link, 0.95);
    const gapLines = data.parked.map(() => createGapLine(scene));
    // The predicted contact is a red silhouette of the aircraft at wing height.
    const ghostLook = new THREE.MeshBasicMaterial({ color: INK.stop, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    const silhouette = new THREE.ShapeGeometry(new THREE.Shape(data.outline.map(([u, n]) => new THREE.Vector2(u, n)))).rotateX(Math.PI / 2);
    const ghost = new THREE.Group(), ghostEdge = createZone(data.outline, INK.stop, 0.9);
    ghost.add(new THREE.Mesh(silhouette, ghostLook), ghostEdge);
    const mark = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: INK.stop, transparent: true, depthTest: false }));
    mark.renderOrder = 6;
    scene.add(ghost, mark);
    let rollOn = data.hit[0][0], gaps = [];
    function placeCheck(dt) {
        const at = Math.max(0, shown), [x, y, theta] = data.moving[at], [roll, hx, hy, height] = data.hit[at];
        gaps = data.near[at].filter(([gap]) => gap < GAP_SHOWN);
        gapLines.forEach((line, i) => { const n = gaps[i]; line.set(!!n, n?.[0], n && v3(n[1], n[5], n[2]), n && v3(n[3], n[5], n[4])); });
        applyAircraftPose(moverZone, { x, y, theta });
        moverZone.material.color.setHex(gaps.some(([gap]) => gap < 1.2) ? INK.near : INK.link);
        // It moves tail first, so straight on is away from the nose.
        rollOn += (roll - rollOn) * Math.min(1, dt * 4);
        applyAircraftPose(ghost, { ...ahead({ x, y }, theta, -rollOn), theta });
        ghost.position.y = WING_HEIGHT;
        mark.position.lerp(v3(hx, height, hy), mark.position.lengthSq() ? Math.min(1, dt * 4) : 1);
    }

    // ---- where the moving aircraft is in the picture that is shown ----
    let shown = -1, mediaTime = 0, follow = false;     // follow: the view moves along with the tug
    const track = video.requestVideoFrameCallback ? (_now, { mediaTime: t }) => { mediaTime = t; video.requestVideoFrameCallback(track); } : null;
    if (track) video.requestVideoFrameCallback(track);
    function placeMover() {
        const at = Math.min(data.moving.length - 1, Math.max(0, Math.round((track ? mediaTime : video.currentTime) * data.fps)));
        if (at === shown) return;
        shown = at;
        const [x, y, theta] = data.moving[at], nose = ahead({ x, y }, theta, NOSE_GEAR);
        applyAircraftPose(mover, { x, y, theta });
        const step = v3(nose.x, 0, nose.y).sub(tug.position);
        tug.position.add(step);
        if (follow) for (const point of [controls.target, camera.position, ...(flight ? [flight.target, flight.fromTarget] : [])]) point.add(step);
        tug.rotation.y = Math.PI + theta;
        scene.updateMatrixWorld();
        tugLink.place(tug.localToWorld(v3(0, 0.46, MODULE)));
        wrap.updateDepth();
    }

    // ---- turning and zooming. The page keeps scrolling: a plain wheel and a finger moved up or down are left to it. ----
    const canvas = renderer.domElement;
    canvas.addEventListener('wheel', event => { if (!event.ctrlKey) event.stopImmediatePropagation(); }, { capture: true });
    const controls = new OrbitControls(camera, canvas);
    Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 4, maxDistance: 120, maxPolarAngle: 1.5 });
    canvas.style.touchAction = 'pan-y';
    const presets = {
        hangar: () => ({ target: v3(mid + 0.5, 1.6, center + 1.5), from: v3(-0.75, 0.86, 1), radius: 43 }),
        above: () => ({ target: v3(mid, 0, center), from: v3(0, 1, 0.001), radius: 47 }),
        tug: () => ({ target: tug.position.clone().setY(1), from: v3(0.75, 0.55, 1), radius: 11 })
    };
    let flight = null;
    const flyTo = (target, offset, seconds = MOVE_SECONDS) => {
        flight = { t: still ? 1 : 0, seconds, fromTarget: controls.target.clone(), target, a: new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), b: new THREE.Spherical().setFromVector3(offset) };
    };
    const preset = name => {
        const { target, from, radius } = presets[name](), fit = camera.aspect < 1.25 ? 1.25 / camera.aspect : 1.12;     // room beside the text
        return [target, from.normalize().multiplyScalar(Math.min(75, radius * fit))];
    };
    const pressed = name => panel.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
    controls.addEventListener('start', () => { flight = null; pressed(''); });
    panel.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { follow = button.dataset.view === 'tug'; flyTo(...preset(button.dataset.view)); pressed(button.dataset.view); }));
    host.querySelectorAll('[data-zoom]').forEach(button => button.addEventListener('click', () => {
        const offset = camera.position.clone().sub(controls.target), length = offset.length() * (button.dataset.zoom === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP);
        flyTo(controls.target.clone(), offset.setLength(THREE.MathUtils.clamp(length, controls.minDistance, controls.maxDistance)), 0.35);
        pressed('');
    }));

    // ---- what is shown ----
    const play = panel.querySelector('[data-play]');
    let wanted = !still, settled = false;
    const showPlay = () => { play.textContent = wanted ? 'Pause' : 'Play'; play.setAttribute('aria-label', `${play.textContent} the recording`); };
    play.addEventListener('click', () => { wanted = !wanted; if (wanted) video.play().catch(() => { wanted = false; showPlay(); }); else video.pause(); showPlay(); });
    // It plays once by itself, then rests until Play is pressed.
    video.addEventListener('ended', () => { wanted = false; showPlay(); });
    showPlay();

    const labels = [...host.querySelectorAll('[data-label]')].map(node => ({ node, at: { tug: () => tug.localToWorld(v3(0, 0.6, MODULE)), hit: () => mark.position.clone(), camera: () => eyes[0].clone().setY(eyes[0].y + 0.3), computer: () => computer.clone().setY(2.4) }[node.dataset.label] }));
    let closest = 0;
    const gapLabel = Object.assign(document.createElement('span'), { className: 'tugstory_label is-measure', innerHTML: '<b></b>' });
    gapLabel.dataset.label = 'gap';
    gapLabel.setAttribute('aria-hidden', 'true');
    host.append(gapLabel);
    labels.push({ node: gapLabel, at: () => gapLines[closest].middle.clone() });
    let last = 0, visible = false, raf = 0;
    const pace = createPace();
    function draw(now) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (pace.isSlow(dt)) { lighten(renderer); resize(); }
        placeMover();
        placeCheck(dt);
        if (flight) {
            flight.t = Math.min(1, flight.t + dt / flight.seconds);
            const f = flight.t * flight.t * (3 - 2 * flight.t), { a, b } = flight, turn = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
            controls.target.lerpVectors(flight.fromTarget, flight.target, f);
            camera.position.setFromSpherical(new THREE.Spherical(a.radius * Math.pow(b.radius / a.radius, f), a.phi + (b.phi - a.phi) * f, a.theta + turn * f)).add(controls.target);
            if (flight.t === 1) flight = null;
        }
        controls.update(dt);
        const allowed = { tug: () => true, hit: () => !follow, gap: () => follow && gaps.length > 0, camera: () => !follow, computer: () => !follow };
        closest = gaps.reduce((best, [gap], i) => gap < gaps[best][0] ? i : best, 0);
        if (gaps.length) gapLabel.firstElementChild.textContent = `${feet(gaps[closest][0])} gap`;
        // On a wide screen no label runs under the text on the left.
        const left = host.clientWidth < WIDE ? -0.98 : -0.2;
        for (const { node, at } of labels) {
            const p = at().project(camera), on = p.z < 1 && p.x > left && p.x < 0.98 && Math.abs(p.y) < 0.95 && allowed[node.dataset.label]();
            node.classList.toggle('is-shown', on);
            const wide = node.firstElementChild.offsetWidth, middle = node.dataset.label === 'hit' ? wide / 2 + 8 : 0;     // this one is centered on its point
            const x = Math.min(host.clientWidth - middle, Math.max(middle, (p.x + 1) / 2 * host.clientWidth));
            node.classList.toggle('is-left', !middle && x + wide + 16 > host.clientWidth);
            if (on) node.style.transform = `translate(${x.toFixed(1)}px, ${((1 - p.y) / 2 * host.clientHeight).toFixed(1)}px)`;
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
        camera.setViewOffset(w, h, narrow ? 0 : -w * 0.17, narrow ? h * 0.3 : 0, w, h);
        camera.updateProjectionMatrix();
    }
    resize();
    const [target, offset] = preset('hangar');
    controls.target.copy(target);
    camera.position.copy(target).add(offset);
    // Everything is made ready while it is still hidden, so the first pictures of the fade do not stutter.
    placeMover();
    placeCheck(1);
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    host.append(video);
    new ResizeObserver(() => { resize(); if (visible) renderer.render(scene, camera); }).observe(host);
    canvas.addEventListener('webglcontextlost', () => onLost(true));
    canvas.addEventListener('webglcontextrestored', () => { renderer.setClearColor(INK.ground); shown = -1; onLost(false); });
    return {
        /** Starts to fetch the recording. */
        load() { if (!video.src) video.src = file('real/cameras.mp4'); },
        /** amount: 0 hidden, 1 fully shown. pull: 0 to 1, how far the opening zoom-out has come. */
        show(amount, pull) {
            const on = amount > 0.01;
            host.style.opacity = amount.toFixed(3);
            host.classList.toggle('is-shown', amount > 0.9);
            camera.zoom = 1 + ZOOM_IN * (1 - pull);
            camera.updateProjectionMatrix();
            // The recording waits until the view has come to rest.
            const rest = amount === 1 && pull > 0.98;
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
