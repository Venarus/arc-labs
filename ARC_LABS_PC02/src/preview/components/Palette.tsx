import type { DragEvent, ReactElement } from 'react';
import { useEngineValue } from '../../integration/react';
import type { ComponentDefinition } from '../../shared/contract';
import type { PreviewText } from '../previewText';
import type { PreviewWorkspace } from '../previewWorkspace';

export interface PaletteProps {
  workspace: PreviewWorkspace;
  text: PreviewText;
}

/** A transparent 1 x 1 pixel image, so that the 3D preview is the only drag feedback. */
const EMPTY_DRAG_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * CSS modifiers of the colour swatch: the category first, then the last segment of the
 * definition ID, so that a style sheet rule may refine single definitions (for example the
 * green LED). Colours live in `preview.css` because the preview runs under a strict CSP.
 */
function swatchClassName(definition: ComponentDefinition): string {
  const base = 'preview-palette__swatch';
  const tail = (definition.id.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  const category = definition.category.toLowerCase().replace(/[^a-z0-9-]/g, '');
  return tail ? `${base} ${base}--${category} ${base}--${tail}` : `${base} ${base}--${category}`;
}

/**
 * "Bileşen Ekle": the component definitions that are registered with the engine.
 * A click starts placing with the pointer; dragging an entry into the viewport places it on drop.
 */
export function Palette({ workspace, text }: PaletteProps): ReactElement {
  const { engine } = workspace;
  const locale = useEngineValue(engine, ['localeChange'], (current) => current.i18n.locale);
  const placing = useEngineValue(engine, ['operationChange'], (current) => current.interaction.getPlacementDefinitionId());
  const definitions = workspace.definitions;

  const displayName = (definition: ComponentDefinition): string => definition.names?.[locale] ?? definition.name;

  const onDragStart = (event: DragEvent<HTMLButtonElement>, definition: ComponentDefinition): void => {
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('text/plain', displayName(definition));
    const image = new Image();
    image.src = EMPTY_DRAG_IMAGE;
    event.dataTransfer.setDragImage(image, 0, 0);
    engine.beginExternalDrag(definition.id);
  };

  return (
    <aside className="preview-panel preview-palette" aria-label={engine.i18n.t('command.addComponent')}>
      <h2 className="preview-panel__title">{engine.i18n.t('command.addComponent')}</h2>
      <p className="preview-panel__hint">{text('palette.hint')}</p>
      <ul className="preview-palette__list">
        {definitions.map((definition) => (
          <li key={definition.id}>
            <button
              type="button"
              className="preview-palette__item"
              aria-pressed={placing === definition.id}
              title={definition.description ?? displayName(definition)}
              draggable
              onDragStart={(event) => onDragStart(event, definition)}
              onDragEnd={() => engine.endExternalDrag()}
              onClick={(event) => {
                if (placing === definition.id) {
                  engine.cancelOperation();
                } else {
                  engine.beginPlacement(definition.id);
                }
                if (event.detail > 0) {
                  // Shortcuts such as R (rotate the preview) and Escape act on the viewport.
                  engine.focus();
                }
              }}
            >
              <span className={swatchClassName(definition)} aria-hidden="true" />
              <span className="preview-palette__text">
                <span className="preview-palette__name">{displayName(definition)}</span>
                <span className="preview-palette__meta">
                  {placing === definition.id
                    ? text('palette.active')
                    : `${definition.dimensions.x.toFixed(1)} × ${definition.dimensions.z.toFixed(1)} mm · ${text('palette.pins', { count: definition.pins.length })}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
