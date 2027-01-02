import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useBackHandler } from '../hooks/useBackHandler';
import {
  ArrowLeft, Search, X, MoreVertical, RotateCw, AlertTriangle, Play, Check, ChevronRight, Atom, BookOpen, FlaskConical, Languages, Leaf, Sigma, SlidersHorizontal, LucideIcon, Sparkles, Users, ListVideo, Layers
} from 'lucide-react';
import { Maximize } from 'lucide-react';
import { Profile } from '../types';
import { loadYouTubeIframeApi } from './CustomVideoPlayer';
import './VideoHost'; // comes with this page, so the first video does not wait for it
import { feedIsReady } from './FeedCurtain';
import { clearHomeRows, FullVideoCard, HomeFeed, PersonalHome, VideoLine } from './HomeFeed';
import { isLibraryTab, LibraryPage, LibraryPageHandle, LibraryTab } from './LibraryPage';
import { CARD_FONT } from './PracticeScreen';
import { cardTitle, decodeHtml, formatCount, formatViews, subjectName, videoAge } from '../utils/videoTitle';
import { ChannelAvatar } from './ChannelAvatar';
import { WatchInfo } from './WatchInfo';
import { SmartThumbnail } from './SmartThumbnail';
import { SearchPages, SearchPagesHandle } from './SearchPages';
import { useInlinePreview } from '../hooks/useInlinePreview';
import { useLandscapeFill } from '../hooks/useLandscapeFill';
import { usePullDown } from '../hooks/usePullDown';
import { usePullRefresh } from '../hooks/usePullRefresh';
import { Loaded, useEndless } from '../hooks/useEndless';
import { MoreSpinner, Ring } from './Spinner';
import { player, VideoList } from '../utils/player';
import { slidePage } from '../utils/pageSlide';
import { isDead, useAlive } from '../utils/deadVideos';
import { useFormClass } from '../utils/student';
import { nativeApp, turnsVideo } from '../utils/nativeApp';
import { homePlace } from '../utils/homePlace';
import { 
  searchVideos, 
  fetchHomeVideos, 
  fetchRecommendedVideos,
  fetchChannelDetails,
  fetchChannelVideos,
  fetchChannelPlaylists,
  fetchPlaylistVideos,
  HOME_SUBJECTS,
  markIdsAsShown,
  VideoItem,
  RecCursor,
  ChannelDetails,
  PlaylistDetails
} from '../services/videoService';
import { clearMyHistory } from '../services/historyService';
import { fetchSavedVideos, rememberWatched, syncSaved, toggleSaved, useSavedLists } from '../services/libraryService';
import { forgetSearches } from '../services/searchService';
import { Feed, forgetFeeds, keepFeed, keptFeed, loadFeed } from '../services/feedService';

export { searchVideos, fetchHomeVideos, fetchRecommendedVideos };
export type { VideoItem };

const FAR_DOWN = 200; // px
const MOST_DEAD = 3; // after so many in a row something else is wrong
const SHORTEST_REFRESH = 700; // ms: the turning sign can be seen

type Watching = { video: VideoItem; list: VideoList };

const CATEGORIES = [
  'All',
  'Physics',
  'Chemistry',
  'Maths',
  'Biology',
  'Hindi',
  'English'
];
// Behind the button in the search bar
const FILTERS = ['One Shot', 'Questions', 'Solutions'];
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  All: Play, Physics: Atom, Chemistry: FlaskConical, Maths: Sigma, Biology: Leaf, Hindi: Languages, English: BookOpen
};

/** After a return the chosen button may be outside the row. */
const showChip = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

// Helper: Full view count with commas
const formatFullViews = (views?: number): string => {
  if (views === undefined || views === null) return '0 views';
  return `${Number(views).toLocaleString('en-IN')} views`;
};

// Helper: Format published date like "12 Sep 2026"
const formatFullDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

