import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, ArrowLeft, Atom, Battery, BookOpen, Box, Bug, Calculator, ChartArea, ChevronRight, CircuitBoard, Dices, Dna,
  Droplets, Earth, Eye, FlaskConical, FlaskRound, Grid3x3, HeartPulse, Hexagon, Leaf, LucideIcon, Magnet, Microscope,
  Move3d, Network, Radiation, RadioTower, Sigma, Sprout, SquareFunction, Sun, TestTube, Timer, TrendingUp, Triangle,
  Users, Waves, Zap
} from 'lucide-react';
import { Profile } from '../types';
import { api } from '../services/api';
import { ChapterName } from './ChapterName';
import { useBackHandler } from '../hooks/useBackHandler';
import { afterSlide, slidePage } from '../utils/pageSlide';

interface PracticeScreenProps {
  onSelectChapter: (subject: string, chapterEn: string) => void;
  onExit: () => void;
  profile: Profile | null;
}

export interface SubjectItem {
  id: string;
  name: string;
  hiName: string;
  icon: React.ReactNode;
  color: string; // main illustration colour
  light: string; // illustration highlight
}

export const FONT = { fontFamily: "'Reddit Sans', 'Noto Sans Devanagari', sans-serif" };

export const CARD_FONT = { fontFamily: "'Inter', 'Noto Sans Devanagari', sans-serif" };

// Shared by subject and chapter rows, so every card has the same size and look
const CARD = 'w-full min-h-16 big:py-2 px-4 rounded-2xl flex items-center gap-4 text-left bg-[#f2f5fc] dark:bg-slate-900';
const CARD_BUTTON = `${CARD} active:bg-[#e6ebf7] dark:active:bg-slate-800 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2f6fde]`;
export const CARD_TITLE = 'block text-sm leading-6 text-[#0b0d12] dark:text-white truncate big:whitespace-normal big:break-words';
export const CARD_NOTE = 'text-xs leading-5 text-[#4f586b] dark:text-slate-400';

const MathsIcon = () => (
  <svg width="24" height="24" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
    <path d="M6 2.5v7M2.5 6h7M13 6h6.5M3.5 13.5l5 5M8.5 13.5l-5 5M13 14h6.5M13 18h6.5" />
  </svg>
);

export const SUBJECTS_DATA: SubjectItem[] = [
  {
    id: 'Physics',
    name: 'Physics',
    hiName: 'भौतिक विज्ञान',
    icon: <Atom size={24} strokeWidth={1.8} />,
    color: '#2f6fde',
    light: '#ffffff'
  },
  {
    id: 'Chemistry',
    name: 'Chemistry',
    hiName: 'रसायन विज्ञान',
    icon: <FlaskConical size={24} strokeWidth={1.8} />,
    color: '#e8681a',
    light: '#ffd9bd'
  },
  {
    id: 'Maths',
    name: 'Maths',
    hiName: 'गणित',
    icon: <MathsIcon />,
    color: '#6f42d6',
    light: '#cbb8ff'
  },
  {
    id: 'Biology',
    name: 'Biology',
    hiName: 'जीव विज्ञान',
    icon: <Leaf size={24} strokeWidth={1.8} />,
    color: '#1b9a57',
    light: '#a8e6c2'
  },
  {
    id: 'Hindi',
    name: 'Hindi',
    hiName: 'हिन्दी',
    icon: <span className="text-[23px] big:text-[length:calc(23px/var(--tz))] font-medium leading-none">अ</span>,
    color: '#d01f69',
    light: '#ffffff'
  },
  {
    id: 'English',
    name: 'English',
    hiName: 'English',
    icon: <span className="text-[23px] big:text-[length:calc(23px/var(--tz))] font-medium leading-none">A</span>,
    color: '#0e7f90',
    light: '#ffffff'
  }
];

