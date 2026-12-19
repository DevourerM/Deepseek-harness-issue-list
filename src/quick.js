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

// Native toggle events may be coalesced. Each beforetoggle owns a fresh request.
export function quickLoader(fetchList, publish, timeout, delay = 8000) {
  let current
  function cancel() {
    const job = current
    current = null
    if (!job) return
    clearTimeout(job.timer)
    job.controller.abort()
  }
  async function load() {
    cancel()
    const job = current = { controller: new AbortController() }
    job.timer = setTimeout(() => {
      if (current !== job) return
      cancel()
      publish({error:timeout})
    },delay)
    publish({loading:true})
    try {
      const {issues} = await fetchList(job.controller.signal)
      if (job !== current) return
      const items = issues.filter(i=>i.status==='open').sort((a,b)=>a.priority.localeCompare(b.priority)||b.id-a.id)
      publish({items})
    } catch(e) {
      if (job === current) publish({error:e?.message || timeout})
    } finally {
      clearTimeout(job.timer)
      if (current === job) current = null
    }
  }
  return {load,cancel}
}

const css = `
.dpi-trigger,.dpi-popup button{display:flex;align-items:center;gap:6px;cursor:pointer;color:inherit;background:transparent;border:none;border-radius:7px;padding:5px 7px;font:inherit;font-size:13px;line-height:1.5;-webkit-app-region:no-drag}
.dpi-trigger{color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dpi-trigger:hover,.dpi-trigger[aria-expanded=true],.dpi-popup button:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dpi-popup{position:fixed;inset:auto;margin:0;padding:5px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:13px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 8px 24px color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent);color:var(--dsw-alias-label-primary);width:min(376px,100vw - 16px);overflow:auto;overscroll-behavior:contain;white-space:normal;font-size:13px;-webkit-app-region:no-drag}
.dpi-popup header{display:flex;gap:7px;align-items:center;margin:0 6px 4px;padding:2px 1px 6px;border-bottom:1px solid var(--dsw-alias-border-l1);font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dpi-popup header span{background:var(--dsw-alias-bg-layer-2);border-radius:10px;padding:1px 6px;font-size:11px;font-variant-numeric:tabular-nums}
.dpi-popup header button{margin-left:auto;font-size:12px;font-weight:400;gap:3px}
.dpi-popup .dpi-title{width:100%;text-align:left;align-items:flex-start;gap:10px;padding:9px 10px;line-height:1.55}
.dpi-popup .dpi-title svg{color:var(--dsw-alias-state-success-primary);flex:none;margin-top:3px}
.dpi-popup .dpi-title span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.dpi-popup button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dpi-popup .dpi-note{padding:16px 10px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--dsw-alias-label-secondary);font-size:12px;overflow-wrap:anywhere}
.dpi-popup .dpi-note button{color:var(--dsw-alias-brand-primary);flex:none}
`

export function quickPanel(ctx, React, t, request, icon) {
  const {createElement:h,useRef,useState,useEffect} = React
  const navigation = destinations()
  function Quick({sessionId,workspace}) {
    const trigger = useRef(null), popup = useRef(null), loader = useRef(null)
    const [open,setOpen] = useState(false), [{items,error},setResult] = useState({})
    useEffect(()=>{
      const node = popup.current, button = trigger.current
      // Link the invoker so clicking it again dismisses instead of light-dismiss + reopen.
      button.popoverTargetElement = node
      const source = loader.current = quickLoader(signal=>request(sessionId,workspace,{action:'list'},signal),setResult,t('timeout'))
      function beforeToggle(event) {
        const opening = event.newState === 'open'
        setOpen(opening)
        if(!opening) return source.cancel()
        const {left,bottom} = button.getBoundingClientRect()
        const view = node.ownerDocument.defaultView
        node.style.left = Math.max(8,Math.min(left,view.innerWidth-384))+'px'
        node.style.top = (bottom+6)+'px'
        node.style.maxHeight = Math.min(420,view.innerHeight-bottom-16)+'px'
        node.scrollTop = 0
        source.load()
      }
      node.addEventListener('beforetoggle',beforeToggle)
      return ()=>{
        node.removeEventListener('beforetoggle',beforeToggle)
        button.popoverTargetElement = null
        source.cancel()
      }
    },[sessionId,workspace])
    function show(id) {
      popup.current.hidePopover()
      navigation.select(sessionId,workspace,id)
      ctx.sidebarRight.openTabIn(sessionId,'project-issues')
    }
    return h(React.Fragment,null,h('style',null,css),
      h('button',{type:'button',ref:trigger,className:'dpi-trigger',title:t('quick'),'aria-expanded':open},icon('open'),t('name')),
      h('div',{ref:popup,popover:'auto',className:'dpi-popup',role:'region','aria-label':t('quick')},
        h('header',null,t('open'),items && h('span',null,items.length),h('button',{onClick:()=>show(null)},t('manage'),' ›')),
        error ? h('div',{className:'dpi-note',role:'alert'},error,h('button',{onClick:()=>loader.current.load()},t('retry'))) :
        !items?.length ? h('div',{className:'dpi-note',role:'status'},t(items?'noOpen':'loading')) :
          items.map(i=>h('button',{key:i.id,className:'dpi-title',title:i.title,onClick:()=>show(i.id)},icon('open',14),h('span',null,i.title)))))
  }
  function Header({sessionId,useWorkspaces}) {
    const workspace = useWorkspaces(s=>s.items.find(w=>w.sessionIds.includes(sessionId))?.workspaceId)
    return workspace ? h(Quick,{key:sessionId+':'+workspace,sessionId,workspace}) : null
  }
  const name = 'conversation.session.header.actions'
  ctx.slots.inject(name,()=>ctx.slots.register({name,id:'dsh-project-issues',order:-28,label:()=>t('name')},Header))
  return navigation
}
