import { useRef, type ReactNode } from 'react'
import { Atmosphere } from './atmosphere'
import GlassSurface from './react-bits/GlassSurface'
import './story-card.css'

export type StoryTheme = 'invite' | 'welcome' | 'intro' | 'budget' | 'wish' | 'thanks' | 'reveal' | 'result' | 'edit'

const agent = navigator.userAgent
// WebKit accepts the SVG filter syntax but Glass Surface renders it through a live DOM mirror.
const nativeRefraction = !(/AppleWebKit/.test(agent) && !/Chrome|Chromium|Edg\//.test(agent)) &&
  !/Firefox\//.test(agent) && CSS.supports('backdrop-filter', 'url(#glass)')

export function StoryCard({ theme, gentle, children }: { theme: StoryTheme; gentle: boolean; children: ReactNode }) {
  const artwork = useRef<HTMLDivElement>(null)

  return <div className={'story-card story-card--' + theme} data-story-card={theme}>
    {/* The mirrored renderer only samples this decorative layer. */}
    <div className="story-card-art" ref={artwork} aria-hidden="true">
      {theme === 'invite' ?
        <img className="story-card-photo" src="/presente.webp" alt="" fetchPriority="high" /> :
        <div className="story-card-object" />}
      <Atmosphere gentle={gentle} />
    </div>
    <div className="story-card-lens" aria-hidden="true">
      <GlassSurface className="story-glass" width="100%" height="100%" borderRadius={30}
        borderWidth={0.08} brightness={52} opacity={0.98} blur={9} backgroundOpacity={0.05}
        saturation={1.18} distortionScale={-54} greenOffset={3} blueOffset={6}
        backdrop={artwork} refraction={!gentle && (theme === 'invite' || nativeRefraction)} />
    </div>
    <div className="story-card-content">
      <div className="story-card-body">{children}</div>
    </div>
  </div>
}
