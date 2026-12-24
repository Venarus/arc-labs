import { Box3, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { pictureFrame, projectPicture } from '../../src/assets/pictureProjection';

/** A part 40 mm wide, 10 mm high and 20 mm deep, standing on the ground. */
const BODY = new Box3(new Vector3(-20, 0, -10), new Vector3(20, 10, 10));
const box = (min: [number, number, number], max: [number, number, number]): Box3 => new Box3(new Vector3(...min), new Vector3(...max));

const UP = box([-15, 9.8, -6], [15, 10, 6]);
const FRONT = box([-15, 2, 9.9], [15, 8, 10]);
const BACK = box([-15, 2, -10], [15, 8, -9.9]);
const LEFT = box([-20, 2, -6], [-19.9, 8, 6]);
const RIGHT = box([19.9, 2, -6], [20, 8, 6]);

/** Texture coordinates the projection gives a point of the node. */
function at(node: Box3, point: [number, number, number], matrix = new Matrix4()): [number, number] {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(new Vector3(...point).applyMatrix4(matrix.clone().invert()).toArray()), 3));
  projectPicture(geometry, matrix, node, pictureFrame(node, BODY));
  const uv = geometry.getAttribute('uv');
  return [Number(uv.getX(0).toFixed(4)), Number(uv.getY(0).toFixed(4))];
}

describe('pictures on surfaces that were modelled without texture coordinates', () => {
  it('finds the side a surface faces', () => {
    expect(pictureFrame(UP, BODY)).toEqual({ axis: 'y', positive: true });
    expect(pictureFrame(FRONT, BODY)).toEqual({ axis: 'z', positive: true });
    expect(pictureFrame(BACK, BODY)).toEqual({ axis: 'z', positive: false });
    expect(pictureFrame(LEFT, BODY)).toEqual({ axis: 'x', positive: false });
    expect(pictureFrame(RIGHT, BODY)).toEqual({ axis: 'x', positive: true });
    // As thick as it is deep: a lens on top of a module, which faces up.
    expect(pictureFrame(box([-2, 8, -2], [2, 12, 2]), BODY)).toEqual({ axis: 'y', positive: true });
  });

  it('puts the first row of the picture at the top and its first column at the left, as the viewer sees it', () => {
    // A screen that faces up is read from the front: its top edge is at the back.
    expect([at(UP, [-15, 10, -6]), at(UP, [15, 10, 6])]).toEqual([[0, 0], [1, 1]]);
    expect([at(FRONT, [-15, 8, 10]), at(FRONT, [15, 2, 10])]).toEqual([[0, 0], [1, 1]]);
    // Seen from behind and from the sides, left and right follow the viewer.
    expect([at(BACK, [15, 8, -10]), at(BACK, [-15, 2, -10])]).toEqual([[0, 0], [1, 1]]);
    expect([at(LEFT, [-20, 8, -6]), at(LEFT, [-20, 2, 6])]).toEqual([[0, 0], [1, 1]]);
    expect([at(RIGHT, [20, 8, 6]), at(RIGHT, [20, 2, -6])]).toEqual([[0, 0], [1, 1]]);
    expect(at(UP, [0, 10, 0])).toEqual([0.5, 0.5]);
  });

  it('follows the place of the geometry inside the component', () => {
    const moved = new Matrix4().makeRotationY(Math.PI / 3).setPosition(4, 1, -7).scale(new Vector3(2, 2, 2));
    expect(at(UP, [15, 10, -6], moved)).toEqual([1, 0]);
    expect(at(FRONT, [0, 5, 10], moved)).toEqual([0.5, 0.5]);
  });

  it('gives a surface without extent one place of the picture instead of a division by zero', () => {
    const point = box([1, 2, 3], [1, 2, 3]);
    expect(at(point, [1, 2, 3])).toEqual([0, 0]);
  });
});
