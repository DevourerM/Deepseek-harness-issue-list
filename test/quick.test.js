import test from 'node:test'
import assert from 'node:assert/strict'
import { quickLoader } from '../src/quick.js'

test('rapid close/reopen drops stale responses even if transport ignores cancellation', async () => {
  const pending=[], results=[]
  const source=quickLoader(signal=>new Promise(resolve=>pending.push({resolve,signal})),r=>results.push(r),'timeout')
  const first=source.load()
  source.cancel()
  const second=source.load()
  assert.ok(pending[0].signal.aborted)
  pending[1].resolve({issues:[{id:2,status:'open'},{id:3,status:'closed'}]})
  await second
  pending[0].resolve({issues:[]})
  await first
  assert.deepEqual(results,[{loading:true},{loading:true},{items:[{id:2,status:'open'}]}])
})

test('hung request times out, retry succeeds and late response is ignored',async()=>{
  const results=[]
  let finish, notify
  const timedOut=new Promise(resolve=>{notify=resolve})
  const source=quickLoader(()=>finish?{issues:[]}:new Promise(resolve=>{finish=resolve}),r=>{
    results.push(r)
    if(r.error) notify()
  },'timeout',10)
  const old=source.load()
  await timedOut
  await source.load()
  finish({issues:[{id:1,status:'open'}]})
  await old
  assert.deepEqual(results,[{loading:true},{error:'timeout'},{loading:true},{items:[]}])
})
