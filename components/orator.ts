import * as THREE from "three";

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const SIZE = 1.12;

/** The opponent at the podium: a figure built from simple shapes that breathes, blinks and speaks with its whole body. */
export class Orator {
  readonly group = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private mouth: THREE.Mesh;
  private lids: THREE.Mesh[];
  private arms: { upper: THREE.Group; lower: THREE.Group; side: number }[];
  private shown = 0;

  constructor() {
    const paint = (color: number, roughness: number) => new THREE.MeshStandardMaterial({ color, roughness });
    const suit = paint(0x27406a, 0.72);
    const shirt = paint(0xf6f8fa, 0.7);
    const skin = paint(0xc98f68, 0.62);
    const hair = paint(0x1b1411, 0.9);
    const tie = paint(0x009edb, 0.55);
    const dark = paint(0x15100e, 0.35);
    const white = paint(0xffffff, 0.3);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      to.add(o);
      return o;
    };
    const { torso, head } = this;

    const outline = [
      [0, 0],
      [0.21, 0],
      [0.2, 0.3],
      [0.235, 0.55],
      [0.27, 0.76],
      [0.25, 0.86],
      [0.14, 0.935],
      [0.085, 0.95],
      [0, 0.95],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    add(torso, new THREE.LatheGeometry(outline, 32).scale(1.06, 1, 0.68), suit);
    /** A strip of cloth that follows the curve of the chest, `half(v)` wide at each height, with v from 0 at the top. */
    const drape = (
      half: (v: number) => number,
      middle: (v: number) => number,
      top: number,
      low: number,
      out: number,
    ) => {
      const g = new THREE.PlaneGeometry(1, 1, 8, 16);
      const at = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i++) {
        const v = 0.5 - at.getY(i);
        const y = top + (low - top) * v;
        const x = middle(v) + at.getX(i) * 2 * half(v);
        const up = outline.findIndex((p) => p.y >= y && p.y > 0);
        const [p, q] = [outline[up - 1], outline[up]];
        const r = p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + out;
        at.setXYZ(i, x, y, 0.68 * r * Math.sqrt(Math.max(0, 1 - (x / (1.06 * r)) ** 2)));
      }
      g.computeVertexNormals();
      return g;
    };
    const lapel = paint(0x16263f, 0.6);
    add(
      torso,
      drape(
        (v) => 0.088 * (1 - v),
        () => 0,
        0.937,
        0.56,
        0.006,
      ),
      shirt,
    );
    add(
      torso,
      drape(
        (v) => (v < 0.9 ? 0.017 + 0.016 * v : 0.31 * (1 - v)),
        () => 0,
        0.93,
        0.6,
        0.014,
      ),
      tie,
    );
    for (const s of [-1, 1])
      add(
        torso,
        drape(
          (v) => 0.032 * Math.sin(Math.PI * (0.12 + 0.88 * v)) ** 0.7,
          (v) => s * 0.104 * (1 - v),
          0.934,
          0.55,
          0.011,
        ),
        lapel,
      );
    add(torso, new THREE.SphereGeometry(0.023, 14, 10).scale(1, 0.9, 0.7), tie, 0, 0.931, 0.082);
    add(torso, new THREE.CylinderGeometry(0.052, 0.066, 0.14, 18), skin, 0, 0.98, 0.005);
    add(torso, new THREE.CylinderGeometry(0.066, 0.083, 0.045, 24, 1, true), shirt, 0, 0.955, 0.004);

