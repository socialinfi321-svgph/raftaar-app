import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Bookmark, Check, ChevronDown, Clock, LucideIcon, PencilLine, Play, Share2, X } from 'lucide-react';
import { ChannelAvatar } from './ChannelAvatar';
import { BigVideos, FullVideoCard, ListCard, RailCard, RowTitle } from './HomeFeed';
import { CARD_FONT, FONT } from './PracticeScreen';
import { MoreSpinner } from './Spinner';
import { toBlocks } from '../utils/videoBlocks';
import { VideoList } from '../utils/player';
import { decodeHtml, formatCount, formatViews, subjectName, videoAge } from '../utils/videoTitle';
import { VideoItem } from '../services/videoService';

const PANEL = 'rounded-2xl border bg-white border-[#dbe5e1] dark:bg-[#161e28] dark:border-[#263140]';
const MUTED = 'text-[#4b5a63] dark:text-[#9fabb8]';
const GREEN = 'text-[#04734f] dark:text-[#45c49a]';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1f8f6b]';
const BONE = 'rounded-xl bg-[#e3ebe8] dark:bg-[#1c2631]';

const Action: React.FC<{ icon: LucideIcon; label: string; isOn?: boolean; isToggle?: boolean; isFilled?: boolean; onClick: () => void }> = ({ icon: Icon, label, isOn = false, isToggle, isFilled, onClick }) => (
  <button
    type="button"
    aria-pressed={isToggle ? isOn : undefined}
    onClick={onClick}
    className={`min-w-0 min-h-[60px] py-2 px-1 flex flex-col items-center justify-center gap-1 text-[11px] leading-4 font-semibold active:scale-[0.97] transition-transform ${PANEL} ${isOn ? GREEN : ''} ${FOCUS}`}
  >
    <Icon size={20} fill={isOn && isFilled ? 'currentColor' : 'none'} />
    <span className="max-w-full truncate">{label}</span>
  </button>
);

const PlaylistPanel: React.FC<{ list: NonNullable<VideoList>; videoId: string; onSelect: (video: VideoItem) => void; onClose: () => void }> = ({ list, videoId, onSelect, onClose }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const at = list.videos.findIndex(video => video.id === videoId);
  // The one that plays is in sight, without moving the page
  useEffect(() => {
    const row = rootRef.current?.children[at] as HTMLElement | undefined;
    if (row) rootRef.current!.scrollTop = row.offsetTop - 4;
  }, [at, list.id]);
  return (
    <section className={`mx-4 sm:mx-6 overflow-hidden ${PANEL}`}>
      <div className="pl-4 pr-1 min-h-14 flex items-center gap-2 border-b border-[#dbe5e1] dark:border-[#263140]">
        <div className="flex-1 min-w-0 py-2">
          <h2 className="truncate text-[15px] leading-5 font-bold" style={FONT}>{decodeHtml(list.title)}</h2>
          <p className={`text-xs leading-[18px] ${MUTED}`}>{at >= 0 ? `Video ${at + 1} of ${list.videos.length}` : `${list.videos.length} videos`}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close playlist" className={`w-11 h-11 shrink-0 flex items-center justify-center rounded-full ${MUTED} ${FOCUS}`}><X size={18} /></button>
      </div>
      <div ref={rootRef} className="relative max-h-[280px] overflow-y-auto hide-scrollbar p-2 space-y-2">
        {list.videos.map(video => (
          <div key={video.id} className={video.id === videoId ? 'rounded-2xl ring-2 ring-[#1f8f6b] dark:ring-[#45c49a]' : 'empty:hidden'} aria-current={video.id === videoId || undefined}>
            <ListCard video={video} onSelect={onSelect} />
          </div>
        ))}
      </div>
    </section>
  );
};

interface WatchInfoProps {
  video: VideoItem;
  list: VideoList;
  next: VideoItem[];
  isEnd: boolean;
  titleRef: React.RefObject<HTMLDivElement | null>; // pulled down it makes the video small
  endRef: React.RefObject<HTMLDivElement | null>;
  savedIds: Set<string>;
  isForLater: boolean;
  onDetails: () => void;
  onChannel: (id: string) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleLater: () => void;
  onShare: () => void;
  onPractice?: () => void; // only where there are questions
  onSelect: (video: VideoItem) => void;
  onSelectInList: (video: VideoItem) => void;
  onCloseList: () => void;
}

