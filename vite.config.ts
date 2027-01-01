import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function youtubeSearchPlugin(): Plugin {
  const attachMiddleware = (middlewares: any) => {
    middlewares.use('/api/youtube-search', async (req: any, res: any) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://localhost');
        const q = (reqUrl.searchParams.get('q') || '').trim().slice(0, 200);
        res.setHeader('Content-Type', 'application/json');
        if (!q) {
          res.end(JSON.stringify({ items: [] }));
          return;
        }

        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        const response = await fetch(searchUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'hi,en-US,en;q=0.9',
          },
        });

        if (!response.ok) {
          res.end(JSON.stringify({ items: [] }));
          return;
        }

        const html = await response.text();
        const match =
          html.match(/var ytInitialData = ({.*?});<\/script>/s) ||
          html.match(/ytInitialData = ({.*?});/s);
        if (!match) {
          res.end(JSON.stringify({ items: [] }));
          return;
        }

        const data = JSON.parse(match[1]);

        const findVideos = (obj: any, results: any[] = []): any[] => {
          if (!obj || typeof obj !== 'object') return results;
          if (obj.videoRenderer && obj.videoRenderer.videoId) {
            results.push(obj.videoRenderer);
          }
          for (const key of Object.keys(obj)) {
            if (key !== 'reelShelfRenderer' && key !== 'shortsLockupViewModel') {
              findVideos(obj[key], results);
            }
          }
          return results;
        };

        const rawVideos = findVideos(data);
        const seenIds = new Set<string>();
        const items: any[] = [];

        for (const v of rawVideos) {
          const vidId = v.videoId;
          if (!vidId || seenIds.has(vidId)) continue;
          seenIds.add(vidId);

          const title =
            v.title?.runs?.map((r: any) => r.text).join('') || v.title?.simpleText || '';
          const duration = v.lengthText?.simpleText || '';
          const desc =
            v.detailedMetadataSnippets?.[0]?.snippetText?.runs
              ?.map((r: any) => r.text)
              .join('') || '';
          const channelTitle = v.ownerText?.runs?.[0]?.text || '';
          const channelId =
            v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
          const channelAvatar =
            v.channelThumbnailSupportedRendered?.channelThumbnailWithLinkRenderer?.thumbnail
              ?.thumbnails?.[0]?.url ||
            `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(
              channelTitle || 'Educator'
            )}`;

          const viewStr = v.viewCountText?.simpleText || '';
          let viewCount: number | undefined;
          if (viewStr) {
            const numMatch = viewStr.replace(/,/g, '').match(/\d+/);
            if (numMatch) viewCount = parseInt(numMatch[0], 10);
          }

          const lowerTitle = title.toLowerCase();
          let isShort =
            lowerTitle.includes('#shorts') ||
            lowerTitle.includes('#short') ||
            lowerTitle.includes('/shorts/');
          if (!isShort && duration) {
            const parts = duration.split(':').map(Number);
            if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
              if (parts[0] * 60 + parts[1] <= 65) isShort = true;
            } else if (parts.length === 1 && !isNaN(parts[0])) {
              if (parts[0] <= 65) isShort = true;
            }
          }

          if (!isShort) {
            items.push({
              id: vidId,
              title,
              description: desc,
              thumbnail: `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
              channelId,
              channelTitle: channelTitle || 'Educator',
              channelAvatar,
              publishedAt: new Date().toISOString(),
              viewCount,
              duration,
            });
          }
        }

        res.end(JSON.stringify({ items: items.slice(0, 30) }));
      } catch {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ items: [] }));
      }
    });
  };

  return {
    name: 'youtube-search-middleware',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

/**
 * The start screen in index.html must not wait for the styles, and the app must not draw without them.
 * So the built page loads its files itself: styles first, then the code. If one does not come, the start screen says so.
 */
function startScreenPlugin(): Plugin {
  return {
    name: 'start-screen',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const code = html.match(/<script type="module" crossorigin src="([^"]+)"><\/script>/);
        const styles = [...html.matchAll(/<link rel="stylesheet" crossorigin href="([^"]+)">/g)];
        if (!code || !styles.length || !bundle) throw new Error('start-screen: the built page looks different');
        // Who is logged in goes on to App.tsx and Home: their files can start at once
        const needs = (name: string, seen = new Set<string>()): Set<string> => {
          const file = bundle[name];
          if (seen.has(name) || file?.type !== 'chunk') return seen;
          seen.add(name);
          file.imports.forEach(other => needs(other, seen));
          return seen;
        };
        const own = (module: string) => {
          const file = Object.values(bundle).find(file => file.type === 'chunk' && file.moduleIds.some(id => id.split(/[\\/]/).pop() === module));
          if (!file) throw new Error(`start-screen: ${module} has no file of its own`);
          return file.fileName;
        };
        const first = needs(code[1].slice(1));
        const inside = [...needs(own('YouTubeHome.tsx'), needs(own('App.tsx')))].filter(name => !first.has(name)).map(name => '/' + name);
        const start = { code: code[1], styles: styles.map(style => style[1]), inside };
        return [code[0], ...styles.map(style => style[0])]
          .reduce((page, tag) => page.replace(tag, ''), html)
          .replace('</title>', `</title>\n    <link rel="modulepreload" crossorigin href="${code[1]}">`)
          .replace('</body>', `<script>boot.load(${JSON.stringify(start)})</script>\n</body>`);
      },
    },
  };
}

export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    strictPort: true,
    allowedHosts: true,
  },
  plugins: [react(), youtubeSearchPlugin(), startScreenPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});