// One drawing per subject, used on the header and as the faint picture on its card
export const SubjectArt = ({ id, color, light }: { id: string; color: string; light: string }) => {
  switch (id) {
    case 'Physics':
      return (
        <g>
          <path d="M0 0H19V17H0ZM40 0H59V17H40Z" fill={light} />
          <path d="M0 16H19V33A10.5 10.5 0 0 0 40 33V16H59V33A29.5 29 0 0 1 0 33Z" fill={color} />
        </g>
      );
    case 'Chemistry':
      return (
        <g>
          <path d="M20 4H40V23L58 53Q61 62 51 62H9Q-1 62 2 53L20 23Z" fill={light} />
          <path d="M11 38H49L58 53Q61 62 51 62H9Q-1 62 2 53Z" fill={color} />
          <rect x="16" y="0" width="28" height="7" rx="3.5" fill={color} />
          <circle cx="23" cy="52" r="4" fill={light} />
          <circle cx="36" cy="46" r="3" fill={light} />
        </g>
      );
    case 'Maths':
      return (
        <g>
          <path fillRule="evenodd" d="M6 1L59 55Q62 62 55 62H5Q0 62 0 57V4Q1 -2 6 1ZM14 28V48H34Z" fill={color} />
          <circle cx="46" cy="14" r="10" stroke={light} strokeWidth="6" fill="none" />
        </g>
      );
    case 'Biology':
      return (
        <g>
          <path d="M57 0C62 32 46 60 6 62C-4 34 16 6 57 0Z" fill={color} />
          <path d="M6 62L46 14M20 45V30M20 45H36M32 31V20M32 31H45" stroke={light} strokeWidth="3" strokeLinecap="round" fill="none" />
        </g>
      );
    default:
      return (
        <text x="30" y="58" textAnchor="middle" fontSize={id === 'Hindi' ? 72 : 58} fontWeight="700" fill={color} style={FONT}>
          {id === 'Hindi' ? 'अ' : 'Aa'}
        </text>
      );
  }
};

const PencilCup = () => (
  <g>
    <g transform="rotate(-16 16 30)"><path d="M10 8H19V44H10Z" fill="#ffc93c" /><path d="M10 8L14.5 -1L19 8Z" fill="#33272d" /></g>
    <path d="M25 6H34V44H25Z" fill="#2f6fde" /><path d="M25 6L29.5 -3L34 6Z" fill="#33272d" />
    <g transform="rotate(16 44 30)"><path d="M40 8H49V44H40Z" fill="#17a267" /><path d="M40 8L44.500 -1L49 8Z" fill="#33272d" /></g>
    <path d="M5 35H55L50 70H10Z" fill="#ffffff" /><path d="M7 49H53L51.700 58H8.300Z" fill="#f8b1cd" />
  </g>
);

