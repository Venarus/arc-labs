/**
 * The tools of the application: everything that is neither drawing nor running a circuit. The tools button of
 * the toolbar, the menu "Tools" and the command palette all list this table, so a new tool is one entry here.
 */
import { BatteryMedium, Blocks, BookOpenCheck, Bot, Box, Camera, CircuitBoard, Clapperboard, ClipboardList, Copy, Dices, GraduationCap, Lamp, Link, MessageCircleQuestionMark, PackagePlus, Puzzle, SearchX, ShoppingCart, Sparkles, Stethoscope, Upload, Users, UsersRound, Wifi } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { useStore } from '../app/hooks';
import { projectController } from '../app/projectController';
import { session, setWorkspace } from '../app/services';
import { appInfoStore, uiStore } from '../app/stores';
import { AdvisorCard } from './Advisor';
import { DescribeCard } from './assistant/DescribeCard';
import { ExplainCard } from './assistant/ExplainCard';
import { PhotoCard } from './assistant/PhotoCard';
import { TwinCard } from './board/TwinCard';
import { UploadCard } from './board/UploadCard';
import { BlocksCard } from './code/BlocksCard';
import { NetworkCard } from './code/NetworkCard';
import { HomeworkCard } from './learn/HomeworkCard';
import { LessonCard } from './learn/LessonCard';
import { PuzzleCard } from './learn/PuzzleCard';
import { EnclosureCard } from './make/EnclosureCard';
import { GuideCard } from './make/GuideCard';
import { ShoppingCard } from './make/ShoppingCard';
import { VideoCard } from './make/VideoCard';
import { OwnPartCard } from './ownPart/OwnPartCard';
import { CollabCard } from './share/CollabCard';
import { GalleryCard } from './share/GalleryCard';
import { ShareCard } from './share/ShareCard';
import { BatteryCard } from './try/BatteryCard';
import { FaultCard } from './try/FaultCard';
import { ToleranceCard } from './try/ToleranceCard';
import { RobotCard } from './world/RobotCard';
import { WorldCard } from './world/WorldCard';

export const TOOL_GROUPS = ['ai', 'learn', 'try', 'code', 'world', 'make', 'share'] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

export const GROUP_TITLES: Readonly<Record<ToolGroup, readonly [turkish: string, english: string]>> = {
  ai: ['Yardımcı', 'Assistant'],
  learn: ['Öğren', 'Learn'],
  try: ['Devreyi sına', 'Test the circuit'],
  code: ['Kod', 'Code'],
  world: ['Sanal dünya', 'Virtual world'],
  make: ['Gerçeğe taşı', 'Make it real'],
  share: ['Paylaş', 'Share'],
};

export interface ToolEntry {
  id: string;
  group: ToolGroup;
  icon: ReactNode;
  title: readonly [turkish: string, english: string];
  text: readonly [turkish: string, english: string];
  keywords?: readonly string[];
  /** Opens over the bench; a tool without a card says itself what it does. */
  card?: ComponentType;
  run?: () => void;
  /** Works without an open project, on the start page as well. */
  anytime?: boolean;
  /** Needs what a browser does not have. */
  desktopOnly?: boolean;
}

const ICON = { size: 20, strokeWidth: 1.5 } as const;