/** All that stands below an open video. What comes next looks like Home. */
export const WatchInfo: React.FC<WatchInfoProps> = ({ video, list, next, isEnd, titleRef, endRef, savedIds, isForLater, onDetails, onChannel, onToggleSave, onToggleLater, onShare, onPractice, onSelect, onSelectInList, onCloseList }) => {
  const blocks = useMemo(() => toBlocks(next), [next]);
  const isSaved = savedIds.has(video.id);
  const tags = [subjectName(video.subject), video.classLevel && /^\d+$/.test(video.classLevel) ? `Class ${video.classLevel}` : ''].filter(Boolean);
  const facts = [formatViews(video.viewCount), videoAge(video.publishedAt), video.duration].filter(Boolean).join(' • ');
  return (
    <div className="pt-4 space-y-4 text-[#0b1512] dark:text-[#e9eef3]" style={CARD_FONT}>
      <div ref={titleRef} className="px-4 sm:px-6">
        {tags.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {tags.map(tag => <span key={tag} className={`px-2.5 py-1 rounded-full text-[11px] leading-4 font-semibold bg-[#e8f3ef] dark:bg-[#202b37] ${GREEN}`}>{tag}</span>)}
          </div>
        )}
        <button type="button" onClick={onDetails} className={`w-full text-left rounded ${FOCUS}`}>
          <h1 className="text-[18px] leading-[25px] font-bold tracking-tight line-clamp-2 big:line-clamp-4 break-words" style={FONT}>{decodeHtml(video.title)}</h1>
          <span className={`mt-1 flex flex-wrap items-center gap-x-2 text-[13px] leading-5 ${MUTED}`}>
            <span>{facts}</span>
            <span className={`flex items-center gap-0.5 font-semibold ${GREEN}`}>Details <ChevronDown size={15} /></span>
          </span>
        </button>
      </div>

      <div className="px-4 sm:px-6">
        <button type="button" disabled={!video.channelId} onClick={() => onChannel(video.channelId)} className={`w-full p-3 flex items-center gap-3 text-left active:scale-[0.985] transition-transform ${PANEL} ${FOCUS}`}>
          <ChannelAvatar avatar={video.channelAvatar} title={video.channelTitle} size="lg" />
          <span className="flex-1 min-w-0">
            <span className="block truncate big:whitespace-normal text-[15px] leading-[22px] font-semibold">{decodeHtml(video.channelTitle) || 'Teacher'}</span>
            {Boolean(video.subscriberCount) && <span className={`block truncate text-xs leading-[18px] ${MUTED}`}>{formatCount(video.subscriberCount)} subscribers</span>}
          </span>
          {video.channelId && <span className={`shrink-0 flex items-center gap-1 text-[13px] font-semibold ${GREEN}`}><span className="big:hidden">All Videos</span> <ArrowRight size={15} /></span>}
        </button>
      </div>

      <div className={`px-4 sm:px-6 grid gap-2 big:grid-cols-2 ${onPractice ? 'grid-cols-4' : 'grid-cols-3'}`}>
        <Action icon={Bookmark} label={isSaved ? 'Saved' : 'Save'} isOn={isSaved} isToggle isFilled onClick={() => onToggleSave(video)} />
        <Action icon={isForLater ? Check : Clock} label="Watch Later" isOn={isForLater} isToggle onClick={onToggleLater} />
        <Action icon={Share2} label="Share" onClick={onShare} />
        {onPractice && <Action icon={PencilLine} label="Practice" onClick={onPractice} />}
      </div>

      {list && list.videos.length > 0 && <PlaylistPanel list={list} videoId={video.id} onSelect={onSelectInList} onClose={onCloseList} />}

      <section>
        {(next.length > 0 || !isEnd) && <RowTitle title="Up Next" />}
        {!next.length && !isEnd && (
          <div className="px-4 sm:px-6 space-y-2.5 animate-pulse" aria-hidden="true">{[1, 2, 3].map(i => <div key={i} className={`h-[79px] ${BONE}`} />)}</div>
        )}
        <div className="space-y-6">
          {blocks.map(({ look, videos }, i) => look === 'big' ? (
            <BigVideos key={i}>
              {videos.map(item => <FullVideoCard key={item.id} video={item} isSaved={savedIds.has(item.id)} isPreviewing={false} onToggleSave={onToggleSave} onSelect={onSelect} mediaRef={NO_REF} />)}
            </BigVideos>
          ) : look === 'rail' ? (
            <div key={i} className="flex items-start gap-3 px-4 sm:px-6 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4 sm:scroll-pl-6">
              {videos.map(item => <RailCard key={item.id} video={item} isLarge={i % 4 === 2} onSelect={onSelect} />)}
            </div>
          ) : (
            <div key={i} className="px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {videos.map(item => <ListCard key={item.id} video={item} onSelect={onSelect} />)}
            </div>
          ))}
        </div>
        <div ref={endRef} className="min-h-10">{!isEnd && <MoreSpinner />}</div>
      </section>
    </div>
  );
};
const NO_REF = () => {};