// Pink header with the two-line title and a stack of books
const PracticeHeader = ({ title, subtitle, subject, onBack }: { title: string; subtitle: string; subject?: SubjectItem; onBack: () => void }) => (
  <div className="relative overflow-hidden pt-safe-header pb-16 bg-gradient-to-r from-[#fff1f4] via-[#ffd9e8] to-[#e3cdfb] dark:from-[#2b1220] dark:via-[#34152b] dark:to-[#2b1c4d]">
    <svg className="absolute top-0 right-0 h-full dark:opacity-25" viewBox="0 0 216 210" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      <defs>
        <linearGradient id="practice-blob-back" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fdc4de" /><stop offset="1" stopColor="#d9c0fb" />
        </linearGradient>
        <linearGradient id="practice-blob-front" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f9a9cd" /><stop offset="1" stopColor="#c8a0f3" />
        </linearGradient>
      </defs>
      <path d="M1 0C-3 40 34 56 42 88C49 122 66 134 110 150C146 164 160 186 216 180V0Z" fill="url(#practice-blob-back)" />
      <path d="M86 0C80 34 112 50 128 74C146 100 180 104 216 98V0Z" fill="url(#practice-blob-front)" />
    </svg>
    <svg className="absolute top-0 right-0" width="216" height="110" viewBox="0 0 216 110" fill="#ffffff" aria-hidden="true">
      <path d="M48 44Q49.500 51.500 57 53Q49.500 54.500 48 62Q46.500 54.500 39 53Q46.500 51.500 48 44Z" />
      <path d="M188 28Q189.500 35.500 197 37Q189.500 38.500 188 46Q186.500 38.500 179 37Q186.500 35.500 188 28Z" />
      <circle cx="76" cy="22" r="3.500" />
      <circle cx="38" cy="96" r="4" fill="#d01f69" />
    </svg>

    <button
      type="button"
      onClick={onBack}
      aria-label="Back"
      className="relative z-10 ml-2.5 w-11 h-11 rounded-full flex items-center justify-center text-[#15161c] dark:text-white active:scale-95 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c2185b]"
    >
      <ArrowLeft size={24} strokeWidth={2.2} />
    </button>
    <h1 className="relative z-10 mt-2 px-5 text-[clamp(1.75rem,8.6vw,2.1rem)] big:text-[length:calc(12vw/var(--tz))] leading-[1.28] font-bold tracking-tight">
      <span className="block text-[#c2185b] dark:text-[#ff7fb0]">{title}</span>
      <span className="block text-[#15161c] dark:text-white">{subtitle}</span>
    </h1>

    {/* Books: the bottom edge sits on the white sheet, which overlaps the header by 24px */}
    <svg className="absolute right-[7%] sm:right-12 bottom-6 w-[33vw] max-w-[128px]" viewBox="0 0 128 140" aria-hidden="true">
      <g transform={subject ? 'translate(31 12)' : 'translate(30 4)'}>
        {subject ? <SubjectArt id={subject.id} color={subject.color} light={subject.light} /> : <PencilCup />}
      </g>
      <rect x="4" y="74" width="112" height="20" rx="6" fill="#d01f69" />
      <path d="M4 79H102A5 5 0 0 1 102 89H4Z" fill="#ffffff" />
      <rect x="12" y="94" width="108" height="22" rx="6" fill="#ff8c4b" />
      <path d="M26 94H35V116H26ZM98 94H107V116H98Z" fill="#ffd0ae" />
      <rect x="0" y="116" width="128" height="24" rx="6" fill="#7144d8" />
      <path d="M128 122H16A6 6 0 0 0 16 134H128Z" fill="#ffffff" />
      <path d="M28 128H128" stroke="#dccfff" strokeWidth="2" />
    </svg>
  </div>
);

