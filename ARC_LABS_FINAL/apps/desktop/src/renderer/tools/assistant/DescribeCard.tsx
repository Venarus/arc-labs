import { LoaderCircle, Sparkles, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { describeCircuit, EXAMPLES } from '../../../integration/assistant/describe';
import { askForCircuit, circuitPrompt } from '../../../integration/assistant/model';
import { useStore, useT } from '../../app/hooks';
import { resolveDefinition } from '../../app/services';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { askModel, assistantStore, loadModel, modelReady, stopModel } from './assistantLive';
import { ModelSettings, problemText } from './ModelSettings';
import { ProposalView } from './ProposalView';

const TEXT = {
  title: ['Yazıdan devre', 'A circuit from a sentence'],
  note: ['Hazır kurallar algılayıcı, eşik, LED, buzzer, motor, servo, röle ve ekranları bilir. Daha serbest istekler için isteğe bağlı bir dil modeli bağlayabilirsiniz.', 'The built-in rules know sensors, limits, LEDs, buzzers, motors, servos, relays and displays. For freer wishes you can connect a language model.'],
  ask: ['Ne yapsın?', 'What shall it do?'],
  placeholder: ['Örnek: Karanlıkta yanan lamba yap', 'Example: a lamp that comes on in the dark'],
  make: ['Devreyi hazırla', 'Prepare the circuit'],
  model: ['Dil modeline sor', 'Ask the language model'],
  stop: ['Durdur', 'Stop'],
  thinking: ['Model düşünüyor; yanıt denetlenecek…', 'The model is thinking; its answer will be checked…'],
  examples: ['Şunları deneyin', 'Try these'],
  lost: ['Bunu hazır kurallarla kuramadım. Ne ölçüleceğini ve ne çalışacağını yazın: “Sıcaklık 30 dereceyi geçince fan çalışsın” gibi.', 'The built-in rules cannot build this. Say what is measured and what shall work: “Run a fan when it is above 30 degrees”.'],
  orModel: ['Ya da aynı cümleyi dil modeline sorun.', 'Or ask the language model with the same sentence.'],
  declined: ['Model bunu kuramayacağını söyledi: {reason}', 'The model says that it cannot build this: {reason}'],
  broken: ['Modelin önerdiği devre denetimden geçmedi, bu yüzden kurulmadı:', 'The circuit of the model did not pass the check and was not built:'],
} as const;

export function DescribeCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const lingo = language === 'en' ? 'en' : 'tr';
  const { sentence, made, model } = useStore(assistantStore, (state) => state);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; list?: readonly string[] } | null>(null);
  useEffect(() => void loadModel(), []);
  const ready = modelReady(model);
  const offered = made?.from === 'text' ? made : null;

  const prepare = (wish: string): void => {
    const proposal = describeCircuit(wish, lingo);
    assistantStore.setState({ sentence: wish, made: proposal ? { proposal, from: 'text', offline: true, projectId: null } : null });
    setMessage(proposal ? null : { text: `${say('lost')}${ready ? ` ${say('orModel')}` : ''}` });
  };
  const ask = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    assistantStore.setState({ made: null });
    try {
      const outcome = await askForCircuit(askModel, { system: circuitPrompt(lingo, resolveDefinition), text: sentence.trim() }, resolveDefinition, sentence);
      if (outcome.kind === 'circuit') assistantStore.setState({ made: { proposal: outcome.proposal, from: 'text', offline: false, projectId: null } });
      else if (outcome.kind === 'declined') setMessage({ text: say('declined', { reason: outcome.reason }) });
      else setMessage({ text: say('broken'), list: outcome.problems.slice(0, 5) });
    } catch (error) {
      setMessage({ text: problemText(error, lingo === 'en') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <BenchCard id="describe" icon={<Sparkles size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <form
        className="nl-describe"
        onSubmit={(event) => {
          event.preventDefault();
          if (sentence.trim() !== '') prepare(sentence);
        }}
      >
        <label htmlFor="describe-sentence">{say('ask')}</label>
        <textarea
          id="describe-sentence"
          className="nl-input"
          rows={2}
          maxLength={2000}
          value={sentence}
          placeholder={say('placeholder')}
          data-testid="describe-sentence"
          onChange={(event) => assistantStore.setState({ sentence: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="nl-card__actions">
          <Button variant={offered ? 'secondary' : 'primary'} type="submit" disabled={sentence.trim() === '' || busy} data-testid="describe-make">
            {say('make')}
          </Button>
          {ready &&
            (busy ? (
              <Button variant="secondary" icon={<Square {...ICON_SMALL} />} data-testid="describe-stop" onClick={stopModel}>
                {say('stop')}
              </Button>
            ) : (
              <Button variant="secondary" disabled={sentence.trim() === ''} data-testid="describe-ask" onClick={() => void ask()}>
                {say('model')}
              </Button>
            ))}
        </div>
      </form>
      {busy && (
        <p className="nl-describe__busy" role="status">
          <LoaderCircle {...ICON_SMALL} />
          {say('thinking')}
        </p>
      )}
      {message && (
        <div className="nl-task__hint" role="status" data-testid="describe-message">
          {message.text}
          {message.list && (
            <ul>
              {message.list.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {offered && <ProposalView made={offered} />}
      {!offered && !busy && (
        <section className="nl-describe__examples">
          <h4>{say('examples')}</h4>
          {EXAMPLES[lingo].map((example, index) => (
            <button key={example} type="button" data-testid={`describe-example-${index}`} onClick={() => prepare(example)}>
              {example}
            </button>
          ))}
        </section>
      )}
      <ModelSettings />
    </BenchCard>
  );
}
