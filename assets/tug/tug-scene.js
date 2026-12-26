/* The line-drawn hangar: aircraft, tug, data link and sensor views, drawn from the simulation's state.
   createTugScene(container, data, sim) -> { ready, draw(q), resize(), lighten(), anchor(name) }
   q is the story position: 0 the tug, 1 its own sensors, 2 the data link, 3 the ceiling cameras, 4 the whole plan, 5 one move. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';
import { GLTFLoader } from '../hangar3d/lib/three/examples/jsm/loaders/GLTFLoader.js';
import { applyAircraftPose } from '../hangar3d/js/HangarGeometry.js';
import { INK, LASER_HEIGHT, MODULE, lighten, bodyMaterial, createGapLine, createLadder, createPerson, createTug, createZone, drawn, glow, lineMaterial, v3 } from './tug-parts.js?v=20261226-35';
import { HAZARDS, onPlan } from './tug-sim.js?v=20261226-35';

const EAVES = 7.5, RIDGE = 10, FRAMES = 6, DOOR_HEIGHT = 6;
const SENSOR_HEIGHT = 7.6, SENSOR_COLUMNS = 2, SENSOR_ROWS = 3, SENSOR_OVERLAP = 1.12;
const LASER_RANGE = 8, LASER_RAYS = 240;
const LEG_APART = 0.11, LEG = 0.07;    // a person's legs, as the laser finds them
const GAP_SHOWN = 4;                  // meters; other aircraft farther away than this are not measured on screen
const LINK_POINTS = 48;
// Camera at each story position. The first two are relative to the tug, the rest are scene meters (x, up, y).
const VIEWS = [
    { near: true, eye: [4.6, 2.1, 7.2], at: [0.2, 1.15, -2.4] },
    { near: true, eye: [-4.4, 4.4, 7], at: [0, 0.4, -1.2] },
    { eye: [114, 9, 82], at: [139, 2, 44], phone: { eye: [118, 12, 92], at: [142, 2, 58] } },
    { eye: [106, 34, 78], at: [140, 0.5, 25] },
    { eye: [135, 86, 64], at: [140, 0, 28] },
    { eye: [107.5, 53, 92], at: [138.5, 0, 32] }
];

const SHORT = 700;                    // pixels; on a phone this short the hangar is drawn smaller still
const NARROW = 1100;                  // pixels; below this the text sits under the picture

const ease = (value, from, to) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

export function createTugScene(container, data, sim) {
    const { site } = data, { hangar } = data, office = hangar.obs[0];
    const x0 = hangar.x, x1 = hangar.x + hangar.w, z0 = hangar.y, z1 = hangar.y + hangar.h;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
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
    const [ox, oy, ow, oh, oTop] = office;
    const officeBox = drawn(new THREE.BoxGeometry(ow, oTop, oh), bodyMaterial(INK.line, 0.05), lineMaterial(INK.line, 0.5));
    officeBox.position.set(ox + ow / 2, oTop / 2, oy + oh / 2);
    const computer = drawn(new THREE.BoxGeometry(0.5, 1.5, 1.1), bodyMaterial(INK.link, 0.4), lineMaterial(INK.link));
    const computerAt = v3(ox - 0.25, 1.4, z0 + hangar.h * 0.62);
    computer.position.copy(computerAt);
    scene.add(officeBox, computer);

    // ---- ceiling cameras and what each one sees ----
    const usable = ox - x0, spanX = usable / SENSOR_COLUMNS, spanZ = hangar.h / SENSOR_ROWS, cameras = [];
    for (let i = 0; i < SENSOR_COLUMNS; i++) for (let j = 0; j < SENSOR_ROWS; j++) cameras.push(v3(x0 + spanX * (i + 0.5), SENSOR_HEIGHT, z0 + spanZ * (j + 0.5)));
    const sensorBody = bodyMaterial(INK.view, 0.8), sensorLine = lineMaterial(INK.bright);
    const views = cameras.map((at, i) => {
        const box = drawn(new THREE.BoxGeometry(0.45, 0.3, 0.45), sensorBody, sensorLine);
        box.position.copy(at);
        const w = spanX * SENSOR_OVERLAP / 2, d = spanZ * SENSOR_OVERLAP / 2;
        const foot = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([dx, dz]) => v3(at.x + dx, 0.04, at.z + dz)), faces = [];
        foot.forEach((p, k) => faces.push(at, p, foot[(k + 1) % 4]));
        const material = new THREE.ShaderMaterial({
            uniforms: { color: { value: new THREE.Color(INK.view) }, strength: { value: 0 }, top: { value: SENSOR_HEIGHT } },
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
    function createLink(from, lift) {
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
        return { place, show(opacity) { line.visible = opacity > 0.01; line.material.opacity = opacity * 0.8; } };
    }
    const tugLink = createLink(v3(0, 0, 0), 5), sensorLinks = cameras.map(at => createLink(at, 0.6));

    // ---- tug ----
    const { tug, lamp, lampBody } = createTug();
    scene.add(tug);

    // The laser's rays, cut short by the aircraft, walls and people they reach.
    const rayLines = segments(Array.from({ length: LASER_RAYS * 2 }, () => v3(0, 0, 0)), INK.link, 0);
    const hits = new THREE.Points(new THREE.BufferGeometry().setFromPoints(Array.from({ length: LASER_RAYS }, () => v3(0, 0, 0))),
        new THREE.PointsMaterial({ color: INK.link, size: 3.5, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
    rayLines.frustumCulled = hits.frustumCulled = false;
    scene.add(hits);
    const corners = [[doorA, z1], [x0, z1], [x0, z0], [x1, z0], [x1, z1], [doorB, z1]].map(([x, y]) => ({ x, y }));
    const walls = corners.slice(1).map((c, i) => [corners[i], c]).concat([[{ x: ox, y: oy }, { x: ox, y: oy + oh }]]);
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
    const gapLine = createGapLine(scene);

    // ---- the planned path and the floor the wings will still sweep, painted as one stroke ----
    const width = site.x1 - site.x0, depth = site.y1 - site.y0, scale = (container.clientWidth < NARROW ? 1024 : 2048) / Math.max(width, depth);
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
    const parkedLook = { body: bodyMaterial(INK.line, 0.3), line: lineMaterial(INK.bright, 0.5) };
    const activeLook = { body: bodyMaterial(INK.line, 0.32), line: lineMaterial(INK.bright, 0.85) };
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
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(node => {
            if (!node.isMesh) return;
            const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
            if (!geometry.attributes.normal) geometry.computeVertexNormals();
            parts.push({ geometry, edges: new THREE.EdgesGeometry(geometry, 32), slice: sliceAtLaser(geometry) });
        });
        return parts;
    }
    const models = new Map(), slices = new Map(), spots = [], contacts = [], zones = [];
    const outlines = (parts, look) => {
        const root = new THREE.Group();
        for (const { edges } of parts) root.add(new THREE.LineSegments(edges, look));
        root.visible = false;
        scene.add(root);
        return root;
    };
    const ready = Promise.all([...sim.parked, ...sim.moves].map(async ({ tail, type }) => {
        const id = data.planes[tail];
        if (!models.has(id)) models.set(id, loadModel(id));
        const parts = await models.get(id), root = new THREE.Group();
        for (const { geometry, edges } of parts) root.add(new THREE.Mesh(geometry, parkedLook.body), new THREE.LineSegments(edges, parkedLook.line));
        aircraft.set(tail, root);
        slices.set(tail, parts.flatMap(part => part.slice));
        scene.add(root);
        const k = sim.moves.findIndex(m => m.tail === tail);
        if (k < 0) return;
        const { center } = sim.moves[k];
        // A planned spot is flat on the floor, so it is not taken for an aircraft that is there already.
        spots[k] = new THREE.Group();
        const edge = createZone(type.o, INK.view, 1), fill = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(type.o.map(([u, n]) => new THREE.Vector2(u, n)))).rotateX(Math.PI / 2), spotFill);
        edge.material = spotEdge;
        spots[k].add(edge, fill);
        applyAircraftPose(spots[k], center[center.length - 1]);
        spots[k].position.y = 0.05;
        scene.add(spots[k]);
        contacts[k] = outlines(parts, contactLook);
        zones[k] = createZone(type.z, INK.link, 0.8);
        zones[k].visible = false;
        scene.add(zones[k]);
    }));
    function placeAircraft(tail, pose, active) {
        const root = aircraft.get(tail);
        if (!root) return;
        root.visible = !!pose;
        if (!pose) return;
        applyAircraftPose(root, pose);
        const look = active ? activeLook : parkedLook;
        for (const part of root.children) part.material = part.isMesh ? look.body : look.line;
    }
    /** What the laser can meet of an aircraft, if it is close enough to matter. */
    const reachable = (tail, pose, from) => Math.hypot(pose.x - from.x, pose.y - from.y) > LASER_RANGE + 10 ? []
        : slices.get(tail).map(([a, b]) => [onPlan(pose, a), onPlan(pose, b)]);

    // ---- camera ----
    let narrow = false, position = 0, closeBy = false;
    const viewAt = i => {
        const view = VIEWS[i], { near, eye, at } = narrow && view.phone ? { ...view, ...view.phone } : view, start = sim.moves[0].tug[0];
        const toScene = p => near ? v3(...p).applyAxisAngle(v3(0, 1, 0), Math.PI + start.theta).add(v3(start.x, 0, start.y)) : v3(...p);
        const target = toScene(at), from = toScene(eye);
        // On a phone the calendar and buttons take more room than the other texts, so the hangar is drawn smaller.
        if (narrow) from.sub(target).multiplyScalar([1.6, 1.6, 1.6, 1.6, 2.2, 1.9][i] * (i > 3 && container.clientHeight < SHORT ? 1.2 : 1)).add(target);
        return { from, target };
    };
    function placeCamera(q) {
        // The text sits on the left (below on a phone, where the opening text is tallest), so the scene is moved the other way.
        const w = container.clientWidth, h = container.clientHeight;
        camera.setViewOffset(w, h, narrow ? 0 : -w * (0.21 - 0.04 * ease(q, 0, 1)), narrow ? h * (0.32 - 0.14 * ease(q, 0, 1) + 0.1 * ease(q, 3, 4)) : 0, w, h);
        const i = Math.min(VIEWS.length - 2, Math.floor(q)), f = q - i, a = viewAt(i), b = viewAt(i + 1);
        const target = a.target.clone().lerp(b.target, f);
        // Swing around the target and grow the distance by ratio, so the pull-back feels steady from 4 to 50 meters.
        const sa = new THREE.Spherical().setFromVector3(a.from.sub(a.target)), sb = new THREE.Spherical().setFromVector3(b.from.sub(b.target));
        const turn = Math.atan2(Math.sin(sb.theta - sa.theta), Math.cos(sb.theta - sa.theta));
        const radius = sa.radius * Math.pow(sb.radius / sa.radius, f);
        camera.position.setFromSpherical(new THREE.Spherical(radius, sa.phi + (sb.phi - sa.phi) * f, sa.theta + turn * f)).add(target);
        camera.lookAt(target);
        scene.fog.near = radius * 0.9;
        scene.fog.far = radius * (2.6 + 1.2 * ease(q, 1, 3));
    }

    function resize() {
        const w = container.clientWidth, h = container.clientHeight;
        if (!w || !h) return;
        narrow = w < NARROW;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        placeCamera(position);
    }

    const tugPoint = (z, y) => tug.localToWorld(v3(0, y, z));
    const anchors = {
        module: () => tugPoint(MODULE, 0.46), computer: () => computerAt.clone().setY(2.4),
        camera: () => cameras[1].clone().setY(SENSOR_HEIGHT + 0.4), tug: () => tugPoint(MODULE, 0.5), gap: () => gapLine.middle.clone(),
        contact: () => { const h = sim.state.hazard; return v3(h?.x ?? 0, 2.2, h?.y ?? 0); },
        ...Object.fromEntries(sim.moves.map((m, k) => { const end = m.center[m.center.length - 1]; return [`move${k}`, () => v3(end.x, 2, end.y)]; }))
    };

    return {
        ready: ready.then(() => renderer.compileAsync(scene, camera)), resize, isCloseBy: () => closeBy,
        lighten: () => lighten(renderer),
        /** Where an anchor is on screen, in CSS pixels of the container. */
        anchor(name) {
            const p = anchors[name]().project(camera);
            return { x: (p.x + 1) / 2 * container.clientWidth, y: (1 - p.y) / 2 * container.clientHeight, visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 };
        },
        draw(q) {
            const { state } = sim, move = sim.move(), i = sim.sample(), done = state.phase === 'done', blocked = sim.blocked();
            const pose = done ? null : move.center[i], tugPose = move.tug[i];
            tug.visible = !done;
            tug.position.set(tugPose.x, 0, tugPose.y);
            tug.rotation.y = Math.PI + tugPose.theta;
            tug.updateMatrixWorld();
            const module = tugPoint(MODULE, 0), eye = { x: module.x, y: module.z }, obstacles = [...walls];
            const laser = done ? 0 : ease(q, 0.35, 0.9) * (1 - 0.45 * ease(q, 1.4, 2.2)) * (1 - ease(q, 3.2, 3.7) + ease(q, 4.3, 4.9));
            const meets = (tail, at) => { if (laser > 0.01) obstacles.push(...reachable(tail, at, eye)); };
            for (const p of sim.parked) { placeAircraft(p.tail, p, false); meets(p.tail, p); }
            const wholePlan = ease(q, 3.25, 3.9), oneMove = ease(q, 4.25, 4.9);
            sim.moves.forEach((m, k) => {
                const parkedHere = k < state.k || done, at = parkedHere ? m.center[m.center.length - 1] : k === state.k ? pose : null;
                placeAircraft(m.tail, at, !parkedHere);
                if (at) meets(m.tail, at);
                // Only the spot being filled is drawn during a tow, so the aircraft never seems to run over another one.
                spots[k].visible = !parkedHere && wholePlan > 0.01 && (k === state.k || (state.phase === 'ready' && oneMove < 0.01));
                zones[k].visible = !done && k === state.k && oneMove > 0.01;
                if (zones[k].visible) { applyAircraftPose(zones[k], pose); zones[k].material.opacity = oneMove * 0.8; }
                contacts[k].visible = false;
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
            const { gap, from, to, height } = sim.closest();
            closeBy = !done && !state.preview && oneMove > 0.5 && gap < GAP_SHOWN;
            gapLine.set(closeBy, gap, v3(from.x, height, from.y), v3(to.x, height, to.y), oneMove);

            rayLines.visible = hits.visible = laser > 0.01;
            if (laser > 0.01) castLaser(eye, obstacles);
            rayLines.material.opacity = laser * 0.16;
            hits.material.opacity = laser;
            for (const m of [rayLines.material, hits.material]) m.color.setHex(blocked ? INK.stop : INK.link);

            const link = done ? 0 : ease(q, 1.4, 1.95) * (1 - wholePlan), sensors = ease(q, 2.35, 2.95);
            tugLink.place(tugPoint(MODULE, 0.46));
            tugLink.show(link);
            for (const s of sensorLinks) s.show(sensors * 0.7 * (1 - wholePlan));
            const view = sensors * (1 - wholePlan);
            for (const v of views) {
                v.box.visible = wholePlan < 0.5;
                v.material.uniforms.strength.value = view;
                v.lines.material.opacity = view * 0.5;
            }

            // In the plan the aircraft being towed is the only green one.
            activeLook.line.color.setHex(INK.bright).lerp(towed, wholePlan);
            computer.visible = wholePlan < 0.5;
            corridor.visible = !done && wholePlan > 0.01;
            if (corridor.visible) paintPaths(state.k, i, q > 4.25 || state.phase !== 'ready');
            corridor.material.opacity = wholePlan * (moving ? 0.42 : 0.55);
            corridor.material.color.setHex(blocked ? INK.stop : INK.view);

            position = q;
            placeCamera(q);
            renderer.render(scene, camera);
        }
    };
}
