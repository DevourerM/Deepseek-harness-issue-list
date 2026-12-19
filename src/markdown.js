import { lexer } from 'marked'

// Keep project references readable without navigating to SSH paths on the local host.
export function fileLabel(path) {
  return path.split(/[\\/]/).pop().replace(/#L(\d+)(?:-L?(\d+))?$/,(_,start,end)=>':'+start+(end?'–'+end:'')) || path
}

export function renderBody(h,body,t) {
  const file = (key,path,label) => h('code',{key,title:path,className:'dpi-file'},label || fileLabel(path))
  function text(value) {
    return value.split(/(\(?(?:<(?:\/|[a-z]:[\\/])[^<>\n]+>)\)?)/i).map((piece,i)=>{
      if(i%2===0) return piece
      const path = piece.slice(piece.indexOf('<')+1,piece.indexOf('>'))
      return file(i,path)
    })
  }
  function nodes(tokens) {
    return tokens.map((x,key)=>{
      const children = () => x.tokens ? nodes(x.tokens) : x.text
      switch(x.type) {
        case 'space': return null
        case 'text': return x.tokens ? nodes(x.tokens) : text(x.text)
        case 'escape': case 'html': return x.text
        case 'paragraph': return h('p',{key},children())
        case 'heading': return h('h'+x.depth,{key},children())
        case 'strong': case 'em': case 'del': case 'blockquote': return h(x.type,{key},children())
        case 'br': case 'hr': return h(x.type,{key})
        case 'code': return h('pre',{key},h('code',null,x.text))
        case 'codespan': return h('code',{key},x.text)
        case 'list': return h(x.ordered?'ol':'ul',{key,start:x.ordered?x.start:undefined},nodes(x.items))
        case 'list_item': return h('li',{key},children())
        case 'checkbox': return x.checked?'☑ ':'☐ '
        case 'link':
          if(/^https?:\/\//i.test(x.href)) return h('a',{key,href:x.href,title:x.title,rel:'noopener noreferrer',target:'_blank'},children())
          if(/^(?:[a-z]:[\\/]|[^:]+$)/i.test(x.href)) return file(key,x.href,!x.text||x.text===x.href?null:children())
          return children()
        case 'image':
          if(/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(x.href)) return h('img',{key,src:x.href,loading:'lazy',alt:x.text})
          if(/^https:\/\//i.test(x.href)) return h('a',{key,href:x.href,rel:'noopener noreferrer',target:'_blank'},'↗ '+(x.text || 'Image'))
          return x.text || '[image]'
        case 'table': {
          const row = (cells,i) => h('tr',{key:i},cells.map((c,j)=>h(c.header?'th':'td',{key:j,style:{textAlign:c.align||'left'}},nodes(c.tokens))))
          return h('div',{key,className:'dpi-table'},h('table',null,h('thead',null,row(x.header,0)),h('tbody',null,x.rows.map(row))))
        }
        default: return x.raw
      }
    })
  }
  if(!body.trim()) return h('div',{className:'md'},h('small',null,t('blank')))
  try { return h('div',{className:'md'},nodes(lexer(body,{gfm:true,breaks:true}))) }
  catch { return h('pre',{className:'md'},body) }
}
