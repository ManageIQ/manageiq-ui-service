// Extracts translatable strings from client/**/*.{js,html} into a .pot file.
//
// Replaces angular-gettext-cli (angular-gettext-tools), which pulled in cheerio and an old
// domutils. Behavior matches the options this project used with that tool:
//   --files './client/**/*.+(js|html)' --marker-names '__,N_' --no-line-numbers
// (the old --exclude '**/*.+spec.js' never matched anything, so spec files are included, as before)
//
// Supported:
//   JS:   __('str'), N_('str'), gettext('str'); string literals, template literals and
//         'a' + 'b' concatenation as the first argument. Template literals are also
//         scanned as HTML.
//   HTML: translate attribute (element text, or the attribute value if the element is empty),
//         translate-plural / translate-context (or data- prefixed) on the same element,
//         <translate> elements, {{ 'str' | translate }} and 'str' | translate in attribute values.
//
// TODO: Not currently supported (not used in this project, but support can be added in the
// future if and when needed): translator comments, <script type="text/ng-template">,
// gettextCatalog.getString/getPlural calls, JS plural markers.

const fs = require('fs')
const path = require('path')
const { globSync } = require('glob')
const parse5 = require('parse5')
const babelParser = require('@babel/parser')
const Po = require('pofile')

const FILES = './client/**/*.+(js|html)'
const DEST = './client/gettext/po/manageiq-ui-service.pot'
const MARKERS = ['gettext', '__', 'N_']
const NO_CONTEXT = '$$noContext'

const escapeRegex = /[-[\]/{}()*+?.\\^$|]/g

function mkAttrRegex (startDelim, endDelim) {
  let start = startDelim.replace(escapeRegex, '\\$&')
  const end = endDelim.replace(escapeRegex, '\\$&')

  if (start === '' && end === '') {
    start = '^'
  } else {
    // optional :: (Angular one-time binding syntax)
    start += '(?:\\s*::\\s*)?'
  }

  return new RegExp(start + '\\s*(\'|"|&quot;|&#39;)(.*?)\\1\\s*\\|\\s*translate\\s*:?\\s?(?:(\'|"|&quot;|&#39;)\\s*(.*?)\\3)?\\s*(?:' + end + '|\\|)', 'g')
}

const attrRegex = mkAttrRegex('{{', '}}')
const noDelimRegex = mkAttrRegex('', '')

function unescapeQuotes (str) {
  return str.replace(/\\'/g, '\'')
}

function stringCompare (a, b) {
  return a === b ? 0 : (a > b ? 1 : -1)
}

class Extractor {
  constructor () {
    this.items = new Map()
    this.parseErrors = []
  }

  addString (file, string, plural, context) {
    string = string.trim()
    if (string.length === 0) {
      return
    }
    context = context || NO_CONTEXT

    const key = `${context}\u0000${string}`
    let item = this.items.get(key)
    if (!item) {
      item = new Po.Item()
      item.msgid = string
      if (context !== NO_CONTEXT) {
        item.msgctxt = context
      }
      this.items.set(key, item)
    }

    if (!item.references.includes(file)) {
      item.references.push(file)
    }

    if (plural) {
      if (item.msgid_plural && item.msgid_plural !== plural) {
        throw new Error(`Incompatible plural definitions for ${string}: ${item.msgid_plural} / ${plural} (in: ${item.references.join(', ')})`)
      }
      item.msgid_plural = plural
      item.msgstr = ['', '']
    }
  }

