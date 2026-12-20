import { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import type { InstancePose, InstancePoseStore } from '../components/InstancePoseStore';
import type { ResolvedDefinition, ResolvedPin } from '../components/resolvedDefinition';
import { canSeat } from '../connectivity/compatibility';
import { usageCount } from '../connectivity/ProjectIndex';
import type { ProjectIndex } from '../connectivity/ProjectIndex';
import type { PinReference } from '../shared/contract';
import { issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { pinKey } from '../shared/ids';
import { matePairKey } from './collision';
import type { CollisionHit, CollisionWorld, MovingBody } from './collision';

/**
 * Resolves where a rigid group of components ends up when the user moves, rotates or places it.
 *
 * Order of rules
 *   1. Pin snapping: if every insertion pin of the moved root components can be seated in a
 *      free, compatible socket near the requested position, the group snaps into that seat.
 *   2. Otherwise the group is placed freely: optional grid snapping, then it is put down on
 *      the bench or on a support surface declared by another component.
 *   3. The result is checked for blocking collisions and placement restrictions.
 *
 * The resolver only PROPOSES pin contacts. Connectivity changes when the tool that uses the
 * proposal emits explicit `pin.connect` / `pin.disconnect` commands on user confirmation.
 */

export interface PlacementMember {
  id: string;
  definition: ResolvedDefinition;
  /** World matrix at the start of the operation. */
  startMatrix: Matrix4;
  /** Roots are the components the user acts on; other members follow rigidly. */
  isRoot: boolean;
}

export interface PlacementRequest {
  members: readonly PlacementMember[];
  primaryId: string;
  /** Requested rigid motion: every member matrix becomes `desired * startMatrix`. */
  desired: Matrix4;
  /** Try to seat insertion pins in sockets. */
  snapPins: boolean;
  /** Let a single root component turn to the orientation of the host it snaps into. */
  alignToHost: boolean;
  /** Grid step in millimetres for free placement, or null. */
  gridStep: number | null;
  /** Put the group down on the surface below the primary component. */
  settle: boolean;
  /**
   * Horizontal search radius for seats around the reference pin. Defaults to
   * {@link PIN_SNAP_RADIUS_MM}; a small value only accepts poses that already are valid seats.
   */
  seatRadius?: number;
  /**
   * Let a single root component also try the two quarter turns of its heading when the requested
   * heading has no seat, or only a seat that joins pins of the component through one conductor
   * of the host (an IC lying along a terminal strip instead of across the centre channel). For a
   * component that is being placed and whose heading the user has not chosen; requires
   * `alignToHost`.
   */
  quarterTurns?: boolean;
}

export interface ProposedContact {
  pin: PinReference;
  target: PinReference;
}

export interface PlacementResult {
  /** Final rigid motion. */
  delta: Matrix4;
  /** Final world matrix per member ID. */
  matrices: Map<string, Matrix4>;
  /** Seats found for the insertion pins of the root components. */
  contacts: ProposedContact[];
  snap: 'pins' | 'grid' | 'none';
  /** Quarter turns the resolver added to the requested heading to find the seat (see `quarterTurns`); 0 otherwise. */
  quarterTurns: number;
  valid: boolean;
  problem: ValidationIssue | null;
  hit: CollisionHit | null;
}

/** Horizontal search radius in millimetres around the reference pin. */
export const PIN_SNAP_RADIUS_MM = 4.2;
/** Maximum distance in millimetres between a pin and the socket it is matched with. */
export const PIN_SEAT_TOLERANCE_MM = 0.35;
const MIN_DIRECTION_DOT = 0.98;
const MAX_SEAT_CANDIDATES = 24;
const HALF_PI = Math.PI / 2;
/**
 * Quarter turns tried for a component whose requested heading does not seat cleanly. A quarter
 * turn to the left comes first: it brings an IC whose rows run front to back into the usual
 * position across the channel, pin 1 at the front left.
 */
const QUARTER_TURNS: readonly number[] = [1, 3];

interface PlugEntry {
  member: PlacementMember;
  pin: ResolvedPin;
}

interface SeatAlignment {
  /** Rotation applied to the group around the origin of the reference component. */
  rotation: Quaternion;
  /** World position of the reference pin after that rotation. */
  rotatedReference: Vector3;
}

/** A pose in which every insertion pin sits in a socket. */
interface Seat {
  delta: Matrix4;
  contacts: ProposedContact[];
  /** Quarter turns added to the requested heading; absent for the requested heading itself. */
  quarters?: number;
}

interface SeatCandidate {
  pose: InstancePose;
  socket: ResolvedPin;
  world: Vector3;
  alignment: SeatAlignment;
  distance: number;
}

const UP = new Vector3(0, 1, 0);

function matesOf(contacts: readonly ProposedContact[]): Set<string> {
  const mates = new Set<string>();
  for (const contact of contacts) {
    mates.add(matePairKey(contact.pin.componentId, contact.target.componentId));
  }
  return mates;
}

export class PlacementResolver {
  private readonly scratchMatrix = new Matrix4();
  private readonly scratchPoint = new Vector3();
  private readonly scratchDirection = new Vector3();
  private readonly scratchLocal = new Vector3();
  private readonly scratchBox = new Box3();
  private readonly socketBuffer: ResolvedPin[] = [];

  constructor(
    private readonly poses: InstancePoseStore,
    private readonly collision: CollisionWorld,
    private readonly getIndex: () => ProjectIndex,
  ) {}

  resolve(request: PlacementRequest): PlacementResult {
    const memberIds = new Set(request.members.map((member) => member.id));
    const index = this.getIndex();
    const delta = request.desired.clone();
    let contacts: ProposedContact[] = [];
    let snap: PlacementResult['snap'] = 'none';
    let quarterTurns = 0;

    // 1. Pin snapping -----------------------------------------------------------------------
    const plugs: PlugEntry[] = [];
    for (const member of request.members) {
      if (!member.isRoot) {
        continue;
      }
      for (const pin of member.definition.insertionPins) {
        const seatedIn = index.pinUsage({ componentId: member.id, pinId: pin.id }).seatedIn;
        if (seatedIn && memberIds.has(seatedIn.componentId)) {
          continue;
        }
        plugs.push({ member, pin });
      }
    }
    if (request.snapPins && plugs.length > 0) {
      // Prefer the nearest seat that is free of collisions; fall back to the nearest seat.
      const isFree = (seatDelta: Matrix4, seatContacts: readonly ProposedContact[]): boolean =>
        this.collision.findBlocking({
          moving: request.members.map((member) => ({
            id: member.id,
            definition: member.definition,
            matrix: new Matrix4().multiplyMatrices(seatDelta, member.startMatrix),
          })),
          mates: matesOf(seatContacts),
        }) === null;
      let seat: Seat | null = this.findSeat(request, plugs, memberIds, index, isFree);
      if (request.quarterTurns && request.alignToHost && plugs.length > 1) {
        seat = this.separatedSeat(request, plugs, memberIds, index, isFree, seat);
      }
      if (seat) {
        delta.copy(seat.delta);
        contacts = seat.contacts;
        snap = 'pins';
        quarterTurns = seat.quarters ?? 0;
      }
    }

    // 2. Free placement ---------------------------------------------------------------------
    const primary = request.members.find((member) => member.id === request.primaryId) ?? request.members[0];
    if (snap !== 'pins' && primary) {
      const origin = this.scratchPoint.setFromMatrixPosition(this.scratchMatrix.multiplyMatrices(delta, primary.startMatrix));
      if (request.gridStep && request.gridStep > 0) {
        const snappedX = Math.round(origin.x / request.gridStep) * request.gridStep;
        const snappedZ = Math.round(origin.z / request.gridStep) * request.gridStep;
        delta.premultiply(new Matrix4().makeTranslation(snappedX - origin.x, 0, snappedZ - origin.z));
        origin.set(snappedX, origin.y, snappedZ);
        snap = 'grid';
      }
      if (request.settle) {
        const surfaceY = this.surfaceHeightBelow(origin.x, origin.z, memberIds);
        const lowest = this.lowestPoint(request.members, delta);
        if (Number.isFinite(lowest)) {
          delta.premultiply(new Matrix4().makeTranslation(0, surfaceY - lowest, 0));
        }
      }
    }

    // 3. Final matrices and validation ------------------------------------------------------
    const matrices = new Map<string, Matrix4>();
    const moving: MovingBody[] = [];
    for (const member of request.members) {
      const matrix = new Matrix4().multiplyMatrices(delta, member.startMatrix);
      matrices.set(member.id, matrix);
      moving.push({ id: member.id, definition: member.definition, matrix });
    }

    let problem: ValidationIssue | null = null;
    let hit: CollisionHit | null = null;
    const seatedRoots = new Set(contacts.map((contact) => contact.pin.componentId));
    for (const member of request.members) {
      if (member.isRoot && member.definition.definition.placement.requiresHost && !seatedRoots.has(member.id)) {
        const stillSeated = index.hosts.get(member.id);
        const seatedInMember = stillSeated ? Array.from(stillSeated).some((hostId) => memberIds.has(hostId)) : false;
        if (!seatedInMember) {
          problem = issue('PLACEMENT_REQUIRES_HOST', { componentId: member.id });
          break;
        }
      }
    }
    if (!problem) {
      hit = this.collision.findBlocking({ moving, mates: matesOf(contacts) });
      if (hit) {
        problem = issue('PLACEMENT_COLLISION', { componentId: hit.movingId, otherId: hit.otherId });
      }
    }

    return { delta, matrices, contacts, snap, quarterTurns, valid: problem === null, problem, hit };
  }

  /** Height of the highest support surface (or the bench at 0) below a world XZ position. */
  surfaceHeightBelow(x: number, z: number, ignoreIds: ReadonlySet<string>): number {
    let height = 0;
    for (const pose of this.poses.values()) {
      const definition = pose.definition;
      if (!definition || definition.supportSurfaces.length === 0 || ignoreIds.has(pose.id)) {
        continue;
      }
      const inverse = this.poses.inverseOf(pose.id);
      if (!inverse) {
        continue;
      }
      const origin = this.scratchLocal.setFromMatrixPosition(pose.matrix);
      const local = this.scratchDirection.set(x, origin.y, z).applyMatrix4(inverse);
      for (const surface of definition.supportSurfaces) {
        if (local.x < surface.min.x || local.x > surface.max.x || local.z < surface.min.z || local.z > surface.max.z) {
          continue;
        }
        const worldY = this.scratchLocal.set(local.x, surface.y, local.z).applyMatrix4(pose.matrix).y;
        if (worldY > height) {
          height = worldY;
        }
      }
    }
    return height;
  }

  /** Lowest world Y of all collision volumes of the group under a rigid motion. */
  lowestPoint(members: readonly PlacementMember[], delta: Matrix4): number {
    let lowest = Infinity;
    const corner = this.scratchLocal;
    for (const member of members) {
      const matrix = this.scratchMatrix.multiplyMatrices(delta, member.startMatrix);
      for (const box of member.definition.collisionBoxes) {
        for (let index = 0; index < 8; index += 1) {
          corner
            .set(
              index & 1 ? box.box.max.x : box.box.min.x,
              index & 2 ? box.box.max.y : box.box.min.y,
              index & 4 ? box.box.max.z : box.box.min.z,
            )
            .applyMatrix4(matrix);
          if (corner.y < lowest) {
            lowest = corner.y;
          }
        }
      }
    }
    return lowest;
  }

  /**
   * How many pins of the moved components a seat joins to another of their pins through one
   * conductor of a host: two leads in the same terminal strip. Pins the component joins itself
   * (the two legs on one side of a push button) do not count.
   */
  joinedPins(contacts: readonly ProposedContact[], members: readonly PlacementMember[]): number {
    const conductors = new Map<string, string>();
    let joined = 0;
    for (const contact of contacts) {
      const socket = this.poses.get(contact.target.componentId)?.definition?.pinById.get(contact.target.pinId);
      if (!socket || socket.groupId === null) {
        continue;
      }
      const member = members.find((candidate) => candidate.id === contact.pin.componentId);
      const ownGroup = member?.definition.pinById.get(contact.pin.pinId)?.groupId ?? null;
      const own = pinKey(contact.pin.componentId, ownGroup === null ? `pin:${contact.pin.pinId}` : `group:${ownGroup}`);
      const conductor = pinKey(contact.target.componentId, socket.groupId);
      const first = conductors.get(conductor);
      if (first === undefined) {
        conductors.set(conductor, own);
      } else if (first !== own) {
        joined += 1;
      }
    }
    return joined;
  }

  /**
   * The seat of the requested heading, unless a quarter turn of the root component gives one that
   * joins fewer of its pins through the host. The requested heading wins every tie, so a
   * component that already seats cleanly is never turned.
   */
  private separatedSeat(
    request: PlacementRequest,
    plugs: readonly PlugEntry[],
    memberIds: ReadonlySet<string>,
    index: ProjectIndex,
    isFree: (delta: Matrix4, contacts: readonly ProposedContact[]) => boolean,
    seat: Seat | null,
  ): Seat | null {
    const roots = request.members.filter((member) => member.isRoot);
    const root = roots[0];
    if (roots.length !== 1 || !root) {
      return seat;
    }
    let best = seat;
    let fewest = seat ? this.joinedPins(seat.contacts, request.members) : Infinity;
    if (fewest === 0) {
      return seat;
    }
    const pivot = new Vector3().setFromMatrixPosition(root.startMatrix);
    const turn = new Matrix4();
    const toPivot = new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
    const fromPivot = new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z);
    for (const quarters of QUARTER_TURNS) {
      // desired * (turn about the origin of the root component): the component turns in place.
      turn.makeRotationY(quarters * HALF_PI).premultiply(fromPivot).multiply(toPivot);
      const turned = this.findSeat({ ...request, desired: request.desired.clone().multiply(turn) }, plugs, memberIds, index, isFree);
      if (!turned) {
        continue;
      }
      const joined = this.joinedPins(turned.contacts, request.members);
      if (joined < fewest) {
        best = { ...turned, quarters };
        fewest = joined;
        if (joined === 0) {
          break;
        }
      }
    }
    return best;
  }

  /**
   * Searches the seat nearest to the requested pose in which every insertion pin sits in a
   * free compatible socket.
   *
   * With alignment enabled the root component is first turned around its own origin so that
   * its pins point into the host and its heading matches the host by a multiple of 90 degrees.
   * The reference pin of the turned component then selects the nearest sockets.
   */
  private findSeat(
    request: PlacementRequest,
    plugs: readonly PlugEntry[],
    memberIds: ReadonlySet<string>,
    index: ProjectIndex,
    isFree: (delta: Matrix4, contacts: readonly ProposedContact[]) => boolean,
  ): Seat | null {
    const reference = plugs.find((plug) => plug.member.id === request.primaryId) ?? (plugs[0] as PlugEntry);
    const referenceMatrix = new Matrix4().multiplyMatrices(request.desired, reference.member.startMatrix);
    const referenceWorld = reference.pin.position.clone().applyMatrix4(referenceMatrix);
    const referenceDirection = reference.pin.direction.clone().transformDirection(referenceMatrix);
    const origin = new Vector3().setFromMatrixPosition(referenceMatrix);
    const leverArm = referenceWorld.distanceTo(origin);
    const rootCount = request.members.reduce((count, member) => count + (member.isRoot ? 1 : 0), 0);
    const mayAlign = request.alignToHost && rootCount === 1;
    const searchRadius = request.seatRadius ?? PIN_SNAP_RADIUS_MM;
    const reach = searchRadius + (mayAlign ? leverArm : 0);

    const candidates: SeatCandidate[] = [];
    const world = new Vector3();
    const rootX = new Vector3();
    const hostX = new Vector3();
    const cross = new Vector3();
    const yawRotation = new Quaternion();

    for (const pose of this.poses.values()) {
      const definition = pose.definition;
      if (!definition || definition.socketPins.length === 0 || memberIds.has(pose.id)) {
        continue;
      }
      const bounds = this.poses.worldBounds(pose.id, this.scratchBox);
      if (
        !bounds ||
        origin.x < bounds.min.x - reach - leverArm ||
        origin.x > bounds.max.x + reach + leverArm ||
        origin.z < bounds.min.z - reach - leverArm ||
        origin.z > bounds.max.z + reach + leverArm
      ) {
        continue;
      }
      // One alignment per distinct socket direction of this host.
      const alignments = new Map<number, SeatAlignment | null>();
      for (const socket of definition.socketPins) {
        const local = socket.direction;
        const key =
          Math.round((local.x + 1) * 1000) * 4_000_000 +
          Math.round((local.y + 1) * 1000) * 2000 +
          Math.round((local.z + 1) * 1000);
        let alignment = alignments.get(key);
        if (alignment === undefined) {
          alignment = null;
          const direction = local.clone().transformDirection(pose.matrix);
          if (direction.dot(UP) <= -0.7) {
            const rotation = new Quaternion();
            let usable = true;
            if (mayAlign) {
              // Turn the plug direction into the socket direction, then snap the heading to
              // the nearest quarter turn relative to the host.
              rotation.setFromUnitVectors(referenceDirection, direction);
              rootX.set(1, 0, 0).transformDirection(referenceMatrix).applyQuaternion(rotation);
              hostX.set(1, 0, 0).transformDirection(pose.matrix);
              rootX.addScaledVector(direction, -rootX.dot(direction));
              hostX.addScaledVector(direction, -hostX.dot(direction));
              if (rootX.lengthSq() > 1e-8 && hostX.lengthSq() > 1e-8) {
                rootX.normalize();
                hostX.normalize();
                const angle = Math.atan2(cross.crossVectors(hostX, rootX).dot(direction), hostX.dot(rootX));
                const snapped = Math.round(angle / HALF_PI) * HALF_PI;
                yawRotation.setFromAxisAngle(direction, snapped - angle);
                rotation.premultiply(yawRotation);
              }
            } else if (referenceDirection.dot(direction) < MIN_DIRECTION_DOT) {
              usable = false;
            }
            if (usable) {
              alignment = {
                rotation,
                rotatedReference: referenceWorld.clone().sub(origin).applyQuaternion(rotation).add(origin),
              };
            }
          }
          alignments.set(key, alignment);
        }
        if (alignment === null) {
          continue;
        }
        world.copy(socket.position).applyMatrix4(pose.matrix);
        const distance = Math.hypot(
          world.x - alignment.rotatedReference.x,
          world.z - alignment.rotatedReference.z,
        );
        if (distance > searchRadius) {
          continue;
        }
        if (!canSeat(reference.pin.definition.contact, socket.definition.contact)) {
          continue;
        }
        candidates.push({ pose, socket, world: world.clone(), alignment, distance });
      }
    }
    if (candidates.length === 0) {
      return null;
    }
    candidates.sort((a, b) => a.distance - b.distance || b.world.y - a.world.y);

    const candidateDelta = new Matrix4();
    const rotationMatrix = new Matrix4();
    const toOrigin = new Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
    const fromOrigin = new Matrix4();

    let fallback: Seat | null = null;
    const limit = Math.min(candidates.length, MAX_SEAT_CANDIDATES);
    for (let candidateIndex = 0; candidateIndex < limit; candidateIndex += 1) {
      const candidate = candidates[candidateIndex] as SeatCandidate;
      const { rotation, rotatedReference } = candidate.alignment;
      // delta = move reference pin onto the socket * turn around the root origin * requested motion
      fromOrigin.makeTranslation(
        origin.x + candidate.world.x - rotatedReference.x,
        origin.y + candidate.world.y - rotatedReference.y,
        origin.z + candidate.world.z - rotatedReference.z,
      );
      rotationMatrix.makeRotationFromQuaternion(rotation);
      candidateDelta.multiplyMatrices(fromOrigin, rotationMatrix).multiply(toOrigin).multiply(request.desired);

      const contacts = this.matchAllPlugs(plugs, candidateDelta, memberIds, index);
      if (!contacts) {
        continue;
      }
      if (isFree(candidateDelta, contacts)) {
        return { delta: candidateDelta.clone(), contacts };
      }
      fallback ??= { delta: candidateDelta.clone(), contacts };
    }
    return fallback;
  }

  /** Matches every plug pin with a free compatible socket, or returns null if any pin has none. */
  private matchAllPlugs(
    plugs: readonly PlugEntry[],
    delta: Matrix4,
    memberIds: ReadonlySet<string>,
    index: ProjectIndex,
  ): ProposedContact[] | null {
    const contacts: ProposedContact[] = [];
    const taken = new Set<string>();
    const matrix = new Matrix4();
    const world = new Vector3();
    const direction = new Vector3();
    const socketDirection = new Vector3();
    let currentMember: PlacementMember | null = null;

    for (const plug of plugs) {
      if (plug.member !== currentMember) {
        matrix.multiplyMatrices(delta, plug.member.startMatrix);
        currentMember = plug.member;
      }
      world.copy(plug.pin.position).applyMatrix4(matrix);
      direction.copy(plug.pin.direction).transformDirection(matrix);

      let match: PinReference | null = null;
      for (const pose of this.poses.values()) {
        const grid = pose.definition?.socketGrid;
        if (!grid || memberIds.has(pose.id)) {
          continue;
        }
        const bounds = this.poses.worldBounds(pose.id, this.scratchBox);
        if (!bounds || !bounds.expandByScalar(1).containsPoint(world)) {
          continue;
        }
        const inverse = this.poses.inverseOf(pose.id);
        if (!inverse) {
          continue;
        }
        this.socketBuffer.length = 0;
        const local = this.scratchLocal.copy(world).applyMatrix4(inverse);
        grid.query(local, PIN_SEAT_TOLERANCE_MM, this.socketBuffer);
        for (const socket of this.socketBuffer) {
          if (!canSeat(plug.pin.definition.contact, socket.definition.contact)) {
            continue;
          }
          socketDirection.copy(socket.direction).transformDirection(pose.matrix);
          if (direction.dot(socketDirection) < MIN_DIRECTION_DOT) {
            continue;
          }
          const target: PinReference = { componentId: pose.id, pinId: socket.id };
          const key = pinKey(target.componentId, target.pinId);
          if (taken.has(key)) {
            continue;
          }
          if (usageCount(index.pinUsage(target), { componentIds: memberIds }) >= socket.capacity) {
            continue;
          }
          match = target;
          taken.add(key);
          break;
        }
        if (match) {
          break;
        }
      }
      if (!match) {
        return null;
      }
      contacts.push({ pin: { componentId: plug.member.id, pinId: plug.pin.id }, target: match });
    }
    return contacts;
  }
}
