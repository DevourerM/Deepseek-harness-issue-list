import test from 'node:test'
import assert from 'node:assert/strict'
import { destinations } from '../src/quick.js'
import { renderBody } from '../src/markdown.js'

test('quick links work before and after mount, never cross sessions or workspaces',()=>{
  const nav=destinations(), seen=[]
  nav.select('a','remote',4)
  nav.listen('b','remote',id=>seen.push(id))
  const stop=nav.listen('a','remote',id=>seen.push(id))
  nav.select('a','remote',5)
  stop()
  nav.select('a','remote',7)
  nav.listen('a','local',id=>seen.push(id))
  assert.deepEqual(seen,[null,4,5,null])
})

test('GFM formatting, SSH file labels and link safety',()=>{
  const tags=[], values=[]
  const body=['前提：[能带程序](</fsb/home/test.py#L31>) (</fsb/home/test.py#L31>)','',
    '| A | B |','|---|---|','| **转角** | `Eg` |','','- [x] 完成','','```py','print(1)','```','',
    '![image](data:image/png;base64,QUJD) ![bad](https://example.org/x) [bad](javascript:alert(1))','<script>bad()</script>'].join('\n')
  renderBody((tag,props,...children)=>{ tags.push(tag); values.push([tag,props,children]);return children },body)
  for(const tag of ['table','strong','li','pre','code','img']) assert.ok(tags.includes(tag),tag)
  assert.equal(tags.filter(tag=>tag==='img').length,1)
  assert.ok(!tags.includes('script'))
  assert.deepEqual(values.filter(([tag])=>tag==='a').map(([,props])=>props.href),['https://example.org/x'])
  assert.equal(values.filter(([,p])=>p?.title==='/fsb/home/test.py#L31').length,2)
  assert.ok(values.some(([,p,c])=>p?.className==='dpi-file' && c[0]==='test.py:31'))
})