  extractJs (file, src) {
    let ast
    try {
      ast = babelParser.parse(src, {
        sourceType: 'module',
        plugins: ['jsx', 'decorators-legacy', 'classProperties']
      })
    } catch (err) {
      this.parseErrors.push(file)
      return
    }

    const isMarkerCall = (node) => {
      const callee = node.callee
      return node.type === 'CallExpression' && callee && node.arguments.length > 0 &&
        (MARKERS.includes(callee.name) || (callee.property && MARKERS.includes(callee.property.name)))
    }

    const walk = (node) => {
      if (!node || typeof node !== 'object') {
        return
      }
      if (Array.isArray(node)) {
        node.forEach(walk)
        return
      }

      if (isMarkerCall(node)) {
        this.addString(file, jsString(node.arguments[0]))
      } else if (node.type === 'TemplateElement' && node.value && node.value.raw) {
        this.extractHtml(file, node.value.raw)
      }

      for (const key of Object.keys(node)) {
        if (key !== 'loc') {
          walk(node[key])
        }
      }
    }

    walk(ast)
  }

  extractHtml (file, src) {
    const document = parse5.parse(src)

    const visit = (node) => {
      if (node.tagName) {
        this.extractElement(file, node)
      }
      if (node.childNodes) {
        node.childNodes.forEach(visit)
      }
    }
    visit(document)

    let matches
    while ((matches = attrRegex.exec(src))) {
      this.addString(file, unescapeQuotes(matches[2]), null, matches[4] && unescapeQuotes(matches[4]))
    }
  }

  extractElement (file, node) {
    const attrs = {}
    node.attrs.forEach(({ name, value }) => {
      attrs[name] = value
    })
    // attribute value, falling back to the data- prefixed attribute
    const getAttr = (name) => attrs[name] || attrs[`data-${name}`]
    const plural = getAttr('translate-plural')
    const context = getAttr('translate-context')
    const inner = () => parse5.serialize(node)

    if (node.tagName === 'translate') {
      this.addString(file, inner(), plural, context)
      return
    }

    for (const name of Object.keys(attrs)) {
      const attr = name.replace(/^data-/, '')
      if (attr === 'translate') {
        this.addString(file, inner() || getAttr(attr) || '', plural, context)
      } else {
        const matches = noDelimRegex.exec(getAttr(attr) || '')
        if (matches) {
          this.addString(file, unescapeQuotes(matches[2]))
          noDelimRegex.lastIndex = 0
        }
      }
    }
  }

  toString () {
    const catalog = new Po()
    catalog.headers = {
      'Content-Type': 'text/plain; charset=UTF-8',
      'Content-Transfer-Encoding': '8bit',
      'Project-Id-Version': ''
    }

    const contextCompare = (a, b) => {
      if (a !== null && b === null) {
        return -1
      }
      if (a === null && b !== null) {
        return 1
      }
      return stringCompare(a, b)
    }

    catalog.items = [...this.items.values()].sort((a, b) =>
      contextCompare(a.msgctxt, b.msgctxt) || stringCompare(a.msgid, b.msgid))
    catalog.items.forEach((item) => item.references.sort(stringCompare))

    return catalog.toString()
  }
}

function jsString (node) {
  if (node.type === 'StringLiteral') {
    return node.value
  }
  if (node.type === 'TemplateLiteral') {
    return node.quasis.map((quasi) => quasi.value.raw).join('')
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    return jsString(node.left) + jsString(node.right)
  }
  return ''
}

function run () {
  const root = path.join(__dirname, '..')
  const extractor = new Extractor()

  const files = globSync(FILES, { cwd: root }).sort()
  files.forEach((file) => {
    const content = fs.readFileSync(path.join(root, file), 'utf8')
    const reference = file.startsWith('./') ? file : `./${file}`
    if (file.endsWith('.html')) {
      extractor.extractHtml(reference, content)
    } else {
      extractor.extractJs(reference, content)
    }
  })

  console.log(`Finished parsing ${FILES}, read ${files.length} files.`)

  // A file that cannot be parsed would silently drop its strings from the catalog
  if (extractor.parseErrors.length) {
    extractor.parseErrors.forEach((file) => console.error(`Error parsing ${file}`))
    process.exitCode = 1
    return
  }

  fs.writeFileSync(path.join(root, DEST), extractor.toString())
  console.log(`All files processed, stored in a file ${DEST}`)
}

module.exports = { Extractor }

if (require.main === module) {
  run()
}
