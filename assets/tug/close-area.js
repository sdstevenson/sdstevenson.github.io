/* The colored area on an aircraft: yellow where it is close to another one, red where it is closest. The website's version of the product's collision areas. */
import * as THREE from '../hangar3d/lib/three/build/three.module.min.js';

const YELLOW = 0xffdc00, RED = 0xff2028, FILL = 0.5, EDGE = 0.95;      // the product's colors
const GROWN = 0.12;                   // meters the area reaches past the aircraft, so it stays visible around a wing
const HEIGHT = 1.35;                  // meters, just above the wings
const CELL = 0.1, MARGIN = 3;         // meters; the distance map around the outline

const rgb = hex => `vec3(${new THREE.Color(hex).toArray().map(c => c.toFixed(4)).join(', ')})`;

/** Distance to an aircraft's outline seen from above, negative inside it, as a texture in aircraft coordinates. */
function distanceMap(outline) {
    const half = Math.max(...outline.flat().map(Math.abs)) + MARGIN, size = Math.ceil(2 * half / CELL), map = new Uint16Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const x = (i + 0.5) * 2 * half / size - half, y = (j + 0.5) * 2 * half / size - half;
        let best = Infinity, inside = false, [ax, ay] = outline[outline.length - 1];
        for (const [bx, by] of outline) {
            const dx = bx - ax, dy = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
            const ex = x - ax - dx * t, ey = y - ay - dy * t, d = ex * ex + ey * ey;
            if (d < best) best = d;
            if ((ay > y) !== (by > y) && x < dx * (y - ay) / dy + ax) inside = !inside;
            [ax, ay] = [bx, by];
        }
        best = Math.sqrt(best);      // squares above: Math.hypot for every point of every outline segment is slow
        map[j * size + i] = THREE.DataUtils.toHalfFloat(inside ? -best : best);
    }
    const texture = new THREE.DataTexture(map, size, size, THREE.RedFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return { texture, half };
}

/** room: [x0, y0, x1, y1] in plan meters. within: how close, in meters, counts. most: the largest number of parked aircraft.
    very: closer than this is red; without it everything is yellow. */
export function createCloseArea(scene, outline, [x0, y0, x1, y1], within, most, very = 0) {
    const { texture, half } = distanceMap(outline), pose = () => new THREE.Vector4(1e4, 1e4, 1, 0);
    const uniforms = { map: { value: texture }, mover: { value: pose() }, parked: { value: Array.from({ length: most }, pose) }, opacity: { value: 1 } };
    const area = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        uniforms, transparent: true, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xz; gl_Position = projectionMatrix * viewMatrix * p; }',
        fragmentShader: `varying vec2 at; uniform sampler2D map; uniform vec4 mover; uniform vec4 parked[${most}]; uniform float opacity;
            // pose: x, y, cos and sin of the heading
            float away(vec4 pose) {
                vec2 d = at - pose.xy, own = vec2(-pose.z * d.x + pose.w * d.y, -pose.w * d.x - pose.z * d.y);
                vec2 uv = own / ${(2 * half).toFixed(3)} + 0.5;
                return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? 99.0 : texture2D(map, uv).r;
            }
            // How far a point is outside the part of either aircraft that has the other one within reach. Below zero is inside it.
            float part(float moving, float still, float reach) { return min(max(moving - ${GROWN}, still - reach), max(still - ${GROWN}, moving - reach)); }
            void main() {
                float moving = away(mover), edge = 99.0, red = 99.0;
                for (int i = 0; i < ${most}; i++) {
                    float still = away(parked[i]);
                    edge = min(edge, part(moving, still, ${within.toFixed(2)}));
                    red = min(red, part(moving, still, ${very.toFixed(2)}));
                }
                float pixel = clamp(fwidth(edge), 0.0001, 0.1), inside = 1.0 - smoothstep(-pixel, pixel, edge);
                if (inside < 0.01 || edge > 50.0) discard;
                gl_FragColor = vec4(mix(${rgb(YELLOW)}, ${rgb(RED)}, ${very > 0 ? '1.0 - smoothstep(-pixel, pixel, red)' : '0.0'}), opacity * inside * mix(${FILL}, ${EDGE}, smoothstep(-3.0, -1.0, edge / pixel)));
                #include <colorspace_fragment>
            }` }));
    area.position.set((x0 + x1) / 2, HEIGHT, (y0 + y1) / 2);
    area.renderOrder = 4;
    scene.add(area);
    const set = (vector, { x, y, theta }) => vector.set(x, y, Math.cos(theta), Math.sin(theta));
    return {
        /** Where the moving aircraft and the parked ones are. */
        place(moving, others) {
            set(uniforms.mover.value, moving);
            uniforms.parked.value.forEach((vector, i) => { if (others[i]) set(vector, others[i]); else vector.set(1e4, 1e4, 1, 0); });
        },
        show(opacity) { area.visible = opacity > 0.01; uniforms.opacity.value = opacity; }
    };
}
