import { CONTRACT_VERSION } from '../../shared/contract/version';
import { useModules, useT } from '../app/hooks';
import { closeDialog } from '../app/services';
import { Button } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

/** Live view of the module registry: what is registered, what it provides and what went wrong. */
export default function ModuleManagerDialog() {
  const { t, tx } = useT();
  const modules = useModules();
  return (
    <Dialog
      title={t('modules.managerTitle')}
      onClose={closeDialog}
      width={720}
      testId="dialog-modules"
      footer={
        <>
          <span className="nl-dialog__note">{t('modules.hostContract', { version: CONTRACT_VERSION })}</span>
          <span className="nl-dialog__spacer" />
          <Button variant="primary" onClick={closeDialog} data-autofocus>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <p className="nl-dialog__text">{t('modules.managerIntro')}</p>
      <ul className="nl-modules">
        {modules.map((module) => (
          <li key={module.id} data-status={module.status} data-testid={`module-${module.id}`}>
            <header>
              <span className="nl-statusdot" data-status={module.status} />
              <strong>{tx(`modules.${module.id}`)}</strong>
              <code>{module.id}</code>
              <span className="nl-badge" data-status={module.status} data-testid="module-status">
                {tx(`modules.statuses.${module.status}`)}
              </span>
            </header>
            <p>{tx(`modules.scope.${module.id}`)}</p>
            {module.version && (
              <dl>
                <div>
                  <dt>{t('modules.columnVersion')}</dt>
                  <dd>{module.version}</dd>
                </div>
                <div>
                  <dt>{t('modules.columnContract')}</dt>
                  <dd>{module.contractVersion ?? '—'}</dd>
                </div>
                {module.activationMs !== null && (
                  <div>
                    <dt>{t('modules.activationTime', { ms: Math.round(module.activationMs) })}</dt>
                    <dd />
                  </div>
                )}
                {module.faultCount > 0 && (
                  <div>
                    <dt>{t('modules.faults', { count: module.faultCount })}</dt>
                    <dd />
                  </div>
                )}
              </dl>
            )}
            {module.status === 'active' && (
              <p className="nl-modules__capabilities">
                {t('modules.capabilities')}: {module.capabilities.length > 0 ? module.capabilities.join(', ') : t('modules.noCapabilities')}
              </p>
            )}
            {module.error && (
              <p className="nl-modules__error" data-testid="module-error">
                {t('modules.lastError')}: {module.errorCode} — {module.error}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="nl-dialog__note">{t('modules.managerHowTo')}</p>
    </Dialog>
  );
}
