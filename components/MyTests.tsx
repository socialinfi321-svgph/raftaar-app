import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { CARD_FONT, FONT } from './PracticeScreen';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';

const reason = (test: MyTest) =>
  test.wrong ? `You got ${test.wrong} wrong in this chapter` : `You watched ${test.minutes_watched} min of this chapter`;

/** Tests made from what the student watched or got wrong. Shows nothing while there are none. */
export const MyTests: React.FC<{
  limit?: number;
  title?: string;
  className?: string;
  onStart: (test: MyTest) => Promise<void>;
}> = ({ limit = 10, title, className = '', onStart }) => {
  const [tests, setTests] = useState<MyTest[]>([]);
  const [startingId, setStartingId] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    fetchMyTests().then(found => { if (isMounted) setTests(found); });
    return () => { isMounted = false; };
  }, []);

  if (!tests.length) return null;

  const hide = (test: MyTest, remove: boolean) => {
    setTests(old => old.filter(t => t.chapter_id !== test.chapter_id));
    hideTest(test.chapter_id, remove);
  };
  const start = async (test: MyTest) => {
    setStartingId(test.chapter_id);
    await onStart(test);
    setStartingId(null);
  };

  return (
    <section className={className}>
      {title && <h2 className="mb-3 text-[clamp(0.95rem,3.5vw,1.15rem)] lg:text-xl font-bold text-slate-900 dark:text-white">{title}</h2>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" style={CARD_FONT}>
        {tests.slice(0, limit).map(test => (
          <article key={test.chapter_id} className="p-4 rounded-2xl border bg-white border-[#dbe5e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-[#e9eef3]">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 shrink-0 flex items-center justify-center rounded-xl bg-[#e8f3ef] text-[#04734f] dark:bg-[#202b37] dark:text-[#45c49a]"><ClipboardCheck size={20} /></span>
              <div className="flex-1 min-w-0">
                <p className="text-xs leading-4 font-semibold text-[#04734f] dark:text-[#45c49a]">Your test is here</p>
                <h3 className="mt-0.5 text-[15px] leading-5 font-bold line-clamp-2" style={FONT}>{test.chapter}</h3>
                <p className="mt-1 text-xs leading-[18px] text-[#4b5a63] dark:text-[#9fabb8]">{test.subject} • {test.questions} questions • {test.questions} min</p>
              </div>
              <div className="-mt-2 -mr-3">
                <CardMenu
                  label={`Options for the ${test.chapter} test`}
                  items={[
                    { label: 'Close for 3 days', icon: X, onPick: () => hide(test, false) },
                    { label: 'Remove test', icon: Trash2, onPick: () => hide(test, true) }
                  ]}
                />
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <p className="flex-1 min-w-0 text-xs leading-[18px] text-[#4b5a63] dark:text-[#9fabb8]">{reason(test)}</p>
              <button
                type="button"
                onClick={() => start(test)}
                disabled={startingId !== null}
                className="h-11 px-5 shrink-0 rounded-xl bg-[#45c49a] text-[#04110c] text-sm font-semibold active:scale-[0.97] transition-transform disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f8f6b]"
              >
                {startingId === test.chapter_id ? 'Opening…' : 'Start test'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
};
