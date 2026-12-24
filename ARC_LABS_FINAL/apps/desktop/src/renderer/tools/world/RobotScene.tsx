import { useEffect, useRef } from 'react';
import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type Material,
} from 'three';
import { CAR, sensorPlaces, type CarState } from '../../../integration/robot/robot';
import { reflectanceAt, TAPE, WALL_HEIGHT, WALL_THICKNESS, type Track } from '../../../integration/robot/track';
import { motion, robotStore, trail } from './robotLive';

export type RobotView = 'overview' | 'chase' | 'top';

/** Everything of the scene is remembered, to be thrown away with it. */
class Workshop {
  readonly scene = new Scene();
  private readonly garbage: { dispose(): void }[] = [];

  keep<T extends { dispose(): void }>(thing: T): T {
    this.garbage.push(thing);
    return thing;
  }

  matte(color: string, roughness = 0.7, metalness = 0): MeshStandardMaterial {
    return this.keep(new MeshStandardMaterial({ color, roughness, metalness }));
  }

  add(parent: Group | Scene, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
    const mesh = new Mesh(this.keep(geometry), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    for (const thing of this.garbage) thing.dispose();
  }
}

/** The plan has y upwards; in the scene that is −z. */
function buildFloor(shop: Workshop, track: Track): void {
  const floor = shop.add(shop.scene, new PlaneGeometry(track.width, track.height), shop.matte('#e8e3d8', 0.92), track.width / 2, 0, -track.height / 2);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const ground = shop.add(shop.scene, new PlaneGeometry(12_000, 12_000), shop.matte('#191a1d', 1), track.width / 2, -1, -track.height / 2);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  if (track.line) {
    const { points, closed } = track.line;
    const count = closed ? points.length : points.length - 1;
    const corners: number[] = [];
    const indices: number[] = [];
    for (let index = 0; index <= count; index += 1) {
      const point = points[index % points.length]!;
      const before = points[(index - 1 + points.length) % points.length]!;
      const after = points[(index + 1) % points.length]!;
      const [dx, dy] = [after.x - before.x, after.y - before.y];
      const length = Math.hypot(dx, dy) || 1;
      const [nx, ny] = [(-dy / length) * (TAPE / 2), (dx / length) * (TAPE / 2)];
      corners.push(point.x + nx, 0.6, -(point.y + ny), point.x - nx, 0.6, -(point.y - ny));
      if (index > 0) indices.push(2 * index - 2, 2 * index - 1, 2 * index, 2 * index - 1, 2 * index + 1, 2 * index);
    }
    const tape = new BufferGeometry();
    tape.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3));
    tape.setIndex(indices);
    tape.computeVertexNormals();
    const material = shop.matte('#111113', 0.6);
    material.side = 2;
    shop.add(shop.scene, tape, material).castShadow = false;
  }
  const wood = shop.matte('#a9835a', 0.75);
  for (const { from, to } of track.walls) {
    const length = Math.hypot(to.x - from.x, to.y - from.y) + WALL_THICKNESS;
    const wall = shop.add(shop.scene, new BoxGeometry(length, WALL_HEIGHT, WALL_THICKNESS), wood, (from.x + to.x) / 2, WALL_HEIGHT / 2, -(from.y + to.y) / 2);
    wall.rotation.y = Math.atan2(to.y - from.y, to.x - from.x);
  }
  if (track.goal) {
    const goal = shop.add(shop.scene, new CircleGeometry(track.goal.radius, 48), shop.matte('#4f9d69', 0.8), track.goal.x, 0.8, -track.goal.y);
    goal.rotation.x = -Math.PI / 2;
    goal.castShadow = false;
  }
}

interface CarModel {
  root: Group;
  wheels: [Group, Group];
  lamps: Mesh[];
}

