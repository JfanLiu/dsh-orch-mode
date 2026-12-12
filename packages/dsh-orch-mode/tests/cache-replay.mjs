// Offline comparison. Supply an optional path to a reference orch-context.js.
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { createOrchContext } from '../src/orch-context.js'

const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
const config = { provider:'local', model:'test', contextWindow:10240, maxTokens:1728 }
function replay(create) {
  const db = create()
  const stats = { requests:0, comparisons:0, exact:0, prefixBytes:0, priorBytes:0, identifiable:0, overBudget:0 }
  try {
    for (let n=0; n<24; n++) {
      const id = String(n)
      const messages = [message('system','s'.repeat(3600)),message('user','task'.repeat(250))]
      let prior = []
      for (let step=0; step<14; step++) {
        if ([4,8,11].includes(step)) {
          db.disposeSession(id)
          messages.push(message('user','follow-up'))
        }
        const large = step<4 || step===8
        const data = large ? 'abcd'.repeat(800+n*31) : 'done'
        const call = { type:'tool-call', id:`call${step}`, name:'pwsh', arguments:'{}' }
        messages.push({role:'assistant',content:[call]}, {...message('tool',`ticket-${step}: ${data}`),toolCallId:call.id})
        const mem = db.scope(id,'executor')
        const view = mem.project(messages,config)
        stats.requests++
        if (mem.meter.overBudget) stats.overBudget++
        if (prior.length) {
          stats.comparisons++
          const k = prior.findIndex((m,i)=>!isDeepStrictEqual(m,view[i]))
          if (k===-1) stats.exact++
          stats.priorBytes += Buffer.byteLength(JSON.stringify(prior))
          stats.prefixBytes += Buffer.byteLength(JSON.stringify(k===-1?prior:prior.slice(0,k)))
        }
        if (step===3 && [0,1,2,3].every(i=>view[3+i*2].content[0].text.startsWith(`ticket-${i}:`))) stats.identifiable++
        prior=view
      }
    }
    return stats
  } finally {db.dispose()}
}
if (process.argv[2]) console.log('reference',replay((await import(pathToFileURL(process.argv[2]))).createOrchContext))
console.log('current',replay(createOrchContext))
