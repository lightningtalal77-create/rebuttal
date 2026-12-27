import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Orator } from "./orator";

/** Shares of the room, adding up to 1. */
export type Vote = { yes: number; part: number; no: number };
export type View = "home" | "agenda" | "podium" | "floor" | "orbit" | "vote" | "record";
export type Scene = {
  view: View;
  mood: "calm" | "speaking" | "deciding" | "vote";
  /** Whether the opponent stands at the podium, and the name on the front of it. */
  speaker: boolean;
  name: string;
  vote?: Vote;
};

// The podium is at the middle, facing +z, with the delegates in curved rows in front of it.
const ROWS = 8;
const HALF = 1.08; // Radians from the centre line to the outermost seat.
const AISLE = 0.035;
const BLOCKS = [
  [-HALF, -0.38 - AISLE],
  [-0.38 + AISLE, 0.38 - AISLE],
  [0.38 + AISLE, HALF],
] as const;
const radiusOf = (row: number) => 8.2 + row * 1.75;
const heightOf = (row: number) => row * 0.42;
const STAGE = 0.62;

const C = {
  night: 0x031a2c,
  carpet: 0x0c4b76,
  carpetDark: 0x083754,
  front: 0x0a3555,
  wood: 0xb98552,
  gold: 0xe0ae58,
  marble: 0x0d3a36,
  plate: 0xf4f8fb,
  calm: 0x84d0f4,
  yes: 0x2fd68c,
  part: 0xffc04a,
  no: 0xff5d57,
};
const SUITS = [0x1c2a44, 0x2b2f3a, 0x274b6d, 0x5a2a3c, 0x23483f, 0x6b5236, 0x3c3560, 0x8a8f98, 0x7b2f2f];
const SKIN = [0xf2cfb3, 0xe0ac88, 0xc58a60, 0x9c6644, 0x6f452d, 0x4b2e20];
const HAIR = [0x17120f, 0x2c1d14, 0x4a3122, 0x8a6a42, 0x9a9a9a, 0x0f0f14];

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
/** Moves smoothly towards a value, at the same speed whatever the frame rate. */
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** A curved slab: part of a ring, from one height to another. */
function slab(inner: number, outer: number, from: number, to: number, low: number, high: number) {
  const shape = new THREE.Shape();
  const n = Math.max(6, Math.ceil((to - from) * 26));
  const at = (r: number, i: number) => {
    const a = from + ((to - from) * i) / n;
    return [r * Math.sin(a), -r * Math.cos(a)] as const;
  };
  shape.moveTo(...at(inner, 0));
  for (let i = 1; i <= n; i++) shape.lineTo(...at(inner, i));
  for (let i = n; i >= 0; i--) shape.lineTo(...at(outer, i));
  const g = new THREE.ExtrudeGeometry(shape, { depth: high - low, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, low, 0);
  return g;
}

/** The app's own mark, two arcs over a point, as flat shapes. */
const mark = (scale: number) =>
  mergeGeometries([
    new THREE.RingGeometry(0.82 * scale, scale, 48, 1, 0, Math.PI),
    new THREE.RingGeometry(0.44 * scale, 0.62 * scale, 48, 1, 0, Math.PI),
    new THREE.RingGeometry(0, 0.2 * scale, 48, 1).translate(0, 0.04 * scale, 0),
  ]);

type Seat = { x: number; y: number; z: number; face: number; side: number; seed: number; row: number };

export class HallScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
  private time = 0;
  private last = performance.now();
  private spot = new THREE.Vector3();
  private look = new THREE.Vector3();
  private pointer = new THREE.Vector2();
  private lean = new THREE.Vector2();
  private target: Scene = { view: "home", mood: "calm", speaker: false, name: "" };
  private since = 0;
  private frame = 0;
  private settled = false;
  private loud = 0;
  private slow = 0.016;
  private scale = 1;
  private still = matchMedia("(prefers-reduced-motion: reduce)");
  private seats: Seat[] = [];
  private bodies!: THREE.InstancedMesh;
  private heads!: THREE.InstancedMesh;
  private hairs!: THREE.InstancedMesh;
  private arms!: THREE.InstancedMesh;
  private cards!: THREE.InstancedMesh;
  private lamps!: THREE.InstancedMesh;
  private raised!: Float32Array;
  private glow!: Float32Array;
  private orator = new Orator();
  private beam!: THREE.SpotLight;
  private shaft!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dust!: THREE.Points;
  private plate = document.createElement("canvas");
  private plateMap = new THREE.CanvasTexture(this.plate);
  private plateText: string | null = null;

  constructor(
    private host: HTMLElement,
    private level: () => number,
    private onFirstFrame: () => void,
  ) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    host.append(r.domElement);

    this.scene.background = new THREE.Color(C.night);
    this.scene.fog = new THREE.Fog(0x06304d, 16, 52);
    const room = new THREE.PMREMGenerator(r);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    room.dispose();

    this.lights();
    this.room();
    this.stage();
    this.delegates();
    this.orator.group.position.set(0, STAGE, 0.12);
    this.scene.add(this.orator.group);
    this.air();

    this.resize();
    addEventListener("resize", this.resize);
    addEventListener("pointermove", this.point);
    this.frame = requestAnimationFrame(this.tick);
  }

  set(next: Scene) {
    if (next.view !== this.target.view || next.mood !== this.target.mood) this.since = 0;
    this.target = next;
    this.label(next.name);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    removeEventListener("resize", this.resize);
    removeEventListener("pointermove", this.point);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of [m.material].flat()) x?.dispose?.();
    });
    this.scene.environment?.dispose();
    this.plateMap.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, cast = false, receive = true) {
    const o = new THREE.Mesh(g, m);
    o.castShadow = cast;
    o.receiveShadow = receive;
    this.scene.add(o);
    return o;
  }

  private lights() {
    this.scene.add(new THREE.HemisphereLight(0x9fdcff, 0x0a2a40, 0.85));
    const beam = (this.beam = new THREE.SpotLight(0xffe9c4, 420, 40, 0.34, 0.7, 1.9));
    beam.position.set(0, 13, 8);
    beam.target.position.set(0, 1.6, 0);
    beam.castShadow = true;
    beam.shadow.mapSize.set(1024, 1024);
    beam.shadow.bias = -0.0005;
    this.scene.add(beam, beam.target);

    // Washes the delegates from the stage side, so their faces read when you stand at the podium.
    const wash = new THREE.DirectionalLight(0xbfe6ff, 1.5);
    wash.position.set(-5, 10, -8);
    const back = new THREE.DirectionalLight(0xffd9a0, 0.7);
    back.position.set(8, 9, 20);
    this.scene.add(wash, back);
    for (const x of [-7, 7]) {
      const up = new THREE.PointLight(0xffc16a, 42, 15, 1.8);
      up.position.set(x, 0.9, -6.2);
      this.scene.add(up);
    }
  }

  private room() {
    const carpet = new THREE.MeshStandardMaterial({ color: C.carpet, roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: C.carpetDark, roughness: 0.95 });
    this.mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2), dark);

    const steps: THREE.BufferGeometry[] = [];
    const fronts: THREE.BufferGeometry[] = [];
    const tops: THREE.BufferGeometry[] = [];
    const trims: THREE.BufferGeometry[] = [];
    for (let row = 0; row < ROWS; row++) {
      const [r, h] = [radiusOf(row), heightOf(row)];
      steps.push(slab(r - 0.55, row === ROWS - 1 ? r + 4 : r + 1.25, -1.3, 1.3, -0.2, h + 0.002));
      for (const [from, to] of BLOCKS) {
        fronts.push(slab(r - 0.34, r - 0.26, from, to, h, h + 0.74));
        tops.push(slab(r - 0.4, r + 0.2, from, to, h + 0.74, h + 0.8));
        trims.push(slab(r - 0.415, r - 0.395, from, to, h + 0.735, h + 0.805));
      }
    }
    this.mesh(mergeGeometries(steps), carpet);
    this.mesh(mergeGeometries(fronts), new THREE.MeshStandardMaterial({ color: C.front, roughness: 0.55 }), true);
    this.mesh(mergeGeometries(tops), new THREE.MeshStandardMaterial({ color: C.wood, roughness: 0.42 }), true);
    const gold = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.75, roughness: 0.3 });
    this.mesh(mergeGeometries(trims), gold);

    // The outer wall, and rings of light in the dome.
    const wall = new THREE.MeshStandardMaterial({ color: 0x0a4268, roughness: 0.9, side: THREE.BackSide });
    this.mesh(new THREE.CylinderGeometry(27, 27, 18, 72, 1, true).translate(0, 8.5, 0), wall);
    const slats: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      slats.push(
        new THREE.BoxGeometry(0.28, 15, 0.5).rotateY(a).translate(Math.sin(a) * 26.6, 7.5, Math.cos(a) * 26.6),
      );
    }
    this.mesh(mergeGeometries(slats), new THREE.MeshStandardMaterial({ color: 0x0d527f, roughness: 0.8 }));
    this.mesh(
      new THREE.CircleGeometry(28, 64).rotateX(Math.PI / 2).translate(0, 16.5, 0),
      new THREE.MeshStandardMaterial({ color: 0x0a3a5c, roughness: 1 }),
    );
    const ring = new THREE.MeshBasicMaterial({ color: 0xd6f1ff, fog: false });
    const halo = new THREE.MeshBasicMaterial({
      color: 0x2f9fd6,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    for (const [radius, y] of [
      [4.2, 14.6],
      [7.4, 13.6],
      [10.8, 12.2],
    ]) {
      const at = (tube: number) =>
        new THREE.TorusGeometry(radius, tube, 10, 96).rotateX(Math.PI / 2).translate(0, y, 4);
      this.mesh(at(0.07), ring, false, false);
      this.mesh(at(0.4), halo, false, false);
    }
  }

  private stage() {
    const stone = new THREE.MeshStandardMaterial({ color: 0x14496b, roughness: 0.35, metalness: 0.15 });
    const marble = new THREE.MeshStandardMaterial({ color: C.marble, roughness: 0.18, metalness: 0.25 });
    const gold = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.8, roughness: 0.32 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x0b2f4a, roughness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.4 });

    this.mesh(new THREE.CylinderGeometry(4.6, 4.8, STAGE / 2, 64), stone).position.set(0, STAGE / 4, -1);
    this.mesh(new THREE.CylinderGeometry(3.9, 4.1, STAGE / 2, 64), stone).position.set(0, STAGE * 0.75, -1);
    this.mesh(new THREE.TorusGeometry(4.1, 0.035, 8, 96).rotateX(Math.PI / 2), gold).position.set(0, STAGE / 2, -1);

    // The long desk behind the speaker, raised, with three high seats.
    this.mesh(new THREE.BoxGeometry(9, 1.9, 1.6), marble, true).position.set(0, 0.95, -5.1);
    this.mesh(new THREE.BoxGeometry(9.2, 0.1, 1.8), gold).position.set(0, 1.93, -5.1);
    for (const x of [-2.4, 0, 2.4])
      this.mesh(new THREE.BoxGeometry(0.95, 1.5, 0.16), leather, true).position.set(x, 2.5, -5.9);

    // A tall fluted wall of gold, as the backdrop.
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = -24; i <= 24; i++) {
      const height = 12.5 - Math.abs(i) * 0.045;
      const bend = -7.6 + (i / 24) ** 2 * 1.4;
      ribs.push(new THREE.CylinderGeometry(0.15, 0.15, height, 10, 1).translate(i * 0.31, height / 2, bend));
    }
    this.mesh(
      mergeGeometries(ribs),
      new THREE.MeshStandardMaterial({ color: 0xd39c45, metalness: 0.62, roughness: 0.38 }),
    );
    const disc = new THREE.MeshStandardMaterial({ color: 0x0a4a75, roughness: 0.5 });
    this.mesh(new THREE.CircleGeometry(2.1, 64), disc).position.set(0, 9.1, -7.2);
    this.mesh(new THREE.TorusGeometry(2.1, 0.07, 10, 80), gold).position.set(0, 9.1, -7.2);
    const lit = new THREE.MeshBasicMaterial({ color: 0xfff1cf, fog: false });
    this.mesh(mark(1.35), lit, false, false).position.set(0, 8.65, -7.15);

    // The podium.
    const body = new THREE.CylinderGeometry(0.82, 0.62, 1.12, 4, 1).rotateY(Math.PI / 4).scale(1.05, 1, 0.62);
    this.mesh(body, marble, true).position.set(0, STAGE + 0.56, 0.72);
    const lid = this.mesh(new THREE.BoxGeometry(1.36, 0.07, 0.8), gold, true);
    lid.position.set(0, STAGE + 1.15, 0.72);
    lid.rotation.x = 0.16;
    this.plate.width = 1024;
    this.plate.height = 220;
    this.plateMap.colorSpace = THREE.SRGBColorSpace;
    this.plateMap.anisotropy = 8;
    const name = new THREE.MeshBasicMaterial({ map: this.plateMap, toneMapped: false });
    const sign = this.mesh(new THREE.PlaneGeometry(1.06, 0.228), name, false, false);
    sign.position.set(0, STAGE + 0.87, 1.11);
    sign.rotation.x = 0.08;
    for (const x of [-0.16, 0.16]) {
      const stem = this.mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.3, 8), black);
      stem.position.set(x, STAGE + 1.3, 0.6);
      stem.rotation.x = -0.35;
      this.mesh(new THREE.SphereGeometry(0.034, 14, 10).scale(1, 1.5, 1), black).position.set(x, STAGE + 1.45, 0.54);
    }
  }

  private delegates() {
    for (let row = 0; row < ROWS; row++) {
      const r = radiusOf(row) + 0.72;
      for (const [from, to] of BLOCKS) {
        const n = Math.round((r * (to - from)) / 1.12);
        for (let i = 0; i < n; i++) {
          const a = from + ((i + 0.5) / n) * (to - from);
          const seed = hash(row * 31 + i * 7 + from * 13);
          if (seed < 0.05) continue; // A few seats are always empty.
          this.seats.push({
            x: Math.sin(a) * r,
            y: heightOf(row),
            z: Math.cos(a) * r,
            face: a + Math.PI,
            side: 0.5 + a / (2 * HALF),
            seed,
            row,
          });
        }
      }
    }
    const n = this.seats.length;
    this.raised = new Float32Array(n);
    this.glow = new Float32Array(n).fill(0.3);

    const outline = [
      [0, 0],
      [0.2, 0],
      [0.23, 0.25],
      [0.255, 0.48],
      [0.23, 0.6],
      [0.12, 0.68],
      [0.075, 0.72],
      [0.07, 0.8],
      [0, 0.8],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const cloth = () => new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.InstancedMesh(g, m, n);
      o.frustumCulled = false;
      this.scene.add(o);
      return o;
    };
    this.bodies = make(new THREE.LatheGeometry(outline, 18).scale(1.05, 1, 0.72), cloth());
    this.heads = make(new THREE.SphereGeometry(0.135, 18, 14).scale(0.92, 1.14, 1), cloth());
    const cap = new THREE.SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 1.85);
    this.hairs = make(cap.scale(0.95, 1.08, 1.02).rotateX(-0.42), cloth());
    this.arms = make(new THREE.CapsuleGeometry(0.055, 0.5, 4, 8).translate(0, 0.25, 0), cloth());
    this.cards = make(new THREE.BoxGeometry(0.54, 0.34, 0.025), new THREE.MeshBasicMaterial({ fog: false }));
    this.lamps = make(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ fog: false }));
    const plates = make(
      new THREE.BoxGeometry(0.46, 0.13, 0.03),
      new THREE.MeshStandardMaterial({ color: C.plate, roughness: 0.5, emissive: 0x9fc4da, emissiveIntensity: 0.25 }),
    );

    const c = new THREE.Color();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    const pick = (from: number[], seed: number, salt: number) =>
      c.set(from[Math.floor(hash(seed * salt) * from.length)]);
    this.seats.forEach((s, i) => {
      this.bodies.setColorAt(i, pick(SUITS, s.seed, 91));
      this.arms.setColorAt(i, c);
      this.heads.setColorAt(i, pick(SKIN, s.seed, 57));
      this.hairs.setColorAt(i, pick(HAIR, s.seed, 23));
      this.cards.setColorAt(i, c.set(C.plate));
      this.lamps.setColorAt(i, c.set(C.calm));
      // From the seat towards the podium, to the front edge of the desk.
      const [fx, fz] = [Math.sin(s.face), Math.cos(s.face)];
      q.setFromAxisAngle(up, s.face);
      plates.setMatrixAt(i, m.compose(new THREE.Vector3(s.x + fx * 1.02, s.y + 0.87, s.z + fz * 1.02), q, one));
      this.lamps.setMatrixAt(i, m.makeTranslation(s.x + fx - fz * 0.36, s.y + 0.85, s.z + fz + fx * 0.36));
    });
  }

  private air() {
    // A soft cone of light over the podium, brightest near the lamp and fading at the edges.
    this.shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 3.4, 13, 48, 1, true),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { power: { value: 0 } },
        vertexShader: `varying vec2 v; varying vec3 n; varying vec3 e;
          void main() {
            v = uv;
            vec4 p = modelViewMatrix * vec4(position, 1.0);
            n = normalize(normalMatrix * normal);
            e = normalize(-p.xyz);
            gl_Position = projectionMatrix * p;
          }`,
        fragmentShader: `uniform float power; varying vec2 v; varying vec3 n; varying vec3 e;
          void main() {
            float edge = pow(abs(dot(normalize(n), normalize(e))), 2.2);
            gl_FragColor = vec4(vec3(1.0, 0.86, 0.62), edge * v.y * smoothstep(0.0, 0.3, v.y) * power);
          }`,
      }),
    );
    this.shaft.position.set(0, 7, 2.2);
    this.shaft.rotation.x = 0.33;
    this.scene.add(this.shaft);

    const spots = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      spots[i * 3] = (hash(i + 0.1) - 0.5) * 22;
      spots[i * 3 + 1] = hash(i + 0.5) * 9 + 0.6;
      spots[i * 3 + 2] = hash(i + 0.9) * 20 - 5;
    }
    this.dust = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(spots, 3)),
      new THREE.PointsMaterial({
        size: 0.035,
        color: 0xffe9c4,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scene.add(this.dust);
  }

  private label(text: string) {
    if (text === this.plateText) return;
    this.plateText = text;
    const ctx = this.plate.getContext("2d")!;
    ctx.fillStyle = "#f7fafc";
    ctx.fillRect(0, 0, 1024, 220);
    ctx.fillStyle = "#0a2439";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const font = getComputedStyle(document.body).fontFamily;
    let size = 128;
    do ctx.font = `700 ${size}px ${font}`;
    while (ctx.measureText(text).width > 940 && (size -= 6) > 30);
    ctx.fillText(text, 512, 116);
    this.plateMap.needsUpdate = true;
  }

  private resize = () => {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75) * this.scale);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 60 : w / h < 1.2 ? 50 : 40;
    this.camera.updateProjectionMatrix();
  };

  private point = (e: PointerEvent) => {
    if (e.pointerType === "mouse")
      this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  };

  /** Where the camera stands and what it looks at. */
  private shot(t: number): [number[], number[]] {
    const drift = Math.sin(t * 0.09);
    const tall = this.camera.aspect < 0.8;
    switch (this.target.view) {
      case "home":
        return [
          [drift * 3.2, 5.4, 19.5],
          [0, tall ? -0.9 : 3.5, -3],
        ];
      case "agenda":
        return [
          [-7.5 + drift, 4.6, 11.5],
          [0.5, 4.2, -4],
        ];
      case "podium":
        return [
          [drift * 0.55, 2.35, tall ? 6.2 : 5.6],
          [0, tall ? 0.45 : 1.62, 0],
        ];
      case "floor":
        return [
          [drift * 0.4, 3.5, -2.1],
          [0, 2.1, 10],
        ];
      case "orbit":
        return [
          [Math.sin(t * 0.16) * 12, 7, 6 + Math.cos(t * 0.16) * 9],
          [0, 1.4, 5],
        ];
      case "vote":
        return [
          [drift * 0.8, tall ? 5.4 : 4.7, -2.6],
          [0, tall ? 1.2 : 2.5, 11],
        ];
      case "record":
        return [
          [10 + drift, 6.5, 12],
          [-2, 3, -2],
        ];
    }
  }

  private tick = () => {
    this.frame = requestAnimationFrame(this.tick);
    const raw = (performance.now() - this.last) / 1000;
    this.last += raw * 1000;
    const dt = Math.min(0.1, raw);
    const t = (this.time += dt);
    const s = this.target;
    const calm = this.still.matches;
    this.since += dt;

    // On a slow graphics chip, draw fewer pixels instead of fewer frames.
    if (raw < 0.5) {
      this.slow = ease(this.slow, raw, 1.2, dt);
      if (t > 4 && this.slow > 0.027 && this.scale > 0.5) {
        this.scale *= 0.75;
        this.slow = 0.016;
        if (this.scale < 0.6) this.beam.castShadow = false;
        this.resize();
      }
    }

    const [spot, look] = this.shot(calm ? 0 : t);
    if (!this.settled || calm) {
      this.spot.fromArray(spot);
      this.look.fromArray(look);
    } else {
      (["x", "y", "z"] as const).forEach((k, i) => {
        this.spot[k] = ease(this.spot[k], spot[i], 1.7, dt);
        this.look[k] = ease(this.look[k], look[i], 2.1, dt);
      });
      this.lean.x = ease(this.lean.x, this.pointer.x, 2, dt);
      this.lean.y = ease(this.lean.y, this.pointer.y, 2, dt);
    }
    const far = this.spot.distanceTo(this.look) * 0.028;
    this.camera.position.set(this.spot.x + this.lean.x * far, this.spot.y - this.lean.y * far * 0.6, this.spot.z);
    this.camera.lookAt(this.look);

    this.loud = ease(this.loud, s.mood === "speaking" ? this.level() : 0, 16, dt);
    this.crowd(t, dt, calm);
    this.orator.update(t, dt, calm, s.speaker, s.view === "podium" ? this.loud : 0);

    const { power } = this.shaft.material.uniforms;
    power.value = ease(
      power.value,
      s.view === "podium" ? 0.2 : s.view === "floor" || s.view === "vote" ? 0 : 0.13,
      2,
      dt,
    );
    if (!calm) this.dust.rotation.y = t * 0.008;

    this.renderer.render(this.scene, this.camera);
    if (!this.settled) {
      this.settled = true;
      this.onFirstFrame();
    }
  };

  private crowd(t: number, dt: number, calm: boolean) {
    const s = this.target;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const size = new THREE.Vector3();
    const c = new THREE.Color();
    const idle = calm ? 0 : 1;
    this.seats.forEach(({ x, y, z, face, side, seed, row }, i) => {
      let up = 0;
      let glow = 0.35 + idle * 0.2 * Math.sin(t * 0.7 + seed * 9);
      let colour = C.calm;
      if (s.mood === "vote" && s.vote) {
        const yes = side < s.vote.yes;
        // The vote spreads from the middle outwards.
        const due = 0.5 + Math.abs(side - 0.5) * 1.5 + seed * 0.45;
        up = calm || this.since > due ? 1 : 0;
        glow = up;
        if (up || this.raised[i] > 0.05) colour = yes ? C.yes : side < s.vote.yes + s.vote.part ? C.part : C.no;
      } else if (s.mood === "deciding") {
        glow = 0.15 + 0.85 * Math.max(0, Math.sin(side * 9 - t * 3.2 * idle)) ** 5;
      } else if (s.mood === "speaking") {
        glow = 0.2 + this.loud * (0.4 + 0.6 * Math.max(0, Math.sin(row * 1.1 - t * 6)) ** 2);
      }
      this.glow[i] = ease(this.glow[i], glow, 7, dt);
      const lift = (this.raised[i] = ease(this.raised[i], up, up ? 7 : 4, dt));

      const nod = idle * Math.sin(t * (0.5 + seed) + seed * 40);
      const chat = s.mood === "deciding" ? idle * Math.sin(t * 2.2 + seed * 30) * 0.5 : 0;
      const bounce = lift * idle * Math.max(0, Math.sin(t * 5 + seed * 20)) * 0.03;
      m.compose(p.set(x, y + 0.42 + bounce, z), q.setFromEuler(e.set(0.03 * nod, face + chat * 0.3, 0, "YXZ")), one);
      this.bodies.setMatrixAt(i, m);
      e.set(0.08 * nod - 0.05, face + chat + 0.16 * idle * Math.sin(t * 0.31 + seed * 70), 0, "YXZ");
      m.compose(p.set(x, y + 1.33 + bounce, z), q.setFromEuler(e), one);
      this.heads.setMatrixAt(i, m);
      this.hairs.setMatrixAt(i, m);

      // The arm swings from the desk to above the head, with the card at the end of it.
      const [fx, fz] = [Math.sin(face), Math.cos(face)];
      const angle = 1.9 - 1.75 * lift + lift * idle * 0.05 * Math.sin(t * 4 + seed * 30);
      p.set(x - fz * 0.27, y + 0.98 + bounce, z + fx * 0.27);
      m.compose(p, q.setFromEuler(e.set(angle, face, 0, "YXZ")), one);
      this.arms.setMatrixAt(i, m);
      const out = Math.sin(angle) * 0.66;
      p.set(p.x + fx * out, p.y + Math.cos(angle) * 0.66 + 0.12 * lift, p.z + fz * out);
      m.compose(p, q.setFromEuler(e.set(0, face, 0)), size.setScalar(Math.max(0.001, lift)));
      this.cards.setMatrixAt(i, m);
      this.cards.setColorAt(i, c.set(colour));
      this.lamps.setColorAt(i, c.set(colour).multiplyScalar(0.25 + this.glow[i] * 1.3));
    });
    for (const o of [this.bodies, this.heads, this.hairs, this.arms, this.cards]) o.instanceMatrix.needsUpdate = true;
    for (const o of [this.cards, this.lamps]) o.instanceColor!.needsUpdate = true;
  }
}
