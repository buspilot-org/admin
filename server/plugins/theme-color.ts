// Writes the browser bar colour tags (meta theme-color) into index.html at
// build time, before the screen colours script, which sets them to a chosen
// Light or Dark before the first paint. Not in app.head: in this
// single-page app the head manager renders its own copies of those tags
// after the ones in index.html, and the first matching tag wins.
import { themeColorMeta } from '../../app/utils/themeScript'

const tags = themeColorMeta
  .map(m => `<meta name="theme-color" content="${m.content}" media="${m.media}">`)
  .join('')

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html) => {
    html.head.unshift(tags)
  })
})
