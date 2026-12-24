import { BookOpenCheck, ChevronLeft, ChevronRight, FileDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSession, useStore, useT } from '../../app/hooks';
import { bridge, resolveDefinition, setSelection } from '../../app/services';
import { libraryStore } from '../../app/stores';
import { Button, IconButton } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { BenchDrawing, buildGuide, guidePages, stepPicture } from './guide';

const TEXT = {
  title: ['Montaj kılavuzu', 'Assembly guide'],
  empty: ['Önce bir devre kurun ya da hazır bir devre açın.', 'Build a circuit or open a ready one first.'],
  intro: ['Bu devreyi gerçek parçalarla adım adım kurun.', 'Build this circuit step by step with real parts.'],
  step: ['Adım {at} / {total}', 'Step {at} of {total}'],
  previous: ['Önceki adım', 'Previous step'],
  next: ['Sonraki adım', 'Next step'],
  pdf: ['PDF olarak kaydet', 'Save as PDF'],
  saving: ['Kaydediliyor…', 'Saving…'],
  saved: ['Kaydedildi: {path}', 'Saved: {path}'],
  failed: ['Kaydedilemedi: {reason}', 'Not saved: {reason}'],
  need: ['Gerekenler', 'What you need'],
  note: ['Çizimler tezgâhın üstten görünüşüdür; yeni eklenen parça turuncudur.', 'The drawings show the bench from above; the part that is added is orange.'],
} as const;

export function GuideCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const [at, setAt] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // `definitions` is a dependency on purpose: the parts are known once the library is there.
  const guide = useMemo(() => (project && project.components.length > 0 ? buildGuide(project, resolveDefinition, language) : null), [project, language, definitions]);
  const drawing = useMemo(() => (project && guide ? new BenchDrawing(project, resolveDefinition) : null), [project, guide]);
  const total = guide?.steps.length ?? 0;
  const index = Math.min(at, Math.max(0, total - 1));
  const step = guide?.steps[index];
  const picture = useMemo(() => (drawing && guide ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stepPicture(drawing, guide.steps, index))}` : ''), [drawing, guide, index]);
  useEffect(() => setAt(0), [project?.id]);

  const go = (next: number): void => {
    setAt(next);
    const target = guide?.steps[next];
    const component = target?.componentIds[0];
    const wire = target?.wireIds[0];
    // The bench shows the part or the first wire of the step, too.
    if (component) setSelection({ kind: 'component', id: component });
    else if (wire) setSelection({ kind: 'wire', id: wire });
  };
  const save = async (): Promise<void> => {
    if (!project || !guide) return;
    setBusy(true);
    try {
      const pages = guidePages(project, guide, resolveDefinition, language);
      const outcome = await bridge.drawing.exportPdf({ pages, title: `${guide.name} – ${say('title')}`, suggestedName: `${guide.name} ${say('title')}` });
      if (!outcome.ok) setMessage(say('failed', { reason: outcome.error.message }));
      else if (outcome.value) setMessage(say('saved', { path: outcome.value.filePath }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <BenchCard id="guide" icon={<BookOpenCheck size={18} strokeWidth={1.6} />} title={say('title')} note={guide ? say('note') : undefined}>
      {!guide || !step ? (
        <p>{say('empty')}</p>
      ) : (
        <div className="nl-guide" data-testid="guide" data-step={index + 1} data-steps={total}>
          <div className="nl-lesson__where">
            <span>{say('step', { at: index + 1, total })}</span>
            <span>
              <IconButton label={say('previous')} icon={<ChevronLeft {...ICON_SMALL} />} disabled={index === 0} data-testid="guide-previous" onClick={() => go(index - 1)} />
              <IconButton label={say('next')} icon={<ChevronRight {...ICON_SMALL} />} disabled={index >= total - 1} data-testid="guide-next" onClick={() => go(index + 1)} />
            </span>
          </div>
          <img src={picture} alt="" />
          <h3>{step.title}</h3>
          {step.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <details>
            <summary>{say('need')}</summary>
            <ul className="nl-battery__list">
              {guide.materials.map((material) => (
                <li key={material.references.join()}>
                  <span>
                    {material.count} × {[material.name, material.value].filter(Boolean).join(', ')}
                  </span>
                </li>
              ))}
            </ul>
          </details>
          <div className="nl-card__actions">
            <Button variant="primary" icon={<FileDown {...ICON_SMALL} />} disabled={busy} data-testid="guide-pdf" onClick={() => void save()}>
              {say(busy ? 'saving' : 'pdf')}
            </Button>
          </div>
          {message && (
            <p className="nl-task__note" data-testid="guide-message">
              {message}
            </p>
          )}
        </div>
      )}
    </BenchCard>
  );
}