export const TOOLS: readonly ToolEntry[] = [
  {
    id: 'describe',
    group: 'ai',
    icon: <Sparkles {...ICON} />,
    title: ['Yazıdan devre', 'A circuit from a sentence'],
    text: ['“Karanlıkta yanan lamba yap” yazın, devre ve kod kurulsun', 'Write “a lamp that comes on in the dark” and get circuit and code'],
    keywords: ['yapay zeka', 'ai', 'yaz', 'anlat', 'otomatik', 'generate', 'describe', 'prompt'],
    card: DescribeCard,
  },
  {
    id: 'explain',
    group: 'ai',
    icon: <MessageCircleQuestionMark {...ICON} />,
    title: ['Kod açıklayıcı', 'Code explainer'],
    text: ['Programı satır satır, seçtiğiniz düzeyde anlatır', 'Explains the program line by line at the level you choose'],
    keywords: ['yapay zeka', 'ai', 'kod', 'satır', 'anlat', 'açıkla', 'explain', 'code'],
    card: ExplainCard,
  },
  {
    id: 'photo',
    group: 'ai',
    icon: <Camera {...ICON} />,
    title: ['Fotoğraftan devre', 'A circuit from a photo'],
    text: ['Breadboard fotoğrafını tezgâha aktarmayı dener (dil modeli ister)', 'Tries to read a photo of a breadboard (needs a language model)'],
    keywords: ['yapay zeka', 'ai', 'fotoğraf', 'resim', 'kamera', 'photo', 'image', 'camera'],
    card: PhotoCard,
    desktopOnly: true,
  },
  {
    id: 'own-part',
    group: 'ai',
    icon: <PackagePlus {...ICON} />,
    title: ['Kendi parçanı ekle', 'Add your own part'],
    text: ['Kütüphanede olmayan bir parçayı formla tanımlayın, kod yazmadan', 'Describe a part the library does not have in a form, without code'],
    keywords: ['parça', 'bileşen', 'özel', 'ekle', 'sensör', 'modül', 'custom', 'component', 'own', 'library'],
    card: OwnPartCard,
  },
  {
    id: 'lessons',
    group: 'learn',
    icon: <GraduationCap {...ICON} />,
    title: ['Dersler', 'Lessons'],
    text: ['226 hazır devreyle sıralı dersler ve görevler', 'Lessons and tasks with 226 ready circuits'],
    keywords: ['ders', 'öğren', 'görev', 'learn', 'course'],
    card: LessonCard,
  },
  {
    id: 'puzzles',
    group: 'learn',
    icon: <Puzzle {...ICON} />,
    title: ['Bulmacalar', 'Puzzles'],
    text: ['Eksik devreyi en az parçayla tamamlayın', 'Complete a circuit with as few parts as possible'],
    keywords: ['bulmaca', 'oyun', 'yıldız', 'game'],
    card: PuzzleCard,
  },
  {
    id: 'homework',
    group: 'learn',
    icon: <ClipboardList {...ICON} />,
    title: ['Ödev', 'Homework'],
    text: ['Ödev hazırlayın, yapın ve kendiliğinden puanlayın', 'Set, do and grade homework automatically'],
    keywords: ['öğretmen', 'öğrenci', 'not', 'puan', 'teacher', 'grade', 'class'],
    card: HomeworkCard,
  },
  {
    id: 'advisor',
    group: 'try',
    icon: <Stethoscope {...ICON} />,
    title: ['Devremde ne yanlış?', 'What is wrong with my circuit?'],
    text: ['Sık yapılan hataları bulur, 3D’de gösterir, düzeltir', 'Finds common mistakes, shows and corrects them'],
    keywords: ['hata', 'yardım', 'sorun', 'kontrol', 'problem', 'check', 'help'],
    card: AdvisorCard,
  },
  {
    id: 'tolerance',
    group: 'try',
    icon: <Dices {...ICON} />,
    title: ['Tolerans denemesi', 'Tolerance test'],
    text: ['Devre gerçek parça değerleriyle de çalışır mı?', 'Does it still work with the values real parts have?'],
    keywords: ['monte carlo', 'güvenilir', 'sapma', 'reliable'],
    card: ToleranceCard,
  },
  {
    id: 'battery',
    group: 'try',
    icon: <BatteryMedium {...ICON} />,
    title: ['Pil ömrü', 'Battery life'],
    text: ['Bu devre pille kaç saat çalışır?', 'How long does the circuit run on its battery?'],
    keywords: ['pil', 'saat', 'kapasite', 'mah', 'runtime'],
    card: BatteryCard,
  },
  {
    id: 'faults',
    group: 'try',
    icon: <SearchX {...ICON} />,
    title: ['Arıza bulma', 'Fault finding'],
    text: ['Gizli bir arızayı ölçerek bulun', 'Find a hidden fault by measuring'],
    keywords: ['arıza', 'kopuk', 'bozuk', 'ölçüm', 'exercise'],
    card: FaultCard,
  },
  {
    id: 'blocks',
    group: 'code',
    icon: <Blocks {...ICON} />,
    title: ['Bloklarla kodlama', 'Coding with blocks'],
    text: ['Blokları sürükleyin, Arduino kodu yanında yazılsın', 'Drag blocks and see the Arduino code they stand for'],
    keywords: ['blok', 'scratch', 'sürükle', 'kod', 'program', 'arduino', 'başlangıç', 'block'],
    card: BlocksCard,
  },
  {
    id: 'network',
    group: 'code',
    icon: <Wifi {...ICON} />,
    title: ['Sanal ağ', 'Virtual network'],
    text: ['ESP32’nin web sayfasını açın, gönderdiği verileri görün', 'Open the web page of an ESP32 and see the data it sends'],
    keywords: ['wifi', 'esp32', 'esp8266', 'web', 'internet', 'mqtt', 'thingspeak', 'http', 'iot', 'nesnelerin interneti'],
    card: NetworkCard,
  },
  {
    id: 'world',
    group: 'world',
    icon: <Lamp {...ICON} />,
    title: ['Sanal ortam', 'Virtual environment'],
    text: ['Işık, sıcaklık, engel ve mıknatısı fareyle taşıyın', 'Move light, heat, obstacles and magnets with the mouse'],
    keywords: ['lamba', 'ışık', 'sıcaklık', 'engel', 'mıknatıs', 'algılayıcı', 'sensör', 'sensor', 'light'],
    card: WorldCard,
  },
  {
    id: 'robot',
    group: 'world',
    icon: <Bot {...ICON} />,
    title: ['Robot pisti', 'Robot track'],
    text: ['İki motorlu aracınızı çizgide ya da labirentte sürün', 'Drive your two-motor car along a line or through a maze'],
    keywords: ['robot', 'çizgi izleyen', 'labirent', 'araba', 'motor', 'line follower', 'maze', 'car'],
    card: RobotCard,
  },
  {
    id: 'upload',
    group: 'make',
    icon: <Upload {...ICON} />,
    title: ['Karta yükle', 'Upload to a board'],
    text: ['Yazdığınız programı USB ile takılı gerçek karta aktarın', 'Put your program into a real board at the USB port'],
    keywords: ['usb', 'gerçek', 'arduino', 'esp32', 'pico', 'yükle', 'aktar', 'seri', 'upload', 'flash', 'serial'],
    card: UploadCard,
  },
  {
    id: 'twin',
    group: 'make',
    icon: <Copy {...ICON} />,
    title: ['Dijital ikiz', 'Digital twin'],
    text: ['3D model, masadaki gerçek kartı canlı izlesin', 'The 3D model follows the real board on your desk'],
    keywords: ['usb', 'gerçek', 'canlı', 'ikiz', 'izle', 'twin', 'mirror', 'live'],
    card: TwinCard,
  },
  {
    id: 'guide',
    group: 'make',
    icon: <BookOpenCheck {...ICON} />,
    title: ['Montaj kılavuzu', 'Assembly guide'],
    text: ['Devreyi gerçek parçalarla adım adım kurun, PDF alın', 'Build it with real parts, step by step, or as a PDF'],
    keywords: ['pdf', 'adım', 'kur', 'yazdır', 'print', 'instructions'],
    card: GuideCard,
  },
  {
    id: 'shopping',
    group: 'make',
    icon: <ShoppingCart {...ICON} />,
    title: ['Alışveriş listesi', 'Shopping list'],
    text: ['Gerekli parçalar, adetleri ve toplam maliyet', 'The parts, their number and the total cost'],
    keywords: ['fiyat', 'maliyet', 'satın al', 'bom', 'price', 'cost', 'buy'],
    card: ShoppingCard,
  },
  {
    id: 'enclosure',
    group: 'make',
    icon: <Box {...ICON} />,
    title: ['Kutu tasarımı', 'Enclosure'],
    text: ['Karta uygun kutu ve kapak, 3D yazıcı için STL', 'A box with a lid for the board, as STL for a 3D printer'],
    keywords: ['kutu', 'stl', '3d yazıcı', 'kapak', 'case', 'print'],
    card: EnclosureCard,
  },
  {
    id: 'kicad',
    group: 'make',
    icon: <CircuitBoard {...ICON} />,
    title: ['KiCad’e aktar', 'Export to KiCad'],
    text: ['Şemayı ve kartı KiCad projesi olarak kaydeder', 'Saves schematic and board as a KiCad project'],
    keywords: ['kicad', 'dışa aktar', 'şema', 'pcb', 'export'],
    run: () => void projectController.exportProject('kicad-project'),
  },
  {
    id: 'video',
    group: 'make',
    icon: <Clapperboard {...ICON} />,
    title: ['Tanıtım videosu', 'Short video'],
    text: ['Çalışan devrenin çevresinde dönen kısa bir film', 'A short film that goes around the running circuit'],
    keywords: ['video', 'film', 'kayıt', 'paylaş', 'webm', 'record', 'share'],
    card: VideoCard,
  },
  {
    id: 'share',
    group: 'share',
    icon: <Link {...ICON} />,
    title: ['Bağlantıyla paylaş', 'Share by link'],
    text: ['Devreyi tek bağlantıyla gönderin ya da size geleni açın', 'Send the circuit as one link, or open one you were sent'],
    keywords: ['paylaş', 'bağlantı', 'link', 'gönder', 'arkadaş', 'url', 'kod', 'send'],
    card: ShareCard,
    anytime: true,
  },
  {
    id: 'gallery',
    group: 'share',
    icon: <Users {...ICON} />,
    title: ['Topluluk galerisi', 'Community gallery'],
    text: ['Başkalarının devrelerini açın, kendinizinkini paylaşın', 'Open the circuits of others and share your own'],
    keywords: ['topluluk', 'galeri', 'paylaş', 'github', 'community'],
    card: GalleryCard,
    anytime: true,
  },
  {
    id: 'collab',
    group: 'share',
    icon: <UsersRound {...ICON} />,
    title: ['Birlikte çalış', 'Work together'],
    text: ['Aynı ağdaki arkadaşınızla aynı tezgâhta canlı devre kurun', 'Build on one bench, live, with somebody on the same network'],
    keywords: ['birlikte', 'ortak', 'canlı', 'iki kişi', 'ağ', 'collaborate', 'together', 'multiplayer'],
    card: CollabCard,
    anytime: true,
    desktopOnly: true,
  },
];

/** The tools this application has: a browser lacks what some of them need. */
export function toolsHere(): readonly ToolEntry[] {
  return appInfoStore.getState().info?.platform === 'web' ? TOOLS.filter((tool) => !tool.desktopOnly) : TOOLS;
}

export function openTool(id: string): void {
  const tool = toolsHere().find((entry) => entry.id === id);
  if (!tool) return;
  if (tool.card) {
    const { workspace } = uiStore.getState();
    if (session.getDocument() && workspace !== 'design3d' && workspace !== 'simulation') setWorkspace('design3d');
    uiStore.setState({ benchCard: id });
  }
  tool.run?.();
}

/** The card of the tool that is open over the bench; without a bench only those that need none. */
export function OpenBenchCard({ bench = true }: { bench?: boolean }) {
  const id = useStore(uiStore, (state) => state.benchCard);
  const tool = TOOLS.find((entry) => entry.id === id);
  const Card = tool && (bench || tool.anytime) ? tool.card : undefined;
  return Card ? <Card /> : null;
}
