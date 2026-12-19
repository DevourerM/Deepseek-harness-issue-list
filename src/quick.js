// The sidebar may already be mounted or mount only after openTabIn().
export function destinations() {
  const active = new Map(), pending = new Map()
  return {
    select(session, workspace, id) {
      const target = active.get(session)
      if (target?.workspace === workspace) target.show(id)
      else pending.set(session, { workspace, id })
    },
    listen(session, workspace, show) {
      const target = { workspace, show }
      active.set(session, target)
      const next = pending.get(session)
      pending.delete(session)
      show(next?.workspace === workspace ? next.id : null)
      return () => { if (active.get(session) === target) active.delete(session) }
    },
  }
}

const css = `
.dpi-trigger,.dpi-popup button{display:flex;align-items:center;gap:5px;cursor:pointer;color:var(--dsw-alias-label-primary);background:transparent;border:none;border-radius:7px;padding:6px;font:inherit;font-size:13px;line-height:1.5}
.dpi-trigger{color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dpi-trigger:hover,.dpi-trigger[aria-expanded=true],.dpi-popup button:hover{background:var(--dsw-alias-bg-layer-2)}
.dpi-popup{position:fixed;inset:auto;margin:0;padding:8px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);width:min(350px,100vw - 16px);overflow:auto;white-space:normal;font-size:13px}
.dpi-popup header{display:flex;justify-content:space-between;align-items:center;padding:0 5px 5px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dpi-popup header button{color:var(--dsw-alias-label-secondary)}.dpi-popup p{padding:10px;color:var(--dsw-alias-label-secondary)}
.dpi-popup .dpi-title{width:100%;text-align:left;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;padding:8px}
`

export function quickPanel(ctx, React, t, request, icon) {
  const {createElement:h,useRef,useState,useEffect} = React
  const navigation = destinations()
  function Quick({sessionId,workspace}) {
    const trigger = useRef(null), popup = useRef(null)
    const [open,setOpen] = useState(false), [items,setItems] = useState(null), [error,setError] = useState('')
    useEffect(()=>{
      const node = popup.current
      const toggle = () => setOpen(node.matches(':popover-open'))
      node.addEventListener('toggle',toggle)
      return () => node.removeEventListener('toggle',toggle)
    },[])
    useEffect(()=>{
      if(!open) return
      let cancelled = false
      request(sessionId,workspace,{action:'list'}).then(({issues})=>{
        if(!cancelled) setItems(issues.filter(i=>i.status==='open').sort((a,b)=>a.priority.localeCompare(b.priority)||b.id-a.id))
      }).catch(e=>{if(!cancelled) setError(e.message || t('failed'))})
      return ()=>{cancelled=true}
    },[open,workspace,sessionId])
    function toggle() {
      const node = popup.current
      if(node.matches(':popover-open')) return node.hidePopover()
      const {left,bottom} = trigger.current.getBoundingClientRect()
      const view = node.ownerDocument.defaultView
      node.style.left = Math.max(8,Math.min(left,view.innerWidth-358))+'px'
      node.style.top = (bottom+6)+'px'
      node.style.maxHeight = Math.min(440,view.innerHeight-bottom-16)+'px'
      setItems(null);setError('');node.showPopover()
    }
    function show(id) {
      popup.current.hidePopover()
      navigation.select(sessionId,workspace,id)
      ctx.sidebarRight.openTabIn(sessionId,'project-issues')
    }
    return h(React.Fragment,null,h('style',null,css),
      h('button',{type:'button',ref:trigger,className:'dpi-trigger',title:t('quick'),'aria-expanded':open,onClick:toggle},icon('open'),t('name')),
      h('div',{ref:popup,popover:'auto',className:'dpi-popup',role:'region','aria-label':t('quick')},
        h('header',null,h('strong',null,t('open'),items && ` · ${items.length}`),h('button',{onClick:()=>show(null)},t('manage'))),
        error ? h('p',{role:'alert'},error) : !items ? h('progress',{'aria-label':t('loading')}) : !items.length ? h('p',null,t('noOpen')) :
          items.map(i=>h('button',{key:i.id,className:'dpi-title',title:i.title,onClick:()=>show(i.id)},i.title))))
  }
  function Header({sessionId,useWorkspaces}) {
    const workspace = useWorkspaces(s=>s.items.find(w=>w.sessionIds.includes(sessionId))?.workspaceId)
    return workspace ? h(Quick,{key:sessionId+':'+workspace,sessionId,workspace}) : null
  }
  const name = 'conversation.session.header.actions'
  ctx.slots.inject(name,()=>ctx.slots.register({name,id:'dsh-project-issues',order:-28,label:()=>t('name')},Header))
  return navigation
}
