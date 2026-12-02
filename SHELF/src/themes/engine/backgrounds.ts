import type { BackgroundSettings } from '@shared/appearance'

export const BUILTIN_GRADIENTS: Array<{ key: string; label: string; css: string }> = [
  { key: 'dusk', label: 'Dusk', css: 'linear-gradient(160deg, #1e2a4a 0%, #4a3366 55%, #c26b6b 100%)' },
  { key: 'lagoon', label: 'Lagoon', css: 'linear-gradient(160deg, #a8e6f5 0%, #4fb3d9 50%, #2a7a9e 100%)' },
  { key: 'meadow', label: 'Meadow', css: 'linear-gradient(170deg, #f3f7e8 0%, #c9e3b4 50%, #7fb38a 100%)' },
  { key: 'ember', label: 'Ember', css: 'radial-gradient(ellipse at 20% 10%, #f6c27a 0%, transparent 55%), linear-gradient(160deg, #3a1f1a 0%, #1a1110 100%)' },
  { key: 'aurora', label: 'Aurora', css: 'radial-gradient(ellipse 60% 40% at 30% 20%, #3ee0b0aa, transparent 70%), radial-gradient(ellipse 50% 40% at 70% 30%, #7b6cffaa, transparent 70%), #0b1020' },
  { key: 'paper', label: 'Paper', css: 'linear-gradient(180deg, #fbf8f1 0%, #efe6d4 100%)' },
  { key: 'graphite', label: 'Graphite', css: 'linear-gradient(160deg, #2a2d33 0%, #15171a 100%)' }
]

/** CSS variables for the backdrop layer (see [data-shelf='backdrop'] in globals.css). */
export function backdropVars(bg: BackgroundSettings): Record<string, string> {
  const base: Record<string, string> = {
    '--shelf-backdrop-opacity': String(bg.opacity),
    '--shelf-backdrop-overlay': String(bg.kind === 'theme' ? 0 : bg.overlay),
    '--shelf-backdrop-blur': `${bg.blur}px`,
    '--shelf-backdrop-size': 'cover',
    '--shelf-backdrop-repeat': 'no-repeat'
  }
  switch (bg.kind) {
    case 'theme':
      return { ...base, '--shelf-backdrop-layer': 'var(--shelf-backdrop)', '--shelf-backdrop-opacity': '1' }
    case 'solid':
      return { ...base, '--shelf-backdrop-layer': `linear-gradient(${bg.color}, ${bg.color})` }
    case 'gradient':
      return { ...base, '--shelf-backdrop-layer': BUILTIN_GRADIENTS.find((g) => g.key === bg.gradient)?.css ?? BUILTIN_GRADIENTS[0].css }
    case 'image': {
      if (!bg.image) return { ...base, '--shelf-backdrop-layer': 'none' }
      const size = bg.fit === 'tile' ? 'auto' : bg.fit === 'center' ? 'auto' : bg.fit
      return {
        ...base,
        '--shelf-backdrop-layer': `url("shelf://bg/${bg.image}")`,
        '--shelf-backdrop-size': size,
        '--shelf-backdrop-repeat': bg.fit === 'tile' ? 'repeat' : 'no-repeat'
      }
    }
  }
}
