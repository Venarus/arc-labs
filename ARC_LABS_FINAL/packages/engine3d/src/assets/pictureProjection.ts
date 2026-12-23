import { Box3, BufferAttribute, Vector3 } from 'three';
import type { BufferGeometry, Matrix4 } from 'three';

/**
 * Texture coordinates for a surface that shows a picture but was modelled without them: the glass
 * of a display module, the segments of a digit, the lenses of an LED ring.
 *
 * The picture is laid flat over the bounds of the node, seen from the side the node faces: its first
 * row (v = 0) is at the top as the viewer sees it. A component stands on the ground (+Y is up) and is
 * looked at from the front (+Z), so a screen that faces up has its top at the back (-Z).
 */

type Axis = 'x' | 'y' | 'z';

export interface PictureFrame {
  /** Axis the surface faces along: the one the node is thinnest in. */
  axis: Axis;
  /** True when it faces towards larger coordinates. */
  positive: boolean;
}

/** Which way a node faces: along its thinnest extent, away from the middle of the component. */
export function pictureFrame(node: Box3, body: Box3): PictureFrame {
  const size = node.getSize(new Vector3());
  // A surface as thin in one direction as in another is taken to face up, as nearly all of them do.
  const thinnest = Math.min(size.x, size.y, size.z) * 1.001;
  const axis: Axis = size.y <= thinnest ? 'y' : size.z <= thinnest ? 'z' : 'x';
  const middle = (box: Box3): number => (box.min[axis] + box.max[axis]) / 2;
  return { axis, positive: middle(node) >= middle(body) };
}

/** Gives a geometry the texture coordinates of the picture. `matrix` leads from the geometry to the component. */
export function projectPicture(geometry: BufferGeometry, matrix: Matrix4, node: Box3, frame: PictureFrame): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  const point = new Vector3();
  const share = (axis: Axis, fromLowEnd: boolean): number => {
    const extent = node.max[axis] - node.min[axis];
    if (!(extent > 0)) return 0;
    return fromLowEnd ? (point[axis] - node.min[axis]) / extent : (node.max[axis] - point[axis]) / extent;
  };
  for (let index = 0; index < position.count; index += 1) {
    point.fromBufferAttribute(position, index).applyMatrix4(matrix);
    if (frame.axis === 'y') {
      uv[index * 2] = share('x', frame.positive);
      uv[index * 2 + 1] = share('z', true);
    } else {
      uv[index * 2] = frame.axis === 'z' ? share('x', frame.positive) : share('z', !frame.positive);
      uv[index * 2 + 1] = share('y', false);
    }
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