// Fallback standard chapters for Bihar Board Class 12
export const FALLBACK_CHAPTERS: Record<string, { en: string; hi: string }[]> = {
  Physics: [
    { en: 'Electric Charges and Fields', hi: 'वैद्युत आवेश तथा क्षेत्र' },
    { en: 'Electrostatic Potential and Capacitance', hi: 'स्थिरवैद्युत विभव तथा धारिता' },
    { en: 'Current Electricity', hi: 'विद्युत धारा' },
    { en: 'Moving Charges and Magnetism', hi: 'गतिमान आवेश और चुंबकत्व' },
    { en: 'Magnetism and Matter', hi: 'चुंबकत्व एवं द्रव्य' },
    { en: 'Electromagnetic Induction', hi: 'वैद्युतचुंबकीय प्रेरण' },
    { en: 'Alternating Current', hi: 'प्रत्यावर्ती धारा' },
    { en: 'Electromagnetic Waves', hi: 'वैद्युतचुंबकीय तरंगें' },
    { en: 'Ray Optics and Optical Instruments', hi: 'किरण प्रकाशिकी एवं प्रकाशिक यंत्र' },
    { en: 'Wave Optics', hi: 'तरंग-प्रकाशिकी' },
    { en: 'Dual Nature of Radiation and Matter', hi: 'विकिरण तथा द्रव्य की द्वैत प्रकृति' },
    { en: 'Atoms', hi: 'परमाणु' },
    { en: 'Nuclei', hi: 'नाभिक' },
    { en: 'Semiconductor Electronics', hi: 'अर्धचालक इलेक्ट्रॉनिकी' }
  ],
  Chemistry: [
    { en: 'Solutions', hi: 'विलयन' },
    { en: 'Electrochemistry', hi: 'वैद्युतरसायन' },
    { en: 'Chemical Kinetics', hi: 'रासायनिक बलगतिकी' },
    { en: 'd and f Block Elements', hi: 'd-एवं f-ब्लॉक के तत्व' },
    { en: 'Coordination Compounds', hi: 'उपसहसंयोजन यौगिक' },
    { en: 'Haloalkanes and Haloarenes', hi: 'हैलोएल्केन तथा हैलोएरीन' },
    { en: 'Alcohols, Phenols and Ethers', hi: 'ऐल्कोहॉल, फीनॉल एवं ईथर' },
    { en: 'Aldehydes, Ketones and Carboxylic Acids', hi: 'ऐल्डिहाइड, कीटोन एवं कार्बोक्सिलिक अम्ल' },
    { en: 'Amines', hi: 'ऐमीन' },
    { en: 'Biomolecules', hi: 'जैव-अणु' }
  ],
  Maths: [
    { en: 'Relations and Functions', hi: 'संबंध एवं फलन' },
    { en: 'Inverse Trigonometric Functions', hi: 'प्रतिलोम त्रिकोणमितीय फलन' },
    { en: 'Matrices', hi: 'आव्यूह' },
    { en: 'Determinants', hi: 'सारणिक' },
    { en: 'Continuity and Differentiability', hi: 'सांतत्य तथा अवकलनीयता' },
    { en: 'Application of Derivatives', hi: 'अवकलज के अनुप्रयोग' },
    { en: 'Integrals', hi: 'समाकलन' },
    { en: 'Application of Integrals', hi: 'समाकलनों के अनुप्रयोग' },
    { en: 'Differential Equations', hi: 'अवकल समीकरण' },
    { en: 'Vector Algebra', hi: 'सदिश बीजगणित' },
    { en: 'Three Dimensional Geometry', hi: 'त्रिविमीय ज्यामिति' },
    { en: 'Linear Programming', hi: 'रैखिक प्रोग्रामन' },
    { en: 'Probability', hi: 'प्रायिकता' }
  ],
  Biology: [
    { en: 'Sexual Reproduction in Flowering Plants', hi: 'पुष्पी पादपों में लैंगिक प्रजनन' },
    { en: 'Human Reproduction', hi: 'मानव जनन' },
    { en: 'Reproductive Health', hi: 'जनन स्वास्थ्य' },
    { en: 'Principles of Inheritance and Variation', hi: 'वंशागति तथा विविधता के सिद्धांत' },
    { en: 'Molecular Basis of Inheritance', hi: 'वंशागति का आणविक आधार' },
    { en: 'Evolution', hi: 'विकास' },
    { en: 'Human Health and Disease', hi: 'मानव स्वास्थ्य तथा रोग' },
    { en: 'Microbes in Human Welfare', hi: 'मानव कल्याण में सूक्ष्मजीव' },
    { en: 'Biotechnology: Principles and Processes', hi: 'जैव प्रौद्योगिकी - सिद्धांत व प्रक्रम' },
    { en: 'Biotechnology and its Applications', hi: 'जैव प्रौद्योगिकी एवं उसके उपयोग' },
    { en: 'Organisms and Populations', hi: 'जीव और समष्टियाँ' },
    { en: 'Ecosystem', hi: 'पारितंत्र' },
    { en: 'Biodiversity and Conservation', hi: 'जैव विविधता एवं संरक्षण' }
  ],
  Hindi: [
    { en: 'Baatchit', hi: 'बातचीत (बालकृष्ण भट्ट)' },
    { en: 'Usne Kaha Tha', hi: 'उसने कहा था (चन्द्रधर शर्मा गुलेरी)' },
    { en: 'Sampurna Kranti', hi: 'संपूर्ण क्रांति (जयप्रकाश नारायण)' },
    { en: 'Ardhanarishwar', hi: 'अर्धनारीश्वर (रामधारी सिंह दिनकर)' },
    { en: 'Roj', hi: 'रोज (सच्चिदानंद हीरानंद वात्स्यायन अज्ञेय)' },
    { en: 'Ek Lekh Aur Ek Patra', hi: 'एक लेख और एक पत्र (भगत सिंह)' },
    { en: 'O Sadanira', hi: 'ओ सदानीरा (जगदीशचंद्र माथुर)' },
    { en: 'Sipahi Ki Maa', hi: 'सिपाही की माँ (मोहन राकेश)' }
  ],
  English: [
    { en: 'Indian Civilization and Culture', hi: 'Indian Civilization and Culture (M. Gandhi)' },
    { en: 'Bharat is My Home', hi: 'Bharat is My Home (Dr. Zakir Hussain)' },
    { en: 'A Pinch of Snuff', hi: 'A Pinch of Snuff (Manohar Malgonkar)' },
    { en: 'I Have a Dream', hi: 'I Have a Dream (Martin Luther King Jr.)' },
    { en: 'Ideas That Have Helped Mankind', hi: 'Ideas That Have Helped Mankind (B. Russell)' },
    { en: 'The Artist', hi: 'The Artist (Shiga Naoya)' },
    { en: 'A Child is Born', hi: 'A Child is Born (Germaine Greer)' },
    { en: 'How Free is the Press', hi: 'How Free is the Press (Dorothy L. Sayers)' },
    { en: 'The Earth', hi: 'The Earth (H. E. Bates)' }
  ]
};

