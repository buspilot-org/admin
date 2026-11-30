// Writes the browser bar colour tags (meta theme-color) into every generated
// HTML shell at build time, before the screen colours script, which sets them
// to a chosen Light or Dark before the first paint. Not in app.head: in this
// single-page app the head manager renders its own copies of those tags
// after the ones in the HTML, and the first matching tag wins.
// They end up before <meta charset>, which stays well inside the first
// 1024 bytes (Workers also send charset=utf-8). scripts/write-headers.mjs
// checks the result.
// The import from app/ is deliberate: the tags come from the same brand
// colours as the script that changes them.
import { themeColorTags } from '../../app/utils/themeScript'

const tags = themeColorTags()

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html) => {
    html.head.unshift(tags)
  })
})
