/* A real hangar in 3D: the recorded pictures of its six ceiling cameras wrapped over the floor and the aircraft, with the
   cameras' views and the collision areas drawn on top. The view starts with the whole hangar, then
   slowly moves in on the tow and around the front of its aircraft while it plays.
   createRealHangar(host, panel, onLost, { aside, movable }) -> { load(), show(amount, atRest, view), now(), zoom(step), reset() }
   host is the element it draws in. panel holds the [data-play] button.
   aside: whether the picture moves over for text beside or below it.
   movable: whether visitors can turn, slide and zoom the view themselves. The panel gets the class is-moved while they do.
   onLost(true) says that the browser took the graphics memory away, onLost(false) that it is back. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';
import { GLTFLoader } from '../hangar3d/lib/three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from '../hangar3d/lib/three/examples/jsm/controls/OrbitControls.js';
import { applyAircraftPose } from '../hangar3d/js/HangarGeometry.js';
import { ASIDE, INK, createPace, drawn, lighten, lineMaterial, showAction, textBelow, towView, WATCH, v3 } from './tug-parts.js?v=20261228-56';
import { createCloseArea } from './close-area.js?v=20261228-56';
import { ahead } from './tug-sim.js?v=20261228-56';
import { OCCLUDER_LAYER, createCameraWrap } from './camera-wrap.js?v=20261228-56';

const file = path => new URL(path, import.meta.url).href;
const PAINT = ['#e4e4e1', '#4d6570', '#47596a', '#c4611d', '#b3121d'];     // four parked aircraft, then the moving one
const NOSE_GEAR = 3.18;                         // meters from the SR22's center to its nose wheel
const EAVES = 7.6, RIDGE = 9.25, WALL_HEIGHT = 3.4, DOOR = { from: 0.3, to: 20, height: 7 };
const APRON = 0.5, LIFT = 0.02;
const CLOSE = 2, VERY_CLOSE = 1.25;             // meters; aircraft closer than this are marked yellow, and red
const ARRIVE = 0.72;                             // share of the recording after which the view has moved in
const END = { distance: 21, phone: 16, up: 0.62, around: 0.9, back: 0.9, side: 1.8 };      // the last view: past the nose, on a point this far behind the aircraft's center and beside it, toward the closest one
const HAZE = { whole: 3.4, near: 0 }, CAMERA_SIZE = { whole: 2, near: 0.7 };      // how strongly the cameras' views are drawn, and how large the cameras are, far away and moved in
const CLEAN = { from: 0.15, to: 0.6 }, SHADOW = 0.45;      // the share of the way in over which the camera pictures give way to the plain model; how dark its shadows are
// To compare: ?look=cameras, ?look=floor or ?look=model at the end of the address. Remove once one is chosen.
const LOOK = new URLSearchParams(location.search).get('look'), LOOKS = { cameras: () => [0, 0], floor: () => [1, 0], model: () => [1, 1] };
const FOLLOW = 4, RETURN = 3;                    // how quickly the view catches up with the recording, per second; seconds it takes back to the start
const REACH = { from: 5, to: 80, low: 1.42 };      // how close and far visitors can move the view in meters, and how low, in radians from straight above
const ZOOM = 1.35, GLIDE = 0.7;                  // how much one press on + or - moves in; seconds the view takes back to the slow move
const LABELED_CAMERA = 3, LABELED_UNTIL = 0.4;   // which camera has its name on it, and the share of the way in after which it goes

const OVERLAY = `<span class="tugstory_label" data-label="camera" aria-hidden="true"><b>Ceiling camera</b></span>`;

export async function createRealHangar(host, panel, onLost, { aside = true, movable = false } = {}) {
    const response = await fetch(file('real/hangar.json?v=20261228-56'));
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
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.05;
    sun.target.position.set(mid, 0, (z0 + z1) / 2);
    sun.position.set(mid - 5, 26, (z0 + z1) / 2 + 6);
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 60 });
    scene.add(sun.target);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.shadowMap.autoUpdate = false;      // only when the aircraft has moved
    scene.add(sun);
    const wrap = createCameraWrap(renderer, scene, data.cameras, file('real/mask.png'), { url: file('real/floor.jpg?v=20261228-56'), room: [x0, z0, x1, z1 + APRON] });

    host.innerHTML = OVERLAY;
    host.prepend(renderer.domElement);

    // ---- the recording ----
    // Its first picture is a file of its own: phones load no video ahead, and in low power mode they do not play one by themselves.
    const recording = `real/cameras-${Math.min(screen.width, screen.height) < 640 ? 1280 : 1920}`;     // a phone gets a smaller file
    const first = await new THREE.TextureLoader().loadAsync(file(`${recording}.jpg`));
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
    const shadows = new THREE.Mesh(new THREE.PlaneGeometry(width, depth + APRON), new THREE.ShadowMaterial({ opacity: 0, transparent: true }));
    shadows.rotation.x = -Math.PI / 2;
    shadows.position.set(mid, LIFT * 2, center + APRON / 2);
    shadows.receiveShadow = true;
    scene.add(shadows);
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
    const loader = new GLTFLoader(), gltf = await loader.loadAsync(file('../hangar3d/models/cirrus_sr22.glb'));
    let shape;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(node => { if (node.isMesh) shape = node.geometry.clone().applyMatrix4(node.matrixWorld); });
    const aircraft = PAINT.map(paint => {
        const mesh = new THREE.Mesh(shape, wrap.install(new THREE.MeshStandardMaterial({ color: paint, roughness: 0.45, side: THREE.DoubleSide }), 'aircraft'));
        mesh.castShadow = true;
        mesh.layers.enable(OCCLUDER_LAYER);
        scene.add(mesh);
        return mesh;
    });
    data.parked.forEach(([x, y, theta], i) => applyAircraftPose(aircraft[i], { x, y, theta }));
    const mover = aircraft[aircraft.length - 1];

    // ---- ceiling cameras, and what each one sees ----
    const boxBody = new THREE.MeshBasicMaterial({ color: INK.view, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), boxLine = lineMaterial(INK.bright);
    const eyes = data.cameras.map(({ at }) => v3(...at));
    const haze = { value: HAZE.whole }, edgeLook = lineMaterial(INK.view, 0);
    const boxes = eyes.map((eye, i) => {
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
        const beam = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(faces), new THREE.ShaderMaterial({
            uniforms: { color: { value: new THREE.Color(INK.view) }, top: { value: eye.y }, haze },
            vertexShader: 'varying float h; uniform float top; void main() { h = position.y / top; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'varying float h; uniform vec3 color; uniform float haze; void main() { gl_FragColor = vec4(color, haze * (0.006 + 0.06 * h * h)); }',
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        scene.add(beam, new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges), edgeLook));
        return box;
    });
    // ---- the yellow and red areas on aircraft that are close to each other ----
    const closeArea = createCloseArea(scene, data.outline, data.room, CLOSE, data.parked.length, VERY_CLOSE);
    const parkedAt = data.parked.map(([x, y, theta]) => ({ x, y, theta }));

    // ---- where the moving aircraft is in the picture that is shown ----
    let shown = -1, mediaTime = 0, viewNow, passing = null;     // passing: the drawing's view while the page is on its way here
    const track = video.requestVideoFrameCallback ? (_now, { mediaTime: t }) => { mediaTime = t; video.requestVideoFrameCallback(track); } : null;
    if (track) video.requestVideoFrameCallback(track);
    function placeMover() {
        const at = Math.min(data.moving.length - 1, Math.max(0, Math.round((track ? mediaTime : video.currentTime) * data.fps)));
        if (at === shown) return;
        shown = at;
        const [x, y, theta] = data.moving[at], nose = ahead({ x, y }, theta, NOSE_GEAR);
        applyAircraftPose(mover, { x, y, theta });
        closeArea.place({ x, y, theta }, parkedAt);
        scene.updateMatrixWorld();
        const front = v3(0, 0, 1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI + data.tug[at]);     // the way the tug points in the pictures
        wrap.uniforms.wrapTug.value.set(nose.x, nose.y, front.x, front.z);
        wrap.updateDepth();
        renderer.shadowMap.needsUpdate = true;
    }

    // ---- the view: one slow move, on its own clock so it is smooth between the recording's pictures ----
    const [endX, endY, endTheta] = data.moving[data.moving.length - 1], length = data.moving.length / data.fps;
    const lookAt = ahead(ahead({ x: endX, y: endY }, endTheta, -END.back), endTheta + Math.PI / 2, END.side), { lerp } = THREE.MathUtils;
    let clock = 0, near = 0;

    // ---- a visitor can take over the view ----
    let controls = null, moved = false, glide = 0, stride = 1;     // glide: 1 to 0 on the way back to the slow move. stride: zoom still to be done
    const leftAt = { from: v3(0, 0, 0), target: v3(0, 0, 0) };
    if (movable) {
        const canvas = renderer.domElement;
        // The page keeps its scrolling: only a pinch, or the wheel with Ctrl held, zooms.
        canvas.addEventListener('wheel', event => { if (!event.ctrlKey && !event.metaKey) event.stopImmediatePropagation(); });
        controls = new OrbitControls(camera, canvas);
        canvas.style.touchAction = 'pan-y';
        Object.assign(controls, { enabled: false, enableDamping: true, dampingFactor: 0.09, rotateSpeed: 0.7, screenSpacePanning: false, minDistance: REACH.from, maxDistance: REACH.to, minPolarAngle: 0.02, maxPolarAngle: REACH.low });
        controls.addEventListener('start', takeOver);
        controls.enabled = true;
    }
    function takeOver() {
        if (moved) return;
        moved = true;
        glide = 0;
        controls.target.copy(viewNow.target);
        panel.classList.add('is-moved');
    }
    function moveByHand(dt) {
        const step = stride ** Math.min(1, dt * 9), offset = camera.position.clone().sub(controls.target);
        stride /= step;
        controls.target.set(THREE.MathUtils.clamp(controls.target.x, x0, x1), 1, THREE.MathUtils.clamp(controls.target.z, z0, z1));
        camera.position.copy(controls.target).add(offset.multiplyScalar(step));
        controls.update(dt);
        const fit = camera.aspect < 1.25 ? 1.25 / camera.aspect : 1, end = textBelow() ? END.phone : END.distance;
        near = THREE.MathUtils.clamp(Math.log(camera.position.distanceTo(controls.target) / fit / WATCH.whole) / Math.log(end / WATCH.whole), 0, 1);
    }
    function placeCamera(dt) {
        clock += Math.max((video.currentTime - clock) * (1 - Math.exp(-dt * FOLLOW)), -dt * length / RETURN);
        near = THREE.MathUtils.smootherstep(clock / (length * ARRIVE), 0, 1);
        viewNow = towView(lerp(mid, lookAt.x, near), lerp(center, lookAt.y, near), camera.aspect,
            WATCH.whole * ((textBelow() ? END.phone : END.distance) / WATCH.whole) ** near, lerp(WATCH.up, END.up, near), lerp(WATCH.around, END.around, near));
        if (moved) moveByHand(dt);
        else {
            const { from, target } = passing ?? viewNow;
            camera.position.copy(from);
            if (glide > 0) {
                glide = Math.max(0, glide - dt / GLIDE);
                const left = THREE.MathUtils.smootherstep(glide, 0, 1);
                camera.position.lerp(leftAt.from, left);
                camera.lookAt(target.clone().lerp(leftAt.target, left));
            } else camera.lookAt(target);
        }
        camera.updateMatrixWorld();
        haze.value = lerp(HAZE.whole, HAZE.near, near);
        // Up close the camera pictures are blurry, so on the way in they give way to the plain model.
        const turn = THREE.MathUtils.smoothstep(near, CLEAN.from, CLEAN.to), clean = LOOKS[LOOK]?.(turn) ?? [turn, turn];
        wrap.uniforms.wrapClean.value.set(...clean);
        shadows.material.opacity = SHADOW * clean[0];
        edgeLook.opacity = 0.16 * haze.value;
        // The cameras and their views fade away on the way in, so nothing covers the close parts.
        boxBody.opacity = boxLine.opacity = 1 - near;
        for (const box of boxes) { box.visible = near < 0.99; box.scale.setScalar(lerp(CAMERA_SIZE.whole, CAMERA_SIZE.near, near)); }
    }

    // ---- what is shown ----
    const play = panel.querySelector('[data-play]');
    let wanted = !still, settled = false;
    const showPlay = () => showAction(play, wanted ? 'pause' : video.ended ? 'again' : 'play');
    play.addEventListener('click', () => { wanted = !wanted; if (wanted) video.play().catch(() => { wanted = false; showPlay(); }); else video.pause(); showPlay(); });
    // It plays once by itself, then rests until Play is pressed.
    video.addEventListener('ended', () => { wanted = false; showPlay(); });
    showPlay();

    const places = { camera: () => eyes[LABELED_CAMERA].clone() };
    const labels = Object.entries(places).map(([name, at]) => ({ name, at, node: host.querySelector(`[data-label="${name}"]`) }));
    let last = 0, visible = false, raf = 0;
    const pace = createPace();
    function draw(now) {
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));      // a first frame can be stamped before it was asked for
        last = now;
        if (pace.isSlow(dt)) { lighten(renderer); resize(); }
        placeMover();
        placeCamera(dt);
        // On a wide screen no label runs under the text on the left.
        const left = textBelow() || !aside ? -0.98 : -0.2;
        for (const { name, node, at } of labels) {
            const p = at().project(camera);
            const on = p.z < 1 && p.x > left && p.x < 0.98 && Math.abs(p.y) < 0.95 && (name !== 'camera' || near < LABELED_UNTIL);
            const x = (p.x + 1) / 2 * host.clientWidth, y = (1 - p.y) / 2 * host.clientHeight;
            node.classList.toggle('is-left', x + node.firstElementChild.offsetWidth + 16 > host.clientWidth);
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
        const narrow = textBelow();
        camera.setViewOffset(w, h, narrow || !aside ? 0 : -w * ASIDE.wide, narrow && aside ? h * ASIDE.narrow : 0, w, h);
        camera.updateProjectionMatrix();
    }
    resize();
    // Everything is made ready while it is still hidden, so the first pictures of the fade do not stutter.
    placeMover();
    placeCamera(0);
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    host.append(video);
    new ResizeObserver(() => { resize(); placeMover(); placeCamera(0); if (visible) renderer.render(scene, camera); }).observe(host);
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextlost', () => onLost(true));
    canvas.addEventListener('webglcontextrestored', () => { renderer.setClearColor(INK.ground); shown = -1; onLost(false); });
    return {
        /** What is in the picture now: the view on it and the moving aircraft. */
        now: () => ({ ...viewNow, x: data.moving[shown][0], y: data.moving[shown][1], theta: data.moving[shown][2], tug: data.tug[shown] }),
        /** Moves the view in (1) or out (-1). */
        zoom(step) { takeOver(); stride *= ZOOM ** -step; },
        /** Gives the view back to the slow move. */
        reset() {
            if (!moved) return;
            moved = false;
            glide = still ? 0 : 1;
            stride = 1;
            leftAt.from.copy(camera.position);
            leftAt.target.copy(controls.target);
            panel.classList.remove('is-moved');
        },
        /** Starts to fetch the recording. */
        load() { if (!video.src) video.src = file(`${recording}.mp4`); },
        /** amount: 0 hidden, 1 fully shown. The recording waits until the page is atRest. view: where to look from instead, while the page is on its way. */
        show(amount, atRest, view = null) {
            passing = view;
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