/** The car, built around the middle of its axle and looking along +x. */
function buildCar(shop: Workshop, lineSensors: number, eye: boolean): CarModel {
  const root = new Group();
  shop.scene.add(root);
  const deck = shop.matte('#d8a860', 0.55);
  const dark = shop.matte('#26272b', 0.7);
  const yellow = shop.matte('#e2b22c', 0.6);
  const metal = shop.matte('#b9bcc2', 0.35, 0.6);
  shop.add(root, new BoxGeometry(CAR.length * 0.82, 4, 88), deck, 32, 44, 0);
  shop.add(root, new BoxGeometry(CAR.length * 0.62, 3, 78), deck, 26, 74, 0);
  for (const [x, z] of [[-26, 30], [-26, -30], [78, 30], [78, -30]] as const) shop.add(root, new CylinderGeometry(2.6, 2.6, 30, 12), metal, x, 59, z);
  // Board, driver and battery on the upper deck.
  shop.add(root, new BoxGeometry(62, 8, 50), shop.matte('#0f7f89', 0.5), 52, 80, 0);
  shop.add(root, new BoxGeometry(12, 9, 11), metal, 78, 87, 12);
  shop.add(root, new BoxGeometry(30, 18, 34), shop.matte('#b3322c', 0.5), 0, 54, 0);
  shop.add(root, new BoxGeometry(20, 18, 66), dark, -18, 85, 0);
  // Motors with their gear boxes, wheels, and the ball at the front.
  const wheels = ([1, -1] as const).map((side) => {
    shop.add(root, new BoxGeometry(62, 20, 17), yellow, 16, 32, -side * 38);
    const wheel = new Group();
    wheel.position.set(0, CAR.wheel, -side * (CAR.axle / 2 - 8));
    root.add(wheel);
    const tyre = shop.add(wheel, new CylinderGeometry(CAR.wheel, CAR.wheel, 24, 40), dark);
    tyre.rotation.x = Math.PI / 2;
    const rim = shop.add(wheel, new CylinderGeometry(CAR.wheel * 0.72, CAR.wheel * 0.72, 25, 32), yellow);
    rim.rotation.x = Math.PI / 2;
    for (let spoke = 0; spoke < 3; spoke += 1) {
      const bar = shop.add(wheel, new BoxGeometry(CAR.wheel * 1.3, 6, 26), dark);
      bar.rotation.z = (spoke * Math.PI) / 3;
    }
    return wheel;
  }) as [Group, Group];
  shop.add(root, new SphereGeometry(11, 20, 16), metal, 96, 11, 0);
  shop.add(root, new CylinderGeometry(9, 12, 22, 20), dark, 96, 30, 0);
  const lamps: Mesh[] = [];
  for (let index = 0; index < lineSensors; index += 1) {
    const z = -((lineSensors - 1) / 2 - index) * CAR.spread;
    shop.add(root, new BoxGeometry(14, 6, 12), shop.matte('#2456a8', 0.5), CAR.nose, 14, z);
    const lamp = shop.add(root, new SphereGeometry(4.4, 14, 10), shop.keep(new MeshStandardMaterial({ color: '#3a1715', emissive: new Color('#ff3b2a'), emissiveIntensity: 0 })), CAR.nose, 50, z);
    lamps.push(lamp);
  }
  if (eye) {
    shop.add(root, new BoxGeometry(3, 22, 48), shop.matte('#1d4f9e', 0.5), CAR.eye - 12, 62, 0);
    for (const side of [1, -1]) {
      const barrel = shop.add(root, new CylinderGeometry(9, 9, 13, 28), metal, CAR.eye - 5, 62, side * 13);
      barrel.rotation.z = Math.PI / 2;
      const membrane = shop.add(root, new CylinderGeometry(7, 7, 13.4, 24), dark, CAR.eye - 5, 62, side * 13);
      membrane.rotation.z = Math.PI / 2;
    }
  }
  return { root, wheels, lamps };
}

const between = (from: number, to: number, share: number): number => from + (to - from) * share;

/** The car at this moment: between the last two states of the circuit. */
function shownCar(): CarState {
  const share = Math.min(1, (performance.now() - motion.at) / motion.span);
  const { from, to } = motion;
  return { ...to, x: between(from.x, to.x, share), y: between(from.y, to.y, share), heading: between(from.heading, to.heading, share), leftTurn: between(from.leftTurn, to.leftTurn, share), rightTurn: between(from.rightTurn, to.rightTurn, share) };
}

