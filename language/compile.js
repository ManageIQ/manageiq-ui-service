// Compiles client/gettext/po/**/*.po files into a single JSON catalog.
//
// Replaces angular-gettext-cli --compile --format json. Fuzzy and untranslated entries are skipped.

const fs = require('fs')
const path = require('path')
const { globSync } = require('glob')
const Po = require('pofile')

const FILES = './client/gettext/po/**/*.po'
const DEST = 'client/gettext/json/manageiq-ui-service.json'
const NO_CONTEXT = '$$noContext'

// Entities the browser converts to characters before angular-gettext looks up the msgid
const browserConvertedHTMLEntities = {
  hellip: '…',
  cent: '¢',
  pound: '£',
  euro: '€',
  laquo: '«',
  raquo: '»',
  rsaquo: '›',
  lsaquo: '‹',
  copy: '©',
  reg: '®',
  trade: '™',
  sect: '§',
  deg: '°',
  plusmn: '±',
  para: '¶',
  middot: '·',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  dagger: '†',
  Dagger: '‡',
  bull: '•',
  prime: '′',
  Prime: '″',
  asymp: '≈',
  ne: '≠',
  le: '≤',
  ge: '≥',
  sup2: '²',
  sup3: '³',
  frac12: '½',
  frac14: '¼',
  frac13: '⅓',
  frac34: '¾'
}

function convertPo (input) {
  const catalog = Po.parse(input)

  if (!catalog.headers.Language) {
    throw new Error('No Language header found!')
  }

  const strings = {}
  catalog.items.forEach((item) => {
    const context = item.msgctxt || NO_CONTEXT
    let msgid = item.msgid

    Object.entries(browserConvertedHTMLEntities).forEach(([entity, character]) => {
      msgid = msgid.replace(new RegExp(`&${entity};?`, 'g'), character)
    })

    const translated = item.msgstr[0].length > 0 && !item.obsolete && !item.flags.fuzzy
    if (translated) {
      strings[msgid] = strings[msgid] || {}
      strings[msgid][context] = item.msgstr.length === 1 ? item.msgstr[0] : item.msgstr
    }
  })

  // Strip context from strings that have no context
  Object.keys(strings).forEach((key) => {
    if (Object.keys(strings[key]).length === 1 && strings[key][NO_CONTEXT]) {
      strings[key] = strings[key][NO_CONTEXT]
    }
  })

  return { name: catalog.headers.Language, strings }
}

function run () {
  const root = path.join(__dirname, '..')
  const files = globSync(FILES, { cwd: root }).sort((a, b) => a.localeCompare(b, 'en'))

  const result = {}
  files.forEach((file) => {
    const { name, strings } = convertPo(fs.readFileSync(path.join(root, file), 'utf8'))
    result[name] = Object.assign(result[name] || {}, strings)
  })

  console.log(`Finished compiling ${FILES}, read ${files.length} files.`)
  fs.writeFileSync(path.join(root, DEST), JSON.stringify(result))
  console.log(`All files processed, stored in a file ${DEST}`)
}

module.exports = { convertPo }

if (require.main === module) {
  run()
}
