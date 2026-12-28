/* The line-drawn hangar: aircraft, tug, data link and sensor views, drawn from the simulation's state.
   createTugScene(container, data, sim, places) -> { ready, draw(q), view(q), resize(), lighten(), anchor(name), record(now) }
   places: the story positions this page stops at, in order.
   q is the story position: 0 the tug, 1 its own sensors, 2 the data link, 3 the recorded tow, 4 the whole plan, 5 one move.
   The hangar is the recorded one (see real-hangar.js). Up to 3 the aircraft stand where the recording has them, so the drawing
   and the recording line up; after that they follow the parking plan.
   The jet and its tug at 0 to 2 stand outside. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';
import { GLTFLoader } from '../hangar3d/lib/three/examples/jsm/loaders/GLTFLoader.js';
import { applyAircraftPose } from '../hangar3d/js/HangarGeometry.js';
import { ASIDE, INK, LASER_HEIGHT, MODULE, lighten, bodyMaterial, contourMaterial, createContour, createLadder, createPerson, createTug, createOutline, drawn, glow, lineMaterial, textBelow, towView, tugPaint, WATCH, v3 } from './tug-parts.js?v=20261228-59';
import { createCloseArea } from './close-area.js?v=20261228-59';
import { HAZARDS, ahead, onPlan } from './tug-sim.js?v=20261228-59';

const EAVES = 7.6, RIDGE = 9.25, FRAMES = 5, DOOR_HEIGHT = 7;
const SENSOR_REACH = [6.5, 5.5];      // meters of floor a camera's drawn view covers to each side
const LASER_RANGE = 8, LASER_RAYS = 240;
const LEG_APART = 0.11, LEG = 0.07;    // a person's legs, as the laser finds them
const TOW_SHARE = 0.65, TOW_DISTANCE = 42;  // the last view looks this far from the planned spot (0) to the tow (1), from so many meters
const CLOSE = 1;                      // meters; aircraft closer than this in the last tow are marked yellow
const LINK_POINTS = 48, LINK_DOTS = 3, LINK_TIME = 2600;      // milliseconds a dot takes along its line
// Camera at each story position. The first two are relative to the tug, the rest are scene meters (x, up, y).
// The tug page, the one that shows the tug's link to the hangar, opens closer to the tug.
const RECORDED = 3, SWAP = 3.25;      // up to SWAP the hangar is shown as it was when the recorded tow began
const VIEWS = [
    { near: true, eye: [4.6, 2.9, 7.2], at: [0.2, 1.8, -2.4], close: { eye: [2.7, 1.5, 3.5], at: [0.1, 0.85, -0.7] } },
    { near: true, eye: [3.9, 3.1, 5.9], at: [0.15, 1.5, -1.6], close: { eye: [2.6, 2.3, 4.1], at: [0.1, 0.8, -0.8] } },
    { eye: [3, 17, 76], at: [9.5, 1, 31], phone: { eye: [4, 20, 88], at: [10.5, -5.5, 30] } },
    { follow: true },
    { eye: [9.7, 66, 27], at: [10.6, 0, 8.5] },
    { follow: true }
];
const OPENING_SHAPE = 1.7;              // width over height; in a squarer window the opening is drawn smaller, clear of the text beside it (as in tug-story.css)
const PHONE_AWAY = [1.6, 1.6, 1.6, 1, 1.5];      // how much farther away a phone's camera stands

const ease = (value, from, to) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

const breathe = () => new Promise(resolve => setTimeout(resolve));     // lets the page respond between large pieces of work

export async function createTugScene(container, data, sim, places) {
    const { site, hangar, opening } = data;
    const x0 = hangar.x, x1 = hangar.x + hangar.w, z0 = hangar.y, z1 = hangar.y + hangar.h;
    const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(INK.ground);
    container.append(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextrestored', () => renderer.setClearColor(INK.ground));
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
    scene.fog = new THREE.Fog(INK.ground, 1, 100);

    // ---- drawing tools ----
    function segments(pairs, color, opacity) {
        const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs), lineMaterial(color, opacity));
        scene.add(lines);
        return lines;
    }
    // ---- hangar ----
    const mid = (x0 + x1) / 2, frame = [], wall = [];
    for (let i = 0; i < FRAMES; i++) {
        const z = z0 + (z1 - z0) * i / (FRAMES - 1), ribs = [v3(x0, 0, z), v3(x0, EAVES, z), v3(mid, RIDGE, z), v3(x1, EAVES, z), v3(x1, 0, z)];
        for (let j = 1; j < ribs.length; j++) frame.push(ribs[j - 1], ribs[j]);
        // Roof truss: a lower chord with zigzag webbing.
        const top = x => EAVES + (RIDGE - EAVES) * (1 - Math.abs(x - mid) / (mid - x0)), panels = 12;
        for (let j = 0; j < panels; j++) {
            const a = x0 + (x1 - x0) * j / panels, b = x0 + (x1 - x0) * (j + 1) / panels, c = (a + b) / 2;
            wall.push(v3(a, EAVES - 0.3, z), v3(b, EAVES - 0.3, z), v3(a, EAVES - 0.3, z), v3(c, top(c), z), v3(c, top(c), z), v3(b, EAVES - 0.3, z));
        }
    }
    for (const [x, y] of [[x0, 0], [x0, EAVES], [mid, RIDGE], [x1, EAVES], [x1, 0]]) frame.push(v3(x, y, z0), v3(x, y, z1));
    const [doorA, doorB] = hangar.doors[0];
    frame.push(v3(doorA, 0, z1), v3(doorA, DOOR_HEIGHT, z1), v3(doorA, DOOR_HEIGHT, z1), v3(doorB, DOOR_HEIGHT, z1), v3(doorB, DOOR_HEIGHT, z1), v3(doorB, 0, z1));
    segments(frame, INK.line, 0.6);
    const roof = segments(wall, INK.faint, 0.55);
    const grid = [], out = 8;
    for (let x = Math.ceil(site.x0) - out; x <= site.x1 + out; x += 2) grid.push(v3(x, 0, site.y0), v3(x, 0, site.y1 + out));
    for (let z = Math.ceil(site.y0); z <= site.y1 + out; z += 2) grid.push(v3(site.x0 - out, 0, z), v3(site.x1 + out, 0, z));
    segments(grid, INK.faint, 0.28);
    const computer = drawn(new THREE.BoxGeometry(0.5, 1.5, 1.1), bodyMaterial(INK.link, 0.4), lineMaterial(INK.link));
    const computerAt = v3(x1 - 0.25, 1.4, z0 + hangar.h * 0.62);
    computer.position.copy(computerAt);
    scene.add(computer);

    // ---- ceiling cameras and what each one sees ----
    const cameras = data.cameras.map(at => v3(...at));
    const sensorBody = bodyMaterial(INK.view, 0.8), sensorLine = lineMaterial(INK.bright);
    const views = cameras.map(at => {
        const box = drawn(new THREE.BoxGeometry(0.45, 0.3, 0.45), sensorBody, sensorLine);
        box.position.copy(at);
        const [w, d] = SENSOR_REACH, inside = THREE.MathUtils.clamp;
        const foot = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([dx, dz]) => v3(inside(at.x + dx, x0, x1), 0.04, inside(at.z + dz, z0, z1))), faces = [];
        foot.forEach((p, k) => faces.push(at, p, foot[(k + 1) % 4]));
        const material = new THREE.ShaderMaterial({
            uniforms: { color: { value: new THREE.Color(INK.view) }, strength: { value: 0 }, top: { value: at.y } },
            vertexShader: 'varying float h; uniform float top; void main() { h = position.y / top; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            // Haze that is thickest at the lens.
            fragmentShader: `varying float h; uniform vec3 color; uniform float strength;
                void main() { gl_FragColor = vec4(color, strength * (0.035 + 0.17 * h * h)); }`,
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
        });
        const haze = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(faces), material);
        const pairs = [];
        foot.forEach((p, k) => pairs.push(at, p, p, foot[(k + 1) % 4]));
        scene.add(box, haze);
        return { box, material, lines: segments(pairs, INK.view, 0) };
    });

    // ---- data link ----
    const curve = (a, b, lift) => new THREE.QuadraticBezierCurve3(a.clone(), a.clone().lerp(b, 0.5).setY(Math.max(a.y, b.y) + lift), b.clone());
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** A line to the computer; `back` when the data comes from the computer instead. */
    function createLink(from, lift, back = false) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: LINK_POINTS + 1 }, () => v3(0, 0, 0))), lineMaterial(INK.link, 0));
        line.frustumCulled = false;
        scene.add(line);
        let path;
        const point = v3(0, 0, 0);
        const place = at => {
            path = curve(at, computerAt, lift);
            const array = line.geometry.attributes.position;
            for (let i = 0; i <= LINK_POINTS; i++) { path.getPoint(i / LINK_POINTS, point); array.setXYZ(i, point.x, point.y, point.z); }
            array.needsUpdate = true;
        };
        place(from);
        // Dots travel the way the data goes.
        const dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(Array.from({ length: LINK_DOTS }, () => v3(0, 0, 0))), new THREE.PointsMaterial({ color: INK.bright, size: 5 * renderer.getPixelRatio(), sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false }));
        dots.material.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (length(gl_PointCoord - 0.5) > 0.5) discard;'); };
        dots.frustumCulled = false;
        scene.add(dots);
        return {
            place,
            show(opacity) {
                line.visible = opacity > 0.01;
                line.material.opacity = opacity * 0.8;
                dots.visible = line.visible && !still;
                if (!dots.visible) return;
                const array = dots.geometry.attributes.position, now = performance.now() / LINK_TIME;
                for (let i = 0; i < LINK_DOTS; i++) { const f = (now + i / LINK_DOTS) % 1; path.getPoint(back ? 1 - f : f, point); array.setXYZ(i, point.x, point.y, point.z); }
                array.needsUpdate = true;
                dots.material.opacity = opacity;
            }
        };
    }
    const tugLink = createLink(v3(0, 0, 0), 5, true), sensorLinks = cameras.map(at => createLink(at, 0.6));

    // ---- tug ----
    await breathe();
    const { tug, lamp, lampBody } = createTug();
    await breathe();
    const { tug: openingTug } = createTug(tugPaint(renderer));
    await breathe();
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);      // only the solid tug is lit; everything else is drawn
    sun.position.set(-6, 12, 9);
    scene.add(tug, openingTug, sun);

    // The laser's rays, cut short by the aircraft, walls and people they reach.
    const rayLines = segments(Array.from({ length: LASER_RAYS * 2 }, () => v3(0, 0, 0)), INK.link, 0);
    const hits = new THREE.Points(new THREE.BufferGeometry().setFromPoints(Array.from({ length: LASER_RAYS }, () => v3(0, 0, 0))),
        new THREE.PointsMaterial({ color: INK.link, size: 3.5, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
    rayLines.frustumCulled = hits.frustumCulled = false;
    scene.add(hits);
    const corners = [[doorA, z1], [x0, z1], [x0, z0], [x1, z0], [x1, z1], [doorB, z1]].map(([x, y]) => ({ x, y }));
    const walls = corners.slice(1).map((c, i) => [corners[i], c]);
    function castLaser(from, obstacles) {
        const line = rayLines.geometry.attributes.position, dot = hits.geometry.attributes.position;
        for (let i = 0; i < LASER_RAYS; i++) {
            const a = i / LASER_RAYS * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
            let reach = LASER_RANGE;
            for (const [p, q] of obstacles) {
                const ex = q.x - p.x, ey = q.y - p.y, det = ex * dy - ey * dx;
                if (Math.abs(det) < 1e-9) continue;
                const px = p.x - from.x, py = p.y - from.y, t = (ex * py - ey * px) / det, u = (dx * py - dy * px) / det;
                if (t > 0.2 && t < reach && u >= 0 && u <= 1) reach = t;
            }
            const x = from.x + dx * reach, z = from.y + dy * reach;
            line.setXYZ(i * 2, from.x, LASER_HEIGHT, from.y);
            line.setXYZ(i * 2 + 1, x, LASER_HEIGHT, z);
            // A ray that reached nothing leaves no dot of its own.
            if (reach < LASER_RANGE) dot.setXYZ(i, x, LASER_HEIGHT, z);
            else dot.setXYZ(i, from.x, LASER_HEIGHT, from.y);
        }
        line.needsUpdate = dot.needsUpdate = true;
    }

    // ---- people ----
    const legs = at => [-1, 1].flatMap(side => {
        const x = at.x + side * LEG_APART;
        return [[{ x: x - LEG, y: at.y }, { x: x + LEG, y: at.y }], [{ x, y: at.y - LEG }, { x, y: at.y + LEG }]];
    });
    const hazards = { person: createPerson(INK.person).root, ladder: createLadder(INK.person) };
    for (const [kind, root] of Object.entries(hazards)) {
        // The room that is kept around it.
        const { gap } = HAZARDS[kind], zone = new THREE.Group(), disc = new THREE.Mesh(new THREE.CircleGeometry(gap, 48), glow(INK.stop, 0.2));
        disc.rotation.x = -Math.PI / 2;
        zone.add(disc, new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 48 }, (_, i) => v3(Math.cos(i / 24 * Math.PI) * gap, 0, Math.sin(i / 24 * Math.PI) * gap))), lineMaterial(INK.stop)));
        zone.position.y = 0.06;
        root.add(zone);
        scene.add(root);
    }
    const closeArea = createCloseArea(scene, data.types[data.planes[sim.moves[0].tail]].o, [x0, z0, x1, z1 + 10], CLOSE, sim.parked.length + sim.moves.length - 1);

    // ---- the planned path and the floor the wings will still sweep, painted as one stroke ----
    const width = site.x1 - site.x0, depth = site.y1 - site.y0, scale = (textBelow() ? 1024 : 2048) / Math.max(width, depth);
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = depth * scale;
    const pen = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const corridor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), glow(INK.bright, 0));
    corridor.material.map = texture;
    corridor.rotation.x = -Math.PI / 2;
    corridor.position.set(site.x0 + width / 2, 0.03, site.y0 + depth / 2);
    scene.add(corridor);
    let painted = '';
    /** Paints the path of move k, with the floor its wings will sweep, or without that floor and with every later path. */
    function paintPaths(k, from, swept) {
        const { moves } = sim, coarse = sim.state.preview ? 16 : 3, start = Math.min(from - from % coarse, moves[k].center.length - 2), key = `${k}:${start}:${swept}`;
        if (key === painted) return;
        painted = key;
        pen.clearRect(0, 0, canvas.width, canvas.height);
        const stroke = (points, meters, alpha, erase) => {
            pen.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
            pen.strokeStyle = `rgba(255,255,255,${alpha})`;
            pen.lineWidth = meters * scale;
            pen.lineJoin = 'round';
            pen.beginPath();
            for (const c of points) pen.lineTo((c.x - site.x0) * scale, (c.y - site.y0) * scale);
            pen.stroke();
        };
        const left = moves[k].center.slice(start);
        if (swept) {
            // A bright outline around a faint fill, then the center lines on top.
            stroke(left, moves[k].type.w, 1);
            stroke(left, moves[k].type.w - 0.3, 0.75, true);
        }
        for (let i = swept ? k : moves.length - 1; i >= k; i--) stroke(i === k ? left : moves[i].center, 0.22, 1);
        texture.needsUpdate = true;
    }

    // ---- aircraft ----
    const screen = { value: new THREE.Vector2(1, 1) };
    // Parked aircraft are plain shapes; only the one being towed has an outline.
    const parkedBody = bodyMaterial(INK.line, 0.4, 0.2), activeBody = bodyMaterial(INK.line, 0.32);
    const activeLine = lineMaterial(INK.bright, 0.85), activeContour = contourMaterial(activeBody, INK.bright, 0.95, screen);
    const towed = new THREE.Color(INK.link), spotEdge = lineMaterial(INK.view, 0), spotFill = glow(INK.view, 0), contactLook = lineMaterial(INK.stop, 0);
    const aircraft = new Map(), loader = new GLTFLoader();
    /** The aircraft's cross-section at the height of the tug's laser: its wheels and struts, as line segments. */
    function sliceAtLaser(geometry) {
        const p = geometry.attributes.position, index = geometry.index, cut = [];
        for (let i = 0; i < (index ? index.count : p.count); i += 3) {
            const corner = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k), points = [];
            for (let k = 0; k < 3; k++) {
                const a = corner[k], b = corner[(k + 1) % 3], ya = p.getY(a) - LASER_HEIGHT, yb = p.getY(b) - LASER_HEIGHT;
                if (ya * yb < 0) { const f = ya / (ya - yb); points.push([p.getX(a) + (p.getX(b) - p.getX(a)) * f, p.getZ(a) + (p.getZ(b) - p.getZ(a)) * f]); }
            }
            if (points.length === 2 && Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1]) > 0.01) cut.push(points);
        }
        return cut;
    }
    async function loadModel(id) {
        const gltf = await loader.loadAsync(new URL(data.types[id].model ?? `../hangar3d/models/${id}.glb`, import.meta.url).href), parts = [];
        await breathe();
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(node => {
            if (!node.isMesh) return;
            const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
            if (!geometry.attributes.normal) geometry.computeVertexNormals();
            parts.push({ geometry, edges: new THREE.EdgesGeometry(geometry, 32), slice: sliceAtLaser(geometry) });
        });
        return parts;
    }
    const models = new Map(), slices = new Map(), spots = [], contacts = [];
    const outlines = (parts, look) => {
        const root = new THREE.Group();
        for (const { edges } of parts) root.add(new THREE.LineSegments(edges, look));
        root.visible = false;
        scene.add(root);
        return root;
    };
    // ---- the opening: a jet on its tug, outside the hangar ----
    const [jetX, jetY, theta] = opening.p, jetPose = { x: jetX, y: jetY, theta }, nose = ahead(jetPose, theta, data.types[opening.type].g), jet = new THREE.Group();
    let jetSlice = [];
    scene.add(jet);
    openingTug.position.set(nose.x, 0, nose.y);
    openingTug.rotation.y = Math.PI + theta;
    openingTug.updateMatrixWorld();
    const jetReady = loadModel(opening.type).then(parts => {
        for (const { geometry, edges } of parts) jet.add(new THREE.Mesh(geometry, activeBody), new THREE.LineSegments(edges, activeLine), createContour(geometry, activeContour));
        applyAircraftPose(jet, jetPose);
        jetSlice = parts.flatMap(part => part.slice);
    });
    // ---- the recorded tow: where its aircraft stand, and how it is looked at ----
    const asPose = ([x, y, theta]) => ({ x, y, theta }), recordedParked = data.recorded.parked.map(asPose), all = [...sim.parked, ...sim.moves];
    let recorded = { ...asPose(data.recorded.p), tug: data.recorded.tug };

    const ready = Promise.all([jetReady, ...all.map(async ({ tail, type }) => {
        const id = data.planes[tail];
        if (!models.has(id)) models.set(id, loadModel(id));
        const parts = await models.get(id), root = new THREE.Group();
        // From this far away every edge would be a tangle of lines.
        for (const { geometry } of parts) {
            const outline = createContour(geometry, activeContour);
            outline.visible = false;
            root.add(new THREE.Mesh(geometry, parkedBody), outline);
        }
        aircraft.set(tail, root);
        slices.set(tail, parts.flatMap(part => part.slice));
        scene.add(root);
        const k = sim.moves.findIndex(m => m.tail === tail);
        if (k < 0) return;
        const { center } = sim.moves[k];
        // A planned spot is flat on the floor, so it is not taken for an aircraft that is there already.
        spots[k] = new THREE.Group();
        const edge = createOutline(type.o, INK.view, 1), fill = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(type.o.map(([u, n]) => new THREE.Vector2(u, n)))).rotateX(Math.PI / 2), spotFill);
        edge.material = spotEdge;
        spots[k].add(edge, fill);
        applyAircraftPose(spots[k], center[center.length - 1]);
        spots[k].position.y = 0.05;
        scene.add(spots[k]);
        contacts[k] = outlines(parts, contactLook);
    })]);
    function placeAircraft(tail, pose, active) {
        const root = aircraft.get(tail);
        if (!root) return;
        root.visible = !!pose;
        if (!pose) return;
        applyAircraftPose(root, pose);
        for (const part of root.children) {
            if (part.material === activeContour) part.visible = active;
            else part.material = active ? activeBody : parkedBody;
        }
    }
    /** What the laser can meet of an aircraft, if it is close enough to matter. */
    const reachable = (slice, pose, from) => Math.hypot(pose.x - from.x, pose.y - from.y) > LASER_RANGE + 10 ? []
        : slice.map(([a, b]) => [onPlan(pose, a), onPlan(pose, b)]);

    // ---- camera ----
    const tugPage = places.includes(2), tugOnly = !places.includes(RECORDED);
    let narrow = false, position = 0;
    const viewAt = i => {
        const view = VIEWS[i], { near, eye, at } = { ...view, ...(tugPage && view.close), ...(narrow && view.phone) };
        if (i === RECORDED) return recorded.from ? { from: recorded.from.clone(), target: recorded.target.clone() } : towView(mid, (z0 + z1) / 2, camera.aspect, WATCH.whole);
        if (view.follow) {
            const { center } = sim.move(), p = center[sim.sample()], spot = center[center.length - 1];
            return towView(spot.x + (p.x - spot.x) * TOW_SHARE, spot.y + (p.y - spot.y) * TOW_SHARE, camera.aspect, TOW_DISTANCE);
        }
        const toScene = p => near ? openingTug.localToWorld(v3(...p)) : v3(...p);
        const target = toScene(at), from = toScene(eye);
        if (narrow) from.sub(target).multiplyScalar(PHONE_AWAY[i] * (tugPage && view.close ? 1.25 : 1)).add(target);
        return { from, target };
    };
    function placeCamera(q) {
        // The text sits on the left (below on a phone, where the opening text is tallest), so the scene is moved the other way.
        const w = container.clientWidth, h = container.clientHeight;
        screen.value.set(w, h);
        camera.zoom = narrow ? 1 : THREE.MathUtils.lerp(Math.min(1, camera.aspect / OPENING_SHAPE), 1, ease(q, 1, 2));
        camera.setViewOffset(w, h, narrow ? 0 : -w * (0.21 - (0.21 - ASIDE.wide) * ease(q, 0, 2.2)), narrow ? h * (0.315 - (0.315 - ASIDE.narrow) * ease(q, 0, 1)) : 0, w, h);
        const { from, target, radius } = viewOf(q);
        camera.position.copy(from);
        camera.lookAt(target);
        scene.fog.near = radius * 0.9;
        scene.fog.far = radius * (2.6 + 1.2 * ease(q, 1, 3));
    }
    /** The view at a story position: one even move from the stop before it to the stop after it. */
    function viewOf(q) {
        const i = Math.max(0, places.findLastIndex((place, k) => place <= q && k < places.length - 1)), f = (q - places[i]) / (places[i + 1] - places[i]), a = viewAt(places[i]), b = viewAt(places[i + 1]);
        // Swing around the target and grow the distance by ratio, so the pull-back feels steady from 4 to 50 meters.
        const sa = new THREE.Spherical().setFromVector3(a.from.sub(a.target)), sb = new THREE.Spherical().setFromVector3(b.from.sub(b.target));
        const turn = Math.atan2(Math.sin(sb.theta - sa.theta), Math.cos(sb.theta - sa.theta));
        const grow = sb.radius / sa.radius, radius = sa.radius * grow ** f;
        // The target moves about as fast as the view widens, so what was in the middle does not rush out of the picture.
        const target = a.target.lerp(b.target, Math.abs(grow - 1) < 0.01 ? f : ((grow ** f - 1) / (grow - 1)) ** 0.75);
        return { target, radius, from: new THREE.Vector3().setFromSpherical(new THREE.Spherical(radius, sa.phi + (sb.phi - sa.phi) * f, sa.theta + turn * f)).add(target) };
    }

    function resize() {
        const w = container.clientWidth, h = container.clientHeight;
        if (!w || !h) return;
        narrow = textBelow();
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        placeCamera(position);
    }

    const tugPoint = (z, y, of = tug) => of.localToWorld(v3(0, y, z)), shownTug = () => position < RECORDED - 0.5 ? openingTug : tug;
    const anchors = {
        module: () => tugPoint(MODULE, 0.46, openingTug), computer: () => computerAt.clone().setY(2.4),
        camera: () => cameras[1].clone().setY(cameras[1].y + 0.4), tug: () => tugPoint(MODULE, 0.5, shownTug()), 
        contact: () => { const h = sim.state.hazard; return v3(h?.x ?? 0, 2.2, h?.y ?? 0); },
        ...Object.fromEntries(sim.moves.map((m, k) => { const end = m.center[m.center.length - 1]; return [`spot${k}`, () => v3(end.x, 0.8, end.y)]; }))
    };

    return {
        ready: ready.then(() => renderer.compileAsync(scene, camera)), resize,
        /** Follows the recording: the view on it and where its moving aircraft is. */
        record(now) { recorded = now; },
        lighten: () => lighten(renderer),
        view: viewOf,
        /** Where an anchor is on screen, in CSS pixels of the container. */
        anchor(name) {
            const p = anchors[name]().project(camera);
            return { x: (p.x + 1) / 2 * container.clientWidth, y: (1 - p.y) / 2 * container.clientHeight, visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 };
        },
        draw(q) {
            const { state } = sim, asRecorded = q < SWAP, now = state.k, move = sim.moves[now], i = sim.sample();
            const done = !asRecorded && state.phase === 'done', blocked = !asRecorded && sim.blocked(), outside = q < RECORDED - 0.1;
            const pose = asRecorded ? recorded : done ? null : move.center[i];
            const tugPose = asRecorded ? { ...ahead(recorded, recorded.theta, move.type.g), theta: recorded.tug } : move.tug[i];
            tug.visible = !done && !(tugOnly && asRecorded);
            tug.position.set(tugPose.x, 0, tugPose.y);
            tug.rotation.y = Math.PI + tugPose.theta;
            tug.updateMatrixWorld();
            position = q;
            jet.visible = openingTug.visible = outside;
            const module = tugPoint(MODULE, 0, shownTug()), eye = { x: module.x, y: module.z }, obstacles = [...walls];
            const laser = done ? 0 : ease(q, 0.35, 0.9) * (1 - 0.45 * ease(q, 1.4, 2.2)) * (1 - ease(q, 3.2, 3.7) + ease(q, 4.3, 4.9));
            const meets = (tail, at) => { if (laser > 0.01) obstacles.push(...reachable(slices.get(tail), at, eye)); };
            if (outside && laser > 0.01) obstacles.push(...reachable(jetSlice, jetPose, eye));
            const standing = [];      // the aircraft that are parked now
            if (asRecorded) all.forEach(({ tail }, k) => {
                const at = recordedParked[k] ?? (k === recordedParked.length ? recorded : null);
                placeAircraft(tail, at, at === recorded && !tugOnly);      // the tug page tells of one tow, so nothing else moves there
                if (at) meets(tail, at);
            });
            else for (const p of sim.parked) { placeAircraft(p.tail, p, false); meets(p.tail, p); standing.push(p); }
            const wholePlan = ease(q, 3.25, 3.9), oneMove = ease(q, 4.25, 4.9);
            sim.moves.forEach((m, k) => {
                contacts[k].visible = false;
                spots[k].visible = false;
                if (asRecorded) return;
                const parkedHere = k < now || done, at = parkedHere ? m.center[m.center.length - 1] : k === now ? pose : null;
                placeAircraft(m.tail, at, !parkedHere);
                if (at) meets(m.tail, at);
                if (parkedHere) standing.push(at);
                // Only the spot being filled is drawn during a tow, so the aircraft never seems to run over another one.
                spots[k].visible = !parkedHere && wholePlan > 0.01 && (k === state.k || (state.phase === 'ready' && oneMove < 0.01));
            });
            spotEdge.opacity = wholePlan * (1 - 0.3 * oneMove);
            spotFill.opacity = wholePlan * (1 - 0.4 * oneMove) * 0.3;
            // Seen from above, the roof would only be in the way.
            roof.material.opacity = 0.55 * (1 - wholePlan);
            roof.visible = wholePlan < 0.99;

            const moving = state.phase === 'driving' && !blocked, alarm = blocked || (state.phase === 'held' && !state.preview);
            const tone = alarm ? INK.stop : INK.link;
            lamp.color.setHex(tone);
            lampBody.color.setHex(tone);
            const h = state.hazard, touch = sim.contact();
            for (const [kind, root] of Object.entries(hazards)) root.visible = h?.kind === kind;
            if (h) {
                const off = h.kind === 'person' ? 3 * (1 - h.shown) : 0, at = { x: h.x + h.side.x * off, y: h.y + h.side.y * off };
                hazards[h.kind].position.set(at.x, h.kind === 'ladder' ? (1 - h.shown) * 1.5 : 0, at.y);
                obstacles.push(...legs(at));
            }
            // Where the wing would touch the ladder, had the tug kept going. Drawn over a person it would only hide them.
            if (touch && h.kind === 'ladder') { contacts[state.k].visible = true; applyAircraftPose(contacts[state.k], touch); }
            contactLook.opacity = oneMove * (h?.shown ?? 0) * 0.65;
            closeArea.show(done || asRecorded ? 0 : oneMove);
            if (pose) closeArea.place(pose, standing);

            rayLines.visible = hits.visible = laser > 0.01;
            if (laser > 0.01) castLaser(eye, obstacles);
            rayLines.material.opacity = laser * 0.16;
            hits.material.opacity = laser;
            for (const m of [rayLines.material, hits.material]) m.color.setHex(blocked ? INK.stop : INK.link);

            const link = done ? 0 : ease(q, 1.4, 1.95) * (1 - wholePlan), sensors = tugOnly ? ease(q, 1.4, 1.95) : ease(q, 2.35, 2.95);
            tugLink.place(tugPoint(MODULE, 0.46, shownTug()));
            tugLink.show(link);
            for (const s of sensorLinks) s.show(sensors * 0.7 * (1 - wholePlan));
            const view = sensors * (1 - wholePlan);
            for (const v of views) {
                v.box.visible = wholePlan < 0.5;
                v.material.uniforms.strength.value = view * (tugOnly ? 0.55 : 1);
                v.lines.material.opacity = view * 0.5;
            }

            // In the plan the aircraft being towed is the only green one.
            activeContour.color.setHex(INK.bright).lerp(towed, wholePlan);
            activeLine.color.copy(activeContour.color);
            activeLine.opacity = 0.85 - 0.45 * ease(q, 1, 2);      // seen from far away, full lines would run together
            computer.visible = wholePlan < 0.5;
            corridor.visible = !asRecorded && !done && wholePlan > 0.01;
            if (corridor.visible) paintPaths(state.k, i, q > 4.25 || state.phase !== 'ready');
            corridor.material.opacity = wholePlan * (moving ? 0.42 : 0.55);
            corridor.material.color.setHex(blocked ? INK.stop : INK.view);

            placeCamera(q);
            renderer.render(scene, camera);
        }
    };
}