export function RobotScene({ track, lineSensors, eye, view, label }: { track: Track; lineSensors: number; eye: boolean; view: RobotView; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const viewNow = useRef(view);
  viewNow.current = view;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    element.appendChild(renderer.domElement);
    const shop = new Workshop();
    const { scene } = shop;
    scene.background = new Color('#141517');
    scene.fog = new Fog('#141517', 3000, 9000);
    scene.add(new AmbientLight('#ffffff', 1.1));
    const sun = new DirectionalLight('#fff4e4', 2.2);
    const reach = Math.hypot(track.width, track.height) / 2;
    const middle = new Vector3(track.width / 2, 0, -track.height / 2);
    sun.position.set(middle.x - 500, 1500, middle.z + 700);
    sun.target.position.copy(middle);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 100, far: 4000 });
    sun.shadow.bias = -0.0008;
    scene.add(sun, sun.target);
    buildFloor(shop, track);
    const car = buildCar(shop, lineSensors, eye);
    const trace = shop.keep(new BufferGeometry());
    const tracePoints = new Float32Array(1500 * 3);
    trace.setAttribute('position', new BufferAttribute(tracePoints, 3));
    const path = new Line(trace, shop.keep(new LineBasicMaterial({ color: '#c06a2b', transparent: true, opacity: 0.75 })));
    path.frustumCulled = false;
    scene.add(path);
    const camera = new PerspectiveCamera(40, 1, 10, 12_000);
    const eyeAt = new Vector3();
    const lookAt = new Vector3();
    let first = true;

    const aim = (shown: CarState): void => {
      const [x, z] = [shown.x, -shown.y];
      const [forwardX, forwardZ] = [Math.cos(shown.heading), -Math.sin(shown.heading)];
      let wantedEye: Vector3;
      let wantedLook: Vector3;
      if (viewNow.current === 'chase') {
        wantedEye = new Vector3(x - forwardX * 430, 300, z - forwardZ * 430);
        wantedLook = new Vector3(x + forwardX * 160, 30, z + forwardZ * 160);
      } else {
        const half = Math.tan((camera.fov * Math.PI) / 360);
        const distance = Math.max(track.height / 2 / half, track.width / 2 / (half * camera.aspect)) * (viewNow.current === 'top' ? 1.06 : 1.12);
        wantedEye = viewNow.current === 'top' ? new Vector3(middle.x, distance, middle.z + 1) : new Vector3(middle.x, distance * 0.82, middle.z + distance * 0.62);
        wantedLook = middle;
      }
      const share = first ? 1 : 0.09;
      eyeAt.lerp(wantedEye, share);
      lookAt.lerp(wantedLook, share);
      first = false;
      camera.position.copy(eyeAt);
      camera.lookAt(lookAt);
    };

    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0) return;
      if (renderer.domElement.clientWidth !== width || renderer.domElement.clientHeight !== height) {
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
      const shown = shownCar();
      car.root.position.set(shown.x, 0, -shown.y);
      car.root.rotation.y = shown.heading;
      car.wheels[0].rotation.z = -shown.leftTurn;
      car.wheels[1].rotation.z = -shown.rightTurn;
      sensorPlaces(shown, lineSensors).forEach((place, index) => {
        (car.lamps[index]!.material as MeshStandardMaterial).emissiveIntensity = reflectanceAt(track, place) < 50 ? 2.4 : 0;
      });
      trail.forEach((point, index) => tracePoints.set([point.x, 1.4, -point.y], index * 3));
      trace.setDrawRange(0, trail.length);
      (trace.getAttribute('position') as BufferAttribute).needsUpdate = true;
      aim(shown);
      renderer.render(scene, camera);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      shop.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [track, lineSensors, eye]);

  return <div ref={host} className="nl-robot__scene" role="img" aria-label={label} data-testid="robot-scene" data-track={robotStore.getState().track.id} />;
}
