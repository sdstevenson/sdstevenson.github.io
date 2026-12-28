/* Paints a 3D hangar with its ceiling cameras' pictures: every point of the floor, the walls and the aircraft takes its color
   from the cameras that have a clear view of it. The website's version of the product's CameraWrap.js, for one recording:
   a video with the cameras' lens-corrected pictures as a grid of cells, and one fixed position for each camera. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';

const COLUMNS = 2, CELL = { width: 640, height: 360 };
const NEAR = 0.5, FAR = 60;
const WALL_FADE = '1.2, 2.9';       // meters up; the cameras' round lenses leave a ragged edge higher on the walls
const SHADE = '0.8';                 // how bright the floor is under an aircraft
const TUG_AREA = { side: '1.2', from: '-1.0', to: '3.6' };     // meters around the nose wheel in which the recorded tug and its driver are painted over
export const OCCLUDER_LAYER = 1;      // what can stand between a camera and the floor

const DECLARATIONS = count => `
varying vec3 vWrapPoint; varying vec3 vWrapNormal; varying vec3 vWrapLocal;
uniform mat4 wrapView[${count}]; uniform vec4 wrapEye[${count}];
uniform sampler2D wrapPicture, wrapMask, wrapDepth, wrapFloor;     // wrapFloor: the empty floor from above, taken before the tow
uniform vec4 wrapRoom;     // the part of the ground that wrapFloor shows: x and z of its corners
uniform vec4 wrapTug;     // the nose wheel's place on the floor and the way the tug points
uniform vec2 wrapClean;     // how far the pictures have given way to the plain model: of the aircraft, and of the floor and walls
uniform vec3 wrapGround;     // the plain floor's color
float wrapShade = 0.0;     // how much of a point would be in view if nothing stood in the way
vec2 wrapCell(int i, vec2 at) {
    vec2 grid = vec2(${COLUMNS}.0, ${count / COLUMNS}.0), cell = vec2(mod(float(i), grid.x), floor(float(i) / grid.x));
    vec2 place = (cell + clamp(at, 0.002, 0.998)) / grid;
    return vec2(place.x, 1.0 - place.y);
}
vec4 wrapColor(vec3 point, vec3 normal) {
    vec3 sum = vec3(0.0); float total = 0.0, seen = 0.0;
    for (int i = 0; i < ${count}; i++) {
        vec4 p = wrapView[i] * vec4(point, 1.0);
        if (wrapEye[i].w < 0.01 || p.w < 0.3) continue;
        vec2 at = p.xy / p.w;
        if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) continue;
        float inside = textureLod(wrapMask, wrapCell(i, at), 0.0).r;
        if (inside < 0.04) continue;
        vec3 toEye = wrapEye[i].xyz - point;
        float range = length(toEye), facing = dot(normal, toEye / range);
        if (facing < 0.05) continue;
        float nearest = textureLod(wrapDepth, wrapCell(i, at), 0.0).r, edge = 1.0, clear = 1.0;
        bool hidden = nearest > 0.0 && nearest < range - 0.14;
        wrapShade = max(wrapShade, wrapEye[i].w * smoothstep(0.04, 0.5, inside));
        #ifdef WRAP_AIRCRAFT
        for (int k = 0; k < 4 && !hidden; k++) {
            float turn = float(k) * 1.5708 + 0.785;
            nearest = textureLod(wrapDepth, wrapCell(i, at + vec2(cos(turn), sin(turn) * 1.78) * 0.005), 0.0).r;
            // The picture just inside an outline may already show the floor behind the aircraft.
            if (nearest <= 0.0 || nearest > range + 0.6) edge = 0.05;
        }
        #else
        // The picture and the models differ by a few pixels: stay clear of an aircraft's outline, or its color lands on the floor.
        for (int k = 0; k < 12 && !hidden; k++) {
            float turn = float(k) * 1.0472 + (k < 6 ? 0.0 : 0.5236), reach = k < 6 ? 0.009 : 0.02;
            nearest = textureLod(wrapDepth, wrapCell(i, at + vec2(cos(turn), sin(turn) * 1.78) * reach), 0.0).r;
            if (nearest > 0.0 && nearest < range - 0.3) clear -= 0.0834;
        }
        if (clear < 0.75) hidden = true;
        edge = clear * clear;
        #endif
        if (hidden) continue;
        // The camera that looks at the surface most squarely and closest wins, with a soft handover.
        float weight = wrapEye[i].w * (pow(8.0 * facing * edge * inside / range, 6.0) + 1e-9);
        sum += weight * textureLod(wrapPicture, wrapCell(i, at), 0.0).rgb;
        total += weight;
        seen = max(seen, wrapEye[i].w * smoothstep(0.04, 0.5, inside) * smoothstep(0.75, 1.0, clear));
    }
    return total > 0.0 ? vec4(sum / total, seen) : vec4(0.0);
}`;

// The SR22's plain paint, in meters from its center: white wings and tailplane, and dark glass around the cabin.
const PAINTWORK = `#include <color_fragment>
    vec3 spot = vWrapLocal; float wide = abs(spot.x), soft = max(fwidth(spot.y) + fwidth(spot.z), 0.004);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.49, 0.46), smoothstep(-soft, soft, wide - 0.68));
    float back = max(1.5 - spot.y, spot.y - 1.9), side = max(back, max(-0.45 - spot.z + (spot.y - 1.5) * 0.7, spot.z - 1.28)), post = 0.05 - abs(spot.z - 0.42);
    float glass = max(side, post), front = max(max(1.38 - spot.z, 1.55 - spot.y), max(spot.z - 2.25, 0.03 - wide));
    glass = min(glass, front);
    float glazed = wide < 0.68 ? 1.0 - smoothstep(-soft, soft, glass) : 0.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.022, 0.034), glazed);`;

const BODIES = {
    aircraft: `vec3 outward = normalize(vWrapNormal); if (dot(outward, cameraPosition - vWrapPoint) < 0.0) outward = -outward;
        vec4 seen = wrapColor(vWrapPoint, outward); gl_FragColor.rgb = mix(gl_FragColor.rgb, seen.rgb, seen.a * (1.0 - wrapClean.x));`,
    // Walls are only there where a camera sees them.
    surface: `vec4 seen = wrapColor(vWrapPoint, normalize(vWrapNormal)); seen.a *= (1.0 - smoothstep(${WALL_FADE}, vWrapPoint.y)) * (1.0 - wrapClean.y); gl_FragColor = seen; if (seen.a < 0.01) discard;`,
    // Floor that an aircraft hides from every camera is taken from a picture of the empty floor, a little darker.
    floor: `vec4 seen = wrapColor(vWrapPoint, vec3(0.0, 1.0, 0.0)); float shade = wrapShade;
        if (shade < 0.01 && wrapClean.y < 0.01) discard;
        vec2 place = (vWrapPoint.xz - wrapRoom.xy) / (wrapRoom.zw - wrapRoom.xy);
        vec3 empty = texture2D(wrapFloor, vec2(place.x, 1.0 - place.y)).rgb;
        vec3 ground = mix(empty * ${SHADE}, seen.rgb, clamp(seen.a / shade, 0.0, 1.0));
        // The recorded tug and its driver give way to the empty floor: flat on the floor they look like a smear.
        vec2 off = vWrapPoint.xz - wrapTug.xy, side = vec2(-wrapTug.w, wrapTug.z);
        float along = dot(off, wrapTug.zw), across = abs(dot(off, side));
        float over = smoothstep(${TUG_AREA.from}, ${TUG_AREA.from} + 0.4, along) * (1.0 - smoothstep(${TUG_AREA.to} - 0.4, ${TUG_AREA.to}, along)) * (1.0 - smoothstep(${TUG_AREA.side} - 0.3, ${TUG_AREA.side}, across));
        gl_FragColor = mix(vec4(mix(ground, empty, max(over, wrapClean.x)), shade), vec4(wrapGround, 0.8), wrapClean.y);`
};

export function createCameraWrap(renderer, scene, cameras, maskUrl, floor) {
    const rows = cameras.length / COLUMNS;
    const depth = new THREE.WebGLRenderTarget(CELL.width * COLUMNS, CELL.height * rows, {
        type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const mask = new THREE.TextureLoader().load(maskUrl), empty = new THREE.TextureLoader().load(floor.url);
    empty.anisotropy = 8;
    const eyes = cameras.map(({ at }) => new THREE.Vector4(...at, 0));
    const views = cameras.map(({ view: [u, v, w] }) => new THREE.Matrix4().set(...u, ...v, 0, 0, 0, 0, ...w));
    const uniforms = {
        wrapView: { value: views }, wrapEye: { value: eyes },
        wrapPicture: { value: null }, wrapMask: { value: mask }, wrapDepth: { value: depth.texture },
        wrapFloor: { value: empty }, wrapRoom: { value: new THREE.Vector4(...floor.room) },
        wrapTug: { value: new THREE.Vector4(0, 0, 0, 1) }, wrapClean: { value: new THREE.Vector2(0, 0) }, wrapGround: { value: new THREE.Color(0x14263a).convertLinearToSRGB() }
    };
    const depthCamera = new THREE.Camera();
    depthCamera.layers.set(OCCLUDER_LAYER);
    const depthMaterial = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { eye: { value: new THREE.Vector3() } },
        vertexShader: 'varying vec3 p; void main() { vec4 w = modelMatrix * vec4(position, 1.0); p = w.xyz; gl_Position = projectionMatrix * w; }',
        fragmentShader: 'varying vec3 p; uniform vec3 eye; void main() { gl_FragColor = vec4(distance(p, eye), 0.0, 0.0, 1.0); }'
    });
    // Clip-space matrices that draw what each camera sees over its whole cell.
    const clips = views.map(view => {
        const clip = new THREE.Matrix4().set(2, 0, 0, -1, 0, -2, 0, 1, 0, 0, 0, (FAR + NEAR) / (FAR - NEAR), 0, 0, 0, 1).multiply(view);
        clip.elements[14] -= 2 * FAR * NEAR / (FAR - NEAR);
        return clip;
    });

    return {
        uniforms, eyes,
        /** Makes a material show the pictures. kind: aircraft, floor, or surface for walls. */
        install(material, kind) {
            material.onBeforeCompile = shader => {
                Object.assign(shader.uniforms, uniforms);
                shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWrapPoint; varying vec3 vWrapNormal; varying vec3 vWrapLocal;')
                    .replace('#include <project_vertex>', `#include <project_vertex>
                        vWrapLocal = position; vWrapPoint = (modelMatrix * vec4(transformed, 1.0)).xyz; vWrapNormal = mat3(modelMatrix) * normal;`);
                // The pictures are display colors already, so they go in after the color conversion.
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', `#include <common>\n${kind === 'aircraft' ? '#define WRAP_AIRCRAFT' : ''}\n${DECLARATIONS(cameras.length)}`)
                    .replace('#include <color_fragment>', kind === 'aircraft' ? PAINTWORK : '#include <color_fragment>')
                    .replace('#include <roughnessmap_fragment>', kind === 'aircraft' ? '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, glazed);' : '#include <roughnessmap_fragment>')
                    .replace('#include <dithering_fragment>', BODIES[kind]);
            };
            material.customProgramCacheKey = () => `wrap-${kind}`;
            return material;
        },
        /** Measures again what stands in each camera's way, after an aircraft moved. */
        updateDepth() {
            const target = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), fog = scene.fog;
            scene.overrideMaterial = depthMaterial;
            scene.fog = null;
            renderer.setRenderTarget(depth);
            renderer.setClearColor(0, 0);
            depth.scissorTest = true;
            clips.forEach((clip, i) => {
                const x = i % COLUMNS * CELL.width, y = (rows - 1 - Math.floor(i / COLUMNS)) * CELL.height;
                depth.viewport.set(x, y, CELL.width, CELL.height);
                depth.scissor.set(x, y, CELL.width, CELL.height);
                renderer.setRenderTarget(depth);
                depthCamera.projectionMatrix.copy(clip);
                depthCamera.projectionMatrixInverse.copy(clip).invert();
                depthMaterial.uniforms.eye.value.set(eyes[i].x, eyes[i].y, eyes[i].z);
                depthMaterial.uniformsNeedUpdate = true;
                renderer.clear();
                renderer.render(scene, depthCamera);
            });
            scene.overrideMaterial = null;
            scene.fog = fog;
            renderer.setRenderTarget(target);
            renderer.setClearColor(color, alpha);
        }
    };
}