// Helper: Parse timestamp (e.g. "15:30" or "1:05:20") into total seconds
const parseTimestampSeconds = (str: string): number | null => {
  const parts = str.split(':').map(Number);
  if (parts.some(isNaN)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
};

export const YouTubeHome: React.FC<{ navigate: any; profile?: Profile | null }> = ({ navigate, profile }) => {
  const nameParts = (profile?.full_name || 'Student').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Student';
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  // 'ask' = tapped once, the second tap clears
  const [clearHistory, setClearHistory] = useState<'idle' | 'ask' | 'busy'>('idle');
  useEffect(() => {
    if (!isProfileDrawerOpen) setClearHistory('idle');
  }, [isProfileDrawerOpen]);
  const handleClearHistory = async () => {
    if (clearHistory === 'busy') return;
    if (clearHistory === 'idle') {
      setClearHistory('ask');
      return;
    }
    setClearHistory('busy');
    const done = await clearMyHistory();
    if (done) {
      forgetFeeds(true);
      forgetSearches();
      handleFullReload(); // Home as for a new student
    }
    setClearHistory('idle');
    setIsProfileDrawerOpen(false);
    showToast(done ? 'Search and watch history cleared' : 'Could not clear history. Please try again.');
  };

  // Feed state
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [feed, setFeed] = useState<Feed | null>(null); // Home chosen for this student; null = the old Home
  const [loading, setLoading] = useState(true); // nothing to show yet
  const [isRefreshing, setIsRefreshing] = useState(false); // the old videos stay until the new ones are there
  const [homeNo, setHomeNo] = useState(0); // counts the refreshes: each one draws Home anew
  const hasVideos = useRef(false);
  hasVideos.current = Boolean(feed || videos.length);
  const [hasApiError, setHasApiError] = useState(false);
  const [apiErrorMsg, setApiErrorMsg] = useState<string | null>(null);

  // Active Category / Search
  const [activeCategory, setActiveCategory] = useState(homePlace.category);
  const [openParams, setOpenParams] = useSearchParams();
  // Opened from another screen to show one thing. Closing that goes back there, not to Home.
  const [visit, setVisit] = useState<'video' | 'library' | 'failed' | null>(() => openParams.get('video') ? 'video' : isLibraryTab(openParams.get('library')) ? 'library' : null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchPagesRef = useRef<SearchPagesHandle>(null);
  const [libraryTab, setLibraryTab] = useState<LibraryTab | null>(() => { const tab = openParams.get('library'); return isLibraryTab(tab) ? tab : null; }); // null = closed
  const libraryRef = useRef<LibraryPageHandle>(null);

  // Paging and Pool references
  const feedPoolRef = useRef<VideoItem[]>([]);
  const homeNextOffsetRef = useRef<number | null>(null);
  const poolCategory = useRef(homePlace.category); // where the next ones come from: a small tab goes on with all
  const sessionSeenIds = useRef<Set<string>>(new Set());
  const activeRequestId = useRef(0);

  // Top header scroll hide & pull to refresh
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const playerTopRef = useRef<HTMLDivElement>(null);
  const feedScrollTopRef = useRef(0); // where Home was when a video was opened

  const refreshSignRef = useRef<HTMLDivElement>(null);

  // Watch Player State
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);
  const [recommendedVideos, setRecommendedVideos] = useState<VideoItem[]>([]);
  const [watchNo, setWatchNo] = useState(0); // counts the videos opened
  const watchNoRef = useRef(0);
  const recPoolRef = useRef<VideoItem[]>([]);
  const recCursorRef = useRef<RecCursor | null>({ tier: 0, offset: 0 });
  const recSeenRef = useRef<Set<string>>(new Set());
  const recSentinelRef = useRef<HTMLDivElement>(null);

  // Watch Screen Interactions
  const [isDescOpen, setIsDescOpen] = useState(false);
  const [isFollowed, setIsFollowed] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const formClass = useFormClass();
  // Saved videos: the bookmark on every card
  const savedLists = useSavedLists();
  const feedSavedIds = useMemo(() => new Set(savedLists.saved), [savedLists.saved]);
  const isForLater = Boolean(selectedVideo && savedLists.later.includes(selectedVideo.id));
  useEffect(() => { syncSaved(); }, []);
  const toggleFeedSave = (video: VideoItem) => showToast(toggleSaved('saved', video) ? 'Added to Saved' : 'Removed from Saved');

  // Active Playlist Context for Watch Screen (when watching video from a playlist)
  const [activePlaylistContext, setActivePlaylistContext] = useState<VideoList>(null);

  // Channel & Playlist Dedicated View States
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelDetails, setChannelDetails] = useState<ChannelDetails | null>(null);
  const [allChannelVideos, setChannelVideos] = useState<VideoItem[]>([]);
  const channelVideos = useAlive(allChannelVideos);
  const [channelPlaylists, setChannelPlaylists] = useState<PlaylistDetails[]>([]);
  const [channelTab, setChannelTab] = useState<'home' | 'videos' | 'shorts' | 'playlists'>('home');
  const [channelVideoSort, setChannelVideoSort] = useState<'latest' | 'popular' | 'oldest'>('latest');
  const [loadingChannel, setLoadingChannel] = useState(false);

  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [playlistTitle, setPlaylistTitle] = useState<string | null>(null);
  const [allPlaylistVideos, setPlaylistVideosList] = useState<VideoItem[]>([]);
  const playlistVideosList = useAlive(allPlaylistVideos);

  // A video tapped on a channel or playlist page goes back to that page, and from there to the video it was opened from.
  // Videos themselves are not remembered one by one: any other back goes to where watching began.
  const cameFrom = useRef<{ channelId: string | null; playlistId: string | null; channelTop: number; playlistTop: number; video: Watching | null } | null>(null);
  const videoUnder = useRef<Watching | null>(null);
  const channelPageRef = useRef<HTMLDivElement>(null);
  const playlistPageRef = useRef<HTMLDivElement>(null);

  // Warm up YouTube IFrame API on mount
  useEffect(() => {
    loadYouTubeIframeApi();
  }, []);

  // Watch screen native Android WebView bridge & mobile landscape fill
  const isWatchActive = Boolean(selectedVideo);
  const isMobileLandscape = useLandscapeFill();
  const isWatchOnTop = isWatchActive && !activeChannelId && !activePlaylistId;
  const isLandscapeFillActive = isWatchOnTop && isMobileLandscape;

  useEffect(() => {
    try {
      (window as any).RaftaarNative?.setWatchMode?.(isWatchOnTop); // only the video page itself turns with the phone
    } catch {}
    document.documentElement.classList.toggle('video-open', isWatchOnTop); // black behind it, see index.css
    return () => {
      try {
        (window as any).RaftaarNative?.setWatchMode?.(false);
      } catch {}
      document.documentElement.classList.remove('video-open');
    };
  }, [isWatchOnTop]);

  // The video is drawn by VideoHost, over the place left for it here
  const slotRef = useCallback((slot: HTMLDivElement | null) => { player.slot = slot; }, []);
  useLayoutEffect(() => {
    if (selectedVideo) player.show(selectedVideo, activePlaylistContext, !isWatchOnTop);
    else player.leavePage();
  }, [selectedVideo, activePlaylistContext, isWatchOnTop]);
  useEffect(() => () => player.leavePage(), []);

  useEffect(() => {
    if (!isLandscapeFillActive) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.dispatchEvent(new CustomEvent('app:nav-visible', { detail: { visible: false } }));

    return () => {
      document.body.style.overflow = prevOverflow;
      window.dispatchEvent(new CustomEvent('app:nav-visible', { detail: { visible: true } }));
    };
  }, [isLandscapeFillActive]);

  const { playingId, stop: stopPreview, onScroll: handleScroll, mediaRef } = useInlinePreview(
    scrollContainerRef,
    Boolean(selectedVideo || activeChannelId || activePlaylistId || isSearchOpen || libraryTab),
    feed || videos
  );

  // The bottom bar goes away while scrolling down and comes back with the first move up
  const lastTop = useRef(0);
  const [isDown, setIsDown] = useState(false); // far enough from the top that back goes there first
  const showNav = (visible: boolean) => window.dispatchEvent(new CustomEvent('app:nav-visible', { detail: { visible } }));
  const handleHomeScroll = () => {
    handleScroll();
    const top = scrollContainerRef.current?.scrollTop || 0;
    setIsDown(top > FAR_DOWN);
    const moved = top - lastTop.current;
    if (Math.abs(moved) < 6 && top > 60) return;
    lastTop.current = top;
    showNav(moved < 0 || top <= 60);
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2800);
  };

  // Listen for custom toast events (e.g. 429 live search limit)
  useEffect(() => {
    const handleToastEvent = (e: any) => {
      if (e.detail?.message) {
        showToast(e.detail.message);
      }
    };
    window.addEventListener('raftaar:toast', handleToastEvent);
    return () => window.removeEventListener('raftaar:toast', handleToastEvent);
  }, []);

  // Android hardware back button integration
  useBackHandler(() => {
    if (isProfileDrawerOpen) {
      setIsProfileDrawerOpen(false);
      return true;
    }
    if (activePlaylistId) {
      closePlaylist();
      return true;
    }
    if (activeChannelId) {
      closeChannel();
      return true;
    }
    if (isDescOpen) {
      setIsDescOpen(false);
      return true;
    }
    if (selectedVideo) {
      if (player.isPlaying) minimizeVideo(); // goes on small over the page that comes back
      else closeVideo();
      return true;
    }
    if (libraryTab) {
      if (!libraryRef.current?.back()) closeLibrary();
      return true;
    }
    if (isSearchOpen) {
      if (!searchPagesRef.current?.back()) closeSearch();
      return true;
    }
    if (isFilterOpen) {
      setIsFilterOpen(false);
      return true;
    }
    const list = scrollContainerRef.current;
    if (isDown && list) {
      const near = list.clientHeight * 2;
      if (list.scrollTop > near) list.scrollTop = near; // a long way would take too long
      list.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    if (visit) {
      navigate(-1);
      return true;
    }
    if (activeCategory !== 'All') {
      showCategory(homePlace.before.pop() || 'All');
      return true;
    }
    return false;
  }, Boolean(isProfileDrawerOpen || activePlaylistId || activeChannelId || isDescOpen || selectedVideo || libraryTab || isSearchOpen || isFilterOpen || isDown || visit || activeCategory !== 'All'));

  // Open Channel Page
  const handleOpenChannel = useCallback(async (channelId: string) => {
    if (!channelId) return;
    setActiveChannelId(channelId);
    setLoadingChannel(true);
    setChannelTab('home');
    setChannelVideoSort('latest');

    try {
      const [details, vidsRes, plsRes] = await Promise.all([
        fetchChannelDetails(channelId),
        fetchChannelVideos(channelId, 'latest'),
        fetchChannelPlaylists(channelId)
      ]);
      setChannelDetails(details);
      setChannelVideos(vidsRes.items);
      setChannelPlaylists(plsRes.playlists);
    } finally {
      setLoadingChannel(false);
    }
  }, []);

  // Open Playlist Page
  const handleOpenPlaylist = useCallback(async (plId: string) => {
    if (!plId) return;
    setActivePlaylistId(plId);

    try {
      const res = await fetchPlaylistVideos(plId);
      setPlaylistTitle(res.playlistTitle || 'Playlist');
      setPlaylistVideosList(res.items);
    } catch {
      setPlaylistVideosList([]);
    }
  }, []);

  // Update channel video sorting
  useEffect(() => {
    if (!activeChannelId) return;
    if (channelTab === 'videos') {
      setLoadingChannel(true);
      fetchChannelVideos(activeChannelId, channelVideoSort)
        .then(res => setChannelVideos(res.items))
        .finally(() => setLoadingChannel(false));
    } else if (channelTab === 'shorts') {
      setLoadingChannel(true);
      fetchChannelVideos(activeChannelId, 'latest', { isShorts: true })
        .then(res => setChannelVideos(res.items))
        .finally(() => setLoadingChannel(false));
    }
  }, [activeChannelId, channelTab, channelVideoSort]);

  // The next videos at the end of Home
  const loadMoreHome = async (): Promise<Loaded> => {
    const reqId = activeRequestId.current;
    if (feed) {
      const now = keptFeed(activeCategory) || feed;
      const next = now.isEnd ? now : await loadFeed(activeCategory, now);
      if (reqId !== activeRequestId.current) return 'more';
      if (!next) return 'failed';
      keepFeed(activeCategory, next);
      setFeed(next);
      return next.isEnd ? 'end' : 'more';
    }
    while (feedPoolRef.current.length < 10 && homeNextOffsetRef.current !== null) {
      const res = await fetchHomeVideos(poolCategory.current, { offset: homeNextOffsetRef.current });
      if (reqId !== activeRequestId.current) return 'more';
      if (res.error) {
        if (!feedPoolRef.current.length) return 'failed';
        break;
      }
      res.items.forEach(it => {
        if (sessionSeenIds.current.has(it.id)) return;
        sessionSeenIds.current.add(it.id);
        feedPoolRef.current.push(it);
      });
      homeNextOffsetRef.current = res.nextOffset;
      if (res.nextOffset === null && poolCategory.current !== 'All') {
        poolCategory.current = 'All';
        homeNextOffsetRef.current = 0;
      }
    }
    const batch = feedPoolRef.current.splice(0, 10);
    if (!batch.length) return 'end';
    setVideos(prev => [...prev, ...batch]);
    markIdsAsShown(batch.map(b => b.id));
    return 'more';
  };

  useEffect(() => { if (!loading) feedIsReady(); }, [loading]);

  // Main Feed Loader
  const loadFeedData = useCallback(
    async (isReload = false) => {
      const reqId = ++activeRequestId.current;
      const keepsOld = isReload && hasVideos.current;
      const since = Date.now();
      setLoading(!keepsOld);
      setIsRefreshing(keepsOld);
      setHasApiError(false);
      setApiErrorMsg(null);
      stopPreview();

      const old = keptFeed(activeCategory);
      if (isReload) forgetFeeds();
      const mine = keptFeed(activeCategory) || await loadFeed(activeCategory);
      if (reqId !== activeRequestId.current) return;
      const res = mine ? null : await fetchHomeVideos(activeCategory, {
        offset: 0,
        isRefresh: true, // other videos each time the app is opened
        isNext: isReload
      });
      if (keepsOld) await new Promise(done => setTimeout(done, SHORTEST_REFRESH - (Date.now() - since)));
      if (reqId !== activeRequestId.current) return;

      if (keepsOld && !mine && !res?.items.length) {
        if (old) keepFeed(activeCategory, old);
        setIsRefreshing(false);
        showToast('Could not refresh. Check your internet.');
        return;
      }
      if (isReload) {
        clearHomeRows();
        setHomeNo(no => no + 1);
        if (keepsOld) scrollContainerRef.current?.scrollTo({ top: 0 });
      }
      setFeed(mine);
      sessionSeenIds.current.clear();
      feedPoolRef.current = [];
      poolCategory.current = activeCategory;
      homeNextOffsetRef.current = res?.nextOffset ?? null;
      if (mine) {
        keepFeed(activeCategory, mine);
        setVideos([]);
      } else {
        res!.items.forEach(it => sessionSeenIds.current.add(it.id));
        feedPoolRef.current = [...res!.items];
        const initial = feedPoolRef.current.splice(0, 12);
        setVideos(initial);
        markIdsAsShown(initial.map(i => i.id));
        if (!initial.length || res!.error) {
          setHasApiError(true);
          setApiErrorMsg(res!.error || 'No videos are available right now.');
        }
        if (homeNextOffsetRef.current === null && activeCategory !== 'All' && initial.length) {
          poolCategory.current = 'All';
          homeNextOffsetRef.current = 0;
        }
      }
      setLoading(false);
      setIsRefreshing(false);
    },
    [activeCategory, stopPreview]
  );

  // Initial & Filter Load
  useEffect(() => {
    loadFeedData();
  }, [activeCategory]);

  const isHomeEnd = useEndless(sentinelRef, scrollContainerRef, loadMoreHome, loading || isRefreshing || hasApiError || selectedVideo || !hasVideos.current ? null : `${activeCategory}:${homeNo}`);

  // Nothing could be shown without internet: again as soon as it is back
  useEffect(() => {
    if (!hasApiError) return;
    const again = () => { loadFeedData(); };
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [hasApiError, loadFeedData]);

  // Full reload handler
  const handleFullReload = useCallback(() => {
    cameFrom.current = videoUnder.current = null;
    feedScrollTopRef.current = 0;
    if (selectedVideo) setSelectedVideo(null);
    if (activeChannelId) setActiveChannelId(null);
    if (activePlaylistId) setActivePlaylistId(null);
    setIsSearchOpen(false);
    setLibraryTab(null);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    loadFeedData(true);
  }, [loadFeedData, selectedVideo, activeChannelId, activePlaylistId]);
  usePullRefresh(scrollContainerRef, refreshSignRef, isRefreshing, handleFullReload, !selectedVideo);

  // Listen for 'raftaar:home-refresh' custom event from App.tsx
  useEffect(() => {
    const onHomeRefresh = () => {
      setVisit(null);
      if (libraryTab && !selectedVideo) hideLibrary(); // Home as it was left
      else if (isSearchOpen && !selectedVideo) closeSearch();
      else handleFullReload();
    };
    window.addEventListener('raftaar:home-refresh', onHomeRefresh);
    return () => window.removeEventListener('raftaar:home-refresh', onHomeRefresh);
  }, [handleFullReload, isSearchOpen, libraryTab, selectedVideo]);

  // Closing a video returns to the same place on Home
  useLayoutEffect(() => {
    if (isWatchActive || !scrollContainerRef.current) return;
    scrollContainerRef.current.scrollTop = lastTop.current = feedScrollTopRef.current;
    setIsDown(feedScrollTopRef.current > FAR_DOWN);
    showNav(true);
  }, [isWatchActive]);

  const renderFullVideo = (vid: VideoItem, idx: number) => (
    <FullVideoCard
      key={vid.id}
      video={vid}
      priority={idx < 2}
      isSaved={feedSavedIds.has(vid.id)}
      isPreviewing={playingId === vid.id}
      onToggleSave={toggleFeedSave}
      onSelect={(video, seconds) => handleSelectVideo(video, null, seconds)}
      mediaRef={mediaRef(vid.id)}
    />
  );

  // Search opens over Home, so Home is still in the same place afterwards
  const openSearch = () => slidePage('forward', () => flushSync(() => setIsSearchOpen(true)));
  const closeSearch = () => slidePage('back', () => flushSync(() => setIsSearchOpen(false)));

  const openLibrary = (tab: LibraryTab) => {
    setIsProfileDrawerOpen(false);
    slidePage('forward', () => flushSync(() => setLibraryTab(tab)));
  };
  const hideLibrary = () => slidePage('back', () => flushSync(() => setLibraryTab(null)));
  const closeLibrary = () => { if (visit === 'library') navigate(-1); else hideLibrary(); };
  const closeVideo = () => {
    const page = cameFrom.current;
    if (!page && visit === 'video') { navigate(-1); return; }
    setSelectedVideo(null);
    setActivePlaylistContext(null);
    if (!page) return;
    cameFrom.current = null;
    videoUnder.current = page.video;
    flushSync(() => { setActiveChannelId(page.channelId); setActivePlaylistId(page.playlistId); });
    if (channelPageRef.current) channelPageRef.current.scrollTop = page.channelTop;
    if (playlistPageRef.current) playlistPageRef.current.scrollTop = page.playlistTop;
  };
  /** The page closes as with back, the video goes on as the small player */
  const minimizeVideo = () => { player.minimize(); closeVideo(); };
  const titleRef = useRef<HTMLDivElement>(null);
  usePullDown(titleRef, playerTopRef, scrollContainerRef, minimizeVideo, isWatchOnTop && !isLandscapeFillActive);
  /** From the small player back to its page */
  const expandVideo = () => {
    const { video, list } = player.get();
    if (!video) return;
    setIsProfileDrawerOpen(false);
    if (activeChannelId || activePlaylistId) playFromPage(video, list);
    else handleSelectVideo(video, list);
  };
  const expandRef = useRef(expandVideo);
  useEffect(() => { expandRef.current = expandVideo; player.next = handlePlayNextVideo; });
  useEffect(() => {
    const onExpand = () => expandRef.current();
    window.addEventListener('app:expand-video', onExpand);
    return () => window.removeEventListener('app:expand-video', onExpand);
  }, []);
  const playFromPage = (video: VideoItem, list: VideoList = null) => {
    const under = videoUnder.current || (selectedVideo && { video: selectedVideo, list: activePlaylistContext });
    handleSelectVideo(video, list);
    videoUnder.current = null;
    cameFrom.current = {
      channelId: activeChannelId, playlistId: activePlaylistId, video: under,
      channelTop: channelPageRef.current?.scrollTop || 0, playlistTop: playlistPageRef.current?.scrollTop || 0
    };
    setActiveChannelId(null);
    setActivePlaylistId(null);
  };
  /** The video under a channel or playlist page that was closed meanwhile */
  const playUnder = () => {
    const under = videoUnder.current;
    videoUnder.current = null;
    if (under) handleSelectVideo(under.video, under.list);
  };
  const closeChannel = () => { setActiveChannelId(null); playUnder(); };
  const closePlaylist = () => { setActivePlaylistId(null); if (!activeChannelId) playUnder(); };

  // Another tab: never show the old videos under it
  const startNewList = () => {
    feedScrollTopRef.current = 0;
    scrollContainerRef.current?.scrollTo({ top: 0 });
    feedPoolRef.current = []; // videos of the old list still waiting to be shown
    homeNextOffsetRef.current = null;
    setFeed(null);
    setVideos([]);
    setLoading(true);
  };

  const openCategory = (category: string) => {
    if (category === activeCategory) return;
    // Back goes through the buttons tapped before; returning to one of them drops the ones after it
    const earlier = homePlace.before.indexOf(category);
    if (earlier >= 0) homePlace.before.length = earlier;
    else homePlace.before.push(activeCategory);
    showCategory(category);
  };
  const showCategory = (category: string) => {
    homePlace.category = category;
    startNewList();
    setActiveCategory(category);
    setIsFilterOpen(false);
  };

  // Handle Video Click -> Watch Screen & Unlimited Up Next
  const handleSelectVideo = (
    vid: VideoItem,
    playlistCtx?: VideoList,
    previewSeconds?: number
  ) => {
    // If preview was playing this video, save current progress so main player resumes at exact second
    if (typeof previewSeconds === 'number' && previewSeconds >= 1) {
      try {
        localStorage.setItem(`raftaar_progress_${vid.id}`, String(Math.floor(previewSeconds)));
      } catch {}
    }
    if (playlistCtx !== undefined) {
      setActivePlaylistContext(playlistCtx);
    }
    if (!selectedVideo) feedScrollTopRef.current = scrollContainerRef.current?.scrollTop || 0;
    deadInRow.current = 0;
    rememberWatched(vid);
    setSelectedVideo(vid);
    stopPreview();
    setIsDescOpen(false);
    // useEndless below loads what comes next
    setRecommendedVideos([]);
    recPoolRef.current = [];
    recCursorRef.current = { tier: 0, offset: 0 };
    recSeenRef.current = new Set([vid.id]);
    setWatchNo(++watchNoRef.current);

    setTimeout(() => {
      playerTopRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  // Opened from another screen: /home?video=... or /home?library=saved
  useEffect(() => {
    const videoId = openParams.get('video');
    const library = openParams.get('library');
    if (!videoId && !library) return;
    setOpenParams({}, { replace: true });
    const small = player.get();
    if (videoId && small.video?.id === videoId) handleSelectVideo(small.video, small.list); // it is playing already
    else if (videoId) {
      fetchSavedVideos([videoId]).then(
        ([video]) => { if (video) handleSelectVideo(video, null); else { setVisit('failed'); showToast('This video is not available'); } },
        () => { setVisit('failed'); showToast('Could not open the video. Please try again.'); }
      );
    }
  }, [openParams]);

  // What comes after this video, without end
  const loadMoreNext = async (): Promise<Loaded> => {
    const no = watchNoRef.current;
    if (!selectedVideo) return 'end';
    if (recPoolRef.current.length < 8 && recCursorRef.current) {
      const res = await fetchRecommendedVideos(selectedVideo, { cursor: recCursorRef.current, skip: [...recSeenRef.current].slice(-700) });
      if (no !== watchNoRef.current) return 'more';
      if (res.error && !res.items.length && !recPoolRef.current.length) return 'failed';
      recCursorRef.current = res.nextCursor;
      res.items.forEach(it => {
        if (recSeenRef.current.has(it.id)) return;
        recSeenRef.current.add(it.id);
        recPoolRef.current.push(it);
      });
    }
    const batch = recPoolRef.current.splice(0, 12);
    if (batch.length) setRecommendedVideos(prev => [...prev, ...batch]);
    return batch.length || recCursorRef.current ? 'more' : 'end';
  };
  const isNextEnd = useEndless(recSentinelRef, scrollContainerRef, loadMoreNext, selectedVideo && !isLandscapeFillActive ? String(watchNo) : null);

  const nextVideo = (): Watching | null => {
    const list = activePlaylistContext;
    const at = list ? list.videos.findIndex(v => v.id === selectedVideo?.id) : -1;
    const inList = at >= 0 && list!.videos.slice(at + 1).find(v => !isDead(v.id));
    if (inList) return { video: inList, list };
    const other = recommendedVideos.find(v => !isDead(v.id));
    return other ? { video: other, list: null } : null;
  };
  const handlePlayNextVideo = () => {
    const next = nextVideo();
    if (next) handleSelectVideo(next.video, next.list);
  };

  // A video that YouTube does not play any more: on to the next one, as soon as it is known
  const [deadId, setDeadId] = useState<string | null>(null);
  const deadInRow = useRef(0);
  useEffect(() => {
    player.dead = setDeadId;
    return () => { player.dead = null; };
  }, []);
  useEffect(() => {
    if (!deadId || deadId !== selectedVideo?.id) return;
    const next = nextVideo();
    if (!next && !isNextEnd) return;
    setDeadId(null);
    if (next && deadInRow.current < MOST_DEAD) {
      const count = deadInRow.current + 1;
      handleSelectVideo(next.video, next.list);
      deadInRow.current = count;
      showToast('That video is no longer available. Playing the next one.');
    } else {
      deadInRow.current = 0;
      closeVideo();
      showToast('This video cannot be played right now.');
    }
  }, [deadId, selectedVideo, recommendedVideos, isNextEnd]);

  const handleShare = () => {
    if (!selectedVideo) return;
    const url = `${window.location.origin}/#/home?video=${selectedVideo.id}`; // opens this video
    if (navigator.share) navigator.share({ title: decodeHtml(selectedVideo.title), url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => showToast('Link copied'), () => showToast('Could not copy the link'));
  };
  /** Questions of the same subject. The video goes on as the small player. */
  const practiceSubject = selectedVideo?.subject && HOME_SUBJECTS.includes(selectedVideo.subject) && (selectedVideo.classLevel || '12') === '12' && (!formClass || formClass === '12') ? selectedVideo.subject : null;
  const openPractice = () => {
    if (player.isPlaying) player.minimize();
    navigate(`/practice?subject=${subjectName(practiceSubject!)}`);
  };

  // Render clickable description text with timestamps
  const renderDescriptionBody = (text?: string) => {
    if (!text) return null;
    const lines = text.split('\n');

    return lines.map((line, idx) => {
      const match = line.match(/^(\(?\d{1,2}:[0-5]\d(?::[0-5]\d)?\)?)\s*(.*)$/);
      if (match) {
        const rawTime = match[1].replace(/[()]/g, '');
        const sec = parseTimestampSeconds(rawTime);
        if (sec !== null) {
          return (
            <div key={idx} className="my-1">
              <button
                type="button"
                onClick={() => {
                  player.seekTo?.(sec);
                  setIsDescOpen(false);
                }}
                className="inline-flex items-center gap-1.5 text-[#04734f] dark:text-[#45c49a] hover:underline font-mono text-[13px] font-semibold text-left py-0.5"
              >
                <span className="bg-[#e8f3ef] dark:bg-[#202b37] px-1.5 py-0.5 rounded">
                  {rawTime}
                </span>
                <span className="font-sans font-normal text-[#0f0f0f] dark:text-white">
                  {match[2]}
                </span>
              </button>
            </div>
          );
        }
      }

      return (
        <div key={idx} className="min-h-[1.25rem]">
          {line}
        </div>
      );
    });
  };

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#0f0f0f] font-sans transition-colors duration-300 relative">
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed ${selectedVideo ? 'bottom-24' : 'top-16'} left-1/2 -translate-x-1/2 z-[300] bg-neutral-900/95 dark:bg-white/95 text-white dark:text-[#0f0f0f] px-4 py-2 rounded-full text-xs font-bold shadow-2xl backdrop-blur-md animate-fade-in flex items-center gap-2 border border-neutral-700 dark:border-neutral-300 pointer-events-none`}>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ================= STUDY-STYLE PROFILE SIDE DRAWER ================= */}
      <div
        className={`fixed inset-0 bg-black/60 z-[298] transition-opacity duration-200 ${
          isProfileDrawerOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => setIsProfileDrawerOpen(false)}
      />
      <div
        className={`fixed top-0 left-0 lg:left-[calc(max(0px,(100vw-80rem)/2)+16rem)] h-[100dvh] w-[82%] max-w-[300px] bg-white dark:bg-slate-900 z-[299] transition-[transform,opacity] duration-200 ease-in-out transform flex flex-col ${
          isProfileDrawerOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:opacity-0 lg:pointer-events-none'
        }`}
      >
        <div className="pt-safe-header px-6 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-full bg-[#00897b] flex items-center justify-center text-white text-2xl font-normal uppercase shadow">
              {firstName.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate capitalize">
                {profile?.full_name || firstName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Weekly XP: <span className="font-semibold text-[#00897b] dark:text-teal-400">{profile?.weekly_xp || 0}</span>
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto py-4 px-3 flex flex-col gap-1">
          {[
            { label: 'Profile', icon: 'fa-user', path: '/profile' },
            { label: 'Study Dashboard', icon: 'fa-book-open', path: '/' },
            { label: 'Practice Chapters', icon: 'fa-brain', path: '/practice' },
            { label: 'Mock Exams', icon: 'fa-file-signature', path: '/exam' },
            { label: 'Rewards & Rank', icon: 'fa-trophy', path: '/rewards' }
          ].map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                setIsProfileDrawerOpen(false);
                navigate(item.path);
              }}
              className="w-full flex items-center justify-between p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-slate-700 dark:text-slate-300"
            >
              <div className="flex items-center gap-3.5">
                <i className={`fa-solid ${item.icon} w-5 text-center text-sm text-slate-500 dark:text-slate-400`} />
                <span className="text-sm font-medium">{item.label}</span>
              </div>
              <ChevronRight size={16} className="text-slate-400" />
            </button>
          ))}
          {([
            { label: 'Watch History', icon: 'fa-clock-rotate-left', tab: 'history' },
            { label: 'Saved Videos', icon: 'fa-bookmark', tab: 'saved' },
            { label: 'Watch Later', icon: 'fa-clock', tab: 'later' }
          ] as const).map(({ label, icon, tab }) => (
            <button
              key={tab}
              type="button"
              onClick={() => openLibrary(tab)}
              className="w-full flex items-center justify-between p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-slate-700 dark:text-slate-300"
            >
              <div className="flex items-center gap-3.5">
                <i className={`fa-solid ${icon} w-5 text-center text-sm text-slate-500 dark:text-slate-400`} />
                <span className="text-sm font-medium">{label}</span>
              </div>
              <ChevronRight size={16} className="text-slate-400" />
            </button>
          ))}
          <button
            type="button"
            onClick={handleClearHistory}
            disabled={clearHistory === 'busy'}
            className={`w-full flex items-center gap-3.5 p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${
              clearHistory === 'idle' ? 'text-slate-700 dark:text-slate-300' : 'text-red-600 dark:text-red-400'
            }`}
          >
            <i className="fa-solid fa-trash-can w-5 text-center text-sm" />
            <span className="text-sm font-medium text-left">
              {clearHistory === 'idle' ? 'Clear history' : clearHistory === 'ask' ? 'Sure? Tap again to clear' : 'Clearing…'}
            </span>
          </button>
        </div>
      </div>

      {/* ================= DEDICATED CHANNEL PAGE VIEW ================= */}
      {activeChannelId && (
        <div ref={channelPageRef} className="fixed inset-0 z-[150] bg-white dark:bg-[#0f0f0f] flex flex-col overflow-y-auto animate-fade-in">
          {/* Top Bar */}
          <div className="sticky top-0 z-30 flex items-center justify-between px-3 pt-safe-header pb-2 bg-white/95 dark:bg-[#0f0f0f]/95 backdrop-blur-md border-b border-neutral-100 dark:border-neutral-800">
            <button
              onClick={closeChannel}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0f0f0f] dark:text-white"
              aria-label="Back"
            >
              <ArrowLeft size={22} />
            </button>
            <span className="text-base font-bold text-[#0f0f0f] dark:text-white truncate max-w-[65vw]">
              {channelDetails?.channelTitle || 'Channel'}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  scrollContainerRef.current?.querySelector<HTMLInputElement>('form input')?.focus();
                  videoUnder.current = null;
                  setActiveChannelId(null);
                }}
                className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0f0f0f] dark:text-white"
                aria-label="Search"
              >
                <Search size={20} />
              </button>
              <button
                onClick={() => showToast('Channel options')}
                className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0f0f0f] dark:text-white"
                aria-label="More"
              >
                <MoreVertical size={20} />
              </button>
            </div>
          </div>

          {/* Channel Banner */}
          <div className="w-full h-32 sm:h-44 bg-neutral-200 dark:bg-neutral-800 relative overflow-hidden shrink-0">
            {channelDetails?.channelBannerUrl ? (
              <img
                src={channelDetails.channelBannerUrl}
                alt="Banner"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-between px-6 bg-gradient-to-r from-neutral-300 via-neutral-200 to-neutral-300 dark:from-neutral-900 dark:via-neutral-800 dark:to-neutral-900">
                <div>
                  <h3 className="text-xl sm:text-2xl font-bold text-[#0f0f0f] dark:text-white tracking-tight">
                    {channelDetails?.channelTitle || 'Official Faculty'}
                  </h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">High Yield Educational Lecture Series</p>
                </div>
                <Sparkles size={28} className="text-amber-500 opacity-70" />
              </div>
            )}
          </div>

          {/* Channel Header Profile Section */}
          <div className="px-4 pt-3 pb-2">
            <div className="flex items-start gap-3.5">
              <ChannelAvatar
                avatar={channelDetails?.channelAvatar}
                title={channelDetails?.channelTitle}
                size="xl"
                className="border-2 border-white dark:border-[#0f0f0f] shadow-md -mt-4 sm:-mt-6"
              />
              <div className="flex-1 min-w-0 pt-0.5">
                <h1 className="text-[18px] sm:text-[21px] font-bold text-[#0f0f0f] dark:text-white flex items-center gap-1.5 leading-tight">
                  <span className="truncate">{channelDetails?.channelTitle || 'Channel'}</span>
                  <Check size={15} className="text-white bg-black dark:bg-white dark:text-black rounded-full p-0.5 shrink-0" />
                </h1>
                {channelDetails?.channelHandle && (
                  <p className="text-[12.5px] text-neutral-600 dark:text-neutral-400 font-medium">
                    {channelDetails.channelHandle}
                  </p>
                )}
                <p className="text-[12px] text-neutral-600 dark:text-neutral-400 mt-0.5 font-normal">
                  {formatCount(channelDetails?.subscriberCount)} subscribers • {channelDetails?.videoCount ? `${channelDetails.videoCount} videos` : 'Educational content'}
                </p>
              </div>
            </div>

            {/* Description Snippet: 1 single clean line */}
            {channelDetails?.description && (
              <p className="text-[12.5px] text-neutral-600 dark:text-neutral-400 mt-2 line-clamp-1 leading-snug">
                {channelDetails.description}
              </p>
            )}

            {/* Action Buttons: Subscribe & Community */}
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={() => {
                  setIsFollowed(!isFollowed);
                  showToast(isFollowed ? 'Unsubscribed' : 'Subscribed to channel');
                }}
                className={`flex-1 py-2 rounded-full text-[13.5px] font-bold transition-all shadow-xs active:scale-98 ${
                  isFollowed
                    ? 'bg-neutral-200 dark:bg-neutral-800 text-[#0f0f0f] dark:text-white'
                    : 'bg-[#0f0f0f] dark:bg-white text-white dark:text-[#0f0f0f] hover:opacity-90'
                }`}
              >
                {isFollowed ? 'Subscribed' : 'Subscribe'}
              </button>
              <button
                onClick={() => showToast('Community posts coming soon')}
                className="px-4 py-2 rounded-full border border-neutral-300 dark:border-neutral-700 text-[#0f0f0f] dark:text-white text-[13.5px] font-bold flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                <Users size={16} />
                <span>Community</span>
              </button>
            </div>
          </div>

          {/* Sticky Channel Tabs */}
          <div className="sticky top-[calc(2.375rem+max(var(--sat),0.625rem))] z-20 bg-white dark:bg-[#0f0f0f] flex items-center border-b border-neutral-200 dark:border-neutral-800 px-3 overflow-x-auto hide-scrollbar shrink-0 mt-1">
            {(['home', 'videos', 'shorts', 'playlists'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => setChannelTab(tab)}
                className={`px-4 py-2.5 text-[14px] font-bold capitalize whitespace-nowrap transition-colors relative ${
                  channelTab === tab
                    ? 'text-[#0f0f0f] dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#0f0f0f] dark:hover:text-white'
                }`}
              >
                {tab}
                {channelTab === tab && (
                  <div className="absolute bottom-0 left-2 right-2 h-0.5 bg-[#0f0f0f] dark:bg-white rounded-full" />
                )}
              </button>
            ))}
          </div>

          {/* Channel Tab Content */}
          <div className="flex-1 p-3">
            {channelTab === 'videos' && (
              <div className="flex items-center gap-2 mb-3">
                {(['latest', 'popular', 'oldest'] as const).map(s => (
                  <button
                    key={s}
                    onClick={() => setChannelVideoSort(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-all ${
                      channelVideoSort === s
                        ? 'bg-[#0f0f0f] text-white dark:bg-white dark:text-[#0f0f0f]'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {channelTab === 'shorts' ? (
              /* Shorts: 3-column vertical grid */
              <div className="grid grid-cols-3 gap-2">
                {channelVideos.length > 0 ? (
                  channelVideos.map(vid => (
                    <div
                      key={vid.id}
                      onClick={() => {
                        playFromPage(vid);
                      }}
                      className="group cursor-pointer aspect-[9/16] rounded-xl overflow-hidden bg-black relative shadow-xs active:scale-95 transition-transform"
                    >
                      <img
                        src={vid.thumbnail}
                        alt={vid.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/80" />
                      <div className="absolute bottom-2 left-2 right-2">
                        <p className="text-[11px] font-semibold text-white line-clamp-2 leading-tight drop-shadow-sm">
                          {decodeHtml(vid.title)}
                        </p>
                        <p className="text-[10px] text-neutral-300 mt-0.5">
                          {formatViews(vid.viewCount)}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="col-span-3 text-center py-12 text-xs text-neutral-500">No shorts available</p>
                )}
              </div>
            ) : channelTab === 'playlists' ? (
              /* Playlists Tab */
              <div className="space-y-3">
                {channelPlaylists.length > 0 ? (
                  channelPlaylists.map(pl => (
                    <div
                      key={pl.playlistId}
                      onClick={() => handleOpenPlaylist(pl.playlistId)}
                      className="flex items-center gap-3 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800/60 cursor-pointer transition-all border border-neutral-100 dark:border-neutral-800"
                    >
                      <div className="w-32 sm:w-36 aspect-video bg-neutral-200 dark:bg-neutral-800 rounded-lg overflow-hidden relative shrink-0">
                        {pl.thumbnail ? (
                          <img src={pl.thumbnail} alt={pl.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-indigo-900 text-white">
                            <ListVideo size={24} />
                          </div>
                        )}
                        <div className="absolute bottom-1 right-1 bg-black/80 text-white text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1">
                          <Layers size={10} />
                          <span>{pl.videoCount}</span>
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-[13px] font-bold text-[#0f0f0f] dark:text-white line-clamp-2">
                          {pl.title}
                        </h4>
                        <p className="text-[11.5px] text-neutral-600 dark:text-neutral-400 mt-1">
                          {pl.videoCount} lectures • View playlist
                        </p>
                      </div>
                      <ChevronRight size={18} className="text-neutral-400" />
                    </div>
                  ))
                ) : (
                  <p className="text-center py-12 text-xs text-neutral-500">No playlists found</p>
                )}
              </div>
            ) : (
              /* Videos & Home List */
              <div className="space-y-3">
                {channelVideos.length > 0 ? (
                  channelVideos.map(vid => (
                    <div
                      key={vid.id}
                      onClick={() => {
                        playFromPage(vid);
                      }}
                      className="flex items-start gap-3 p-1.5 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800/60 cursor-pointer transition-all"
                    >
                      <div className="w-32 sm:w-36 aspect-video rounded-lg overflow-hidden shrink-0 relative bg-black">
                        <SmartThumbnail
                          videoId={vid.id}
                          title={vid.title}
                          duration={vid.duration}
                          className="w-full h-full rounded-lg"
                        />
                      </div>
                      <div className="flex-1 min-w-0 pt-0.5">
                        <h4 className="text-[12.5px] sm:text-[13px] font-medium text-[#0f0f0f] dark:text-white line-clamp-2 leading-snug">
                          {decodeHtml(vid.title)}
                        </h4>
                        <div className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-1 flex items-center gap-1.5">
                          {vid.viewCount !== undefined && <span>{formatViews(vid.viewCount)}</span>}
                          <span>•</span>
                          <span>{videoAge(vid.publishedAt)}</span>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-center py-12 text-xs text-neutral-500">No videos available</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= DEDICATED PLAYLIST PAGE VIEW ================= */}
      {activePlaylistId && (
        <div ref={playlistPageRef} className="fixed inset-0 z-[160] bg-white dark:bg-[#0f0f0f] flex flex-col overflow-y-auto animate-fade-in">
          <div className="sticky top-0 z-30 flex items-center justify-between px-3 pt-safe-header pb-2 bg-white/95 dark:bg-[#0f0f0f]/95 backdrop-blur-md border-b border-neutral-100 dark:border-neutral-800">
            <button
              onClick={closePlaylist}
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0f0f0f] dark:text-white"
              aria-label="Back"
            >
              <ArrowLeft size={22} />
            </button>
            <span className="text-base font-bold text-[#0f0f0f] dark:text-white truncate max-w-[65vw]">
              {playlistTitle || 'Playlist'}
            </span>
            <div className="w-8" />
          </div>

          <div className="p-4 bg-gradient-to-b from-neutral-100 dark:from-neutral-900 to-transparent">
            <h1 className="text-lg sm:text-xl font-bold text-[#0f0f0f] dark:text-white leading-tight">
              {playlistTitle}
            </h1>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
              {playlistVideosList.length} lectures in complete sequence
            </p>
            {playlistVideosList.length > 0 && (
              <button
                onClick={() => {
                  const pCtx = {
                    id: activePlaylistId || 'playlist',
                    title: playlistTitle || 'Playlist',
                    videos: playlistVideosList
                  };
                  playFromPage(playlistVideosList[0], pCtx);
                }}
                className="mt-3 px-5 py-2 rounded-full bg-[#0f0f0f] dark:bg-white text-white dark:text-[#0f0f0f] text-xs font-bold flex items-center gap-2 shadow-sm active:scale-95 transition-transform"
              >
                <Play size={14} className="fill-current" />
                <span>Play all lectures</span>
              </button>
            )}
          </div>

          <div className="flex-1 p-3 space-y-2">
            {playlistVideosList.map((vid, idx) => (
              <div
                key={vid.id}
                onClick={() => {
                  const pCtx = {
                    id: activePlaylistId || 'playlist',
                    title: playlistTitle || 'Playlist',
                    videos: playlistVideosList
                  };
                  playFromPage(vid, pCtx);
                }}
                className="flex items-center gap-3 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800/60 cursor-pointer transition-all border border-neutral-100 dark:border-neutral-800"
              >
                <span className="text-xs font-bold text-neutral-400 w-5 text-center shrink-0">
                  {idx + 1}
                </span>
                <div className="w-32 sm:w-36 aspect-video rounded-lg overflow-hidden shrink-0 bg-black">
                  <SmartThumbnail
                    videoId={vid.id}
                    title={vid.title}
                    duration={vid.duration}
                    className="w-full h-full rounded-lg"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-[12.5px] sm:text-[13px] font-medium text-[#0f0f0f] dark:text-white truncate leading-snug">
                    {cardTitle(vid)}
                  </h4>
                  <VideoLine video={vid} className="text-[11px] leading-4 h-[calc(16px*var(--tz,1))] mt-0.5" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= MAIN CONTAINER ================= */}
      <div 
        ref={scrollContainerRef}
        onScroll={handleHomeScroll}
        className={`flex-1 overflow-y-auto overscroll-y-none hide-scrollbar bg-[#f7f9fa] dark:bg-[#0e141b]`}
      >
        {/* Stays behind the phone's status bar */}
        {!selectedVideo && <div className="sticky top-0 z-50 h-[var(--sat)] bg-[#f7f9fa] dark:bg-[#0e141b]" />}

        {/* The profile and search move away with the page itself, only the subjects stay */}
        {!selectedVideo && (
          <>
            <header className="px-4 sm:px-6 pb-2.5 pt-[max(0px,calc(0.625rem-var(--sat)))]">
              <div className="h-9 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsProfileDrawerOpen(true)}
                  className="relative flex-shrink-0 cursor-pointer rounded-full active:scale-95 transition-transform"
                  aria-label="Open profile menu"
                >
                  <div className="w-9 h-9 rounded-full bg-[#00897b] text-white flex items-center justify-center text-[15px] font-normal uppercase shadow-xs ring-2 ring-slate-100 dark:ring-slate-800">
                    {firstName.charAt(0)}
                  </div>
                  <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col items-center justify-center gap-[2px]">
                    {[1, 2, 3].map(line => <span key={line} className="w-[7px] h-[1.3px] rounded-full bg-slate-800 dark:bg-slate-200" />)}
                  </div>
                </button>
                <p className="ml-0.5 min-w-0 truncate text-[clamp(1rem,3.5vw,1.15rem)] font-bold tracking-wide text-[#0b1512] dark:text-white">
                  Hii, <span className="text-[#5b5ce6] dark:text-[#8e8dff]">{firstName}</span>
                </p>
              </div>
            </header>

            <div style={CARD_FONT} className="relative">
              <div className="mx-4 sm:mx-6 mb-2 h-10 big:h-12 pr-0.5 flex items-center rounded-xl border bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140]">
                <button type="button" onClick={openSearch} className="flex-1 min-w-0 h-full pl-3 flex items-center gap-2 text-left text-sm text-[#5a6972] dark:text-[#9fabb8]">
                  <Search size={17} className="shrink-0 text-[#4b5a63] dark:text-[#9fabb8]" />
                  <span className="truncate">Search videos, chapters...</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFilterOpen(open => !open)}
                  aria-label="Filter"
                  aria-expanded={isFilterOpen}
                  className={`w-10 h-9 shrink-0 flex items-center justify-center rounded-lg ${isFilterOpen || FILTERS.includes(activeCategory) ? 'text-[#04734f] dark:text-[#45c49a]' : 'text-[#33424b] dark:text-white'}`}
                >
                  <SlidersHorizontal size={17} />
                </button>
              </div>
              {isFilterOpen && (
                <div className="px-4 sm:px-6 pb-2 flex gap-2">
                  {FILTERS.map(filter => (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={activeCategory === filter}
                      onClick={() => openCategory(activeCategory === filter ? 'All' : filter)}
                      className={`min-h-9 flex-1 rounded-lg border text-xs font-semibold ${activeCategory === filter ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'border-[#dce4e1] text-[#0b1512] dark:border-[#263140] dark:text-white'}`}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="sticky top-[var(--sat)] z-40">
              {/* Comes out from under the subjects while Home is pulled down or loaded again. Cut off above, so nothing of it shows before */}
              <div className="absolute inset-x-0 top-full h-32 overflow-hidden flex justify-center pointer-events-none">
                <div ref={refreshSignRef} role={isRefreshing ? 'status' : undefined} aria-label={isRefreshing ? 'Refreshing' : undefined} data-refreshing={isRefreshing || undefined}
                  className="w-10 h-10 shrink-0 rounded-full bg-white dark:bg-[#202b37] shadow-[0_2px_10px_rgba(0,0,0,0.25)]" style={{ transform: 'translate3d(0, -52px, 0)' }}>
                  <span className="w-full h-full flex items-center justify-center"><Ring size={24} className={isRefreshing ? 'animate-spin' : ''} /></span>
                </div>
              </div>
              <div className="relative bg-[#f7f9fa] dark:bg-[#0e141b] px-4 sm:px-6 py-1.5 flex gap-2 overflow-x-auto hide-scrollbar" style={CARD_FONT}>
                {CATEGORIES.map((cat) => {
                  const isActive = activeCategory === cat;
                  const Icon = CATEGORY_ICONS[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      ref={isActive ? showChip : undefined}
                      aria-pressed={isActive}
                      onClick={() => openCategory(cat)}
                      className={`h-8 big:h-11 px-3 shrink-0 flex items-center gap-1.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors duration-200 ${
                        isActive
                          ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]'
                          : 'bg-white border-[#dce4e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'
                      }`}
                    >
                      <Icon size={14} fill={isActive && cat === 'All' ? 'currentColor' : 'none'} />
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {selectedVideo ? (
          /* ================= 1. VIDEO WATCH VIEW ================= */
          <div
            ref={playerTopRef}
            className={
              isLandscapeFillActive
                ? 'watch-page w-full h-full bg-black'
                : 'watch-page max-w-5xl min-h-full mx-auto pb-16 animate-fade-in bg-[#f7f9fa] dark:bg-[#0e141b]'
            }
          >
            {/* Player Container: Fixed 100dvw x 100dvh in mobile landscape fill; sticky portrait otherwise */}
            <div
              className={
                isLandscapeFillActive
                  ? 'fixed inset-0 w-[100dvw] h-[100dvh] z-[9999] bg-black flex flex-col'
                  : 'w-full sticky top-0 sm:relative z-30 shadow-md bg-black'
              }
              style={
                isLandscapeFillActive
                  ? {
                      position: 'fixed',
                      inset: 0,
                      width: '100dvw',
                      height: '100dvh',
                      zIndex: 9999,
                      backgroundColor: '#000'
                    }
                  : undefined
              }
            >
              {/* Safe Area Spacer: Hidden via class in landscape fill so player index never changes */}
              <div
                className={isLandscapeFillActive ? 'hidden' : 'safe-top-bar'}
                aria-hidden="true"
              />
              {/* The video itself is drawn here by VideoHost, which also keeps it on the other pages */}
              <div ref={slotRef} className="w-full aspect-video bg-black" />
              {turnsVideo() && (
                <div className="h-11 flex justify-end bg-black">
                  <button type="button" onClick={() => nativeApp()?.setFullscreen?.(true)} className="h-full px-4 flex items-center gap-2 text-[13px] font-semibold text-white">
                    <Maximize size={18} /> Full screen
                  </button>
                </div>
              )}
            </div>

            {!isLandscapeFillActive && (
              <WatchInfo
                video={selectedVideo}
                list={activePlaylistContext}
                next={recommendedVideos}
                isEnd={isNextEnd}
                titleRef={titleRef}
                endRef={recSentinelRef}
                savedIds={feedSavedIds}
                isForLater={isForLater}
                onDetails={() => setIsDescOpen(true)}
                onChannel={handleOpenChannel}
                onToggleSave={toggleFeedSave}
                onToggleLater={() => showToast(toggleSaved('later', selectedVideo) ? 'Added to Watch Later' : 'Removed from Watch Later')}
                onShare={handleShare}
                onPractice={practiceSubject ? openPractice : undefined}
                onSelect={video => handleSelectVideo(video, null)}
                onSelectInList={video => handleSelectVideo(video, activePlaylistContext)}
                onCloseList={() => setActivePlaylistContext(null)}
              />
            )}
          </div>
        ) : (
          /* ================= 2. MAIN FEED ================= */
          <div className="max-w-6xl mx-auto pb-20">
            {/* Error Notification Card: Videos load nahi ho paaye - Retry */}
            {hasApiError && (
              <div className="mx-4 my-6 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl flex flex-col items-center justify-center text-center gap-2">
                <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <AlertTriangle size={20} />
                </div>
                <span className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  Videos could not be loaded
                </span>
                {apiErrorMsg && (
                  <span className="text-xs text-amber-700/80 dark:text-amber-400/80 max-w-sm break-words">
                    {apiErrorMsg}
                  </span>
                )}
                <button
                  onClick={() => loadFeedData(true)}
                  className="mt-1 px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-transform shadow-xs"
                >
                  <RotateCw size={13} />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {feed ? (
              <PersonalHome
                key={`${activeCategory}:${homeNo}`}
                category={activeCategory}
                feed={feed}
                onCategory={openCategory}
                onSelect={(video) => handleSelectVideo(video, null)}
                onReload={handleFullReload}
                renderFullVideo={renderFullVideo}
              />
            ) : loading && videos.length === 0 ? (
              <div className="pt-4 space-y-6 animate-pulse">
                <div className="mx-4 h-[176px] sm:h-60 rounded-[20px] bg-[#e3ebe8] dark:bg-[#1c2631]" />
                {[1, 2].map(row => (
                  <div key={row}>
                    <div className="mx-4 mb-3 h-6 w-40 rounded bg-[#e3ebe8] dark:bg-[#1c2631]" />
                    <div className="pl-4 flex gap-3 overflow-hidden">
                      {[1, 2, 3, 4, 5].map(card => (
                        <div key={card} className="w-[158px] aspect-video shrink-0 rounded-xl bg-[#e3ebe8] dark:bg-[#1c2631]" />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : videos.length > 0 ? (
                <HomeFeed
                  key={`${activeCategory}:${homeNo}`}
                  category={activeCategory || 'All'}
                  videos={videos}
                  scrollRoot={scrollContainerRef}
                  savedIds={feedSavedIds}
                  onToggleSave={toggleFeedSave}
                  onCategory={openCategory}
                  onSelect={(video) => handleSelectVideo(video, null)}
                  renderFullVideo={renderFullVideo}
                />
            ) : !hasApiError ? (
              <div className="py-16 text-center">
                <p className="text-sm font-semibold mb-2 text-[#0f0f0f] dark:text-white">No videos found.</p>
                <button
                  onClick={() => loadFeedData(true)}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold shadow-xs"
                >
                  Try again
                </button>
              </div>
            ) : null}

            {/* Sentinel element for infinite scroll */}
            <div ref={sentinelRef} className="min-h-10">{(feed || videos.length > 0) && !isHomeEnd && !isRefreshing && <MoreSpinner />}</div>
          </div>
        )}
      </div>

      {libraryTab && (
        <LibraryPage
          ref={libraryRef}
          tab={libraryTab}
          isCovered={isWatchActive}
          onTab={setLibraryTab}
          onClose={closeLibrary}
          onSelect={video => handleSelectVideo(video, null)}
          onToast={showToast}
        />
      )}

      {isSearchOpen && (
        <SearchPages
          ref={searchPagesRef}
          isCovered={isWatchActive}
          savedIds={feedSavedIds}
          onToggleSave={toggleFeedSave}
          onSelect={(video, seconds) => handleSelectVideo(video, null, seconds)}
          onClose={closeSearch}
        />
      )}

      {/* ================= DESCRIPTION SHEET: Opens below the player without covering it ================= */}
      {isDescOpen && selectedVideo && !isLandscapeFillActive && createPortal(
        <div 
          className="fixed inset-x-0 bottom-0 watch-sheet-backdrop z-[39] font-sans flex flex-col justify-end bg-black/40 backdrop-blur-xs animate-fade-in"
          onClick={() => setIsDescOpen(false)}
        >
          <div 
            className="w-full h-full max-h-full bg-[#f7f9fa] dark:bg-[#0e141b] rounded-t-2xl shadow-2xl flex flex-col border-t border-[#dbe5e1] dark:border-[#263140] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grabber handle */}
            <div className="w-12 h-1 bg-neutral-300 dark:bg-neutral-700 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-2.5 border-b border-[#dbe5e1] dark:border-[#263140] shrink-0">
              <h2 className="text-[16px] font-bold text-[#0b1512] dark:text-[#e9eef3]">About this video</h2>
              <button 
                onClick={() => setIsDescOpen(false)}
                className="p-1.5 rounded-full text-neutral-500 hover:text-[#0f0f0f] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5 whitespace-pre-wrap break-words">
              {/* 1. Title */}
              <h3 className="text-[15px] font-bold text-[#0b1512] dark:text-[#e9eef3] leading-snug">
                {decodeHtml(selectedVideo.title)}
              </h3>

              {/* 2. Stats Row */}
              <div className="flex items-center justify-around py-3 px-2 bg-white dark:bg-[#161e28] rounded-xl border border-[#dbe5e1] dark:border-[#263140] text-center">
                <div>
                  <p className="text-[14px] font-black text-[#0b1512] dark:text-[#e9eef3]">
                    {formatFullViews(selectedVideo.viewCount)}
                  </p>
                  <p className="text-[11px] text-[#4b5a63] dark:text-[#9fabb8] font-medium">Views</p>
                </div>
                <div className="w-[1px] h-6 bg-neutral-200 dark:bg-neutral-800" />
                <div>
                  <p className="text-[14px] font-black text-[#0b1512] dark:text-[#e9eef3]">
                    {formatFullDate(selectedVideo.publishedAt)}
                  </p>
                  <p className="text-[11px] text-[#4b5a63] dark:text-[#9fabb8] font-medium">Uploaded</p>
                </div>
                {selectedVideo.likeCount !== undefined && (
                  <>
                    <div className="w-[1px] h-6 bg-neutral-200 dark:bg-neutral-800" />
                    <div>
                      <p className="text-[14px] font-black text-[#0b1512] dark:text-[#e9eef3]">
                        {formatCount(selectedVideo.likeCount)}
                      </p>
                      <p className="text-[11px] text-[#4b5a63] dark:text-[#9fabb8] font-medium">Likes</p>
                    </div>
                  </>
                )}
                {selectedVideo.duration && (
                  <>
                    <div className="w-[1px] h-6 bg-neutral-200 dark:bg-neutral-800" />
                    <div>
                      <p className="text-[14px] font-black text-[#0b1512] dark:text-[#e9eef3]">
                        {selectedVideo.duration}
                      </p>
                      <p className="text-[11px] text-[#4b5a63] dark:text-[#9fabb8] font-medium">Duration</p>
                    </div>
                  </>
                )}
              </div>

              {/* 3. Channel Row */}
              <div 
                onClick={() => {
                  if (selectedVideo.channelId) {
                    setIsDescOpen(false);
                    handleOpenChannel(selectedVideo.channelId);
                  }
                }}
                className="flex items-center gap-3 py-1 cursor-pointer group"
              >
                <ChannelAvatar
                  avatar={selectedVideo.channelAvatar}
                  title={selectedVideo.channelTitle}
                  size="lg"
                  className="border border-neutral-200 dark:border-neutral-700"
                />
                <div>
                  <p className="text-sm font-bold text-[#0b1512] dark:text-[#e9eef3] group-hover:underline">
                    {selectedVideo.channelTitle || 'Channel'}
                  </p>
                  {selectedVideo.subscriberCount !== undefined && (
                    <p className="text-xs text-[#4b5a63] dark:text-[#9fabb8]">
                      {formatCount(selectedVideo.subscriberCount)} subscribers
                    </p>
                  )}
                </div>
              </div>

              {/* 4. Full Description with timestamps */}
              {selectedVideo.description ? (
                <div className="pt-2 border-t border-[#dbe5e1] dark:border-[#263140] text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed font-sans">
                  {renderDescriptionBody(selectedVideo.description)}
                </div>
              ) : null}

              {/* 5. Hashtags as Chips */}
              {selectedVideo.hashtags && selectedVideo.hashtags.length > 0 && (
                <div className="pt-2 border-t border-[#dbe5e1] dark:border-[#263140] flex flex-wrap gap-1.5">
                  {selectedVideo.hashtags.map((ht, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-full bg-[#e8f3ef] dark:bg-[#202b37] text-[#04734f] dark:text-[#45c49a] text-xs font-semibold"
                    >
                      #{ht.replace(/^#/, '')}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body // over the video on a big screen, under the menu
      )}

    </div>
  );
};
