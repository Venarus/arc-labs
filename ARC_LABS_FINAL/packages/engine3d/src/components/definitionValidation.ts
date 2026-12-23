import { describeUnsafePath } from '../assets/pathSafety';
import { PIN_CONTACT_KINDS } from '../connectivity/compatibility';
import type { ComponentDefinition } from '../shared/contract';
import { issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { isValidId } from '../shared/ids';
import { isFiniteVec3 } from '../shared/math';

const MOUNTING_KINDS = new Set(['free', 'through-hole', 'plug-in', 'surface']);
const BINDING_KINDS = new Set(['emissive', 'translate', 'rotate', 'visibility', 'display', 'color']);
const CONTROL_ACTIONS = new Set(['momentary', 'toggle', 'cycle', 'adjust']);
const MAX_CONTROL_OPTIONS = 64;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
/** Largest plausible dimension of a bench-top electronic component in millimetres. */
const MAX_DIMENSION_MM = 2000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isBox(value: unknown): value is { min: unknown; max: unknown } {
  return isRecord(value) && isFiniteVec3(value.min) && isFiniteVec3(value.max);
}

/**
 * Structural validation of a component definition received from another module or a file.
 * Returns every problem found; the definition is usable only when no issue has severity "error".
 */
export function validateComponentDefinition(input: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const definitionId = isRecord(input) && typeof input.id === 'string' ? input.id : '?';
  const fail = (reason: string, path: string): void => {
    issues.push(issue('DEFINITION_INVALID', { definitionId, reason }, { path }));
  };

  if (!isRecord(input)) {
    fail('not-an-object', '');
    return issues;
  }
  if (!isValidId(input.id)) {
    fail('id', '/id');
  }
  if (!isNonEmptyString(input.version)) {
    fail('version', '/version');
  }
  if (!isNonEmptyString(input.name)) {
    fail('name', '/name');
  }
  if (!isNonEmptyString(input.category)) {
    fail('category', '/category');
  }

  // Asset reference (optional: a definition without a model is drawn as a box) -------------
  const asset = input.asset;
  if (asset === undefined) {
    // Nothing to check.
  } else if (!isRecord(asset)) {
    fail('asset', '/asset');
  } else {
    const pathProblem = describeUnsafePath(asset.uri);
    if (pathProblem !== null) {
      issues.push(
        issue(
          'ASSET_PATH_UNSAFE',
          { path: typeof asset.uri === 'string' ? asset.uri.slice(0, 120) : String(asset.uri), reason: pathProblem },
          { path: '/asset/uri' },
        ),
      );
    }
    if (asset.format !== 'glb' && asset.format !== 'gltf') {
      issues.push(
        issue('ASSET_FORMAT_UNSUPPORTED', { definitionId, format: String(asset.format) }, { path: '/asset/format' }),
      );
    }
    if (asset.units !== 'm') {
      issues.push(
        issue('ASSET_UNITS_UNSUPPORTED', { definitionId, units: String(asset.units) }, { path: '/asset/units' }),
      );
    }
    if (asset.lodDistances !== undefined) {
      const distances = asset.lodDistances;
      const valid =
        Array.isArray(distances) &&
        distances.every((value, index) => {
          const previous = index > 0 ? (distances[index - 1] as number) : 0;
          return typeof value === 'number' && Number.isFinite(value) && value > previous;
        });
      if (!valid) {
        fail('lodDistances', '/asset/lodDistances');
      }
    }
  }

  // Geometry metadata ---------------------------------------------------------------------
  if (
    !isFiniteVec3(input.dimensions) ||
    input.dimensions.x <= 0 ||
    input.dimensions.y <= 0 ||
    input.dimensions.z <= 0 ||
    Math.max(input.dimensions.x, input.dimensions.y, input.dimensions.z) > MAX_DIMENSION_MM
  ) {
    fail('dimensions', '/dimensions');
  }
  if (!isBox(input.bounds)) {
    fail('bounds', '/bounds');
  } else {
    const { min, max } = input.bounds as { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
    if (!(min.x < max.x && min.y < max.y && min.z < max.z)) {
      fail('bounds-empty', '/bounds');
    }
  }
  if (input.collision !== undefined) {
    if (!Array.isArray(input.collision)) {
      fail('collision', '/collision');
    } else {
      input.collision.forEach((box, index) => {
        if (!isBox(box) || (box as Record<string, unknown>).role === undefined) {
          fail('collision-box', `/collision/${index}`);
          return;
        }
        const role = (box as Record<string, unknown>).role;
        if (role !== 'body' && role !== 'pin') {
          fail('collision-role', `/collision/${index}/role`);
        }
      });
    }
  }

  // Pins ----------------------------------------------------------------------------------
  const pinIds = new Set<string>();
  if (!Array.isArray(input.pins)) {
    fail('pins', '/pins');
  } else {
    input.pins.forEach((pin, index) => {
      const path = `/pins/${index}`;
      if (!isRecord(pin)) {
        fail('pin', path);
        return;
      }
      if (!isValidId(pin.id)) {
        fail('pin-id', `${path}/id`);
        return;
      }
      if (pinIds.has(pin.id)) {
        issues.push(issue('ID_DUPLICATE', { kind: 'pin', id: pin.id }, { path: `${path}/id` }));
        return;
      }
      pinIds.add(pin.id);
      if (!isNonEmptyString(pin.name)) {
        fail(`pin-name:${pin.id}`, `${path}/name`);
      }
      if (!PIN_CONTACT_KINDS.includes(pin.contact as never)) {
        fail(`pin-contact:${pin.id}`, `${path}/contact`);
      }
      if (!isFiniteVec3(pin.position)) {
        fail(`pin-position:${pin.id}`, `${path}/position`);
      }
      if (pin.direction !== undefined) {
        const direction = pin.direction;
        if (!isFiniteVec3(direction) || Math.hypot(direction.x, direction.y, direction.z) < 1e-6) {
          fail(`pin-direction:${pin.id}`, `${path}/direction`);
        }
      }
      if (pin.wireAnchor !== undefined && !isFiniteVec3(pin.wireAnchor)) {
        fail(`pin-wire-anchor:${pin.id}`, `${path}/wireAnchor`);
      }
      if (
        pin.capacity !== undefined &&
        !(typeof pin.capacity === 'number' && Number.isInteger(pin.capacity) && pin.capacity >= 0)
      ) {
        fail(`pin-capacity:${pin.id}`, `${path}/capacity`);
      }
      if (pin.anchorNode !== undefined && !isNonEmptyString(pin.anchorNode)) {
        fail(`pin-anchor-node:${pin.id}`, `${path}/anchorNode`);
      }
    });
  }

  // Internal connectivity metadata --------------------------------------------------------
  const groupIds = new Set<string>();
  const groupedPins = new Set<string>();
  if (input.connectionGroups !== undefined) {
    if (!Array.isArray(input.connectionGroups)) {
      fail('connectionGroups', '/connectionGroups');
    } else {
      input.connectionGroups.forEach((group, index) => {
        const path = `/connectionGroups/${index}`;
        if (!isRecord(group) || !isValidId(group.id) || !Array.isArray(group.pinIds)) {
          fail('connection-group', path);
          return;
        }
        if (groupIds.has(group.id)) {
          issues.push(issue('ID_DUPLICATE', { kind: 'connectionGroup', id: group.id }, { path }));
          return;
        }
        groupIds.add(group.id);
        for (const pinId of group.pinIds) {
          if (typeof pinId !== 'string' || !pinIds.has(pinId)) {
            issues.push(issue('PIN_NOT_FOUND', { componentId: definitionId, pinId: String(pinId) }, { path }));
          } else if (groupedPins.has(pinId)) {
            fail(`pin-in-multiple-groups:${pinId}`, path);
          } else {
            groupedPins.add(pinId);
          }
        }
      });
    }
  }
  if (input.configurableLinks !== undefined) {
    if (!Array.isArray(input.configurableLinks)) {
      fail('configurableLinks', '/configurableLinks');
    } else {
      const linkIds = new Set<string>();
      input.configurableLinks.forEach((link, index) => {
        const path = `/configurableLinks/${index}`;
        if (
          !isRecord(link) ||
          !isValidId(link.id) ||
          !isNonEmptyString(link.name) ||
          !Array.isArray(link.groupIds) ||
          link.groupIds.length < 2 ||
          typeof link.defaultEnabled !== 'boolean'
        ) {
          fail('configurable-link', path);
          return;
        }
        if (linkIds.has(link.id)) {
          issues.push(issue('ID_DUPLICATE', { kind: 'configurableLink', id: link.id }, { path }));
          return;
        }
        linkIds.add(link.id);
        for (const groupId of link.groupIds) {
          if (typeof groupId !== 'string' || !groupIds.has(groupId)) {
            fail(`link-group:${String(groupId)}`, path);
          }
        }
      });
    }
  }

  // Placement -----------------------------------------------------------------------------
  const placement = input.placement;
  if (!isRecord(placement) || !MOUNTING_KINDS.has(String(placement.mounting))) {
    fail('placement', '/placement');
  } else {
    if (placement.rotationStep !== undefined) {
      const step = placement.rotationStep;
      if (!(typeof step === 'number' && step > 0 && step <= 360)) {
        fail('placement-rotation-step', '/placement/rotationStep');
      }
    }
    if (placement.restHeight !== undefined && !(typeof placement.restHeight === 'number' && Number.isFinite(placement.restHeight))) {
      fail('placement-rest-height', '/placement/restHeight');
    }
    if (placement.insertionPins !== undefined) {
      if (!Array.isArray(placement.insertionPins)) {
        fail('placement-insertion-pins', '/placement/insertionPins');
      } else {
        for (const pinId of placement.insertionPins) {
          if (typeof pinId !== 'string' || !pinIds.has(pinId)) {
            issues.push(
              issue('PIN_NOT_FOUND', { componentId: definitionId, pinId: String(pinId) }, { path: '/placement/insertionPins' }),
            );
          }
        }
      }
    }
    if (placement.supportSurfaces !== undefined) {
      if (!Array.isArray(placement.supportSurfaces)) {
        fail('placement-support-surfaces', '/placement/supportSurfaces');
      } else {
        placement.supportSurfaces.forEach((surface, index) => {
          const valid =
            isRecord(surface) &&
            isValidId(surface.id) &&
            typeof surface.y === 'number' &&
            isRecord(surface.min) &&
            isRecord(surface.max) &&
            typeof surface.min.x === 'number' &&
            typeof surface.min.z === 'number' &&
            typeof surface.max.x === 'number' &&
            typeof surface.max.z === 'number' &&
            surface.min.x < surface.max.x &&
            surface.min.z < surface.max.z;
          if (!valid) {
            fail('placement-support-surface', `/placement/supportSurfaces/${index}`);
          }
        });
      }
    }
  }

  // Visual bindings -----------------------------------------------------------------------
  if (input.visualBindings !== undefined) {
    if (!Array.isArray(input.visualBindings)) {
      fail('visualBindings', '/visualBindings');
    } else {
      const bindingIds = new Set<string>();
      input.visualBindings.forEach((binding, index) => {
        const path = `/visualBindings/${index}`;
        if (
          !isRecord(binding) ||
          !isValidId(binding.id) ||
          !BINDING_KINDS.has(String(binding.kind)) ||
          !isNonEmptyString(binding.node) ||
          !isNonEmptyString(binding.channel)
        ) {
          fail('visual-binding', path);
          return;
        }
        if (bindingIds.has(binding.id)) {
          issues.push(issue('ID_DUPLICATE', { kind: 'visualBinding', id: binding.id }, { path }));
          return;
        }
        bindingIds.add(binding.id);
        if (binding.color !== undefined && !(typeof binding.color === 'string' && COLOR_PATTERN.test(binding.color))) {
          fail(`visual-binding-color:${binding.id}`, `${path}/color`);
        }
        if ((binding.kind === 'translate' || binding.kind === 'rotate') && !isFiniteVec3(binding.axis)) {
          fail(`visual-binding-axis:${binding.id}`, `${path}/axis`);
        }
        if (binding.kind === 'translate' && !(typeof binding.distance === 'number' && Number.isFinite(binding.distance))) {
          fail(`visual-binding-distance:${binding.id}`, `${path}/distance`);
        }
        if (binding.surface !== undefined && binding.surface !== 'screen' && binding.surface !== 'lamps') {
          fail(`visual-binding-surface:${binding.id}`, `${path}/surface`);
        }
      });
    }
  }

  // Controls --------------------------------------------------------------------------------
  if (input.controls !== undefined) {
    if (!Array.isArray(input.controls)) {
      fail('controls', '/controls');
    } else {
      const bindingNodes = new Set<string>();
      if (Array.isArray(input.visualBindings)) {
        for (const binding of input.visualBindings) {
          if (isRecord(binding) && typeof binding.node === 'string') {
            bindingNodes.add(binding.node);
          }
        }
      }
      const controlIds = new Set<string>();
      const isOption = (value: unknown): boolean =>
        typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
      const isOptionalNumber = (value: unknown): boolean => value === undefined || (typeof value === 'number' && Number.isFinite(value));
      input.controls.forEach((control, index) => {
        const path = `/controls/${index}`;
        if (
          !isRecord(control) ||
          !isValidId(control.id) ||
          !CONTROL_ACTIONS.has(String(control.action)) ||
          !isNonEmptyString(control.node) ||
          !isNonEmptyString(control.property)
        ) {
          fail('control', path);
          return;
        }
        if (controlIds.has(control.id)) {
          issues.push(issue('ID_DUPLICATE', { kind: 'control', id: control.id }, { path }));
          return;
        }
        controlIds.add(control.id);
        // A part can only be taken hold of where the model keeps it as a node of its own.
        if (!bindingNodes.has(control.node)) {
          fail(`control-node:${control.id}`, `${path}/node`);
        }
        if (control.options !== undefined) {
          const options = control.options;
          if (!Array.isArray(options) || options.length === 0 || options.length > MAX_CONTROL_OPTIONS || !options.every(isOption)) {
            fail(`control-options:${control.id}`, `${path}/options`);
          }
        }
        if (control.action === 'cycle' && !Array.isArray(control.options)) {
          fail(`control-options:${control.id}`, `${path}/options`);
        }
        if (control.optionLabels !== undefined) {
          const labels = control.optionLabels;
          if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) {
            fail(`control-option-labels:${control.id}`, `${path}/optionLabels`);
          }
        }
        if (control.action === 'adjust') {
          const { min, max } = control;
          if (!(typeof min === 'number' && typeof max === 'number' && Number.isFinite(min) && Number.isFinite(max) && max > min)) {
            fail(`control-range:${control.id}`, path);
          }
          if (control.step !== undefined && !(typeof control.step === 'number' && control.step > 0 && Number.isFinite(control.step))) {
            fail(`control-step:${control.id}`, `${path}/step`);
          }
        }
        if (!isOptionalNumber(control.from) || !isOptionalNumber(control.to)) {
          fail(`control-travel:${control.id}`, path);
        }
        if (control.channel !== undefined && !isNonEmptyString(control.channel)) {
          fail(`control-channel:${control.id}`, `${path}/channel`);
        }
      });
    }
  }

  return issues;
}

/** Type guard built on {@link validateComponentDefinition}. */
export function isComponentDefinition(input: unknown): input is ComponentDefinition {
  return validateComponentDefinition(input).every((entry) => entry.severity !== 'error');
}