// Line icon for a chapter, chosen from its English name. The first match wins.
const CHAPTER_ICONS: [RegExp, LucideIcon][] = [
  [/semiconductor/i, CircuitBoard],
  [/electromagnetic wave|communication/i, RadioTower],
  [/electromagnetic induction|magnet/i, Magnet],
  [/alternating/i, Activity],
  [/capacitance|electrochem/i, Battery],
  [/electric/i, Zap],
  [/ray optics/i, Eye],
  [/wave/i, Waves],
  [/radiation/i, Sun],
  [/nuclei/i, Radiation],
  [/atom/i, Atom],
  [/solution/i, Droplets],
  [/kinetics/i, Timer],
  [/block element/i, Grid3x3],
  [/coordination/i, Network],
  [/halo|amine/i, Hexagon],
  [/alcohol/i, FlaskRound],
  [/aldehyde/i, TestTube],
  [/biomolecule|inheritance/i, Dna],
  [/trigonometric/i, Triangle],
  [/relation/i, SquareFunction],
  [/matri|determinant/i, Grid3x3],
  [/application of integral/i, ChartArea],
  [/integral/i, Sigma],
  [/continuity|derivative/i, TrendingUp],
  [/differential/i, SquareFunction],
  [/vector/i, Move3d],
  [/three dimension/i, Box],
  [/linear programming/i, ChartArea],
  [/probability/i, Dices],
  [/flowering|plant/i, Sprout],
  [/health|disease/i, HeartPulse],
  [/human reproduction|population/i, Users],
  [/microbe/i, Bug],
  [/biotech/i, Microscope],
  [/ecosystem|biodiversity|evolution/i, Earth]
];
const SUBJECT_ICONS: Record<string, LucideIcon> = { Physics: Atom, Chemistry: FlaskConical, Maths: Calculator, Biology: Leaf };
const ICON_COLORS = [
  'text-[#d9640f] dark:text-orange-400',
  'text-[#2f9e4f] dark:text-emerald-400',
  'text-[#2468b8] dark:text-blue-400',
  'text-[#9b3fc4] dark:text-purple-400'
];