    head.position.set(0, 1.02, 0.015);
    add(head, new THREE.SphereGeometry(0.15, 36, 28).scale(0.9, 1.16, 0.98), skin, 0, 0.13, 0);
    const cap = new THREE.SphereGeometry(0.162, 36, 24, 0, Math.PI * 2, 0, Math.PI / 1.72).scale(0.93, 1.1, 1);
    add(head, cap, hair, 0, 0.148, -0.014).rotation.x = -0.62;
    for (const s of [-1, 1]) {
      add(head, new THREE.SphereGeometry(0.032, 14, 10).scale(0.5, 1, 0.8), skin, s * 0.136, 0.125, 0);
      add(head, new THREE.SphereGeometry(0.021, 16, 12).scale(1.15, 0.95, 0.6), white, s * 0.05, 0.155, 0.128);
      add(head, new THREE.SphereGeometry(0.0135, 14, 12), dark, s * 0.05, 0.155, 0.139);
      const brow = new THREE.CapsuleGeometry(0.0065, 0.042, 4, 8).rotateZ(Math.PI / 2 + s * 0.03);
      add(head, brow, hair, s * 0.052, 0.193, 0.134);
    }
    add(head, new THREE.SphereGeometry(0.021, 14, 12).scale(0.8, 1.25, 1), skin, 0, 0.115, 0.148);
    this.lids = [-1, 1].map((s) =>
      add(head, new THREE.SphereGeometry(0.0235, 14, 10).scale(1.15, 1, 0.65), skin, s * 0.05, 0.155, 0.129),
    );
    this.mouth = add(head, new THREE.SphereGeometry(0.03, 18, 12).scale(1.15, 0.55, 0.4), dark, 0, 0.052, 0.134);

    this.arms = [-1, 1].map((side) => {
      const upper = new THREE.Group();
      upper.position.set(side * 0.285, 0.8, 0);
      add(upper, new THREE.CapsuleGeometry(0.06, 0.26, 6, 14).translate(0, -0.15, 0), suit);
      const lower = new THREE.Group();
      lower.position.set(0, -0.31, 0);
      add(lower, new THREE.CapsuleGeometry(0.05, 0.22, 6, 14).translate(0, -0.12, 0), suit);
      add(lower, new THREE.CylinderGeometry(0.046, 0.046, 0.03, 14), shirt, 0, -0.268, 0);
      add(lower, new THREE.SphereGeometry(0.05, 16, 12).scale(0.8, 1.3, 0.55), skin, 0, -0.33, 0);
      upper.add(lower);
      torso.add(upper);
      return { upper, lower, side };
    });
    torso.add(head);
    torso.position.y = 0.72;
    this.group.add(torso);
  }

  /** `loud` is how loud the voice is right now, from 0 to 1. */
  update(t: number, dt: number, calm: boolean, present: boolean, loud: number) {
    this.shown = calm ? +present : ease(this.shown, +present, 5, dt);
    this.group.visible = this.shown > 0.02;
    if (!this.group.visible) return;
    const k = calm ? 0 : 1;
    const talk = Math.min(1, loud * 2.5);
    this.group.scale.setScalar(SIZE * (0.6 + 0.4 * this.shown));
    this.torso.scale.y = 1 + 0.006 * k * Math.sin(t * 1.7);
    this.torso.rotation.set(0.03 + 0.03 * talk, k * 0.1 * Math.sin(t * 0.55), k * 0.018 * Math.sin(t * 0.8));
    this.head.rotation.set(
      k * (0.05 * Math.sin(t * 1.9) * talk + 0.05 * loud),
      k * 0.28 * Math.sin(t * 0.43 + 1),
      k * 0.04 * Math.sin(t * 1.1),
    );
    const open = Math.min(1, loud * 2.2) * (0.55 + 0.45 * Math.abs(Math.sin(t * 13)));
    this.mouth.scale.set(1 - 0.25 * open, 0.28 + 1.25 * open, 1);
    this.lids.forEach((l) => l.scale.setScalar(k && t % 3.7 < 0.13 ? 1 : 0.001));

    // At rest the hands lie on the podium. While talking they lift and open, each in its own rhythm.
    for (const { upper, lower, side } of this.arms) {
      const beat = k * talk * (0.5 + 0.5 * Math.sin(t * (side < 0 ? 2.3 : 1.7) + side));
      upper.rotation.x = ease(upper.rotation.x, -0.55 - 0.4 * beat, 8, dt);
      upper.rotation.z = ease(upper.rotation.z, side * (0.16 + 0.3 * beat), 8, dt);
      lower.rotation.x = ease(lower.rotation.x, -0.95 - 0.8 * beat, 8, dt);
      lower.rotation.z = ease(lower.rotation.z, side * (-0.22 + 0.4 * beat), 8, dt);
    }
  }
}
