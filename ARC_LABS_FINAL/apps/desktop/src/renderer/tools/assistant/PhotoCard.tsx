import { Camera, ImagePlus, LoaderCircle, ScanSearch, Square, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { askForCircuit, photoPrompt } from '../../../integration/assistant/model';
import { useStore, useT } from '../../app/hooks';
import { resolveDefinition } from '../../app/services';
import { Button, IconButton } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { askModel, assistantStore, loadModel, modelReady, pictureOf, stopModel } from './assistantLive';
import { ModelSettings, problemText } from './ModelSettings';
import { ProposalView } from './ProposalView';

const TEXT = {
  title: ['Fotoğraftan devre', 'A circuit from a photo'],
  note: ['Bu bir denemedir: üst üste binen kablolar ve küçük yazılar yanlış okunabilir. Sonucu fotoğrafla karşılaştırın, sonra çalıştırın.', 'This is an attempt: crossing wires and small print can be misread. Compare the result with the photo, then run it.'],
  need: ['Fotoğraftaki parçaları ve kabloları tanımak için resim okuyabilen bir dil modeli gerekir. Bu bilgisayarda çalışan bir modeli ya da kendi anahtarınızla bir hizmeti aşağıda bağlayın.', 'Recognising parts and wires needs a language model that reads images. Connect one that runs on this computer, or a service with your own key, below.'],
  drop: ['Breadboard fotoğrafını buraya bırakın ya da seçin', 'Drop a photo of the breadboard here or choose one'],
  hint: ['Tam üstten, bol ışıkta ve bütün kart görünecek biçimde çekin.', 'Take it straight from above, in good light, with the whole board in view.'],
  remove: ['Fotoğrafı kaldır', 'Remove the photo'],
  words: ['Fotoğrafta görünmeyenler (isteğe bağlı)', 'What the photo does not show (optional)'],
  wordsExample: ['Örnek: direnç 220 ohm, mavi kablo GND', 'Example: the resistor has 220 ohm, the blue wire is GND'],
  read: ['Devreyi çıkar', 'Read the circuit'],
  stop: ['Durdur', 'Stop'],
  reading: ['Model fotoğrafa bakıyor…', 'The model looks at the photo…'],
  unreadable: ['Bu dosya bir resim olarak açılamadı.', 'This file cannot be opened as an image.'],
  declined: ['Model bir devre çıkaramadı: {reason}', 'The model could not make out a circuit: {reason}'],
  broken: ['Çıkarılan devre denetimden geçmedi, bu yüzden kurulmadı:', 'The circuit did not pass the check and was not built:'],
} as const;

export function PhotoCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const lingo = language === 'en' ? 'en' : 'tr';
  const { picture, made, model } = useStore(assistantStore, (state) => state);
  const [words, setWords] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; list?: readonly string[] } | null>(null);
  useEffect(() => void loadModel(), []);
  const ready = modelReady(model);
  const offered = made?.from === 'photo' ? made : null;

  const take = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setMessage(null);
    try {
      assistantStore.setState({ picture: await pictureOf(file, file.name), made: null });
    } catch {
      setMessage({ text: say('unreadable') });
    }
  };
  const read = async (): Promise<void> => {
    if (!picture) return;
    setBusy(true);
    setMessage(null);
    assistantStore.setState({ made: null });
    const image = { type: picture.type, data: picture.data };
    try {
      const wish = words.trim() === '' ? 'Read the circuit in the photo.' : `Read the circuit in the photo. The user adds: ${words.trim()}`;
      const outcome = await askForCircuit((question) => askModel({ ...question, image }), { system: photoPrompt(lingo, resolveDefinition), text: wish }, resolveDefinition);
      if (outcome.kind === 'circuit') assistantStore.setState({ made: { proposal: outcome.proposal, from: 'photo', offline: false, projectId: null } });
      else if (outcome.kind === 'declined') setMessage({ text: say('declined', { reason: outcome.reason }) });
      else setMessage({ text: say('broken'), list: outcome.problems.slice(0, 5) });
    } catch (error) {
      setMessage({ text: problemText(error, lingo === 'en') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <BenchCard id="photo" icon={<Camera size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div className="nl-photo" data-ready={ready} data-testid="photo">
        {!ready && model && (
          <p className="nl-task__hint" data-testid="photo-need">
            {say('need')}
          </p>
        )}
        {picture ? (
          <figure>
            <img src={picture.url} alt={picture.name} data-testid="photo-picture" />
            <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} data-testid="photo-remove" onClick={() => assistantStore.setState({ picture: null, made: null })} />
          </figure>
        ) : (
          <label
            className="nl-photo__drop"
            data-over={over}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOver(false);
              void take(event.dataTransfer.files[0]);
            }}
          >
            <ImagePlus size={26} strokeWidth={1.3} />
            <strong>{say('drop')}</strong>
            <small>{say('hint')}</small>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid="photo-file"
              onChange={(event) => {
                void take(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </label>
        )}
        {picture && ready && !offered && (
          <>
            <input className="nl-input" value={words} maxLength={600} aria-label={say('words')} placeholder={say('wordsExample')} data-testid="photo-words" onChange={(event) => setWords(event.target.value)} />
            <div className="nl-card__actions">
              {busy ? (
                <Button variant="secondary" icon={<Square {...ICON_SMALL} />} onClick={stopModel}>
                  {say('stop')}
                </Button>
              ) : (
                <Button variant="primary" icon={<ScanSearch {...ICON_SMALL} />} data-testid="photo-read" onClick={() => void read()}>
                  {say('read')}
                </Button>
              )}
            </div>
          </>
        )}
        {busy && (
          <p className="nl-describe__busy" role="status">
            <LoaderCircle {...ICON_SMALL} />
            {say('reading')}
          </p>
        )}
        {message && (
          <div className="nl-task__hint" role="status" data-testid="photo-message">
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
        {model && <ModelSettings open={!ready} />}
      </div>
    </BenchCard>
  );
}