export const ChapterIcon = ({ subject, name, index }: { subject: string; name: string; index: number }) => {
  // Hindi and English chapters are stories and poems, so they all get the book
  const Icon = SUBJECT_ICONS[subject]
    ? CHAPTER_ICONS.find(([pattern]) => pattern.test(name))?.[1] || SUBJECT_ICONS[subject]
    : BookOpen;
  return <Icon size={24} strokeWidth={1.8} className={`shrink-0 ${ICON_COLORS[index % ICON_COLORS.length]}`} aria-hidden="true" />;
};

let chapterCounts: Record<string, number> | undefined; // kept while the app is open
/** "16 chapters", as many as the list of this subject has. */
export const ChapterCount = ({ subject }: { subject: string }) => {
  const [counts, setCounts] = useState(chapterCounts);
  useEffect(() => {
    if (counts) return;
    let isMounted = true;
    api.getChapterCounts().then(found => {
      if (Object.keys(found).length) chapterCounts = found;
      if (isMounted) setCounts(found);
    }, () => { if (isMounted) setCounts({}); });
    return () => { isMounted = false; };
  }, []);
  return <>{counts ? `${counts[subject] ?? FALLBACK_CHAPTERS[subject].length} chapters` : '\u00a0'}</>;
};

type Chapter = { en: string; hi: string; count: number };

// Kept while the app is open, so coming back shows the list at once and at the same place
const chapterCache = new Map<string, Chapter[]>();
const scrollPositions = new Map<string, number>();
const SUBJECT_LIST = 'subject-list';

