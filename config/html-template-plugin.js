const fs = require('fs')
const path = require('path')
const webpack = require('webpack')

const PLUGIN_NAME = 'HtmlTemplatePlugin'

// Minimal replacement for html-webpack-plugin. Emits an HTML file from a template,
// replacing %BASE_HREF% with the `base` option and injecting the script and style
// tags for the given chunks just before </head>.
//
// Options:
//   template  path to the template, relative to the webpack context
//   filename  output file name, relative to the output path (default: index.html)
//   chunks    names of the entry chunks whose js and css files are injected
//   base      value substituted for %BASE_HREF% in the template
//
// Only the files of the named entry chunks are injected, which is all this project needs
// since it does not use splitChunks or runtimeChunk. Shared split chunks would not be added.
class HtmlTemplatePlugin {
  constructor (options = {}) {
    this.options = { filename: 'index.html', chunks: [], ...options }
  }

  apply (compiler) {
    const { template, filename, chunks, base } = this.options
    const templatePath = path.resolve(compiler.context, template)

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      compilation.hooks.processAssets.tap(
        { name: PLUGIN_NAME, stage: webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_INLINE },
        () => {
          compilation.fileDependencies.add(templatePath)

          // Asset paths are relative to the HTML file, e.g. '../' for console/webmks.html
          const root = path.posix.relative(path.posix.dirname(filename), '') || '.'
          const prefix = root === '.' ? '' : `${root}/`

          const files = chunks.flatMap((name) => {
            const chunk = compilation.namedChunks.get(name)
            return chunk ? [...chunk.files] : []
          })
          const scripts = files.filter((file) => /\.js$/.test(file))
            .map((file) => `<script defer="defer" src="${prefix}${file}"></script>`)
          const styles = files.filter((file) => /\.css$/.test(file))
            .map((file) => `<link href="${prefix}${file}" rel="stylesheet">`)

          const template = fs.readFileSync(templatePath, 'utf8')
          if (!template.includes('</head>')) {
            throw new Error(`${PLUGIN_NAME}: ${templatePath} has no </head> to inject assets before`)
          }

          // Replacer functions keep `$` sequences in the values from being treated as patterns
          const tags = [...scripts, ...styles].join('')
          const html = template
            .replace(/%BASE_HREF%/g, () => base || '')
            .replace('</head>', () => `${tags}</head>`)

          compilation.emitAsset(filename, new webpack.sources.RawSource(html))
        }
      )
    })
  }
}

module.exports = HtmlTemplatePlugin
