const assert = require('assert')
const { Extractor } = require('./extract')
const { convertPo } = require('./compile')

function extractHtml (html) {
  const extractor = new Extractor()
  extractor.extractHtml('test.html', html)
  return extractor
}

function extractJs (js) {
  const extractor = new Extractor()
  extractor.extractJs('test.js', js)
  return extractor
}

function ids (extractor) {
  return [...extractor.items.values()].map((item) => item.msgid).sort()
}

describe('gettext extract', () => {
  describe('html', () => {
    it('extracts the translate attribute', () => {
      assert.deepStrictEqual(ids(extractHtml('<div translate>Hello</div>')), ['Hello'])
    })

    it('keeps nested markup and entities as the old extractor did', () => {
      assert.deepStrictEqual(ids(extractHtml('<div translate>a &amp; <b>b</b> &hellip;</div>')), ['a &amp; <b>b</b> …'])
    })

    it('uses the attribute value when the element is empty', () => {
      assert.deepStrictEqual(ids(extractHtml('<span translate="From attr"></span>')), ['From attr'])
    })

    it('supports the data- prefix, translate-plural and translate-context', () => {
      const [item] = extractHtml('<span data-translate translate-plural="items" translate-context="ctx">One item</span>').items.values()
      assert.strictEqual(item.msgid, 'One item')
      assert.strictEqual(item.msgid_plural, 'items')
      assert.strictEqual(item.msgctxt, 'ctx')
      assert.deepStrictEqual(item.msgstr, ['', ''])
    })

    it('extracts <translate> elements', () => {
      assert.deepStrictEqual(ids(extractHtml('<translate>Tag form</translate>')), ['Tag form'])
    })

    it('extracts the translate filter in interpolations, including one-time bindings', () => {
      const html = '<p title="{{ \'Title one\' | translate }}" alt="{{::\'Once\' | translate}}">x</p>'
      assert.deepStrictEqual(ids(extractHtml(html)), ['Once', 'Title one'])
    })

    it('extracts the translate filter in a bare attribute value', () => {
      assert.deepStrictEqual(ids(extractHtml('<input placeholder="\'Bare\' | translate" />')), ['Bare'])
    })

    it('extracts the filter context', () => {
      const [item] = extractHtml('<p>{{ "Ctx str" | translate:\'mycontext\' }}</p>').items.values()
      assert.strictEqual(item.msgid, 'Ctx str')
      assert.strictEqual(item.msgctxt, 'mycontext')
    })

    it('trims whitespace and ignores empty strings', () => {
      assert.deepStrictEqual(ids(extractHtml('<div translate>\n   Multi\n   line\n</div><div translate>   </div>')), ['Multi\n   line'])
    })

    it('throws on incompatible plural definitions', () => {
      const extractor = extractHtml('<span translate translate-plural="items">One</span>')
      assert.throws(() => extractor.extractHtml('b.html', '<span translate translate-plural="things">One</span>'), /Incompatible plural/)
    })
  })

  describe('js', () => {
    it('extracts __, N_ and member calls', () => {
      assert.deepStrictEqual(ids(extractJs('__("Plain"); N_("Marked"); this.x.__("Member")')), ['Marked', 'Member', 'Plain'])
    })

    it('extracts concatenations and template literals', () => {
      assert.deepStrictEqual(ids(extractJs('__("A " + "concat"); __(`Tmpl`)')), ['A concat', 'Tmpl'])
    })

    it('extracts translate attributes from html inside template literals', () => {
      assert.deepStrictEqual(ids(extractJs('const t = `<div translate>In template</div>`')), ['In template'])
    })

    it('ignores calls without arguments and other functions', () => {
      assert.deepStrictEqual(ids(extractJs('__(); other("No")')), [])
    })

    it('reports files that cannot be parsed instead of dropping them silently', () => {
      const extractor = extractJs('const = ;')
      assert.deepStrictEqual(extractor.parseErrors, ['test.js'])
    })
  })

  describe('output', () => {
    it('merges references and sorts by context then msgid', () => {
      const extractor = new Extractor()
      extractor.addString('b.js', 'Zed')
      extractor.addString('a.js', 'Zed')
      extractor.addString('a.js', 'Alpha')
      extractor.addString('a.js', 'Ctx', null, 'c')
      const pot = extractor.toString()
      assert.ok(pot.indexOf('msgctxt "c"') < pot.indexOf('msgid "Alpha"'))
      assert.ok(pot.indexOf('msgid "Alpha"') < pot.indexOf('msgid "Zed"'))
      assert.ok(pot.includes('#: a.js\n#: b.js\nmsgid "Zed"'))
    })
  })
})

describe('gettext compile', () => {
  const po = (items) => `msgid ""\nmsgstr ""\n"Language: de\\n"\n\n${items}`

  it('compiles translated entries and skips untranslated and fuzzy ones', () => {
    const { name, strings } = convertPo(po('msgid "Hello"\nmsgstr "Hallo"\n\nmsgid "Empty"\nmsgstr ""\n\n#, fuzzy\nmsgid "Fuzzy"\nmsgstr "Unscharf"\n'))
    assert.strictEqual(name, 'de')
    assert.deepStrictEqual(strings, { Hello: 'Hallo' })
  })

  it('keeps context and plural forms', () => {
    const { strings } = convertPo(po('msgctxt "c"\nmsgid "One"\nmsgid_plural "Many"\nmsgstr[0] "Eins"\nmsgstr[1] "Viele"\n'))
    assert.deepStrictEqual(strings, { One: { c: ['Eins', 'Viele'] } })
  })

  it('converts the html entities the browser converts', () => {
    const { strings } = convertPo(po('msgid "Wait&hellip;"\nmsgstr "Warten"\n'))
    assert.deepStrictEqual(strings, { 'Wait…': 'Warten' })
  })

  it('requires a Language header', () => {
    assert.throws(() => convertPo('msgid ""\nmsgstr ""\n\nmsgid "A"\nmsgstr "B"\n'), /No Language header/)
  })
})
