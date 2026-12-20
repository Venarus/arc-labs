import type { ReactElement } from 'react';
import type { Engine3D } from '../../engine/Engine3D';
import type { ToolId } from '../../interaction/types';
import type { MessageKey } from '../../locales/I18n';
import { useEngineText, useEngineValue, useViewportFocusKeeper } from './hooks';
import { Icon } from './icons';
import type { IconName } from './icons';

export interface EditToolbarProps {
  engine: Engine3D;
  className?: string;
  /** Lay the toolbar out vertically. */
  vertical?: boolean;
}

const TOOLS: ReadonlyArray<{ tool: ToolId; icon: IconName; label: MessageKey; tip: MessageKey }> = [
  { tool: 'select', icon: 'select', label: 'tool.select', tip: 'tool.select.tip' },
  { tool: 'move', icon: 'move', label: 'tool.move', tip: 'tool.move.tip' },
  { tool: 'rotate', icon: 'rotate', label: 'tool.rotate', tip: 'tool.rotate.tip' },
  { tool: 'wire', icon: 'wire', label: 'tool.wire', tip: 'tool.wire.tip' },
];

/**
 * Compact editing toolbar: Seç, Taşı, Döndür, Kablo Bağla, rotate / duplicate / Sil for the
 * selection, undo / redo, and "Bağlantıyı İptal Et" while a wire is being constructed.
 */
export function EditToolbar({ engine, className, vertical }: EditToolbarProps): ReactElement {
  const t = useEngineText(engine);
  const tool = useEngineValue(engine, ['toolChange'], (current) => current.getTool());
  const operation = useEngineValue(engine, ['operationChange'], (current) => current.interaction.getOperationKind());
  const selection = useEngineValue(engine, ['selectionChange', 'projectChange'], (current) => current.getSelection());
  const history = useEngineValue(engine, ['historyChange', 'projectChange'], (current) => current.getHistoryState());
  const hasComponents = selection.components.length > 0;
  const hasSelection = hasComponents || selection.wires.length > 0;
  const focusKeeper = useViewportFocusKeeper(engine);

  const classes = ['notreda-toolbar', 'notreda-toolbar--edit'];
  if (vertical) {
    classes.push('notreda-toolbar--vertical');
  }
  if (className) {
    classes.push(className);
  }

  return (
    <div className={classes.join(' ')} role="toolbar" aria-label={t('toolbar.edit')} {...focusKeeper}>
      <div className="notreda-toolbar__group">
        {TOOLS.map((entry) => (
          <button
            key={entry.tool}
            type="button"
            className="notreda-button"
            aria-pressed={tool === entry.tool}
            title={t(entry.tip)}
            onClick={() => engine.setTool(entry.tool)}
          >
            <Icon name={entry.icon} />
            {t(entry.label)}
          </button>
        ))}
      </div>
      <span className="notreda-toolbar__separator" />
      <div className="notreda-toolbar__group">
        <button
          type="button"
          className="notreda-button"
          title={t('command.rotateLeft.tip')}
          aria-label={t('command.rotateLeft')}
          disabled={!hasComponents}
          onClick={() => engine.rotateSelection(90)}
        >
          <Icon name="rotateLeft" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={t('command.rotateRight.tip')}
          aria-label={t('command.rotateRight')}
          disabled={!hasComponents}
          onClick={() => engine.rotateSelection(-90)}
        >
          <Icon name="rotateRight" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={t('command.duplicate.tip')}
          aria-label={t('command.duplicate')}
          disabled={!hasComponents}
          onClick={() => engine.duplicateSelection()}
        >
          <Icon name="duplicate" />
        </button>
        <button
          type="button"
          className="notreda-button notreda-button--danger"
          title={t('command.delete.tip')}
          disabled={!hasSelection}
          onClick={() => engine.deleteSelection()}
        >
          <Icon name="delete" />
          {t('command.delete')}
        </button>
      </div>
      <span className="notreda-toolbar__separator" />
      <div className="notreda-toolbar__group">
        <button
          type="button"
          className="notreda-button"
          title={history.undoLabel ? `${t('command.undo.tip')} - ${history.undoLabel}` : t('command.undo.tip')}
          aria-label={t('command.undo')}
          disabled={!history.canUndo}
          onClick={() => engine.undo()}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="notreda-button"
          title={history.redoLabel ? `${t('command.redo.tip')} - ${history.redoLabel}` : t('command.redo.tip')}
          aria-label={t('command.redo')}
          disabled={!history.canRedo}
          onClick={() => engine.redo()}
        >
          <Icon name="redo" />
        </button>
      </div>
      {operation === 'wire-draft' || operation === 'placement' ? (
        <>
          <span className="notreda-toolbar__separator" />
          <button
            type="button"
            className="notreda-button notreda-button--attention"
            title={t(operation === 'wire-draft' ? 'command.cancelConnection.tip' : 'command.cancel')}
            onClick={() => engine.cancelOperation()}
          >
            <Icon name="cancel" />
            {t(operation === 'wire-draft' ? 'command.cancelConnection' : 'command.cancel')}
          </button>
        </>
      ) : null}
    </div>
  );
}
