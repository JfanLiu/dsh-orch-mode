import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const source=readFileSync(new URL('../client.js',import.meta.url),'utf8')
function setup(){
  let api
  const context={AbortController,window:{__ModuleLoader__:{load({factory}){api=factory(()=>({}))}}}}
  vm.runInNewContext(source.replace('return { name, inject:', 'return { dictionaries, loginCommand, usageStore, countdown, inject:'),context)
  return api
}
test('Windows and POSIX login commands preserve path boundaries',()=>{
  const {loginCommand}=setup(),s={effectivePath:`C:\\Tools A\\a'b.exe`,appDataDir:'agy',geminiDir:'.gemini'}
  assert.match(loginCommand(s).command,/^& 'C:.*a''b.exe' acp --login/)
  assert.equal(loginCommand({...s,platform:'linux',effectivePath:"/a'b"}).command,"'/a'\\''b' acp --login --app-data-dir 'agy' --gemini-dir '.gemini'")
})
test('reset does not manufacture new quota at deadline',()=>{
  const {dictionaries,countdown}=setup(),t=k=>dictionaries.zh[k]
  assert.equal(countdown(0,t),t('due'));assert.match(countdown(3660000,t),/1 小时 1 分钟/)
})
test('settings and input deduplicate quota requests and discard stale reads',async()=>{
  const {usageStore}=setup();let done,calls=0
  const s=usageStore(()=>new Promise(resolve=>{calls++;done=resolve}))
  const first=s.refresh();assert.equal(first,s.refresh());done({a:1});await first;await s.refresh();assert.equal(calls,1)
  const next=s.refresh(true);s.clear();done({a:2});await next;assert.equal(s.read().data,null);s.dispose()
})