export const PracticeScreen: React.FC<PracticeScreenProps> = ({ onSelectChapter, onExit }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlSubject = searchParams.get('subject');

  const [selectedSubject, setSelectedSubject] = useState<string | null>(urlSubject || null);
  const [chapters, setChapters] = useState<Chapter[]>(() => chapterCache.get(urlSubject || '') || []);
  const [loading, setLoading] = useState(() => Boolean(urlSubject) && !chapterCache.has(urlSubject!));
  const scrollRef = useRef<HTMLDivElement>(null);

  // Sync selectedSubject with URL param
  useEffect(() => {
    setSelectedSubject(urlSubject || null);
  }, [urlSubject]);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollPositions.get(selectedSubject || SUBJECT_LIST) || 0;
  }, [selectedSubject]);

  const rememberScroll = () => {
    scrollPositions.set(selectedSubject || SUBJECT_LIST, scrollRef.current?.scrollTop || 0);
  };

  const showSubject = (subject: string | null) => {
    const cached = chapterCache.get(subject || '');
    setChapters(cached || []);
    setLoading(Boolean(subject) && !cached);
    setSelectedSubject(subject);
    setSearchParams(subject ? { subject } : {}, { replace: true });
  };

  const goHome = () => {
    scrollPositions.clear();
    onExit();
  };

  // Hardware/System back button handling
  useBackHandler(() => {
    if (selectedSubject) {
      handleBackToSubjects();
      return true;
    }
    goHome();
    return true;
  });

  // Fetch chapters when a subject is selected
  useEffect(() => {
    if (!selectedSubject) {
      setChapters([]);
      return;
    }

    let isMounted = true;
    const cached = chapterCache.get(selectedSubject);
    setChapters(cached || []);
    setLoading(!cached);

    const loadChapters = async () => {
      try {
        const data = await api.getChapterStats(selectedSubject);
        await afterSlide();
        if (!isMounted) return;

        if (data && data.length > 0) {
          chapterCache.set(selectedSubject, data);
          setChapters(data);
        } else {
          // If no questions yet in database, load default syllabus chapters
          const fallback = FALLBACK_CHAPTERS[selectedSubject] || [];
          setChapters(fallback.map(c => ({ en: c.en, hi: c.hi, count: 0 })));
        }
      } catch (err) {
        if (!isMounted) return;
        const fallback = FALLBACK_CHAPTERS[selectedSubject] || [];
        setChapters(fallback.map(c => ({ en: c.en, hi: c.hi, count: 0 })));
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadChapters();

    return () => {
      isMounted = false;
    };
  }, [selectedSubject]);

  const handleSelectSubject = (subjectId: string) => {
    rememberScroll();
    scrollPositions.delete(subjectId);
    slidePage('forward', () => flushSync(() => showSubject(subjectId)));
  };

  const handleBackToSubjects = () => {
    slidePage('back', () => flushSync(() => showSubject(null)));
  };

  const currentSubjectData = SUBJECTS_DATA.find(s => s.id === selectedSubject);

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto hide-scrollbar bg-white dark:bg-slate-950 transition-colors duration-300" style={FONT}>
      <PracticeHeader
        title={selectedSubject ? currentSubjectData?.name || selectedSubject : 'Practice'}
        subtitle={selectedSubject ? 'Chapters' : 'Subjects'}
        subject={currentSubjectData}
        onBack={selectedSubject ? handleBackToSubjects : goHome}
      />

      <div className="relative z-10 -mt-6 rounded-t-3xl bg-white dark:bg-slate-950 px-4 sm:px-6 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          {!selectedSubject ? (
            /* ================= VIEW 1: SUBJECTS ================= */
            <div className="space-y-3" style={CARD_FONT}>
              {SUBJECTS_DATA.map(subj => (
                <button
                  type="button"
                  key={subj.id}
                  onClick={() => handleSelectSubject(subj.id)}
                  className={CARD_BUTTON}
                >
                  <span className="w-6 flex justify-center shrink-0 dark:brightness-150" style={{ color: subj.color }}>{subj.icon}</span>
                  <span className="flex-1 min-w-0">
                    <span className={CARD_TITLE}>{subj.name}</span>
                    <span className={`block ${CARD_NOTE}`}><ChapterCount subject={subj.id} /></span>
                  </span>
                  <ChevronRight size={20} strokeWidth={2.6} className="shrink-0 text-[#7d879c] dark:text-slate-500" />
                </button>
              ))}
            </div>
          ) : (
            /* ================= VIEW 2: CHAPTERS ================= */
            <div className="space-y-3" style={CARD_FONT}>
              {loading ? (
                Array.from({ length: 7 }).map((_, idx) => (
                  <div key={idx} className={`${CARD} animate-pulse`}>
                    <span className="w-6 h-6 rounded-full bg-[#e0e5f0] dark:bg-slate-800"></span>
                    <span className="h-4 w-1/2 rounded bg-[#e0e5f0] dark:bg-slate-800"></span>
                  </div>
                ))
              ) : chapters.length > 0 ? (
                chapters.map((chapter, idx) => (
                  <button
                    type="button"
                    key={chapter.en + idx}
                    onClick={() => { rememberScroll(); onSelectChapter(selectedSubject, chapter.en); }}
                    className={`${CARD_BUTTON} big:flex-wrap big:gap-y-0`}
                  >
                    <ChapterIcon subject={selectedSubject} name={chapter.en} index={idx} />
                    <span className="flex-1 min-w-0">
                      <ChapterName name={chapter.en} hindi={chapter.hi} className={CARD_TITLE}>
                        {english => (english || (chapter.hi && chapter.hi !== chapter.en)) && (
                          <span className={`block truncate big:whitespace-normal ${CARD_NOTE}`}>{english || chapter.hi}</span>
                        )}
                      </ChapterName>
                    </span>
                    {chapter.count > 0 && <span className={`shrink-0 big:basis-full big:pl-10 ${CARD_NOTE}`}>{chapter.count} Qs</span>}
                  </button>
                ))
              ) : (
                <p className="py-12 text-center text-base text-[#4d5163] dark:text-slate-300">This subject has no chapters yet.</p>
              )}
            </div>
          )}
      </div>
    </div>
  );
};
