import { useEffect, useState } from 'react';
import { CONTRACT_VERSION } from '../../shared/contract/version';
import { useStore, useT } from '../app/hooks';
import { bridge, closeDialog, openDialog } from '../app/services';
import { appInfoStore } from '../app/stores';
import { Button, Field } from '../ui/controls';
import { Dialog } from '../ui/Dialog';
import { BrandMark } from '../ui/icons';

function Licenses() {
  const { t } = useT();
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void bridge.licenses.get().then((result) => {
      if (!cancelled) setText(result.ok ? result.value : null);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <Dialog
      title={t('dialogs.licensesTitle')}
      onClose={closeDialog}
      width={760}
      testId="dialog-licenses"
      footer={
        <Button variant="primary" onClick={closeDialog} data-autofocus>
          {t('common.close')}
        </Button>
      }
    >
      <p className="nl-dialog__text">{t('dialogs.licensesIntro')}</p>
      {text === undefined ? (
        <p className="nl-dialog__note">{t('common.loading')}</p>
      ) : text === null ? (
        <p className="nl-dialog__note" data-testid="licenses-missing">
          {t('dialogs.licensesUnavailable')}
        </p>
      ) : (
        <pre className="nl-licenses" data-testid="licenses-text" tabIndex={0}>
          {text}
        </pre>
      )}
    </Dialog>
  );
}

/** Version and environment information reported by the running application. */
export default function AboutDialog({ section }: { section: 'about' | 'licenses' }) {
  const { t, locale } = useT();
  const info = useStore(appInfoStore, (state) => state.info);
  if (section === 'licenses') return <Licenses />;
  const milliseconds = (value: number | null): string => (value === null ? '—' : `${new Intl.NumberFormat(locale).format(value)} ms`);
  return (
    <Dialog
      title={t('dialogs.aboutTitle')}
      onClose={closeDialog}
      width={480}
      testId="dialog-about"
      footer={
        <>
          <Button variant="ghost" onClick={() => openDialog({ kind: 'licenses' })}>
            {t('menu.licenses')}
          </Button>
          <span className="nl-dialog__spacer" />
          <Button variant="primary" onClick={closeDialog} data-autofocus>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <div className="nl-about__brand">
        <BrandMark size={36} />
        <div>
          <p className="nl-wordmark nl-wordmark--large">
            NOTREDA <span>Labs</span>
          </p>
          <p className="nl-dialog__note">{t('app.tagline')}</p>
        </div>
      </div>
      <Field label={t('dialogs.aboutAppVersion')}>
        <span className="nl-value nl-value--mono" data-testid="about-version">
          {info?.version ?? __APP_VERSION__}
        </span>
      </Field>
      <Field label={t('dialogs.aboutContract')}>
        <span className="nl-value nl-value--mono">{CONTRACT_VERSION}</span>
      </Field>
      {info && (
        <>
          <Field label="Electron">
            <span className="nl-value nl-value--mono">{info.versions.electron}</span>
          </Field>
          <Field label="Chromium">
            <span className="nl-value nl-value--mono">{info.versions.chrome}</span>
          </Field>
          <Field label="Node.js">
            <span className="nl-value nl-value--mono">{info.versions.node}</span>
          </Field>
          <Field label={t('dialogs.aboutPlatform')}>
            <span className="nl-value nl-value--mono">
              {info.platform} {info.arch} · {info.osVersion}
            </span>
          </Field>
          <Field label={t('dialogs.aboutStartup')}>
            <span className="nl-value nl-value--mono" data-testid="about-startup">
              {milliseconds(info.startup.windowReadyMs)}
            </span>
          </Field>
          <Field label={t('dialogs.aboutGpu')}>
            <span className="nl-value">{info.hardwareAcceleration ? t('dialogs.aboutGpuEnabled') : t('dialogs.aboutGpuDisabled')}</span>
          </Field>
        </>
      )}
      <p className="nl-dialog__note">{t('dialogs.aboutPrivacy')}</p>
    </Dialog>
  );
}
